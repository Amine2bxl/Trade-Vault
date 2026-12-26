/**
 * La synchronisation d'une connexion broker — serveur uniquement.
 *
 * Appelée de deux endroits, avec le MÊME code :
 *   • `syncBrokers` (server function) : quand l'app est ouverte, toutes les
 *     minutes environ, avec le client Supabase de l'utilisateur — la RLS
 *     s'applique ;
 *   • le cron `/api/cron/broker-sync` : une fois par jour, en service-role,
 *     pour rattraper les journées où l'app n'a pas été ouverte.
 *
 * Le déroulé, dans un ordre qui ne perd ni ne double jamais rien :
 *   1. un jeton valide — renouvelé avant expiration ; expiré, la connexion
 *      passe « à reconnecter » (TradeVault ne détient aucun mot de passe
 *      qui lui permettrait d'en redemander un) ;
 *   2. les comptes du login (nouveaux comptes enregistrés, rattachés au compte
 *      TradeVault par défaut de la connexion) ;
 *   3. exécutions + ordres + positions + contrats (+ frais, + stops) ;
 *   4. appariement plat → plat (`modules/brokers`, pur et déterministe) ;
 *   5. insertion `on conflict do nothing` sur `(user_id, external_id)`, la
 *      clé portant l'environnement (live/démo) ; un aller-retour déjà
 *      journalisé sous l'ancienne clé sans environnement n'est pas réécrit ;
 *   6. curseur avancé : un trade supprimé par le trader ne revient pas.
 *
 * Tout ce qui part vers Tradovate est une LECTURE (`tvGet`, liste blanche dans
 * `tradovate.server.ts`). Réservé au palier Pro : les appelants vérifient le
 * palier avant (`requireProPlan`, et le filtre du cron ci-dessous).
 */

import { runCronTask, safeError, type CronResult } from "./cron-runner.server";
import {
  buildRoundTrips,
  legacyExternalId,
  positionKey,
  roundTripToTrade,
  tradovate as tv,
  type BrokerStopOrder,
  type RoundTrip,
} from "@/modules/brokers";
import type { Trade } from "@/domain/trade";
import {
  isMissingProvenanceColumn,
  provenanceColumns,
  provenanceFromRow,
} from "@/domain/tradeProvenance";
import { effectiveTier, type EntitlementRow } from "@/domain/entitlement";
import { tierAtLeast } from "@/domain/plans";
import { decryptSecret, encryptSecret, sha256Hex } from "./broker-crypto.server";
import {
  TradovateError,
  newSession,
  refreshAccessToken,
  renewAccessToken,
  tvGet,
  tvItems,
  type TvEnvironment,
  type TvSession,
} from "./tradovate.server";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Sb = any;

export interface ConnectionRow {
  id: string;
  user_id: string;
  broker: "tradovate";
  environment: TvEnvironment;
  label: string;
  status: "pending" | "active" | "error" | "disabled";
  token_ciphertext: string | null;
  token_expires_at: string | null;
  refresh_token_ciphertext?: string | null;
  api_hosts?: tv.ApiHosts | null;
  default_risk: number | null;
  default_account_id: string | null;
  timezone: string;
  last_sync_at: string | null;
  sync_cursor: SyncCursor | null;
}

export interface BrokerAccountRow {
  id: string;
  connection_id: string;
  external_account_id: string;
  name: string;
  account_id: string | null;
  enabled: boolean;
}

interface SyncCursor {
  /**
   * Dernière SORTIE journalisée (ISO), PAR COMPTE BROKER. Un aller-retour clos
   * avant n'est plus proposé : c'est ce qui empêche un trade supprimé de
   * revenir. Par compte et non global : un compte rattaché après coup (ou
   * réactivé) doit encore recevoir ses trades récents, même si un autre
   * compte du même login a déjà avancé le curseur.
   */
  syncedThrough?: Record<string, string>;
  /** Fiches de contrat déjà résolues — un contrat ne change pas. */
  contracts?: Record<string, tv.ContractInfo>;
}

/** Ce que l'utilisateur doit savoir d'un échec, en code stable (traduit par
 *  l'interface), jamais une trace technique. */
