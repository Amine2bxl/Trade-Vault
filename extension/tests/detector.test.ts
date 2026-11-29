import { describe, expect, test } from "bun:test";
import { parseNumber, parseOrderText } from "../src/detector/parse";
import { emptyTracker, track, type TrackContext, type TrackerState } from "../src/detector/tracker";
import { observe, type LedgerEntry } from "../src/storage/ledger";
import { positionToTradeRows } from "../../src/modules/platforms/toTrade";
import { validateSnapshot } from "../../src/modules/platforms/snapshot";

describe("nombres écrits partout", () => {
  const cases: [string, number | null][] = [
    ["12,000.25", 12000.25],
    ["12 000,25", 12000.25],
    ["12.000,25", 12000.25],
    ["1.08523", 1.08523],
    ["12,25", 12.25],
    ["-125.50", -125.5],
    ["−125,50", -125.5],
    ["(125.00)", -125],
    ["+$1,250.00", 1250],
    ["abc", null],
  ];
  for (const [raw, n] of cases) test(raw, () => expect(parseNumber(raw)).toBe(n));
});

describe("lecture d'un événement d'ordre, sur n'importe quel site", () => {
  test("notification d'exécution", () => {
    expect(parseOrderText("Buy 1 NQ filled @ 12,000.25")).toMatchObject({
      status: "filled",
      side: "buy",
      quantity: 1,
      symbol: "NQ",
      price: 12000.25,
    });
  });

  test("ligne d'un tableau d'ordres, contrat daté, prix après le type", () => {
    expect(parseOrderText("NQH3   Sell   2   Limit   12010.00   Working")).toMatchObject({
      status: "working",
      side: "sell",
      quantity: 2,
      symbol: "NQ",
      price: 12010,
      kind: "limit",
    });
  });

  test("symbole à la TradingView, quantité en contrats", () => {
    expect(
      parseOrderText("Order executed: sell 3 contracts CME_MINI:MNQ1! at 15 230,50"),
    ).toMatchObject({
      status: "filled",
      side: "sell",
      quantity: 3,
      symbol: "MNQ",
      price: 15230.5,
    });
  });

  test("forex et français", () => {
    expect(parseOrderText("Ordre exécuté : Achat 0,5 lot EUR/USD à 1,08523")).toMatchObject({
      status: "filled",
      side: "buy",
      quantity: 0.5,
      symbol: "EURUSD",
      price: 1.08523,
    });
  });

  test("refus, annulation, attente : statuts distincts", () => {
    expect(parseOrderText("Order rejected: Buy 5 ES — insufficient margin")?.status).toBe(
      "rejected",
    );
    expect(parseOrderText("Sell Stop 11990 NQ cancelled")?.status).toBe("cancelled");
    expect(parseOrderText("Stop Loss 11990 NQ pending")).toMatchObject({
      status: "working",
      kind: "stop_loss",
      price: 11990,
    });
  });

  test("clôture annonçant son P&L, perte sans signe", () => {
    expect(parseOrderText("Position closed — P&L: -$125.50")).toMatchObject({
      status: "closed",
      pnl: -125.5,
    });
    expect(parseOrderText("NQ position closed. Loss 200")?.pnl).toBe(-200);
  });

  test("un texte sans ordre n'est pas un événement", () => {
    for (const t of ["Settings saved", "Chart layout placed", "Welcome back", "Closed beta"]) {
      expect(parseOrderText(t)).toBeNull();
    }
  });

  test("instant pris dans le texte seulement s'il porte un fuseau", () => {
    expect(parseOrderText("2023-03-14 09:31:05-04:00 Buy 1 NQ filled @ 12000")?.at).toBe(
      "2023-03-14T13:31:05.000Z",
    );
    expect(parseOrderText("2023-03-14 09:31:05 Buy 1 NQ filled @ 12000")?.at).toBeNull();
  });
});

