import { describe, expect, it } from "bun:test";
import { hasMeasuredRisk, measuredR } from "@/domain/trade";
import {
  capturesFor,
  diffPosition,
  initialRiskOf,
  isReversal,
  missingFromSession,
  positionColumns,
  positionFigures,
  positionToTradeRows,
  realizedOf,
  validateSnapshot,
  type ExecutionLeg,
  type PositionSnapshot,
} from "..";

/** Une position NQ longue d'un contrat, ouverte le 14 mars 2023 à 9 h 31 ET. */
function snap(over: Partial<PositionSnapshot> = {}): PositionSnapshot {
  return {
    platform: "alltra_optimizer",
    externalId: "t-1",
    sessionId: "s-1",
    revision: 1,
    status: "open",
    symbol: "NQ",
    contract: "NQH3",
    direction: "long",
    timeframe: "1m",
    sourceTimezone: "America/New_York",
    legs: [{ side: "buy", quantity: 1, price: 12000, at: "2023-03-14T13:31:00.000Z" }],
    initialStopLoss: 11990,
    currentStopLoss: 11990,
    initialTakeProfit: 12040,
    currentTakeProfit: 12040,
    replayAt: "2023-03-14T13:31:00.000Z",
    observedAt: "2026-11-29T10:00:00.000Z",
    ...over,
  };
}

const exit = (
  price: number,
  at: string,
  quantity = 1,
  side: "buy" | "sell" = "sell",
): ExecutionLeg => ({
  side,
  quantity,
  price,
  at,
});

const closedLong = (exitPrice: number, over: Partial<PositionSnapshot> = {}) =>
  snap({
    revision: 2,
    status: "closed",
    legs: [snap().legs[0], exit(exitPrice, "2023-03-14T13:45:00.000Z")],
    replayAt: "2023-03-14T13:45:00.000Z",
    ...over,
  });

describe("validation du relevé (frontière de confiance)", () => {
  it("accepte un relevé complet et normalise symbole et instants", () => {
    const r = validateSnapshot({
      ...snap(),
      symbol: " nq ",
      observedAt: "2026-11-29T11:00:00+01:00",
    });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.symbol).toBe("NQ");
      expect(r.value.observedAt).toBe("2026-11-29T10:00:00.000Z");
    }
  });

  it("garde inconnu ce qui est absent, sans valeur par défaut", () => {
    const r = validateSnapshot({ ...snap(), initialStopLoss: undefined, currentTakeProfit: null });
    expect(r.ok && r.value.initialStopLoss).toBeNull();
    expect(r.ok && r.value.currentTakeProfit).toBeNull();
  });

  const refusals: [string, Record<string, unknown>][] = [
    ["platform", { platform: "tradovate" }],
    ["externalId", { externalId: "a b" }],
    ["revision", { revision: 1.5 }],
    ["status", { status: "pending" }],
    ["symbol", { symbol: "NQ<script>" }],
    ["sourceTimezone", { sourceTimezone: "Mars/Olympus" }],
    ["legs", { legs: [] }],
    ["leg", { legs: [{ side: "buy", quantity: -1, price: 1, at: "2023-03-14T13:31:00Z" }] }],
    ["leg", { legs: [{ side: "buy", quantity: 1, price: 1, at: "14/03/2023" }] }],
    ["first_leg_side", { legs: [exit(12000, "2023-03-14T13:31:00Z")] }],
    [
      "legs_order",
      { legs: [snap().legs[0], exit(12001, "2023-03-14T13:30:00Z")], status: "closed" },
    ],
    ["closed_with_quantity", { status: "closed" }],
    [
      "open_without_quantity",
      { legs: [snap().legs[0], exit(12001, "2023-03-14T13:40:00Z")], status: "open" },
    ],
    [
      "crosses_zero",
      { legs: [snap().legs[0], exit(12001, "2023-03-14T13:40:00Z", 2)], status: "open" },
    ],
    [
      "reopens_after_flat",
      {
        status: "open",
        legs: [
          snap().legs[0],
          exit(12001, "2023-03-14T13:40:00Z"),
          { side: "buy", quantity: 1, price: 12002, at: "2023-03-14T13:41:00Z" },
        ],
      },
    ],
    ["fees", { fees: -2 }],
    ["netPnl", { netPnl: Number.NaN }],
    ["observedAt", { observedAt: "later" }],
  ];
  for (const [error, patch] of refusals) {
    it(`refuse : ${error}`, () => {
      const r = validateSnapshot({ ...snap(), ...patch });
      expect(r).toEqual({ ok: false, error });
    });
  }

  it("refuse plus d'exécutions que la limite du contrat", () => {
    const legs = Array.from({ length: 51 }, (_, i) => ({
      side: "buy",
      quantity: 1,
      price: 12000,
      at: new Date(Date.UTC(2023, 2, 14, 13, 31, i)).toISOString(),
    }));
    expect(validateSnapshot({ ...snap(), legs })).toEqual({ ok: false, error: "legs" });
  });
});