export type SyncErrorCode =
  | "reauth_required"
  | "rate_limited"
  | "broker_unreachable"
  | "plan_limit"
  | "crypto_unavailable"
  /** Le login n'a pas la permission de lire (403) : souvent un compte prop
   *  firm sans accès API, ou une application enregistrée sans « Read ». */
  | "permission_denied"
  /** Des trades n'ont pas pu être écrits : ils seront retentés. */
  | "insert_failed";

/** Le code d'erreur d'un échec Tradovate, selon son statut HTTP. */
export function errorFromTradovate(e: unknown): SyncErrorCode {
  if (e instanceof TradovateError) {
    if (e.status === 401) return "reauth_required";
    if (e.status === 403) return "permission_denied";
    if (e.status === 429) return "rate_limited";
  }
  return "broker_unreachable";
}

export interface SyncOutcome {
  connectionId: string;
  inserted: Trade[];
  /** Comptes broker sans compte TradeVault choisi : rien n'y est écrit. */
  unmappedAccounts: number;
  error: SyncErrorCode | null;
}

const RENEW_MARGIN_MS = 10 * 60_000;

// ── Jeton ────────────────────────────────────────────────────────────────────

/**
 * Un jeton d'accès valide pour cette connexion, dans une session d'appels.
 *
 *  1. encore largement valide : tel quel ;
 *  2. proche de l'expiration : renouvelé (`GET /auth/renewaccesstoken`) ;
 *  3. expiré, ou renouvellement refusé : le `refresh_token` OAuth en redonne
 *     un — la connexion survit à une journée sans app ouverte ;
 *  4. ni l'un ni l'autre : « à reconnecter ». TradeVault n'a aucun mot de
 *     passe pour se reconnecter à la place du trader, et c'est voulu.
 *
 * Tout nouveau jeton (et les hôtes d'API renvoyés) est réécrit chiffré.
 */
async function ensureToken(
  sb: Sb,
  conn: ConnectionRow,
): Promise<{ session: TvSession } | { error: SyncErrorCode }> {
  const exp = conn.token_expires_at ? Date.parse(conn.token_expires_at) : 0;
  let current: string | null = null;
  let refresh: string | null = null;
  try {
    if (conn.token_ciphertext) current = await decryptSecret(conn.token_ciphertext);
    if (conn.refresh_token_ciphertext) refresh = await decryptSecret(conn.refresh_token_ciphertext);
  } catch {
    return { error: "crypto_unavailable" };
  }
  const hosts = conn.api_hosts ?? {};

  if (current && exp - Date.now() > RENEW_MARGIN_MS) {
    return { session: newSession(conn.environment, current, hosts) };
  }
  if ((!current || exp <= Date.now()) && !refresh) return { error: "reauth_required" };

  let result: tv.TvTokenResult | null = null;
  if (current && exp > Date.now()) {
    result = await renewAccessToken(newSession(conn.environment, current, hosts)).catch(() => null);
  }
  if ((!result || !result.ok) && refresh) {
    result = await refreshAccessToken(refresh).catch(() => null);
  }
  if (!result || !result.ok) {
    // Le jeton actuel vit encore (moins de 10 min) : on s'en sert plutôt que
    // d'échouer — le renouvellement sera retenté au passage suivant.
    if (current && exp > Date.now()) {
      return { session: newSession(conn.environment, current, hosts) };
    }
    // Panne ou limitation chez Tradovate : la connexion reste active et sera
    // retentée. Seul un REFUS explicite la met « à reconnecter ».
    if (!result || result.reason === "transient") return { error: "broker_unreachable" };
    return { error: result.reason === "penalty" ? "rate_limited" : "reauth_required" };
  }

  const merged = tv.mergeApiHosts(hosts, result.apiHosts);
  await sb
    .from("broker_connections")
    .update({
      token_ciphertext: await encryptSecret(result.accessToken),
      token_expires_at: result.expiresAt,
      ...(result.refreshToken
        ? { refresh_token_ciphertext: await encryptSecret(result.refreshToken) }
        : {}),
      api_hosts: merged,
    })
    .eq("id", conn.id);
  return { session: newSession(conn.environment, result.accessToken, merged) };
}

/**
 * L'environnement qui porte réellement les comptes de ce login.
 *
 * Un compte prop firm vit le plus souvent sur l'environnement « démo » de
 * Tradovate ; un trader qui laisse « Live » par défaut verrait « 0 compte ».
 * Après la connexion, on regarde l'environnement choisi, puis l'autre s'il
 * est vide. Le même jeton OAuth est accepté sur les deux hôtes.
 */