describe("des exécutions aux positions", () => {
  let now = Date.parse("2026-11-29T15:00:00Z");
  const ctx = (): TrackContext => ({
    site: "app.example.com",
    timeZone: "America/New_York",
    now,
    clockAt: null,
  });
  const feed = (state: TrackerState, text: string) => {
    const ev = parseOrderText(text);
    if (!ev) throw new Error(`illisible : ${text}`);
    now += 1000;
    return track(state, ev, ctx());
  };

  test("long avec bracket, ajout, sortie partielle, stop déplacé, clôture : UNE position", () => {
    let s = emptyTracker();
    s = feed(s, "Stop Loss 11990 NQ working").state;
    s = feed(s, "Take Profit 12040 NQ working").state;
    let r = feed(s, "Buy 1 NQ filled @ 12000");
    expect(r.observations).toHaveLength(1);
    expect(r.observations[0]).toMatchObject({
      status: "open",
      direction: "long",
      initialStopLoss: 11990,
      initialTakeProfit: 12040,
    });
    const id = r.observations[0].externalId;
    r = feed(r.state, "Buy 1 NQ filled @ 12004");
    r = feed(r.state, "Sell 1 NQ filled @ 12020");
    expect(r.observations[0].status).toBe("open");
    r = feed(r.state, "Sell Stop 12002 NQ working");
    expect(r.observations[0]).toMatchObject({ initialStopLoss: 11990, currentStopLoss: 12002 });
    r = feed(r.state, "Sell 1 NQ filled @ 12030 — P&L +$46.00");
    expect(r.observations).toHaveLength(1);
    expect(r.observations[0]).toMatchObject({ status: "closed", externalId: id, netPnl: 46 });
    expect(r.state.open).toEqual({});
  });

  test("retournement : clôture et position inverse au même instant", () => {
    let r = feed(emptyTracker(), "Buy 1 ES filled @ 4000");
    r = feed(r.state, "Sell 3 ES filled @ 4010");
    expect(r.observations.map((o) => [o.status, o.direction])).toEqual([
      ["closed", "long"],
      ["open", "short"],
    ]);
    expect(r.observations[1].legs[0].quantity).toBe(2);
  });

  test("P&L annoncé après l'exécution : la clôture est complétée", () => {
    let r = feed(emptyTracker(), "Sell 2 MES filled @ 4000");
    r = feed(r.state, "Buy 2 MES filled @ 4004");
    expect(r.observations[0].netPnl).toBeNull();
    r = feed(r.state, "Position closed — P&L: -$41.24");
    expect(r.observations[0]).toMatchObject({ status: "closed", netPnl: -41.24 });
  });

  test("refusé, annulé, en attente d'entrée : aucune position", () => {
    let s = emptyTracker();
    for (const t of [
      "Order rejected: Buy 5 ES",
      "Buy Limit 3990 ES working",
      "Buy Limit 3990 ES cancelled",
    ]) {
      const r = feed(s, t);
      expect(r.observations).toEqual([]);
      s = r.state;
    }
    expect(s.open).toEqual({});
  });

  test("bout en bout : le relevé passe la validation et devient une ligne de journal gagnante", () => {
    let r = feed(emptyTracker(), "Stop Loss 11990 NQ working");
    r = feed(r.state, "Buy 1 NQ filled @ 12000");
    let entry: LedgerEntry | undefined;
    for (const text of ["Sell 1 NQ filled @ 12020"]) {
      const opened = observe(undefined, r.observations[0], now);
      if (opened.kind !== "accepted") throw new Error("open");
      expect(opened.captures).toEqual(["entry"]);
      entry = opened.entry;
      r = feed(r.state, text);
    }
    const closed = observe(entry, r.observations[0], now);
    if (closed.kind !== "accepted") throw new Error("close");
    expect(closed.captures).toEqual(["exit"]);
    expect(validateSnapshot(closed.entry.snapshot).ok).toBe(true);
    const rows = positionToTradeRows(closed.entry.snapshot);
    expect(rows.ok && rows.insert).toMatchObject({
      platform: "app.example.com",
      source: "backtest",
      pnl: 400,
      risk_amount: 200,
      direction: "long",
    });
  });
});

import { parseClock } from "../src/detector/clock";

describe("horloge du rejeu", () => {
  const ny = "America/New_York";
  test("formats courants, lus dans le fuseau du site (heure d'été comprise)", () => {
    expect(parseClock("2023-03-14 09:31:05", ny)).toBe("2023-03-14T13:31:05.000Z");
    expect(parseClock("Replay: Mar 14, 2023 09:31", ny)).toBe("2023-03-14T13:31:00.000Z");
    expect(parseClock("14 janv. 2023 09:31", ny)).toBe("2023-01-14T14:31:00.000Z");
    expect(parseClock("Jan 3, 2023 4:05 PM", ny)).toBe("2023-01-03T21:05:00.000Z");
    expect(parseClock("25/12/2022 18:00", "Europe/Brussels")).toBe("2022-12-25T17:00:00.000Z");
  });
  test("ambigu ou incomplet : rien plutôt qu'une date devinée", () => {
    expect(parseClock("03/04/2023 09:31", ny)).toBeNull();
    expect(parseClock("09:31:05", ny)).toBeNull();
    expect(parseClock("Loading…", ny)).toBeNull();
  });
});
