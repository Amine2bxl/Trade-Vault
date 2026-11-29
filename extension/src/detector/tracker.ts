import {
  allocate,
  safeId,
  shortHash,
  tradeLegs,
  type Execution,
  type LevelEvent,
  type LogicalTrade,
  type PnlEvent,
  type Provenance,
} from "../../../src/modules/platforms/executions";
import { positionFigures } from "../../../src/modules/platforms/snapshot";
import { pointValueOf } from "../../../src/modules/platforms/toTrade";
import type { Discrepancy, ProvenanceField } from "../../../src/modules/platforms/types";
import type { Observation } from "../shared/messages";
import type { OrderEvent } from "./parse";

/**
 * DES ÉVÉNEMENTS D'UN SITE AUX TRADES — un trade par ORDRE D'ENTRÉE.
 *
 * Le service worker garde, par site, le JOURNAL des exécutions, niveaux et
 * P&L lus sur la page (il survit au rechargement de la page et au redémarrage
 * du service worker). À chaque événement, le moteur pur (`allocate`) recalcule
 * les trades depuis ce journal trié : un événement en retard ou en double
 * donne le même résultat. Seuls les trades qui ont CHANGÉ sont émis.
 */

export interface TrackerState {
  executions: Execution[];
  levels: LevelEvent[];
  pnls: PnlEvent[];
  /** Compteur d'observation : départage deux événements au même instant. */
  seq: number;
  /** Ordre en cours de fills partiels (sans identifiant), par instrument + sens. */
  partial: Record<string, { orderId: string; at: number; quantity: number }>;
  /** Empreinte du dernier relevé émis, par trade. */
  emitted: Record<string, string>;
  /** Séance de chaque trade, figée à sa naissance (date de sa première entrée). */
  sessions: Record<string, string>;
  /** Cumul exécuté par ordre identifié (tableaux qui affichent « Filled 3 »). */
  orders: Record<string, { filled: number; avg: number }>;
  /** Sorties sans trade à fermer : gardées, comptées, affichées. */
  unmatched: number;
}

export const emptyTracker = (): TrackerState => ({
  executions: [],
  levels: [],
  pnls: [],
  seq: 0,
  partial: {},
  emitted: {},
  sessions: {},
  orders: {},
  unmatched: 0,
});

export interface TrackContext {
  /** Plateforme = nom d'hôte du site (« app.example.com »). */
  site: string;
  timeZone: string;
  now: number;
  /** Horloge du rejeu lue dans la page, si connue. */
  clockAt: string | null;
  /** Unité de temps du graphique, si l'adaptateur la lit. */
  timeframe?: string | null;
}

/** Un ordre partiel sans identifiant se complète dans cette fenêtre. */
const PARTIAL_MS = 60_000;
/** Trades clos gardés pour corriger un événement tardif ; au-delà, élagués. */
const KEEP_CLOSED = 100;

