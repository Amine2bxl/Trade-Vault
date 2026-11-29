import { futuresSpecFor } from "@/domain/futuresContracts";
import { effectiveTimeZone, localDateTime } from "@/modules/brokers/toTrade";
import { closedAtOf, positionFigures, tradeExternalId } from "./snapshot";
import type { PositionSnapshot } from "./types";

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Valeur d'un point : celle que la plateforme donne, sinon la fiche du contrat. */
export function pointValueOf(s: Pick<PositionSnapshot, "pointValue" | "contract" | "symbol">) {
  return s.pointValue ?? futuresSpecFor(s.contract ?? s.symbol)?.pointValue ?? null;
}

/**
 * Le RISQUE INITIAL d'un trade : |entrée − stop initial| × contrats × valeur
 * du point.
 *
 * Trade = ORDRE D'ENTRÉE (`model: entry_order`) : tous ses fills, au prix
 * moyen — les fills partiels d'un même ordre sont un seul risque. Position
 * complète (historique) : la PREMIÈRE entrée seule ; un ajout ultérieur est un
 * risque nouveau, pas celui que le R mesure. Un stop déplacé n'y entre jamais
 * (le stop INITIAL est gardé à part) ; du mauvais côté de l'entrée : `null`.
 */
export function initialRiskOf(s: PositionSnapshot): number | null {
  const pv = pointValueOf(s);
  if (pv === null || s.initialStopLoss == null) return null;
  const figures = positionFigures(s.direction, s.legs);
  const first =
    s.model === "entry_order"
      ? { price: figures.avgEntryPrice as number, quantity: figures.maxQuantity }
      : figures.firstEntry;
  const distance =
    s.direction === "long" ? first.price - s.initialStopLoss : s.initialStopLoss - first.price;
  return distance > 0 ? round2(distance * first.quantity * pv) : null;
}

/**
 * Le P&L RÉALISÉ et les frais, dans l'ordre de confiance : le net affiché par
 * la plateforme ; à défaut brut − frais ; à défaut le brut des exécutions.
 * Frais inconnus : le P&L est le BRUT et `fees` reste `null` — même
 * convention que la synchro broker (`modules/brokers/toTrade`).
 */
export function realizedOf(s: PositionSnapshot): { pnl: number | null; fees: number | null } {
  const fees = s.fees ?? (s.netPnl != null && s.grossPnl != null ? s.grossPnl - s.netPnl : null);
  if (s.netPnl != null) return { pnl: round2(s.netPnl), fees: fees === null ? null : round2(fees) };
  const pv = pointValueOf(s);
  const gross =
    s.grossPnl ?? (pv === null ? null : positionFigures(s.direction, s.legs).grossPoints * pv);
  if (gross === null) return { pnl: null, fees: null };
  return {
    pnl: round2(fees === null ? gross : gross - fees),
    fees: fees === null ? null : round2(fees),
  };
}

export type TradeRowPatch = Record<string, string | number | boolean | string[] | null>;

export type TradeRowsResult =
  | { ok: true; insert: TradeRowPatch; update: TradeRowPatch }
  | { ok: false; error: string };

/**
 * D'une position CLOSE à la ligne de journal (colonnes SQL de `trades`).
 *
 * `update` ne porte que l'EXÉCUTION : réappliquée quand la plateforme corrige
 * un trade déjà clos, elle ne touche jamais ce que le trader a écrit (setup,
 * erreurs, notes, confluences, qualité, confiance, captures ajoutées).
 *
 * `insert` y ajoute les champs de JUGEMENT avec les valeurs de compatibilité
 * de la synchro broker, et `review_pending` : le formulaire s'ouvre pour que
 * le trader les renseigne. Ce ne sont pas des observations — un import non
 * relu n'en a aucune (`domain/dataQuality`).
 */
