import { supabase } from "@/integrations/supabase/client";
import {
  isMissingProvenanceColumn,
  provenanceColumns,
  provenanceFromRow,
} from "@/domain/tradeProvenance";
import { Trade } from "../types";
import { normalizeAttachments } from "@/domain/trade";
import { getActiveAccountId } from "./accounts";
import { storagePathsOf, removeScreenshotFiles, uploadScreenshot } from "./storage";
import { planLimitFromDbError } from "../utils/planLimits";

interface TradeRow {
  id: string;
  user_id?: string;
  account_id?: string | null;
  trade_date: string;
  symbol: string;
  direction: string;
  pnl: number;
  risk_amount: number;
  r_multiple: number;
  strategy: string;
  mistakes: string[];
  setup_quality: number;
  notes: string;
  screenshots: string[];
  attachments?: unknown;
  entry_time: string;
  exit_time: string;
  confluences: string[];
  confidence: number;
  mae?: number | null;
  mfe?: number | null;
  slippage?: number | null;
  is_example?: boolean;
  // Colonnes de la migration `broker_sync` : absentes tant qu'elle n'a pas
  // tourné, d'où le `?` et les replis neutres de `rowToTrade`.
  quantity?: number | null;
  entry_price?: number | null;
  exit_price?: number | null;
  fees?: number | null;
  broker?: string | null;
  external_id?: string | null;
  broker_account?: string | null;
  // Colonnes de la migration `data_integrity_provenance` (lot 1) : absentes
  // tant qu'elle n'a pas tourné — `rowToTrade` les lit alors comme inconnues.
  source?: string | null;
  risk_source?: string | null;
  source_timezone?: string | null;
  entry_at?: string | null;
  exit_at?: string | null;
  import_key?: string | null;
  review_pending?: boolean | null;
  copied_from?: string | null;
  // Colonnes de la migration `backtest_platforms` : absentes avant elle.
  platform?: string | null;
  initial_stop_loss?: number | null;
  current_stop_loss?: number | null;
  initial_take_profit?: number | null;
  current_take_profit?: number | null;
}

const numOrNull = (v: unknown): number | null =>
  v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v);

/** Ligne SQL → `Trade`. Exporté pour le temps réel : un événement Supabase
 *  livre exactement cette forme de ligne. */
export function rowToTrade(r: TradeRow): Trade {
  const dir = r.direction === "short" ? "short" : r.direction === "be" ? "be" : "long";
  return {
    id: r.id,
    date: r.trade_date,
    symbol: r.symbol,
    direction: dir,
    pnl: Number(r.pnl),
    riskAmount: Number(r.risk_amount),
    rMultiple: Number(r.r_multiple),
    strategy: r.strategy,
    mistakes: r.mistakes ?? [],
    setupQuality: r.setup_quality,
    notes: r.notes ?? "",
    screenshots: r.screenshots ?? [],
    attachments: normalizeAttachments(r.attachments),
    entryTime: r.entry_time ?? "",
    exitTime: r.exit_time ?? "",
    confluences: r.confluences ?? [],
    confidence: r.confidence,
    mae: r.mae ?? null,
    mfe: r.mfe ?? null,
    slippage: r.slippage ?? null,
    isExample: !!r.is_example,
    // Le compte d'origine voyage AVEC le trade : c'est ce qui permet à une
    // modification de ne pas le déplacer vers le compte actif du moment.
    accountId: r.account_id ?? null,
    quantity: numOrNull(r.quantity),
    entryPrice: numOrNull(r.entry_price),
    exitPrice: numOrNull(r.exit_price),
    fees: numOrNull(r.fees),
    broker: r.broker ?? null,
    externalId: r.external_id ?? null,
    brokerAccount: r.broker_account ?? null,
    reviewPending: !!r.review_pending,
    copiedFrom: r.copied_from ?? null,
    platform: r.platform ?? null,
    initialStopLoss: numOrNull(r.initial_stop_loss),
    currentStopLoss: numOrNull(r.current_stop_loss),
    initialTakeProfit: numOrNull(r.initial_take_profit),
    currentTakeProfit: numOrNull(r.current_take_profit),
    ...provenanceFromRow(r),
  };
}