export async function detectEnvironment(
  preferred: TvEnvironment,
  token: string,
  hosts: tv.ApiHosts,
): Promise<TvEnvironment> {
  const count = async (env: TvEnvironment) => {
    try {
      const list = await tvGet<tv.TvAccount[]>(newSession(env, token, hosts), "/account/list");
      return Array.isArray(list) ? list.filter((a) => !a.archived).length : 0;
    } catch {
      return -1;
    }
  };
  if ((await count(preferred)) > 0) return preferred;
  const other: TvEnvironment = preferred === "live" ? "demo" : "live";
  return (await count(other)) > 0 ? other : preferred;
}

// ── Comptes ──────────────────────────────────────────────────────────────────

/** Lit les comptes du login et enregistre les nouveaux. Rend la table à jour. */
export async function refreshBrokerAccounts(
  sb: Sb,
  conn: ConnectionRow,
  session: TvSession,
): Promise<BrokerAccountRow[]> {
  const remote = await tvGet<tv.TvAccount[]>(session, "/account/list");
  const { data: known } = await sb
    .from("broker_accounts")
    .select("id, connection_id, external_account_id, name, account_id, enabled")
    .eq("connection_id", conn.id);
  const byExternal = new Map<string, BrokerAccountRow>(
    ((known ?? []) as BrokerAccountRow[]).map((a) => [a.external_account_id, a]),
  );
  const fresh = remote
    .filter((a) => !a.archived && !byExternal.has(String(a.id)))
    .map((a) => ({
      user_id: conn.user_id,
      connection_id: conn.id,
      external_account_id: String(a.id),
      name: tv.accountLabel(a),
      // Le compte TradeVault choisi à la connexion : le trader n'a rien à
      // refaire pour un compte d'éval acheté la semaine suivante.
      account_id: conn.default_account_id,
      enabled: true,
    }));
  if (fresh.length) {
    const { data: inserted } = await sb
      .from("broker_accounts")
      .upsert(fresh, { onConflict: "connection_id,external_account_id", ignoreDuplicates: true })
      .select("id, connection_id, external_account_id, name, account_id, enabled");
    for (const a of (inserted ?? []) as BrokerAccountRow[])
      byExternal.set(a.external_account_id, a);
  }
  return [...byExternal.values()];
}

// ── Contrats ─────────────────────────────────────────────────────────────────

async function resolveContracts(
  session: TvSession,
  ids: readonly number[],
  cache: Record<string, tv.ContractInfo>,
): Promise<Map<number, tv.ContractInfo>> {
  const out = new Map<number, tv.ContractInfo>();
  const missing: number[] = [];
  for (const id of ids) {
    const hit = cache[String(id)];
    if (hit) out.set(id, hit);
    else missing.push(id);
  }
  if (!missing.length) return out;

  // contrat → échéance → produit : c'est le produit qui porte la valeur du
  // point (`valuePerPoint`) et la racine (« MNQ »).
  const contracts = await tvItems<{ id: number; name: string; contractMaturityId: number }>(
    session,
    "contract",
    missing,
  );
  const maturityIds = [...new Set(contracts.map((c) => c.contractMaturityId))];
  const maturities = await tvItems<{ id: number; productId: number }>(
    session,
    "contractMaturity",
    maturityIds,
  );
  const productIds = [...new Set(maturities.map((m) => m.productId))];
  const products = await tvItems<{ id: number; name: string; valuePerPoint: number }>(
    session,
    "product",
    productIds,
  );
  const maturityById = new Map(maturities.map((m) => [m.id, m]));
  const productById = new Map(products.map((p) => [p.id, p]));
  for (const c of contracts) {
    const product = productById.get(maturityById.get(c.contractMaturityId)?.productId ?? -1);
    if (!product || !(Number(product.valuePerPoint) > 0)) continue;
    const info = {
      symbol: product.name || tv.rootSymbol(c.name),
      pointValue: Number(product.valuePerPoint),
    };
    out.set(c.id, info);
    cache[String(c.id)] = info;
  }
  return out;
}

// ── Écriture ─────────────────────────────────────────────────────────────────

const cents = (n: number) => Math.round(n * 100) / 100;

/** Faux dès qu'une écriture a prouvé que la base n'a pas encore les colonnes
 *  de provenance (lot 1) : la synchro continue sans elles. */
let provenanceSupported = true;