describe("grandeurs déduites des exécutions", () => {
  it("entrées multiples et sorties partielles d'un short", () => {
    const f = positionFigures("short", [
      { side: "sell", quantity: 2, price: 4000, at: "2023-01-03T15:00:00Z" },
      { side: "sell", quantity: 1, price: 4010, at: "2023-01-03T15:05:00Z" },
      { side: "buy", quantity: 1, price: 3990, at: "2023-01-03T15:10:00Z" },
      { side: "buy", quantity: 2, price: 3980, at: "2023-01-03T15:20:00Z" },
    ]);
    expect(f.maxQuantity).toBe(3);
    expect(f.openQuantity).toBe(0);
    expect(f.avgEntryPrice).toBeCloseTo(4003.3333, 3);
    expect(f.avgExitPrice).toBeCloseTo(3983.3333, 3);
    expect(f.grossPoints).toBeCloseTo(60, 6);
  });
});

describe("cycle de vie", () => {
  it("première vue : détectée et ouverte, capture d'entrée", () => {
    const events = diffPosition(null, snap());
    expect(events).toEqual(["detected", "opened"]);
    expect(capturesFor(events, snap())).toEqual(["entry"]);
  });

  it("même révision rejouée (rechargement, doublon) : rien", () => {
    expect(diffPosition(snap(), snap())).toEqual([]);
    expect(diffPosition(snap({ revision: 3 }), snap({ revision: 2 }))).toEqual([]);
  });

  it("ajout puis sortie partielle puis stop déplacé, sur la MÊME position", () => {
    const scaled = snap({
      revision: 2,
      legs: [
        ...snap().legs,
        { side: "buy", quantity: 1, price: 12005, at: "2023-03-14T13:35:00Z" },
      ],
    });
    expect(diffPosition(snap(), scaled)).toEqual(["scaled_in"]);
    const partial = snap({
      revision: 3,
      legs: [...scaled.legs, exit(12020, "2023-03-14T13:40:00Z")],
    });
    expect(diffPosition(scaled, partial)).toEqual(["partially_closed"]);
    const moved = snap({
      ...partial,
      revision: 4,
      currentStopLoss: 12000,
      currentTakeProfit: 12060,
    });
    expect(diffPosition(partial, moved)).toEqual(["stops_updated"]);
    expect(moved.initialStopLoss).toBe(11990);
  });

  it("clôture vue en direct : capture de sortie", () => {
    const events = diffPosition(snap(), closedLong(12020));
    expect(events).toEqual(["closed"]);
    expect(capturesFor(events, closedLong(12020))).toEqual(["exit"]);
  });

  it("position découverte déjà close (retour après coupure) : aucune capture", () => {
    const events = diffPosition(null, closedLong(12020));
    expect(events).toEqual(["detected", "closed"]);
    expect(capturesFor(events, closedLong(12020))).toEqual([]);
  });

  it("rejeu qui a avancé de plus d'une minute : pas de capture trompeuse", () => {
    const late = snap({ replayAt: "2023-03-14T13:35:00.000Z" });
    expect(capturesFor(diffPosition(null, late), late)).toEqual([]);
  });

  it("trade clos modifié sur la plateforme, puis supprimé", () => {
    const closed = closedLong(12020);
    expect(diffPosition(closed, { ...closed, revision: 3 })).toEqual([]);
    expect(diffPosition(closed, closedLong(12025, { revision: 3 }))).toEqual(["edited"]);
    expect(diffPosition(closed, { ...closed, revision: 4, status: "deleted" })).toEqual([
      "deleted",
    ]);
  });

  it("suppression à la source : seules les positions closes absentes de la séance", () => {
    const known = [
      closedLong(12020),
      snap({ externalId: "t-2" }),
      closedLong(1, { sessionId: "s-2" }),
    ];
    const gone = missingFromSession(known, "s-1", new Set(["t-9"]));
    expect(gone.map((s) => s.externalId)).toEqual(["t-1"]);
  });

  it("retournement : clôture et ouverture inverse au même instant", () => {
    const closed = closedLong(12020);
    const opened = snap({
      externalId: "t-2",
      direction: "short",
      legs: [{ side: "sell", quantity: 1, price: 12020, at: "2023-03-14T13:45:00.000Z" }],
    });
    expect(isReversal(closed, opened)).toBe(true);
    expect(isReversal(closed, { ...opened, sessionId: "s-2" })).toBe(false);
  });
});