// Money values are rounded to cents at the storage boundary so float noise
// from client-side math (risk * R) never lands in the DB numeric columns.
const toCents = (n: number) => Math.round(n * 100) / 100;

function tradeToRow(t: Trade, userId: string): TradeRow {
  return {
    ...baseRow(t, userId),
    ...executionColumns(t),
    ...(provenanceSupported ? provenanceColumns(t) : {}),
  };
}

/**
 * Faux dès qu'une écriture a prouvé que la base n'a pas encore les colonnes de
 * provenance (lot 1). Même prudence que les colonnes d'exécution : une
 * écriture qui nomme une colonne inexistante est refusée en entier ;
 * `writeTradeRows` retire alors ces colonnes et réessaie — le trade est
 * enregistré, sa provenance simplement non persistée, jamais inventée plus
 * tard (`domain/tradeProvenance`).
 */
let provenanceSupported = true;

/** Faux dès qu'une écriture a prouvé que `trades.attachments` n'existe pas encore. */
let attachmentsSupported = true;

function isMissingAttachmentsColumn(error: unknown): boolean {
  const text = JSON.stringify(error ?? "");
  return /attachments/i.test(text) && /column|schema|does not exist|PGRST204/i.test(text);
}

/**
 * Écrit des lignes de trades ; en cas de colonne de provenance inconnue,
 * bascule sans elles et réessaie une fois.
 */
async function writeTradeRows(
  trades: readonly Trade[],
  userId: string,
  opts: { ignoreDuplicateImportKeys?: boolean } = {},
) {
  const attempt = () => {
    const rows = trades.map((t) => {
      const row = tradeToRow(t, userId) as unknown as Record<string, unknown>;
      if (!attachmentsSupported || !normalizeAttachments(t.attachments).length)
        delete row.attachments;
      return row as never;
    });
    // La clé d'import est l'idempotence d'un import : deux onglets qui
    // importent le même fichier ne créent pas deux fois le même trade.
    return opts.ignoreDuplicateImportKeys && provenanceSupported
      ? supabase
          .from("trades")
          .upsert(rows, { onConflict: "user_id,account_id,import_key", ignoreDuplicates: true })
          .select("id")
      : supabase.from("trades").upsert(rows);
  };
  let res: { data?: unknown; error: unknown } = await attempt();
  if (res.error && provenanceSupported && isMissingProvenanceColumn(res.error)) {
    console.warn("[trades] colonnes de provenance absentes : écriture sans elles", res.error);
    provenanceSupported = false;
    res = await attempt();
  }
  // La colonne `attachments` (D-051) peut manquer avant sa migration : on
  // réessaie sans elle plutôt que de refuser tout le trade.
  if (res.error && attachmentsSupported && isMissingAttachmentsColumn(res.error)) {
    console.warn("[trades] colonne attachments absente : écriture sans elle", res.error);
    attachmentsSupported = false;
    res = await attempt();
  }
  return res;
}

/**
 * Les colonnes d'exécution ne partent QUE si le trade en porte.
 *
 * Une saisie manuelle n'en a aucune : ne pas les nommer du tout garde
 * l'écriture valable sur une base où la migration `broker_sync` n'a pas
 * encore tourné (PostgREST refuse une colonne inconnue — et l'application est
 * déployée AVANT ses migrations). Exception : `review_pending`, nommée dès que
 * l'état de relecture est connu (import broker ou CSV, enregistrement depuis
 * le formulaire) — la migration `broker_sync` est appliquée en production
 * (colonnes relevées en lecture seule le 28/10/2026), et l'omettre faisait
 * perdre l'état « à relire » des imports CSV.
 */