function tradeRow(t: Trade, userId: string) {
  return {
    ...(provenanceSupported ? provenanceColumns(t) : {}),
    id: t.id,
    user_id: userId,
    account_id: t.accountId ?? null,
    trade_date: t.date,
    symbol: t.symbol,
    direction: t.direction,
    pnl: cents(t.pnl),
    risk_amount: cents(t.riskAmount),
    r_multiple: t.rMultiple,
    strategy: t.strategy,
    mistakes: t.mistakes,
    setup_quality: t.setupQuality,
    notes: t.notes,
    screenshots: t.screenshots,
    entry_time: t.entryTime,
    exit_time: t.exitTime,
    confluences: t.confluences,
    confidence: t.confidence,
    mae: null,
    mfe: null,
    slippage: null,
    is_example: false,
    quantity: t.quantity ?? null,
    entry_price: t.entryPrice ?? null,
    exit_price: t.exitPrice ?? null,
    fees: t.fees != null ? cents(t.fees) : null,
    broker: t.broker,
    external_id: t.externalId,
    broker_account: t.brokerAccount ?? null,
    review_pending: true,
  };
}

/** Le refus du quota mensuel est levé par le déclencheur `enforce_trade_quota`
 *  avec ce préfixe stable (le même que lit `planLimitFromDbError` côté app). */
const isPlanLimit = (e: unknown) =>
  String((e as { message?: string } | null)?.message ?? e).includes("PLAN_LIMIT_TRADES");

/**
 * Écrit les trades. Rend ce qui a été inséré ET l'ensemble des `externalId`
 * TRAITÉS — insérés ou déjà présents (doublon ignoré). Un trade refusé pour une
 * autre raison n'est pas traité : le curseur ne doit pas passer par-dessus,
 * sinon il serait perdu pour toujours.
 */
async function insertTrades(
  sb: Sb,
  userId: string,
  trades: Trade[],
): Promise<{
  inserted: Record<string, unknown>[];
  processed: Set<string>;
  planLimit: boolean;
  failed: number;
}> {
  const processed = new Set<string>();
  if (!trades.length) return { inserted: [], processed, planLimit: false, failed: 0 };
  let rows = trades.map((t) => tradeRow(t, userId));
  const write = (batch: typeof rows) =>
    sb
      .from("trades")
      .upsert(batch, { onConflict: "user_id,external_id", ignoreDuplicates: true })
      .select("*");
  let { data, error } = await write(rows);
  if (error && provenanceSupported && isMissingProvenanceColumn(error)) {
    console.warn("[broker-sync] colonnes de provenance absentes : écriture sans elles");
    provenanceSupported = false;
    rows = trades.map((t) => tradeRow(t, userId));
    ({ data, error } = await write(rows));
  }
  if (!error) {
    for (const t of trades) if (t.externalId) processed.add(t.externalId);
    return {
      inserted: (data ?? []) as Record<string, unknown>[],
      processed,
      planLimit: false,
      failed: 0,
    };
  }
  // Un lot refusé est repris ligne à ligne : une seule ligne fautive (ou la
  // limite de l'offre atteinte en cours de lot) n'emporte pas les autres.
  const inserted: Record<string, unknown>[] = [];
  let planLimit = isPlanLimit(error);
  let failed = 0;
  for (const row of rows) {
    const res = await write([row]);
    if (!res.error) {
      inserted.push(...((res.data ?? []) as Record<string, unknown>[]));
      if (row.external_id) processed.add(row.external_id);
    } else if (isPlanLimit(res.error)) {
      planLimit = true;
      break;
    } else {
      failed++;
      console.error("[broker-sync] trade insert failed", safeError(res.error));
    }
  }
  return { inserted, processed, planLimit, failed };
}