describe("position close → ligne de journal", () => {
  it("long gagnant : P&L net, risque du stop INITIAL, R mesuré après relecture", () => {
    const s = closedLong(12020, { netPnl: 395.5, fees: 4.5 });
    const r = positionToTradeRows(s);
    if (!r.ok) throw new Error(r.error);
    expect(r.insert).toMatchObject({
      trade_date: "2023-03-14",
      entry_time: "09:31",
      exit_time: "09:45",
      symbol: "NQ",
      direction: "long",
      pnl: 395.5,
      fees: 4.5,
      quantity: 1,
      entry_price: 12000,
      exit_price: 12020,
      risk_amount: 200,
      risk_source: "platform_stop",
      source: "backtest",
      platform: "alltra_optimizer",
      external_id: "alltra_optimizer:s-1:t-1",
      review_pending: true,
      source_timezone: "America/New_York",
      entry_at: "2023-03-14T13:31:00.000Z",
      exit_at: "2023-03-14T13:45:00.000Z",
      initial_stop_loss: 11990,
    });
    expect(r.insert.broker).toBeUndefined();
    const relu = {
      pnl: 395.5,
      riskAmount: 200,
      broker: null,
      reviewPending: false,
      riskSource: "platform_stop" as const,
    };
    expect(hasMeasuredRisk(relu)).toBe(true);
    expect(measuredR(relu)).toBeCloseTo(1.9775, 6);
    expect(measuredR({ ...relu, reviewPending: true })).toBeNull();
  });

  it("short perdant sans frais connus : P&L brut des exécutions, frais inconnus", () => {
    const s = snap({
      status: "closed",
      direction: "short",
      symbol: "MES",
      contract: null,
      legs: [
        { side: "sell", quantity: 2, price: 4000, at: "2023-01-03T15:00:00Z" },
        { side: "buy", quantity: 2, price: 4004, at: "2023-01-03T15:10:00Z" },
      ],
      initialStopLoss: 4006,
    });
    expect(realizedOf(s)).toEqual({ pnl: -40, fees: null });
    const r = positionToTradeRows(s);
    expect(r.ok && r.insert.risk_amount).toBe(60);
  });

  it("break-even : un zéro OBSERVÉ reste un long, pas un « be »", () => {
    const r = positionToTradeRows(closedLong(12000, { netPnl: 0 }));
    expect(r.ok && r.insert.pnl).toBe(0);
    expect(r.ok && r.insert.direction).toBe("long");
  });

  it("sans stop ni objectif : risque inconnu, jamais un forfait", () => {
    const s = closedLong(12020, {
      initialStopLoss: null,
      currentStopLoss: null,
      initialTakeProfit: null,
      currentTakeProfit: null,
      netPnl: 400,
    });
    const r = positionToTradeRows(s);
    if (!r.ok) throw new Error(r.error);
    expect(r.insert.risk_amount).toBe(0);
    expect(r.insert.r_multiple).toBe(0);
    expect(r.insert.risk_source).toBeNull();
    expect(r.insert.initial_take_profit).toBeNull();
  });

  it("stop initial du mauvais côté : pas de risque mesuré", () => {
    expect(initialRiskOf(closedLong(12020, { initialStopLoss: 12010 }))).toBeNull();
  });

  it("ajout en cours de trade : le risque reste celui de la PREMIÈRE entrée", () => {
    const s = snap({
      status: "closed",
      legs: [
        snap().legs[0],
        { side: "buy", quantity: 2, price: 12005, at: "2023-03-14T13:35:00Z" },
        exit(12020, "2023-03-14T13:40:00Z", 3),
      ],
      netPnl: 1000,
    });
    expect(initialRiskOf(s)).toBe(200);
    const r = positionToTradeRows(s);
    expect(r.ok && r.insert.quantity).toBe(3);
  });

  it("instrument inconnu sans valeur du point : P&L inconnu, refus explicite", () => {
    const s = closedLong(12020, { symbol: "ZZZ", contract: null });
    expect(positionToTradeRows(s)).toEqual({ ok: false, error: "pnl_unknown" });
    expect(positionToTradeRows(snap())).toEqual({ ok: false, error: "not_closed" });
  });

  it("la mise à jour ne porte QUE l'exécution : le jugement du trader est intouchable", () => {
    const r = positionToTradeRows(closedLong(12020, { netPnl: 400 }));
    if (!r.ok) throw new Error(r.error);
    for (const k of [
      "strategy",
      "mistakes",
      "notes",
      "confluences",
      "setup_quality",
      "confidence",
      "screenshots",
      "review_pending",
      "source",
    ]) {
      expect(k in r.update).toBe(false);
    }
  });

  it("une séance de nuit ET garde la date de marché de New York", () => {
    const s = closedLong(12020, {
      netPnl: 1,
      legs: [
        { side: "buy", quantity: 1, price: 12000, at: "2023-03-15T02:30:00Z" },
        exit(12001, "2023-03-15T03:00:00Z"),
      ],
    });
    const r = positionToTradeRows(s);
    expect(r.ok && r.insert.trade_date).toBe("2023-03-14");
    expect(r.ok && r.insert.entry_time).toBe("22:30");
  });

  it("miroir de position ouverte : P&L réalisé inconnu tant que rien n'est sorti", () => {
    const cols = positionColumns(snap({ netPnl: 0 }));
    expect(cols.realized_pnl).toBeNull();
    expect(cols.open_quantity).toBe(1);
    expect(cols.closed_at).toBeNull();
  });
});