function executionColumns(t: Trade): Partial<TradeRow> {
  const row: Partial<TradeRow> = {};
  if (t.broker) {
    // Trade importé : son exécution est éditable dans le formulaire, et un
    // champ VIDÉ doit s'écrire vide — omettre la colonne laissait l'upsert
    // conserver l'ancienne valeur du broker.
    row.quantity = t.quantity ?? null;
    row.entry_price = t.entryPrice ?? null;
    row.exit_price = t.exitPrice ?? null;
    row.fees = t.fees != null ? toCents(t.fees) : null;
  } else {
    if (t.quantity != null) row.quantity = t.quantity;
    if (t.entryPrice != null) row.entry_price = t.entryPrice;
    if (t.exitPrice != null) row.exit_price = t.exitPrice;
    if (t.fees != null) row.fees = toCents(t.fees);
  }
  if (t.broker) {
    row.broker = t.broker;
    row.external_id = t.externalId ?? null;
    row.broker_account = t.brokerAccount ?? null;
  }
  // L'état « à relire » s'écrit pour TOUT import, pas seulement broker : un CSV
  // importé (`reviewPending: true`) repartait sans la colonne, donc relu à la
  // relecture suivante de la base — sa qualité et sa confiance par défaut, son
  // risque et ses heures non vérifiés redevenaient des observations. Un trade
  // enregistré depuis le formulaire porte `false` explicite : c'est l'avoir relu.
  if (t.broker || t.reviewPending !== undefined) row.review_pending = !!t.reviewPending;
  if (t.copiedFrom) row.copied_from = t.copiedFrom;
  // Backtest : nommées seulement quand le trade en porte, pour rester
  // valable sur une base où `backtest_platforms` n'a pas encore tourné.
  if (t.platform) row.platform = t.platform;
  if (t.initialStopLoss != null) row.initial_stop_loss = t.initialStopLoss;
  if (t.currentStopLoss != null) row.current_stop_loss = t.currentStopLoss;
  if (t.initialTakeProfit != null) row.initial_take_profit = t.initialTakeProfit;
  if (t.currentTakeProfit != null) row.current_take_profit = t.currentTakeProfit;
  return row;
}

function baseRow(t: Trade, userId: string): TradeRow {
  return {
    id: t.id,
    user_id: userId,
    // Le compte du TRADE d'abord, le compte actif seulement à défaut.
    //
    // Écrire `getActiveAccountId()` sans condition était un bug de données :
    // à chaque MODIFICATION, le trade était réaffecté au compte sélectionné à
    // cet instant. Modifier une note sur un trade du compte « Prop » depuis le
    // compte « Perso » le faisait disparaître du premier — et la migration des
    // captures d'écran, qui réécrit chaque trade concerné, pouvait déplacer un
    // lot entier d'un coup.
    account_id: t.accountId ?? getActiveAccountId() ?? null,
    trade_date: t.date,
    symbol: t.symbol,
    direction: t.direction,
    pnl: toCents(t.pnl),
    risk_amount: toCents(t.riskAmount),
    r_multiple: t.rMultiple,
    strategy: t.strategy,
    mistakes: t.mistakes,
    setup_quality: t.setupQuality,
    notes: t.notes,
    screenshots: t.screenshots,
    attachments: normalizeAttachments(t.attachments),
    entry_time: t.entryTime,
    exit_time: t.exitTime,
    confluences: t.confluences,
    confidence: t.confidence,
    mae: t.mae != null ? toCents(t.mae) : null,
    mfe: t.mfe != null ? toCents(t.mfe) : null,
    slippage: t.slippage != null ? toCents(t.slippage) : null,
    is_example: !!t.isExample,
  };
}

// ── Trades ──

/**
 * `*` et NON une liste de colonnes — la leçon déjà apprise sur `accounts`
 * (voir `loadAccounts`) : nommer une colonne qui n'existe pas encore fait
 * échouer la requête ENTIÈRE, et le journal se vide. Les colonnes d'exécution
 * (`quantity`, `broker`…) arrivent par une migration qui tourne APRÈS le
 * déploiement du code ; `*` rend ce qui existe et `rowToTrade` retombe sur
 * des valeurs neutres pour le reste.
 */
