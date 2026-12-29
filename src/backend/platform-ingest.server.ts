/**
 * INGESTION DES PLATEFORMES DE BACKTEST — endpoints HTTP appelés par
 * l'extension Chrome (`extension/`), jamais par l'interface.
 *
 * Pourquoi le rôle de service ici, alors qu'il est réservé aux crons et aux
 * webhooks : l'appelant est une machine qui ne porte pas de session Supabase,
 * exactement comme un webhook. Il présente un JETON D'EXTENSION (`tvx_…`)
 * dont seule l'empreinte SHA-256 est en base ; le jeton désigne UN utilisateur,
 * UN compte et UNE plateforme, et chaque écriture est bornée par eux dans les
 * fonctions SQL `platform_ingest_position` / `platform_attach_screenshot`
 * (qui revérifient la propriété du compte et du dossier). Le client ne choisit
 * jamais l'utilisateur.
 *
 *   POST /api/platforms/pair        code d'appairage (10 min, usage unique) → jeton
 *   POST /api/platforms/events      lot de relevés de position → résultat par position
 *   POST /api/platforms/screenshot  JPEG brut d'une capture d'entrée ou de sortie
 *   GET  /api/platforms/status      l'état de l'appairage, pour la fenêtre de l'extension
 *   POST /api/platforms/disconnect  l'extension révoque son propre jeton
 *
 * Les erreurs sont des codes stables ; aucun jeton, aucune charge utile n'est
 * journalisé.
 */

import { sha256Hex } from "@/domain/importKey";
import {
  isPlatformId,
  LIMITS,
  PLAN_REASONS,
  PLAN_RESPECTED,
  positionColumns,
  positionToTradeRows,
  validateSnapshot,
  type IngestResult,
  type IngestStatus,
  type PlatformId,
  type PositionSnapshot,
} from "@/modules/platforms";
import { logger } from "@/shared/logger";
import { serviceClient } from "./billing.server";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyClient = any;

/** Durée de vie d'un jeton sans usage ; chaque synchro la prolonge. */
export const TOKEN_TTL_MS = 30 * 24 * 3600_000;
/** Prolonger au plus une fois par jour : une écriture de moins par lot. */
const TOKEN_RENEW_AFTER_MS = 24 * 3600_000;
export const PAIRING_TTL_MS = 10 * 60_000;
const MAX_JSON_BYTES = 256_000;

const TOKEN_RE = /^tvx_[A-Za-z0-9_-]{43}$/;
const CODE_RE = /^[A-Za-z0-9_-]{43}$/;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

const fail = (error: string, status: number) => json({ error }, status);

/** 32 octets aléatoires en base64url — 43 caractères. */
export function randomSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export interface PlatformCaller {
  connectionId: string;
  userId: string;
  accountId: string;
  platform: PlatformId;
  tokenExpiresAt: string;
}

/**
 * LE GARDE des endpoints de l'extension : `Authorization: Bearer tvx_…`,
 * jeton connu, non expiré. Rend l'appelant, ou une réponse 401 à renvoyer.
 */
export async function platformFromRequest(
  request: Request,
  sb: AnyClient,
  now = Date.now(),
): Promise<PlatformCaller | Response> {
  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!TOKEN_RE.test(token)) return fail("unauthorized", 401);
  const { data, error } = await sb
    .from("platform_connections")
    .select("id, user_id, account_id, platform, token_expires_at, last_seen_at")
    .eq("token_hash", await sha256Hex(token))
    .maybeSingle();
  if (error) {
    logger.error("platforms.auth_lookup_failed", { code: error.code });
    return fail("unavailable", 503);
  }
  if (!data) return fail("unauthorized", 401);
  if (!data.token_expires_at || Date.parse(data.token_expires_at) <= now) {
    return fail("token_expired", 401);
  }
  let expiresAt = data.token_expires_at as string;
  const lastSeen = data.last_seen_at ? Date.parse(data.last_seen_at) : 0;
  if (now - lastSeen > TOKEN_RENEW_AFTER_MS) {
    expiresAt = new Date(now + TOKEN_TTL_MS).toISOString();
    await sb
      .from("platform_connections")
      .update({ token_expires_at: expiresAt, last_seen_at: new Date(now).toISOString() })
      .eq("id", data.id);
  }
  return {
    connectionId: data.id,
    userId: data.user_id,
    accountId: data.account_id,
    platform: data.platform,
    tokenExpiresAt: expiresAt,
  };
}