export function positionToTradeRows(s: PositionSnapshot): TradeRowsResult {
  const closedAt = closedAtOf(s);
  if (closedAt === null) return { ok: false, error: "not_closed" };
  const { pnl, fees } = realizedOf(s);
  if (pnl === null) return { ok: false, error: "pnl_unknown" };
  const figures = positionFigures(s.direction, s.legs);
  const tz = effectiveTimeZone(s.sourceTimezone);
  const entry = localDateTime(s.legs[0].at, tz);
  const exit = localDateTime(closedAt, tz);
  const risk = initialRiskOf(s);
  const update: TradeRowPatch = {
    trade_date: entry.date,
    symbol: s.symbol,
    direction: s.direction,
    entry_time: entry.time,
    exit_time: exit.time,
    pnl,
    fees,
    quantity: figures.maxQuantity,
    entry_price: figures.avgEntryPrice,
    exit_price: figures.avgExitPrice,
    mae: s.mae == null ? null : round2(s.mae),
    mfe: s.mfe == null ? null : round2(s.mfe),
    risk_amount: risk ?? 0,
    // Le R stocké est un zéro de COMPATIBILITÉ sans risque mesuré : la lecture
    // passe par `domain/trade.measuredR`, qui rend `null` dans ce cas.
    r_multiple: risk ? Math.round((pnl / risk) * 10000) / 10000 : 0,
    risk_source: risk ? "platform_stop" : null,
    initial_stop_loss: s.initialStopLoss ?? null,
    current_stop_loss: s.currentStopLoss ?? null,
    initial_take_profit: s.initialTakeProfit ?? null,
    current_take_profit: s.currentTakeProfit ?? null,
    source_timezone: tz,
    entry_at: s.legs[0].at,
    exit_at: closedAt,
  };
  return {
    ok: true,
    update,
    insert: {
      ...update,
      strategy: "Other",
      mistakes: [],
      setup_quality: 3,
      confidence: 50,
      notes: "",
      confluences: [],
      slippage: null,
      source: "backtest",
      platform: s.platform,
      external_id: tradeExternalId(s),
      review_pending: true,
    },
  };
}

/**
 * Les colonnes de `platform_positions` pour un relevé — le miroir de ce que la
 * plateforme affiche, ouvert ou clos.
 */
export function positionColumns(s: PositionSnapshot): Record<string, unknown> {
  const figures = positionFigures(s.direction, s.legs);
  const { pnl, fees } = realizedOf(s);
  return {
    external_id: s.externalId,
    session_id: s.sessionId,
    revision: s.revision,
    status: s.status,
    symbol: s.symbol,
    contract: s.contract ?? null,
    direction: s.direction,
    timeframe: s.timeframe ?? null,
    source_timezone: effectiveTimeZone(s.sourceTimezone),
    opened_at: s.legs[0].at,
    // Une position supprimée à la source garde son heure de clôture connue.
    closed_at: figures.openQuantity === 0 ? s.legs[s.legs.length - 1].at : null,
    open_quantity: figures.openQuantity,
    max_quantity: figures.maxQuantity,
    avg_entry_price: figures.avgEntryPrice,
    avg_exit_price: figures.avgExitPrice,
    realized_pnl: s.status === "open" && figures.exitQuantity === 0 ? null : pnl,
    fees,
    initial_stop_loss: s.initialStopLoss ?? null,
    current_stop_loss: s.currentStopLoss ?? null,
    initial_take_profit: s.initialTakeProfit ?? null,
    current_take_profit: s.currentTakeProfit ?? null,
    mae: s.mae ?? null,
    mfe: s.mfe ?? null,
    replay_at: s.replayAt ?? null,
    observed_at: s.observedAt,
    legs: s.legs,
    // Hors colonnes de `platform_positions` : gardés dans le fait brut
    // (`raw_ingest_events.payload`), ignorés par `jsonb_populate_record`.
    model: s.model ?? "position",
    entry_order_id: s.entryOrderId ?? null,
    provenance: s.provenance ?? null,
    discrepancies: s.discrepancies ?? null,
  };
}