const TRADE_COLS = "*";

/**
 * Taille d'une page de lecture.
 *
 * PostgREST plafonne toute réponse à `db.max_rows` — 1 000 chez Supabase. On
 * demande donc explicitement des pages de 1 000 et on les enchaîne, au lieu de
 * demander « tout » et de recevoir silencieusement les mille premiers.
 */
const READ_PAGE_SIZE = 1000;

/**
 * Garde-fou d'un historique anormalement grand.
 *
 * Cinquante mille trades, c'est déjà bien au-delà de ce qu'un particulier
 * accumule ; au-delà, on s'arrête et on le DIT dans la console plutôt que de
 * faire fondre l'onglet en silence.
 */
const READ_HARD_CAP = 50_000;

/**
 * L'historique du compte, EN ENTIER.
 *
 * ── LE BUG QUE CETTE PAGINATION CORRIGE ─────────────────────────────────────
 * La requête n'avait aucune borne, et `limit`/`offset` n'étaient passés par
 * aucun appelant. Or une requête PostgREST sans borne n'est pas « sans
 * limite » : elle est tronquée à `db.max_rows` (1 000). Un trader avec plus de
 * mille trades voyait donc, SANS AUCUN SIGNAL, un historique amputé — et tout
 * ce que le produit calcule dessus (win rate, expectancy, drawdown, edge par
 * session, Monte-Carlo) était faux, silencieusement, pour ses meilleurs
 * clients. Les pages s'enchaînent maintenant jusqu'à épuisement.
 *
 * Le produit a BESOIN de l'historique complet : chaque moteur statistique
 * raisonne sur l'ensemble. Paginer vers l'interface changerait les chiffres,
 * ce n'est donc pas ce qui est fait ici — on garantit seulement que « tout »
 * veut bien dire tout.
 *
 * `accountId` est passé EXPLICITEMENT et non lu depuis l'état de module : voir
 * `useTrades`, où la clé de cache et la requête doivent désigner le même compte.
 */
export async function loadUserTrades(
  userId: string,
  opts?: { accountId?: string | null },
): Promise<Trade[]> {
  const activeId = opts?.accountId !== undefined ? opts.accountId : getActiveAccountId();
  const out: Trade[] = [];

  for (let from = 0; from < READ_HARD_CAP; from += READ_PAGE_SIZE) {
    let q = supabase.from("trades").select(TRADE_COLS).eq("user_id", userId);
    if (activeId) q = q.eq("account_id", activeId);
    const { data, error } = await q
      // Tri STABLE : `trade_date` seul laisse l'ordre des trades du même jour à
      // la discrétion de Postgres, ce qui ferait qu'une page peut renvoyer deux
      // fois la même ligne et jamais une autre. `id` départage.
      .order("trade_date", { ascending: false })
      .order("id", { ascending: false })
      .range(from, from + READ_PAGE_SIZE - 1);
    if (error) throw error;

    const rows = (data ?? []) as TradeRow[];
    for (const row of rows) out.push(rowToTrade(row));
    if (rows.length < READ_PAGE_SIZE) return out;
  }

  console.warn(`[trades] historique tronqué à ${READ_HARD_CAP} lignes pour ${userId}`);
  return out;
}

export async function upsertTrade(userId: string, trade: Trade): Promise<void> {
  // RLS ensures auth.uid() = user_id on both INSERT and UPDATE.
  // The row's user_id is always set from the authenticated userId param.
  const { error } = await writeTradeRows([trade], userId);
  if (error) {
    // La limite mensuelle est aussi appliquée par un déclencheur Postgres : son
    // refus doit arriver à l'interface comme un moment de vente, pas comme une
    // erreur de contrainte SQL.
    const limit = planLimitFromDbError(error);
    if (limit) throw limit;
    throw error;
  }
}