async function readJson(request: Request): Promise<unknown> {
  const length = Number(request.headers.get("content-length") ?? "0");
  if (length > MAX_JSON_BYTES) return undefined;
  const text = await request.text();
  if (text.length > MAX_JSON_BYTES) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function service(): AnyClient | Response {
  return serviceClient() ?? fail("server_misconfigured", 503);
}

// ── Appairage ─────────────────────────────────────────────────────────────

/**
 * Le code d'appairage est le garde : 256 bits aléatoires créés par l'interface
 * connectée (`platform_connections`, insertion par colonnes sous RLS), valables
 * 10 minutes et une seule fois. L'échange est atomique : deux extensions qui
 * présentent le même code ne reçoivent pas deux jetons.
 */
export async function handlePlatformPair(request: Request): Promise<Response> {
  const sb = service();
  if (sb instanceof Response) return sb;
  const body = (await readJson(request)) as Record<string, unknown> | undefined;
  const code = typeof body?.code === "string" ? body.code : "";
  if (!CODE_RE.test(code)) return fail("pairing_invalid", 400);
  const version =
    typeof body?.extensionVersion === "string" ? body.extensionVersion.slice(0, 32) : null;

  const since = new Date(Date.now() - PAIRING_TTL_MS).toISOString();
  const { data: pending, error } = await sb
    .from("platform_connections")
    .select("id, user_id, account_id, platform")
    .eq("pairing_code_hash", await sha256Hex(code))
    .is("token_hash", null)
    .gte("created_at", since)
    .maybeSingle();
  if (error) return fail("unavailable", 503);
  if (!pending) return fail("pairing_invalid", 404);

  const token = `tvx_${randomSecret()}`;
  const now = new Date();
  const { data: paired, error: pairError } = await sb
    .from("platform_connections")
    .update({
      token_hash: await sha256Hex(token),
      token_expires_at: new Date(now.getTime() + TOKEN_TTL_MS).toISOString(),
      paired_at: now.toISOString(),
      last_seen_at: now.toISOString(),
      pairing_code_hash: null,
      extension_version: version,
    })
    .eq("id", pending.id)
    .is("token_hash", null)
    .select("id");
  if (pairError) return fail("unavailable", 503);
  if (!paired || paired.length !== 1) return fail("pairing_invalid", 409);

  // L'ancien jeton de CETTE extension (réappairage) cesse d'exister.
  const previous = typeof body?.previousToken === "string" ? body.previousToken : "";
  if (TOKEN_RE.test(previous)) {
    await sb
      .from("platform_connections")
      .delete()
      .eq("token_hash", await sha256Hex(previous))
      .eq("user_id", pending.user_id)
      .neq("id", pending.id);
  }

  const { data: account } = await sb
    .from("accounts")
    .select("id, name, type")
    .eq("id", pending.account_id)
    .eq("user_id", pending.user_id)
    .maybeSingle();
  return json({
    token,
    tokenExpiresAt: new Date(now.getTime() + TOKEN_TTL_MS).toISOString(),
    platform: pending.platform,
    account: account ? { id: account.id, name: account.name, type: account.type } : null,
  });
}

// ── Relevés ───────────────────────────────────────────────────────────────

/**
 * Une connexion `web` (extension générique) écrit pour le site où le trade a
 * été lu ; une connexion nommée n'écrit que pour SA plateforme. Le compte, lui,
 * reste toujours celui de la connexion.
 */
export function platformAllowed(
  caller: Pick<PlatformCaller, "platform">,
  platform: string,
): boolean {
  return caller.platform === "web" ? isPlatformId(platform) : platform === caller.platform;
}

const KNOWN_STATUSES: IngestStatus[] = ["synced", "stale", "plan_limit", "trade_dismissed"];

/**
 * Le stop et l'objectif INITIAUX déjà connus du serveur l'emportent sur ceux
 * du relevé : une extension rechargée en cours de trade peut ne plus les
 * avoir, et ce sont eux qui mesurent le risque. Une seule lecture par lot.
 */
async function withKnownInitialLevels(
  sb: AnyClient,
  caller: PlatformCaller,
  snapshots: PositionSnapshot[],
): Promise<PositionSnapshot[]> {
  if (snapshots.length === 0) return snapshots;
  const { data } = await sb
    .from("platform_positions")
    .select("platform, session_id, external_id, initial_stop_loss, initial_take_profit")
    .eq("user_id", caller.userId)
    .in(
      "external_id",
      snapshots.map((s) => s.externalId),
    );
  const known = new Map<
    string,
    { initial_stop_loss: number | null; initial_take_profit: number | null }
  >();
  for (const r of (data ?? []) as {
    platform: string;
    session_id: string;
    external_id: string;
    initial_stop_loss: number | null;
    initial_take_profit: number | null;
  }[]) {
    known.set(`${r.platform}\u0000${r.session_id}\u0000${r.external_id}`, r);
  }
  return snapshots.map((s) => {
    const k = known.get(`${s.platform}\u0000${s.sessionId}\u0000${s.externalId}`);
    if (!k) return s;
    return {
      ...s,
      initialStopLoss:
        k.initial_stop_loss != null ? Number(k.initial_stop_loss) : s.initialStopLoss,
      initialTakeProfit:
        k.initial_take_profit != null ? Number(k.initial_take_profit) : s.initialTakeProfit,
    };
  });
}

/** Un relevé validé → une transaction SQL. */
export async function ingestOne(
  sb: AnyClient,
  caller: PlatformCaller,
  s: PositionSnapshot,
): Promise<IngestResult> {
  const base = { externalId: s.externalId, revision: s.revision };
  const position = positionColumns(s);
  let insert: Record<string, unknown> | null = null;
  let update: Record<string, unknown> | null = null;
  let rejection: string | null = null;
  if (s.status === "closed") {
    const rows = positionToTradeRows(s);
    if (rows.ok) {
      insert = rows.insert;
      update = rows.update;
    } else {
      // Le miroir est écrit quand même : la position est connue close, son
      // trade attend un relevé qui dise son P&L.
      rejection = rows.error;
    }
  }
  const { data, error } = await sb.rpc("platform_ingest_position", {
    p_user: caller.userId,
    p_account: caller.accountId,
    p_platform: s.platform,
    p_position: position,
    p_trade_insert: insert,
    p_trade_update: update,
    p_payload_sha256: await sha256Hex(JSON.stringify(position)),
  });
  if (error) {
    logger.error("platforms.ingest_failed", { code: error.code });
    return { ...base, status: "error", error: "write_failed" };
  }
  const status = (data?.status as IngestStatus) ?? "error";
  if (rejection && status === "synced") return { ...base, status: "rejected", error: rejection };
  return {
    ...base,
    status: KNOWN_STATUSES.includes(status) ? status : "error",
    tradeId: (data?.trade_id as string | null) ?? null,
  };
}

export async function handlePlatformEvents(request: Request): Promise<Response> {
  const sb = service();
  if (sb instanceof Response) return sb;
  const caller = await platformFromRequest(request, sb);
  if (caller instanceof Response) return caller;
  const body = (await readJson(request)) as { positions?: unknown } | undefined;
  if (!body || !Array.isArray(body.positions)) return fail("invalid_body", 400);
  if (body.positions.length > LIMITS.maxPositionsPerBatch) return fail("batch_too_large", 413);

  const results: IngestResult[] = [];
  const valid: PositionSnapshot[] = [];
  for (const raw of body.positions) {
    const v = validateSnapshot(raw);
    if (v.ok && platformAllowed(caller, v.value.platform)) {
      valid.push(v.value);
    } else {
      const r = raw as { externalId?: unknown; revision?: unknown } | null;
      results.push({
        externalId: typeof r?.externalId === "string" ? r.externalId.slice(0, 120) : "",
        revision: typeof r?.revision === "number" ? r.revision : -1,
        status: "rejected",
        error: v.ok ? "platform" : v.error,
      });
    }
  }
  for (const s of await withKnownInitialLevels(sb, caller, valid)) {
    results.push(await ingestOne(sb, caller, s));
  }
  await sb
    .from("platform_connections")
    .update({ last_seen_at: new Date().toISOString() })
    .eq("id", caller.connectionId);
  return json({ results, tokenExpiresAt: caller.tokenExpiresAt });
}

// ── Captures ──────────────────────────────────────────────────────────────

/**
 * Le chemin d'une capture : déterministe (un renvoi la remplace), dans UN seul
 * dossier par utilisateur — `list()` n'est pas récursif, et la suppression de
 * compte doit pouvoir le vider sans connaître chaque site.
 */
export async function screenshotPath(
  userId: string,
  platform: PlatformId,
  sessionId: string,
  externalId: string,
  kind: "entry" | "exit",
): Promise<string> {
  const key = (await sha256Hex(`${platform}\u0000${sessionId}\u0000${externalId}`)).slice(0, 32);
  return `${userId}/platforms/${key}-${kind}.jpg`;
}

/**
 * Les captures du dossier du trader, parmi celles d'une ligne de journal. Le
 * rôle de service ne passe pas par la RLS du stockage : tout chemin lu dans
 * `trades.screenshots` passe par ici avant d'être signé ou effacé.
 */
function ownScreenshots(userId: string, paths: string[] | null): string[] {
  return (paths ?? []).filter((p) => p.startsWith(`${userId}/`) && !p.split("/").includes(".."));
}

const isJpeg = (b: Uint8Array) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;

export async function handlePlatformScreenshot(request: Request): Promise<Response> {
  const sb = service();
  if (sb instanceof Response) return sb;
  const caller = await platformFromRequest(request, sb);
  if (caller instanceof Response) return caller;
  const url = new URL(request.url);
  const externalId = url.searchParams.get("externalId") ?? "";
  const sessionId = url.searchParams.get("sessionId") ?? "";
  const kind = url.searchParams.get("kind");
  if (!/^[A-Za-z0-9_.:-]{1,120}$/.test(externalId) || !/^[A-Za-z0-9_.:-]{1,120}$/.test(sessionId)) {
    return fail("invalid_body", 400);
  }
  if (kind !== "entry" && kind !== "exit") return fail("invalid_body", 400);
  const platform = url.searchParams.get("platform") ?? caller.platform;
  if (!isPlatformId(platform) || !platformAllowed(caller, platform)) {
    return fail("invalid_body", 400);
  }
  if ((request.headers.get("content-type") ?? "").split(";")[0].trim() !== "image/jpeg") {
    return fail("unsupported_media", 415);
  }
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > LIMITS.maxScreenshotBytes) return fail("too_large", 413);
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length > LIMITS.maxScreenshotBytes) return fail("too_large", 413);
  if (!isJpeg(bytes)) return fail("unsupported_media", 415);

  const path = await screenshotPath(caller.userId, platform, sessionId, externalId, kind);
  const { error: uploadError } = await sb.storage
    .from("trade-screenshots")
    .upload(path, bytes, { contentType: "image/jpeg", upsert: true, cacheControl: "3600" });
  if (uploadError) {
    logger.error("platforms.screenshot_upload_failed", { message: uploadError.message });
    return fail("upload_failed", 502);
  }
  const { data, error } = await sb.rpc("platform_attach_screenshot", {
    p_user: caller.userId,
    p_platform: platform,
    p_session_id: sessionId,
    p_external_id: externalId,
    p_path: path,
  });
  if (error) return fail("write_failed", 502);
  // Position encore inconnue (relevé pas encore écrit) : l'extension réessaie.
  if (data?.status === "unknown_position") return fail("unknown_position", 409);
  return json({ status: "synced", path, tradeId: data?.trade_id ?? null });
}