/** JSON à clés triées : la même exécution donne toujours la même empreinte. */
function stableJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(",")}]`;
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .sort()
      .filter((k) => o[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${stableJson(o[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v);
}

/**
 * Les FAITS BRUTS de la synchro (lot 1) : chaque exécution et chaque relevé
 * de frais reçus, tels que Tradovate les a rendus, sous une clé qualifiée
 * (broker, environnement, compte broker, exécution). Rejouer la synchro
 * n'ajoute rien (même clé, même empreinte) ; une exécution CORRIGÉE par le
 * broker (même clé, autre contenu — un fill annulé, par exemple) est classée
 * `conflict` par la base au lieu d'écraser l'original. Les frais ont leur
 * propre fait : une API de frais en panne ne fait pas passer l'exécution pour
 * corrigée au passage suivant.
 *
 * Best-effort, comme la preuve d'un import CSV : la consigne qui échoue (base
 * sans la migration) est journalisée, la synchro continue.
 */
async function recordRawFills(
  sb: Sb,
  conn: ConnectionRow,
  fills: readonly tv.TvFill[],
  orderById: ReadonlyMap<number, tv.TvOrder>,
  target: ReadonlyMap<string, { account_id: string | null }>,
  fees: ReadonlyMap<number, tv.TvFillFee>,
): Promise<void> {
  const rows: Record<string, unknown>[] = [];
  const push = async (accountId: string, key: string, payload: unknown) =>
    rows.push({
      user_id: conn.user_id,
      account_id: accountId,
      source_kind: "broker",
      source_key: key.slice(0, 300),
      payload,
      payload_sha256: await sha256Hex(stableJson(payload)),
      status: "accepted",
    });
  for (const f of fills) {
    const order = orderById.get(f.orderId);
    const accountId = order ? target.get(String(order.accountId))?.account_id : null;
    if (!order || !accountId) continue;
    const base = `tradovate:${conn.environment}:${order.accountId}`;
    // L'ordre n'entre que par son compte : son état évolue (statut, prix
    // modifié) sans que l'exécution, elle, change.
    await push(accountId, `${base}:fill:${f.id}`, { fill: f, accountId: order.accountId });
    const fee = fees.get(f.id);
    if (fee) await push(accountId, `${base}:fee:${f.id}`, { fee });
  }
  if (!rows.length) return;
  const { error } = await sb
    .from("raw_ingest_events")
    .upsert(rows, { onConflict: "user_id,source_key,payload_sha256", ignoreDuplicates: true });
  if (error) console.warn("[broker-sync] faits bruts non consignés", error.message);
}

/**
 * Les `externalId` (nouveau format) des allers-retours que le journal porte
 * déjà sous l'ANCIENNE clé, sans environnement. Lecture par paquets : la liste
 * passe dans l'URL de la requête.
 */
async function legacyJournaled(
  sb: Sb,
  userId: string,
  trips: readonly RoundTrip[],
): Promise<Set<string> | null> {
  const byLegacy = new Map(trips.map((t) => [legacyExternalId("tradovate", t), t.externalId]));
  const found = new Set<string>();
  const ids = [...byLegacy.keys()];
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await sb
      .from("trades")
      .select("external_id")
      .eq("user_id", userId)
      .in("external_id", ids.slice(i, i + 100));
    // Lecture refusée : on ne sait pas, on n'écrit pas (`null`) — le curseur
    // ne passe pas par-dessus et le passage suivant réessaiera.
    if (error) {
      console.error("[broker-sync] legacy lookup failed", error.message);
      return null;
    }
    for (const r of (data ?? []) as { external_id: string }[]) {
      const current = byLegacy.get(r.external_id);
      if (current) found.add(current);
    }
  }
  return found;
}

/**
 * Le curseur d'un compte n'avance que sur une suite CONTINUE d'allers-retours
 * traités, dans l'ordre des sorties : le premier non traité l'arrête, pour
 * qu'il soit repris au passage suivant (les suivants, déjà écrits, sont alors
 * ignorés par la clé de déduplication).
 */
export function advanceCursor(
  through: Record<string, string>,
  trips: readonly { accountId: string; exitTime: string; externalId: string }[],
  processed: ReadonlySet<string>,
): Record<string, string> {
  const out = { ...through };
  const blocked = new Set<string>();
  // À sortie égale, le non traité passe d'abord : sinon le curseur avancerait
  // jusqu'à son heure et le filtre `exitTime > syncedThrough` l'oublierait.
  const done = (t: { externalId: string }) => (processed.has(t.externalId) ? 1 : 0);
  const ordered = [...trips].sort((a, b) =>
    a.exitTime < b.exitTime ? -1 : a.exitTime > b.exitTime ? 1 : done(a) - done(b),
  );
  for (const trip of ordered) {
    if (blocked.has(trip.accountId)) continue;
    if (!processed.has(trip.externalId)) {
      blocked.add(trip.accountId);
      continue;
    }
    const prev = out[trip.accountId];
    if (!prev || trip.exitTime > prev) out[trip.accountId] = trip.exitTime;
  }
  return out;
}

// ── La synchro ───────────────────────────────────────────────────────────────

export async function syncConnection(sb: Sb, conn: ConnectionRow): Promise<SyncOutcome> {
  const outcome: SyncOutcome = {
    connectionId: conn.id,
    inserted: [],
    unmappedAccounts: 0,
    error: null,
  };
  const startedAt = new Date().toISOString();
  const fail = async (error: SyncErrorCode) => {
    outcome.error = error;
    await sb
      .from("broker_connections")
      .update({
        last_sync_at: startedAt,
        last_error: error,
        // Un jeton expiré ou refusé, ou un login sans permission de lecture,
        // met la connexion en erreur : elle n'est plus tentée en boucle, le
        // trader voit ce qu'il doit faire.
        ...(error === "reauth_required" || error === "permission_denied"
          ? { status: "error" }
          : {}),
      })
      .eq("id", conn.id);
    return outcome;
  };

  const auth = await ensureToken(sb, conn);
  if ("error" in auth) return fail(auth.error);
  const session = auth.session;
  const cursor: SyncCursor = { ...(conn.sync_cursor ?? {}) };
  cursor.contracts = { ...(cursor.contracts ?? {}) };

  try {
    const accounts = await refreshBrokerAccounts(sb, conn, session);
    const target = new Map(
      accounts.filter((a) => a.enabled && a.account_id).map((a) => [a.external_account_id, a]),
    );
    outcome.unmappedAccounts = accounts.filter((a) => a.enabled && !a.account_id).length;

    const [fills, orders, positions] = await Promise.all([
      tvGet<tv.TvFill[]>(session, "/fill/list"),
      tvGet<tv.TvOrder[]>(session, "/order/list"),
      tvGet<{ accountId: number; contractId: number; netPos: number }[]>(session, "/position/list"),
    ]);
    const orderById = new Map(orders.map((o) => [o.id, o]));
    const relevant = fills.filter((f) => {
      const o = orderById.get(f.orderId);
      return o && target.has(String(o.accountId));
    });

    if (relevant.length) {
      const contracts = await resolveContracts(
        session,
        [...new Set(relevant.map((f) => f.contractId))],
        cursor.contracts,
      );
      // Les frais sont un plus, pas un prérequis : une API de frais
      // indisponible ne bloque pas le journal. Ils restent alors INCONNUS
      // (`fees: null`, P&L brut) — jamais 0, qui ferait passer le brut pour
      // un net.
      const feeList = await tvItems<tv.TvFillFee>(
        session,
        "fillFee",
        relevant.map((f) => f.id),
      ).catch(() => [] as tv.TvFillFee[]);
      const fees = new Map(feeList.map((f) => [f.id, f]));
      // BRUT D'ABORD : chaque exécution reçue est consignée telle quelle,
      // avant tout trade (`raw_ingest_events`, insert-only).
      await recordRawFills(sb, conn, relevant, orderById, target, fees);
      const { fills: normalized } = tv.normalizeFills(relevant, orderById, contracts, fees);

      // Position AVANT la fenêtre reçue = position actuelle − somme des
      // exécutions reçues. Non nulle : le trade a commencé hors fenêtre, ses
      // sorties sont absorbées (`openingPositions`) au lieu d'être inventées.
      const net = new Map<string, number>();
      for (const f of normalized) {
        const key = positionKey(f.accountId, f.contractId);
        net.set(key, (net.get(key) ?? 0) + (f.side === "buy" ? f.qty : -f.qty));
      }
      const opening = new Map<string, number>();
      for (const p of positions) {
        const key = positionKey(String(p.accountId), String(p.contractId));
        if (!net.has(key)) continue;
        const before = Number(p.netPos) - (net.get(key) ?? 0);
        if (Math.abs(before) > 1e-9) opening.set(key, before);
      }

      const { trips } = buildRoundTrips("tradovate", normalized, {
        openingPositions: opening,
        environment: conn.environment,
      });
      const through: Record<string, string> = { ...(cursor.syncedThrough ?? {}) };
      const fresh = trips.filter((t) => !through[t.accountId] || t.exitTime > through[t.accountId]);

      if (fresh.length) {
        // Les stops ne sont lus que s'il y a quelque chose à journaliser.
        let stops: BrokerStopOrder[] = [];
        try {
          const versions = await tvGet<tv.TvOrderVersion[]>(session, "/orderVersion/list");
          stops = tv.stopOrders(orders, versions);
        } catch {
          stops = [];
        }
        // Un aller-retour déjà journalisé sous l'ancienne clé (sans
        // environnement) est TRAITÉ, pas réécrit : sinon la nouvelle clé le
        // doublerait au premier passage après la mise à jour.
        const legacy = await legacyJournaled(sb, conn.user_id, fresh);
        const toWrite = legacy ? fresh.filter((t) => !legacy.has(t.externalId)) : [];
        const trades = toWrite.map((trip) => {
          const mapping = target.get(trip.accountId)!;
          return roundTripToTrade(trip, {
            broker: "tradovate",
            id: crypto.randomUUID(),
            accountId: mapping.account_id,
            brokerAccountName: mapping.name,
            timeZone: conn.timezone,
            defaultRisk: conn.default_risk != null ? Number(conn.default_risk) : null,
            stops,
          });
        });
        const { inserted, processed, planLimit, failed } = await insertTrades(
          sb,
          conn.user_id,
          trades,
        );
        for (const id of legacy ?? []) processed.add(id);
        outcome.inserted = inserted.map(rowToBrokerTrade);
        if (planLimit) outcome.error = "plan_limit";
        else if (failed > 0 || !legacy) outcome.error = "insert_failed";
        // Le curseur n'avance que sur ce qui a été réellement traité : si la
        // limite de l'offre ou une écriture refusée a coupé le lot, la suite
        // sera reprise au prochain passage.
        cursor.syncedThrough = advanceCursor(through, fresh, processed);
      }
    }
  } catch (e) {
    const code = errorFromTradovate(e);
    console.error("[broker-sync] tradovate", code, safeError(e));
    return fail(code);
  }

  await sb
    .from("broker_connections")
    .update({
      last_sync_at: startedAt,
      last_success_at: startedAt,
      last_error: outcome.error,
      status: "active",
      sync_cursor: cursor,
      // Une redirection a révélé l'hôte dédié du compte : retenu pour ne plus
      // passer par la redirection.
      ...(session.hostsChanged ? { api_hosts: session.hosts } : {}),
    })
    .eq("id", conn.id);
  return outcome;
}

/** Ligne SQL → `Trade`, pour renvoyer au client ce qui vient d'arriver. */
export function rowToBrokerTrade(r: Record<string, unknown>): Trade {
  const num = (v: unknown) => (v == null ? null : Number(v));
  return {
    id: String(r.id),
    date: String(r.trade_date),
    symbol: String(r.symbol),
    direction: r.direction === "short" ? "short" : r.direction === "be" ? "be" : "long",
    pnl: Number(r.pnl),
    riskAmount: Number(r.risk_amount),
    rMultiple: Number(r.r_multiple),
    strategy: String(r.strategy ?? ""),
    mistakes: (r.mistakes as string[]) ?? [],
    setupQuality: Number(r.setup_quality),
    notes: String(r.notes ?? ""),
    screenshots: (r.screenshots as string[]) ?? [],
    entryTime: String(r.entry_time ?? ""),
    exitTime: String(r.exit_time ?? ""),
    confluences: (r.confluences as string[]) ?? [],
    confidence: Number(r.confidence),
    mae: null,
    mfe: null,
    slippage: null,
    accountId: (r.account_id as string | null) ?? null,
    quantity: num(r.quantity),
    entryPrice: num(r.entry_price),
    exitPrice: num(r.exit_price),
    fees: num(r.fees),
    broker: (r.broker as string | null) ?? null,
    externalId: (r.external_id as string | null) ?? null,
    brokerAccount: (r.broker_account as string | null) ?? null,
    reviewPending: !!r.review_pending,
    ...provenanceFromRow(r),
  };
}

export const CONNECTION_COLUMNS =
  "id, user_id, broker, environment, label, status, token_ciphertext, token_expires_at, refresh_token_ciphertext, api_hosts, default_risk, default_account_id, timezone, last_sync_at, sync_cursor";

/** Les colonnes dont dépend le palier — les mêmes que lit `require-pro.ts`. */
export const ENTITLEMENT_COLUMNS =
  "user_id, plan, status, source, trial_ends_at, current_period_end";

/** Le palier ouvre-t-il la synchro broker ? Pur : partagé par le cron et la
 *  garde des server functions. Aucune ligne d'abonnement = gratuit. */
export function brokerSyncAllowed(row: EntitlementRow | null | undefined): boolean {
  return tierAtLeast(effectiveTier(row ?? null), "pro");
}

// ── Le cron de rattrapage ────────────────────────────────────────────────────

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/**
 * Une fois par jour, en service-role : chaque connexion active d'un abonné
 * Pro qui n'a pas été synchronisée depuis une heure. Le rattrapage des journées sans app
 * ouverte — l'app, elle, synchronise toute seule pendant qu'elle tourne.
 * Budget de temps borné ; ce qui n'est pas traité l'est au passage suivant.
 */
/** New York est-il à l'heure d'été à cet instant ? */
function newYorkOnDst(at: Date): boolean {
  const name = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    timeZoneName: "short",
  })
    .formatToParts(at)
    .find((p) => p.type === "timeZoneName")?.value;
  return name === "EDT";
}

/** Le créneau `edt` ne travaille qu'en heure d'été, `est` qu'en heure
 *  d'hiver ; un appel sans créneau (manuel) travaille toujours. */
export function cronSlotActive(slot: string | null, at: Date): boolean {
  if (slot === "edt") return newYorkOnDst(at);
  if (slot === "est") return !newYorkOnDst(at);
  return true;
}

export async function handleBrokerSyncCron(request: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET;
  const auth = request.headers.get("authorization");
  if (!secret || auth !== `Bearer ${secret}`) return json({ error: "unauthorized" }, 401);

  const slot = new URL(request.url).searchParams.get("slot");
  return runCronTask("broker-sync", ({ dry }) => brokerPass(slot, dry));
}

async function brokerPass(slot: string | null, dry: boolean): Promise<CronResult> {
  // Deux créneaux (heure d'été / d'hiver de New York) pour passer chaque
  // jour juste AVANT la clôture CME de 17:00 ET, que Vercel ne sait pas
  // exprimer en heure locale. Seul le créneau de la saison en cours travaille :
  // l'autre tomberait après la clôture, ou rendrait le premier inutile.
  if (!cronSlotActive(slot, new Date())) return { skipped: "slot" };
  const { serviceClient } = await import("./billing.server");
  const sb = serviceClient();
  if (!sb) return { error: "supabase service credentials missing" };

  const budgetMs = Number(process.env.CRON_TIME_BUDGET_MS ?? "240000");
  const started = Date.now();
  const staleBefore = new Date(Date.now() - 60 * 60_000).toISOString();
  const { data, error } = await sb
    .from("broker_connections")
    .select(CONNECTION_COLUMNS)
    .eq("status", "active")
    .or(`last_sync_at.is.null,last_sync_at.lt.${staleBefore}`)
    .order("last_sync_at", { ascending: true, nullsFirst: true })
    .limit(200);
  if (error) return { error: error.message };

  // Le palier Pro, vérifié pour TOUS les propriétaires en une requête (pas
  // une par connexion). Un abonnement échu n'est plus synchronisé ; ses
  // connexions restent, et reprennent dès que l'abonnement revient.
  const conns = (data ?? []) as ConnectionRow[];
  const owners = [...new Set(conns.map((c) => c.user_id))];
  const allowed = new Set<string>();
  if (owners.length) {
    const { data: subs, error: subError } = await sb
      .from("subscriptions")
      .select(ENTITLEMENT_COLUMNS)
      .in("user_id", owners);
    // Échoue FERMÉ : sans savoir qui paie, on ne synchronise personne.
    if (subError) return { error: subError.message };
    for (const row of (subs ?? []) as (EntitlementRow & { user_id: string })[]) {
      if (brokerSyncAllowed(row)) allowed.add(row.user_id);
    }
  }

  let synced = 0;
  let inserted = 0;
  let failed = 0;
  let skipped = 0;
  let waiting = 0;
  for (const conn of conns) {
    if (Date.now() - started > budgetMs) break;
    if (!allowed.has(conn.user_id)) {
      skipped++;
      continue;
    }
    if (dry) {
      waiting++;
      continue;
    }
    const res = await syncConnection(sb, conn).catch(() => null);
    if (!res || res.error) failed++;
    else synced++;
    inserted += res?.inserted.length ?? 0;
  }
  return { synced, inserted, failed, notAllowed: skipped, waiting };
}