/** Taille d'un lot d'import. Assez gros pour être rapide, assez petit pour
 *  qu'un échec réseau ne fasse pas perdre tout le fichier. */
export const IMPORT_BATCH_SIZE = 100;

/**
 * Écrit un import en LOTS SÉQUENTIELS.
 *
 * POURQUOI. L'import lançait auparavant une requête par trade, toutes en
 * parallèle : un fichier de 2 000 trades ouvrait 2 000 requêtes simultanées,
 * que le navigateur et Supabase finissaient par refuser. L'utilisateur voyait
 * « import réussi » avec la moitié de son historique manquante.
 *
 * Les lots avancent l'un après l'autre et rapportent leur progression, ce qui
 * donne enfin une barre de progression honnête. Un lot qui échoue est
 * retenté trade par trade : une seule ligne fautive ne doit pas emporter
 * les 99 autres.
 */
export async function importTrades(
  userId: string,
  trades: readonly Trade[],
  onProgress?: (done: number, total: number) => void,
): Promise<{ saved: Trade[]; failed: number; planLimitReached: boolean }> {
  const saved: Trade[] = [];
  let failed = 0;
  // Vrai dès qu'une ligne a été refusée par la limite mensuelle de l'offre.
  // À distinguer d'un échec technique : ce n'est pas une panne, c'est le
  // produit qui dit non — et l'interface doit proposer l'offre supérieure au
  // lieu d'afficher « 490 trades ont échoué ».
  let planLimitReached = false;
  // La limite gratuite se compte PAR MOIS de trade : un mois plein n'empêche
  // pas les autres d'entrer. On saute ses lignes suivantes, sans requête.
  const fullMonths = new Set<string>();

  for (let i = 0; i < trades.length; i += IMPORT_BATCH_SIZE) {
    const chunk = trades.slice(i, i + IMPORT_BATCH_SIZE);
    const batch = chunk.filter((t) => !fullMonths.has(t.date.slice(0, 7)));
    failed += chunk.length - batch.length;
    if (batch.length === 0) {
      onProgress?.(Math.min(i + chunk.length, trades.length), trades.length);
      continue;
    }
    const keyed = batch.some((t) => !!t.importKey);
    // `as never` (dans writeTradeRows) : les types générés ne connaissent pas
    // encore les colonnes d'exécution ni de provenance.
    const { data, error } = await writeTradeRows(batch, userId, {
      ignoreDuplicateImportKeys: keyed,
    });
    if (!error) {
      // Avec la clé d'import, une ligne déjà présente (autre onglet, import
      // concurrent) est IGNORÉE par la base : seuls les trades réellement
      // écrits rejoignent le journal affiché.
      const written = new Set(((data ?? []) as { id: string }[]).map((r) => r.id));
      saved.push(
        ...(keyed && provenanceSupported ? batch.filter((t) => written.has(t.id)) : batch),
      );
    } else {
      // Repli ligne à ligne pour isoler la ou les lignes réellement fautives.
      console.error("Batch import failed, retrying row by row", error);
      const results = await Promise.allSettled(
        batch.map((t) => writeTradeRows([t], userId, { ignoreDuplicateImportKeys: !!t.importKey })),
      );
      results.forEach((r, k) => {
        if (r.status === "fulfilled" && !r.value.error) {
          saved.push(batch[k]);
          return;
        }
        failed++;
        const rowError = r.status === "fulfilled" ? r.value.error : r.reason;
        if (planLimitFromDbError(rowError)) {
          planLimitReached = true;
          fullMonths.add(batch[k].date.slice(0, 7));
        }
      });
    }
    onProgress?.(Math.min(i + chunk.length, trades.length), trades.length);
  }
  return { saved, failed, planLimitReached };
}