// ── État et révocation ────────────────────────────────────────────────────

export async function handlePlatformStatus(request: Request): Promise<Response> {
  const sb = service();
  if (sb instanceof Response) return sb;
  const caller = await platformFromRequest(request, sb);
  if (caller instanceof Response) return caller;
  const { data: account } = await sb
    .from("accounts")
    .select("id, name, type")
    .eq("id", caller.accountId)
    .eq("user_id", caller.userId)
    .maybeSingle();
  return json({
    connected: true,
    platform: caller.platform,
    account: account ? { id: account.id, name: account.name, type: account.type } : null,
    tokenExpiresAt: caller.tokenExpiresAt,
  });
}

// ── Le compte où arrivent les trades : choisi dans l'extension ───────────

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Les comptes du trader, et celui de la connexion. */
export async function handlePlatformAccounts(request: Request): Promise<Response> {
  const sb = service();
  if (sb instanceof Response) return sb;
  const caller = await platformFromRequest(request, sb);
  if (caller instanceof Response) return caller;
  const { data, error } = await sb
    .from("accounts")
    .select("id, name, type")
    .eq("user_id", caller.userId)
    .order("created_at", { ascending: true });
  if (error) return fail("unavailable", 503);
  return json({ accounts: data ?? [], current: caller.accountId });
}

