import type { ExecutionLeg } from "../../../src/modules/platforms/types";
import { positionFigures } from "../../../src/modules/platforms/snapshot";
import type { Observation } from "../shared/messages";
import type { OrderEvent } from "./parse";

/**
 * DES EXÉCUTIONS AUX POSITIONS — logique pure, état sérialisable.
 *
 * Le service worker garde un état par site (il survit au rechargement de la
 * page et au redémarrage du service worker) et y applique chaque événement
 * d'ordre lu dans la page. Une position est PLATE → PLATE par instrument :
 * même sens = ajout, sens inverse = sortie, sortie plus grande que la position
 * = clôture + retournement. Un ordre stop / objectif en attente sur le côté de
 * sortie devient le stop / l'objectif de la position ; le premier vu est
 * l'INITIAL.
 */

interface OpenPosition {
  externalId: string;
  sessionId: string;
  symbol: string;
  direction: "long" | "short";
  legs: ExecutionLeg[];
  initialStopLoss: number | null;
  currentStopLoss: number | null;
  initialTakeProfit: number | null;
  currentTakeProfit: number | null;
  netPnl: number | null;
}

interface Pending {
  at: number;
  stopLoss: number | null;
  takeProfit: number | null;
  pnl: number | null;
}

export interface TrackerState {
  open: Record<string, OpenPosition>;
  /** Niveaux ou P&L lus juste AVANT l'exécution qu'ils concernent. */
  pending: Record<string, Pending>;
  /** Dernière clôture par instrument : un P&L annoncé après coup la complète. */
  lastClosed: Record<string, { at: number; position: OpenPosition }>;
}

export const emptyTracker = (): TrackerState => ({ open: {}, pending: {}, lastClosed: {} });

export interface TrackContext {
  /** Plateforme = nom d'hôte du site (« app.example.com »). */
  site: string;
  timeZone: string;
  now: number;
  /** Horloge du rejeu lue dans la page, si le trader l'a désignée. */
  clockAt: string | null;
}

/** Fenêtre pendant laquelle un niveau ou un P&L lu à part se rattache. */
const ATTACH_MS = 10_000;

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

function toObservation(
  p: OpenPosition,
  status: "open" | "closed",
  ctx: TrackContext,
  at: string,
): Observation {
  return {
    platform: ctx.site,
    externalId: p.externalId,
    sessionId: p.sessionId,
    status,
    symbol: p.symbol,
    direction: p.direction,
    sourceTimezone: ctx.timeZone,
    legs: p.legs,
    netPnl: status === "closed" ? p.netPnl : null,
    initialStopLoss: p.initialStopLoss,
    currentStopLoss: p.currentStopLoss,
    initialTakeProfit: p.initialTakeProfit,
    currentTakeProfit: p.currentTakeProfit,
    replayAt: ctx.clockAt ? at : null,
    observedAt: new Date(ctx.now).toISOString(),
  };
}

const clone = (s: TrackerState): TrackerState => JSON.parse(JSON.stringify(s)) as TrackerState;