function localDate(iso: string, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Le trade, au format du relevé — avec la provenance de chaque champ. */
function toObservation(
  t: LogicalTrade,
  ctx: TrackContext,
  sessionId: string,
  timeSource: Provenance,
): Observation {
  const legs = tradeLegs(t);
  const base = {
    platform: ctx.site,
    externalId: t.id,
    sessionId,
    status: t.status,
    symbol: t.symbol,
    contract: t.contract,
    direction: t.direction,
    timeframe: ctx.timeframe ?? null,
    sourceTimezone: ctx.timeZone,
    legs,
    initialStopLoss: t.initialStopLoss,
    currentStopLoss: t.currentStopLoss,
    initialTakeProfit: t.initialTakeProfit,
    currentTakeProfit: t.currentTakeProfit,
    replayAt: ctx.clockAt,
    observedAt: new Date(ctx.now).toISOString(),
    model: "entry_order" as const,
    entryOrderId: t.id,
  };
  // P&L : celui que la plateforme annonce pour CE trade, sinon calculé des
  // exécutions (valeur du point connue), sinon inconnu — jamais inventé.
  const pv = pointValueOf(base);
  const calculated =
    t.status === "closed" && pv !== null
      ? round2(positionFigures(t.direction, legs).grossPoints * pv)
      : null;
  const discrepancies: Discrepancy[] = [];
  if (
    t.announcedPnl !== null &&
    calculated !== null &&
    Math.abs(t.announcedPnl - calculated) >= 0.01
  ) {
    discrepancies.push({
      field: "netPnl",
      kept: t.announcedPnl,
      keptSource: t.announcedPnlSource,
      other: calculated,
      otherSource: "calculated",
    });
  }
  const fillSource = t.entries[0]?.source ?? "dom";
  const provenance: Partial<Record<ProvenanceField, Provenance>> = {
    symbol: fillSource,
    direction: fillSource,
    quantity: fillSource,
    entryPrice: fillSource,
    entryTime: timeSource,
    replayTime: ctx.clockAt ? "dom" : "unknown",
    stopLoss: t.initialStopLoss === null ? "unknown" : t.levelSource,
    takeProfit: t.initialTakeProfit === null ? "unknown" : t.levelSource,
    timeframe: ctx.timeframe ? "dom" : "unknown",
  };
  if (t.status === "closed") {
    provenance.exitPrice = t.exits[0]?.source ?? "dom";
    provenance.exitTime = timeSource;
    provenance.netPnl =
      t.announcedPnl !== null
        ? t.announcedPnlSource
        : calculated !== null
          ? "calculated"
          : "unknown";
  }
  return {
    ...base,
    netPnl: t.status === "closed" ? t.announcedPnl : null,
    provenance,
    discrepancies: discrepancies.length ? discrepancies : null,
  };
}

const clone = (s: TrackerState): TrackerState => JSON.parse(JSON.stringify(s)) as TrackerState;

/**
 * Élague le passé lointain : les trades clos au-delà des `KEEP_CLOSED`
 * derniers, quand plus aucun trade gardé ne partage leurs exécutions.
 */
function prune(state: TrackerState, trades: LogicalTrade[]) {
  const closed = trades
    .filter((t) => t.status === "closed")
    .sort((a, b) => Date.parse(b.closedAt as string) - Date.parse(a.closedAt as string));
  if (closed.length <= KEEP_CLOSED) return;
  const dropped = new Set(closed.slice(KEEP_CLOSED));
  const kept = trades.filter((t) => !dropped.has(t));
  const keptExec = new Set(kept.flatMap((t) => [...t.entries, ...t.exits].map((f) => f.execId)));
  const droppedExec = new Set(
    [...dropped].flatMap((t) => [...t.entries, ...t.exits].map((f) => f.execId)),
  );
  state.executions = state.executions.filter((e) => !droppedExec.has(e.id) || keptExec.has(e.id));
  const horizon = Math.min(...kept.map((t) => Date.parse(t.openedAt)), Infinity);
  state.levels = state.levels.filter((l) => Date.parse(l.at) >= horizon - 60_000);
  state.pnls = state.pnls.filter((p) => Date.parse(p.at) >= horizon - 60_000);
  for (const t of dropped) {
    delete state.emitted[t.id];
    delete state.sessions[t.id];
  }
}

export interface TrackResult {
  state: TrackerState;
  observations: Observation[];
  /** Trades qui viennent de se clore à cet événement (une revue chacun). */
  closed: string[];
}

export function track(input: TrackerState, ev: OrderEvent, ctx: TrackContext): TrackResult {
  const state = clone(input);
  const timeSource: Provenance = ev.at || ctx.clockAt ? "dom" : "unknown";
  const at = ev.at ?? ctx.clockAt ?? new Date(ctx.now).toISOString();
  const source: Provenance = ev.source ?? "dom";
  const seq = ++state.seq;

  // L'instrument : celui du texte, sinon le seul ouvert, sinon (P&L annoncé
  // après coup) le dernier clos.
  const before = allocate(state.executions, state.levels, state.pnls);
  const openSymbols = [
    ...new Set(before.trades.filter((t) => t.status === "open").map((t) => t.symbol)),
  ];
  const lastClosed = before.trades
    .filter((t) => t.closedAt)
    .sort((a, b) => Date.parse(b.closedAt as string) - Date.parse(a.closedAt as string))[0];
  const symbol =
    ev.symbol ??
    (openSymbols.length === 1
      ? openSymbols[0]
      : ev.status === "closed" && ev.pnl !== null
        ? (lastClosed?.symbol ?? null)
        : null);
  if (!symbol) return { state: input, observations: [], closed: [] };
  const openOn = before.trades.filter((t) => t.status === "open" && t.symbol === symbol);
  const exitSide = openOn[0] ? (openOn[0].direction === "long" ? "sell" : "buy") : null;
  // « Position closed @ 12 020 » : une SORTIE de toute la position ouverte. Le
  // sens lu (« Long position closed ») est celui de la position, pas de la sortie.
  if (ev.status === "closed" && ev.price && exitSide) {
    const open = openOn.reduce((q, t) => q + t.openQuantity, 0);
    ev = {
      ...ev,
      status: "filled",
      side: exitSide,
      quantity: ev.quantity ?? open,
      intent: "close",
    };
  }

  if (
    (ev.status === "filled" || ev.status === "partially_filled") &&
    ev.side &&
    ev.quantity &&
    ev.price
  ) {
    let quantity = ev.quantity;
    let price = ev.price;
    let orderId = ev.orderId ? safeId(ev.orderId) : null;
    let platformFillId = ev.fillId ?? null;
    if (orderId && ev.filledQuantity != null) {
      // Ordre IDENTIFIÉ qui affiche son cumul et son prix moyen : le nouveau
      // fill est la différence — quantité et prix exacts, sans délai limite.
      const prev = state.orders[orderId] ?? { filled: 0, avg: 0 };
      const inc = Math.round((ev.filledQuantity - prev.filled) * 1e6) / 1e6;
      if (inc <= 1e-9) return { state: input, observations: [], closed: [] };
      const incPrice = (ev.price * ev.filledQuantity - prev.avg * prev.filled) / inc;
      quantity = inc;
      price = incPrice > 0 ? Math.round(incPrice * 1e6) / 1e6 : ev.price;
      state.orders[orderId] = { filled: ev.filledQuantity, avg: ev.price };
      platformFillId ??= `${orderId}#${ev.filledQuantity}`;
    }
    // Identité du fill : celle de la plateforme, sinon une empreinte unique de
    // CET événement (le doublon d'affichage est écarté en amont, par le texte).
    const fillId = safeId(
      platformFillId ??
        `f.${seq}.${shortHash(`${symbol}|${ev.side}|${ev.quantity}|${ev.price}|${at}|${ev.text}`)}`,
    );
    if (!orderId) {
      // Sans identifiant d'ordre : les fills partiels successifs d'un même
      // instrument et d'un même sens forment UN ordre, jusqu'au fill final ;
      // « Filled 3 » après « partially filled 1 » est souvent le TOTAL.
      const groupKey = `${symbol}|${ev.side}`;
      const group = state.partial[groupKey];
      const fresh = group && ctx.now - group.at <= PARTIAL_MS ? group : null;
      orderId = fresh ? fresh.orderId : safeId(`o.${fillId}`);
      const cumulative = ev.status === "filled" && fresh ? ev.quantity : null;
      if (fresh && cumulative !== null && cumulative > fresh.quantity) {
        quantity = Math.round((cumulative - fresh.quantity) * 1e6) / 1e6;
      }
      if (ev.status === "partially_filled") {
        state.partial[groupKey] = {
          orderId,
          at: ctx.now,
          quantity: (fresh?.quantity ?? 0) + quantity,
        };
      } else delete state.partial[groupKey];
    }
    state.executions.push({
      id: fillId,
      orderId,
      symbol,
      contract: ev.contract ?? null,
      side: ev.side,
      quantity,
      price,
      at,
      seq,
      closesOrderId: ev.linkedOrderId ? safeId(ev.linkedOrderId) : null,
      intent: ev.intent ?? null,
      source,
    });
    if (ev.pnl !== null) {
      state.pnls.push({ symbol, pnl: ev.pnl, at, seq, orderId, source });
    }
  } else if ((ev.status === "working" || ev.status === "placed") && ev.price && ev.kind) {
    // Un stop / objectif : bracket lu avec l'entrée, ou protection posée côté sortie.
    const protective =
      ev.kind === "stop_loss" ||
      ev.kind === "take_profit" ||
      (exitSide !== null && (ev.side === exitSide || ev.side === null));
    if (protective) {
      const kind =
        ev.kind === "stop" || ev.kind === "stop_loss"
          ? "stop"
          : ev.kind === "market"
            ? null
            : "target";
      if (kind) {
        state.levels.push({
          symbol,
          kind,
          price: ev.price,
          at,
          seq,
          linkedOrderId: ev.linkedOrderId ? safeId(ev.linkedOrderId) : null,
          source,
        });
      }
    }
  } else if (ev.status === "closed" && ev.pnl !== null) {
    state.pnls.push({
      symbol,
      pnl: ev.pnl,
      at,
      seq,
      orderId: ev.orderId ? safeId(ev.orderId) : null,
      source,
    });
  } else {
    return { state: input, observations: [], closed: [] };
  }

  const after = allocate(state.executions, state.levels, state.pnls);
  state.unmatched = after.unmatched.length;
  const observations: Observation[] = [];
  const closed: string[] = [];
  const wasOpen = new Set(before.trades.filter((t) => t.status === "open").map((t) => t.id));
  for (const t of after.trades) {
    state.sessions[t.id] ??= `${ctx.site}:${localDate(t.openedAt, ctx.timeZone)}`;
    const obs = toObservation(t, ctx, state.sessions[t.id], timeSource);
    const { observedAt: _o, replayAt: _r, provenance: _p, ...stable } = obs;
    const digest = shortHash(JSON.stringify(stable));
    if (state.emitted[t.id] === digest) continue;
    state.emitted[t.id] = digest;
    observations.push(obs);
    if (t.status === "closed" && (wasOpen.has(t.id) || !before.trades.some((b) => b.id === t.id))) {
      closed.push(t.id);
    }
  }
  prune(state, after.trades);
  return { state, observations, closed };
}

/** Les trades encore ouverts d'un site (panneau, diagnostics). */
export function openTrades(state: TrackerState): LogicalTrade[] {
  return allocate(state.executions, state.levels, state.pnls).trades.filter(
    (t) => t.status === "open",
  );
}