/**
 * Change le compte de la connexion — un des comptes DU TRADER seulement (choix
 * du propriétaire : tous ses comptes, réels compris). Les trades clos ensuite
 * y arrivent ; ceux déjà au journal ne bougent pas.
 */
export async function handlePlatformAccount(request: Request): Promise<Response> {
  const sb = service();
  if (sb instanceof Response) return sb;
  const caller = await platformFromRequest(request, sb);
  if (caller instanceof Response) return caller;
  const body = (await readJson(request)) as { accountId?: unknown } | undefined;
  const id = body?.accountId;
  if (typeof id !== "string" || !UUID_RE.test(id)) return fail("invalid_body", 400);
  const { data: account } = await sb
    .from("accounts")
    .select("id, name, type")
    .eq("id", id)
    .eq("user_id", caller.userId)
    .maybeSingle();
  if (!account) return fail("not_found", 404);
  const { error } = await sb
    .from("platform_connections")
    .update({ account_id: id })
    .eq("id", caller.connectionId)
    .eq("user_id", caller.userId);
  if (error) return fail("write_failed", 502);
  return json({ account });
}

export async function handlePlatformDisconnect(request: Request): Promise<Response> {
  const sb = service();
  if (sb instanceof Response) return sb;
  const caller = await platformFromRequest(request, sb);
  if (caller instanceof Response) return caller;
  await sb.from("platform_connections").delete().eq("id", caller.connectionId);
  return json({ ok: true });
}