export function track(
  input: TrackerState,
  ev: OrderEvent,
  ctx: TrackContext,
): { state: TrackerState; observations: Observation[] } {
  const state = clone(input);
  const out: Observation[] = [];
  const at = ev.at ?? ctx.clockAt ?? new Date(ctx.now).toISOString();
  const openSymbols = Object.keys(state.open);
  // Sans instrument dans le texte : la seule position ouverte, s'il n'y en a
  // qu'une ; pour un P&L annoncé après coup, la dernière position close.
  const lastClosedSymbol =
    Object.entries(state.lastClosed).sort((a, b) => b[1].at - a[1].at)[0]?.[0] ?? null;
  const symbol =
    ev.symbol ??
    (openSymbols.length === 1
      ? openSymbols[0]
      : ev.status === "closed" && ev.pnl !== null
        ? lastClosedSymbol
        : null);
  if (!symbol) return { state, observations: out };

  const pending = state.pending[symbol];
  const fresh = pending && ctx.now - pending.at <= ATTACH_MS ? pending : null;
  const pos = state.open[symbol];
  const exitSide = pos ? (pos.direction === "long" ? "sell" : "buy") : null;

  // ── Exécution ─────────────────────────────────────────────────────────
  if (
    (ev.status === "filled" || ev.status === "partially_filled") &&
    ev.side &&
    ev.quantity &&
    ev.price
  ) {
    const leg = (side: "buy" | "sell", quantity: number): ExecutionLeg => ({
      side,
      quantity,
      price: ev.price as number,
      at,
    });
    const open = (side: "buy" | "sell", quantity: number) => {
      const p: OpenPosition = {
        externalId: `${symbol}-${Date.parse(at)}`,
        sessionId: `${ctx.site}:${localDate(at, ctx.timeZone)}`,
        symbol,
        direction: side === "buy" ? "long" : "short",
        legs: [leg(side, quantity)],
        initialStopLoss: fresh?.stopLoss ?? null,
        currentStopLoss: fresh?.stopLoss ?? null,
        initialTakeProfit: fresh?.takeProfit ?? null,
        currentTakeProfit: fresh?.takeProfit ?? null,
        netPnl: null,
      };
      state.open[symbol] = p;
      delete state.pending[symbol];
      out.push(toObservation(p, "open", ctx, at));
    };

    if (!pos) {
      open(ev.side, ev.quantity);
    } else if (ev.side !== exitSide) {
      pos.legs.push(leg(ev.side, ev.quantity));
      out.push(toObservation(pos, "open", ctx, at));
    } else {
      const openQty = positionFigures(pos.direction, pos.legs).openQuantity;
      const exitQty = Math.min(ev.quantity, openQty);
      pos.legs.push(leg(ev.side, exitQty));
      if (exitQty < openQty) {
        out.push(toObservation(pos, "open", ctx, at));
      } else {
        pos.netPnl = ev.pnl ?? fresh?.pnl ?? null;
        out.push(toObservation(pos, "closed", ctx, at));
        delete state.open[symbol];
        delete state.pending[symbol];
        state.lastClosed[symbol] = { at: ctx.now, position: pos };
        // Retournement : le reste ouvre la position inverse au même instant.
        const rest = ev.quantity - exitQty;
        if (rest > 1e-9) open(ev.side, rest);
      }
    }
    return { state, observations: out };
  }

  // ── Ordre de protection en attente : stop / objectif ──────────────────
  if ((ev.status === "working" || ev.status === "placed") && ev.price && ev.kind) {
    const isStop = ev.kind === "stop" || ev.kind === "stop_loss";
    const isTarget = ev.kind === "take_profit" || ev.kind === "limit";
    if (pos && (ev.side === exitSide || ev.side === null) && (isStop || isTarget)) {
      if (isStop) {
        pos.initialStopLoss ??= ev.price;
        pos.currentStopLoss = ev.price;
      } else {
        pos.initialTakeProfit ??= ev.price;
        pos.currentTakeProfit = ev.price;
      }
      out.push(toObservation(pos, "open", ctx, at));
    } else if (!pos && (ev.kind === "stop_loss" || ev.kind === "take_profit")) {
      // Bracket posé avec l'entrée, lu avant l'exécution.
      const p = fresh ?? { at: ctx.now, stopLoss: null, takeProfit: null, pnl: null };
      if (ev.kind === "stop_loss") p.stopLoss = ev.price;
      else p.takeProfit = ev.price;
      state.pending[symbol] = { ...p, at: ctx.now };
    }
    return { state, observations: out };
  }

  // ── P&L annoncé à part (« Position closed, P&L −125.00 ») ─────────────
  if (ev.status === "closed" && ev.pnl !== null) {
    const last = state.lastClosed[symbol];
    if (last && ctx.now - last.at <= ATTACH_MS && last.position.netPnl === null) {
      last.position.netPnl = ev.pnl;
      out.push(
        toObservation(
          last.position,
          "closed",
          ctx,
          last.position.legs[last.position.legs.length - 1].at,
        ),
      );
    } else if (pos) {
      state.pending[symbol] = {
        ...(fresh ?? { stopLoss: null, takeProfit: null }),
        pnl: ev.pnl,
        at: ctx.now,
      };
    }
  }
  return { state, observations: out };
}