export async function deleteTrade(userId: string, id: string): Promise<void> {
  const { data } = await supabase
    .from("trades")
    .select("screenshots, attachments")
    .eq("id", id)
    .eq("user_id", userId)
    .maybeSingle();
  const row = data as unknown as { screenshots?: string[] | null; attachments?: unknown } | null;
  if (row?.screenshots?.length) {
    await removeScreenshotFiles(storagePathsOf(row.screenshots));
  }
  const attached = normalizeAttachments(row?.attachments);
  if (attached.length) {
    await removeScreenshotFiles(attached.map((a) => a.path));
  }
  const { error } = await supabase.from("trades").delete().eq("id", id).eq("user_id", userId);
  if (error) throw error;
}

// Scoped to the active account: "delete all" only clears the current account.
export async function deleteAllTrades(userId: string): Promise<void> {
  const activeId = getActiveAccountId();

  // PAGINÉ, pour la même raison que la lecture de l'historique : sans
  // `.range()`, PostgREST s'arrête à `db.max_rows` (mille) SANS erreur. Les
  // lignes, elles, étaient toutes supprimées ensuite — les captures d'écran
  // des trades au-delà du millième restaient donc dans le bucket, orphelines,
  // définitivement. Ce n'est pas seulement de l'espace perdu : ce sont les
  // images d'un journal que le trader vient d'effacer.
  const allPaths: string[] = [];
  for (let from = 0; from < READ_HARD_CAP; from += READ_PAGE_SIZE) {
    let selectQ = supabase
      .from("trades")
      .select("id, screenshots, attachments")
      .eq("user_id", userId);
    if (activeId) selectQ = selectQ.eq("account_id", activeId);
    const { data, error } = await selectQ
      // Ordre stable : sans lui, deux pages peuvent rendre la même ligne et en
      // sauter une autre.
      .order("id", { ascending: true })
      .range(from, from + READ_PAGE_SIZE - 1);
    if (error) throw error;
    const rows = (data ?? []) as unknown as {
      screenshots: string[] | null;
      attachments?: unknown;
    }[];
    for (const r of rows) {
      allPaths.push(...storagePathsOf(r.screenshots ?? []));
      allPaths.push(...normalizeAttachments(r.attachments).map((a) => a.path));
    }
    if (rows.length < READ_PAGE_SIZE) break;
  }
  if (allPaths.length) {
    await removeScreenshotFiles(allPaths);
  }
  let delQ = supabase.from("trades").delete().eq("user_id", userId);
  if (activeId) delQ = delQ.eq("account_id", activeId);
  const { error } = await delQ;
  if (error) throw error;
}

// ── Legacy base64 → Storage migration ──
// Trades created before the Storage migration hold data: URLs inline in
// trades.screenshots (~650 KB per image, re-downloaded on every load).
// This runs once in the background after login: uploads each inline image
// to the bucket and rewrites the row to reference the storage path.
export async function migrateLegacyTradeScreenshots(
  userId: string,
  trades: Trade[],
  onTradeMigrated?: (trade: Trade) => void,
): Promise<number> {
  const legacy = trades.filter((t) => t.screenshots.some((s) => s.startsWith("data:")));
  let migrated = 0;
  for (const trade of legacy) {
    try {
      const newShots: string[] = [];
      for (const shot of trade.screenshots) {
        if (!shot.startsWith("data:")) {
          newShots.push(shot);
          continue;
        }
        const blob = await (await fetch(shot)).blob();
        const ext = blob.type === "image/png" ? "png" : "jpg";
        const file = new File([blob], `legacy-${Date.now()}.${ext}`, {
          type: blob.type || "image/jpeg",
        });
        newShots.push(await uploadScreenshot(userId, file));
      }
      const updated = { ...trade, screenshots: newShots };
      await upsertTrade(userId, updated);
      onTradeMigrated?.(updated);
      migrated++;
    } catch (e) {
      // Non-fatal: the data: URL still displays; retry happens on next load.
      console.warn("[migrate] screenshot migration failed for trade", trade.id, e);
    }
  }
  return migrated;
}