// ── Journal et relecture depuis l'extension ──────────────────────────────

const JOURNAL_COLS =
  "id, trade_date, symbol, direction, pnl, risk_amount, r_multiple, risk_source, review_pending, strategy, mistakes, setup_quality, confidence, notes, entry_time, exit_time, screenshots, platform, quantity, entry_price, exit_price, source, broker, external_id";

/** `YYYY-MM` → premier et dernier jour du mois ; `null` si mal formé. */
export function monthRange(month: string): { from: string; to: string } | null {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month);
  if (!m) return null;
  const last = new Date(Date.UTC(Number(m[1]), Number(m[2]), 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, "0")}` };
}

/**
 * Le journal du compte CHOISI dans l'extension (n'importe lequel des comptes du
 * trader, choix du propriétaire) : les 50 derniers trades ENREGISTRÉS, un seul
 * (`?id=`) ou tout un mois (`?month=YYYY-MM`, pour le calendrier). Liens signés
 * (1 h) vers les captures, en UNE requête de signature. Ordre d'enregistrement :
 * un rejeu de 2023 enregistré aujourd'hui est en tête.
 */
export async function handlePlatformTrades(request: Request): Promise<Response> {
  const sb = service();
  if (sb instanceof Response) return sb;
  const caller = await platformFromRequest(request, sb);
  if (caller instanceof Response) return caller;
  const params = new URL(request.url).searchParams;
  const one = params.get("id");
  const month = params.get("month");
  const range = month === null ? null : monthRange(month);
  if (one !== null && (one.length === 0 || one.length > 64)) return fail("invalid_body", 400);
  if (month !== null && !range) return fail("invalid_body", 400);
  let query = sb
    .from("trades")
    .select(JOURNAL_COLS)
    .eq("user_id", caller.userId)
    .eq("account_id", caller.accountId);
  if (one) query = query.eq("id", one);
  if (range) query = query.gte("trade_date", range.from).lte("trade_date", range.to);
  // shortcut: 1 000 trades par mois au plus — paginer si un compte y arrive.
  const { data, error } = await query
    .order("created_at", { ascending: false })
    .limit(range ? 1000 : 50);
  if (error) return fail("unavailable", 503);
  const rows = (data ?? []) as { screenshots: string[] | null }[];
  // Le calendrier n'affiche pas d'images : rien à signer pour un mois entier.
  const paths = range ? [] : rows.flatMap((r) => ownScreenshots(caller.userId, r.screenshots));
  const urls: Record<string, string> = {};
  if (paths.length > 0) {
    const { data: signed } = await sb.storage
      .from("trade-screenshots")
      .createSignedUrls(paths, 3600);
    for (const s of (signed ?? []) as { path: string | null; signedUrl: string | null }[]) {
      if (s.path && s.signedUrl) urls[s.path] = s.signedUrl;
    }
  }
  // Le contrôle du plan (`trade_reflection`) en une lecture pour tout le lot.
  const ids = (rows as unknown as { id: string }[]).map((r) => r.id);
  const plans: Record<string, { plan_respected: string | null; reason: string | null }> = {};
  if (ids.length > 0) {
    const { data: refl } = await sb
      .from("trade_reflection")
      .select("trade_id, plan_respected, reason")
      .eq("user_id", caller.userId)
      .in("trade_id", ids);
    for (const r of (refl ?? []) as {
      trade_id: string;
      plan_respected: string | null;
      reason: string | null;
    }[]) {
      plans[r.trade_id] = r;
    }
  }
  return json({
    trades: (rows as unknown as Record<string, unknown>[]).map((r) => ({
      ...r,
      screenshots: ((r.screenshots as string[] | null) ?? []).map((p) => urls[p]).filter(Boolean),
      plan_respected: plans[r.id as string]?.plan_respected ?? null,
      reason: plans[r.id as string]?.reason ?? null,
    })),
  });
}

const PLAN_VALUES: readonly string[] = PLAN_RESPECTED;
const REASONS: readonly string[] = PLAN_REASONS;

const text = (v: unknown, max: number) =>
  typeof v === "string" && v.length <= max ? v.trim() : null;

/** Plafond d'un risque saisi à la relecture ($) — au-delà, une faute de frappe. */
export const MAX_REVIEW_RISK = 10_000_000;

/**
 * Le risque saisi par le trader quand le stop n'a pas été lu sur la page :
 * il devient la mesure du trade (`risk_source = user`) et fixe son R.
 * `null` : montant refusé (absent, nul, négatif, démesuré).
 */
export function reviewRiskColumns(risk: unknown, pnl: number) {
  if (typeof risk !== "number" || !Number.isFinite(risk) || !Number.isFinite(pnl)) return null;
  const amount = Math.round(risk * 100) / 100;
  if (amount < 0.01 || amount > MAX_REVIEW_RISK) return null;
  return {
    risk_amount: amount,
    r_multiple: Math.round((pnl / amount) * 10000) / 10000,
    risk_source: "user",
  };
}

export interface ReviewInput {
  /** Trade de TradeVault (panneau)… */
  id: string | null;
  /** …ou position de l'extension : sa revue peut précéder l'écriture du trade. */
  position: { platform: string; sessionId: string; externalId: string } | null;
  setupQuality: number;
  planRespected: string | null;
  reason: string | null;
  notes: string | null;
  strategy: string | null;
  mistakes: string[] | null;
  confidence: number | null;
  risk: number | null;
  /** Le trade était « à relire » quand le trader a commencé : sinon, conflit possible. */
  expectPending: boolean;
}

const ID_RE = /^[A-Za-z0-9_.:-]{1,120}$/;

/**
 * VALIDE une revue reçue de l'extension — frontière de confiance. Seuls les
 * champs FOURNIS seront écrits : la fenêtre de revue n'envoie que qualité,
 * plan et notes, et ne doit jamais effacer le setup ou les erreurs saisis
 * dans l'app.
 */
export function parseReview(body: Record<string, unknown> | undefined): ReviewInput | null {
  if (!body) return null;
  const id = body.id === undefined ? null : text(body.id, 64);
  const pos = body.position as Record<string, unknown> | undefined;
  const position =
    pos && typeof pos === "object"
      ? {
          platform: String(pos.platform ?? ""),
          sessionId: String(pos.sessionId ?? ""),
          externalId: String(pos.externalId ?? ""),
        }
      : null;
  if (
    position &&
    (!isPlatformId(position.platform) ||
      !ID_RE.test(position.sessionId) ||
      !ID_RE.test(position.externalId))
  ) {
    return null;
  }
  if ((!id && !position) || (id && position)) return null;
  const quality = body.setupQuality;
  if (!Number.isInteger(quality) || (quality as number) < 1 || (quality as number) > 5) return null;
  const plan = (body.planRespected ?? null) as string | null;
  const reason = (body.reason ?? null) as string | null;
  if (plan !== null && !PLAN_VALUES.includes(plan)) return null;
  if (reason !== null && !REASONS.includes(reason)) return null;
  const notes = body.notes === undefined ? null : text(body.notes, 5000);
  if (body.notes !== undefined && notes === null) return null;
  const strategy = body.strategy === undefined ? null : text(body.strategy, 50); // `trades_strategy_len`
  if (body.strategy !== undefined && strategy === null) return null;
  let mistakes: string[] | null = null;
  if (body.mistakes !== undefined) {
    if (!Array.isArray(body.mistakes) || body.mistakes.length > 12) return null;
    mistakes = body.mistakes.map((m) => text(m, 60)).filter((m): m is string => Boolean(m));
  }
  const confidence = body.confidence === undefined ? null : body.confidence;
  if (
    confidence !== null &&
    (!Number.isInteger(confidence) || (confidence as number) < 0 || (confidence as number) > 100)
  ) {
    return null;
  }
  const risk = (body.risk ?? null) as number | null;
  if (risk !== null && reviewRiskColumns(risk, 0) === null) return null;
  return {
    id,
    position,
    setupQuality: quality as number,
    planRespected: plan,
    reason: plan && plan !== "yes" ? reason : null,
    notes,
    strategy,
    mistakes,
    confidence: confidence as number | null,
    risk,
    expectPending: body.expectPending === true,
  };
}

/**
 * La revue d'un backtest : le JUGEMENT du trader (qualité, plan, notes — et,
 * depuis le panneau, setup, erreurs, confiance), jamais l'exécution. Le trade
 * doit être un backtest DU trader. Revue commencée sur un trade « à relire »
 * mais relu entre-temps ailleurs : 409 `conflict`, la version de TradeVault
 * fait foi. Position pas encore devenue trade : 409 `trade_not_ready`.
 */
export async function handlePlatformReview(request: Request): Promise<Response> {
  const sb = service();
  if (sb instanceof Response) return sb;
  const caller = await platformFromRequest(request, sb);
  if (caller instanceof Response) return caller;
  const input = parseReview((await readJson(request)) as Record<string, unknown> | undefined);
  if (!input) return fail("invalid_body", 400);
  let id = input.id;
  if (input.position) {
    const { data: pos } = await sb
      .from("platform_positions")
      .select("trade_id")
      .eq("user_id", caller.userId)
      .eq("platform", input.position.platform)
      .eq("session_id", input.position.sessionId)
      .eq("external_id", input.position.externalId)
      .maybeSingle();
    if (!pos) return fail("not_found", 404);
    id = (pos as { trade_id: string | null }).trade_id;
    if (!id) return fail("trade_not_ready", 409);
  }
  const { data: row } = await sb
    .from("trades")
    .select("id, pnl, review_pending")
    .eq("id", id as string)
    .eq("user_id", caller.userId)
    .eq("source", "backtest")
    .maybeSingle();
  if (!row) return fail("not_found", 404);
  const trade = row as { id: string; pnl: number; review_pending: boolean };
  if (input.expectPending && !trade.review_pending) return fail("conflict", 409);
  const patch: Record<string, unknown> = {
    setup_quality: input.setupQuality,
    review_pending: false,
  };
  if (input.notes !== null) patch.notes = input.notes;
  if (input.strategy !== null) patch.strategy = input.strategy || "Other";
  if (input.mistakes !== null) patch.mistakes = input.mistakes;
  if (input.confidence !== null) patch.confidence = input.confidence;
  // Le R se calcule sur le P&L ENREGISTRÉ, jamais sur un chiffre du client.
  if (input.risk !== null) Object.assign(patch, reviewRiskColumns(input.risk, Number(trade.pnl)));
  const { error } = await sb
    .from("trades")
    .update(patch)
    .eq("id", trade.id)
    .eq("user_id", caller.userId)
    .eq("source", "backtest");
  if (error) return fail("write_failed", 502);
  // Le contrôle du plan : la MÊME table que le formulaire de l'app
  // (`trade_reflection`), lue par Jarvis et le coaching d'après-trade.
  if (input.planRespected !== null) {
    const { error: reflError } = await sb.from("trade_reflection").upsert(
      {
        user_id: caller.userId,
        trade_id: trade.id,
        plan_respected: input.planRespected,
        reason: input.reason,
      },
      { onConflict: "trade_id" },
    );
    if (reflError) return fail("write_failed", 502);
  }
  return json({ ok: true, id: trade.id });
}

/**
 * Supprimer un backtest depuis l'extension : la ligne de journal et ses
 * captures. La position reste close au miroir (`finalized_at`) : la
 * synchro ne fera jamais revivre ce trade.
 */
export async function handlePlatformDelete(request: Request): Promise<Response> {
  const sb = service();
  if (sb instanceof Response) return sb;
  const caller = await platformFromRequest(request, sb);
  if (caller instanceof Response) return caller;
  const body = (await readJson(request)) as { id?: unknown } | undefined;
  const id = text(body?.id, 64);
  if (!id) return fail("invalid_body", 400);
  const { data: row } = await sb
    .from("trades")
    .select("id, screenshots")
    .eq("id", id)
    .eq("user_id", caller.userId)
    .eq("source", "backtest")
    .maybeSingle();
  if (!row) return fail("not_found", 404);
  const own = ownScreenshots(caller.userId, (row as { screenshots: string[] | null }).screenshots);
  const { error } = await sb.from("trades").delete().eq("id", id).eq("user_id", caller.userId);
  if (error) return fail("write_failed", 502);
  if (own.length > 0) await sb.storage.from("trade-screenshots").remove(own);
  return json({ ok: true });
}
