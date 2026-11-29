import { describe, expect, test } from "bun:test";
import {
  allocate,
  safeId,
  tradeLegs,
  type Execution,
  type LevelEvent,
  type PnlEvent,
} from "../src/modules/platforms/executions";
import { positionFigures } from "../src/modules/platforms/snapshot";

/**
 * UN TRADE PAR ORDRE D'ENTRÉE — les scénarios d'exécution de la mission,
 * contre le moteur pur partagé par l'extension et le serveur.
 */

let seq = 0;
const t0 = Date.parse("2023-03-14T13:30:00Z");
const at = (sec: number) => new Date(t0 + sec * 1000).toISOString();
const fill = (
  id: string,
  orderId: string,
  side: "buy" | "sell",
  quantity: number,
  price: number,
  sec: number,
  extra: Partial<Execution> = {},
): Execution => ({
  id,
  orderId,
  symbol: "NQ",
  side,
  quantity,
  price,
  at: at(sec),
  seq: seq++,
  source: "dom",
  ...extra,
});
const qty = (fs: { quantity: number }[]) => fs.reduce((s, f) => s + f.quantity, 0);

describe("un trade par ordre d'entrée", () => {
  test("un ordre, un fill : un trade ouvert, puis clos par sa sortie", () => {
    const opened = allocate([fill("f1", "A", "buy", 1, 12000, 0)]);
    expect(opened.trades).toHaveLength(1);
    expect(opened.trades[0]).toMatchObject({ id: "A", status: "open", openQuantity: 1 });
    const closed = allocate([
      fill("f1", "A", "buy", 1, 12000, 0),
      fill("f2", "X", "sell", 1, 12010, 60),
    ]);
    expect(closed.trades[0]).toMatchObject({ status: "closed", openQuantity: 0, closedAt: at(60) });
  });

  test("un ordre, plusieurs fills partiels : UN trade, quantité et prix moyen de l'ordre", () => {
    const r = allocate([fill("f1", "A", "buy", 1, 12000, 0), fill("f2", "A", "buy", 2, 12003, 1)]);
    expect(r.trades).toHaveLength(1);
    expect(r.trades[0].entryQuantity).toBe(3);
    const fig = positionFigures("long", tradeLegs(r.trades[0]));
    expect(fig.avgEntryPrice).toBe(12002);
  });

  test("l'exemple de la mission : A (2 @ 20 000) et B (1 @ 20 010) restent indépendants", () => {
    const r = allocate([
      fill("a1", "A", "buy", 2, 20000, 0),
      fill("b1", "B", "buy", 1, 20010, 10),
      fill("x1", "X1", "sell", 2, 20030, 20),
      fill("x2", "X2", "sell", 1, 20040, 30),
    ]);
    const [a, b] = r.trades;
    expect(r.trades).toHaveLength(2);
    expect(a).toMatchObject({ id: "A", status: "closed", entryQuantity: 2 });
    expect(b).toMatchObject({ id: "B", status: "closed", entryQuantity: 1 });
    expect(positionFigures("long", tradeLegs(a)).grossPoints).toBe(60);
    expect(positionFigures("long", tradeLegs(b)).grossPoints).toBe(30);
  });

  test("deux trades ouverts en même temps sur le même instrument", () => {
    const r = allocate([fill("a1", "A", "buy", 1, 100, 0), fill("b1", "B", "buy", 1, 101, 1)]);
    expect(r.trades.map((t) => [t.id, t.status, t.openQuantity])).toEqual([
      ["A", "open", 1],
      ["B", "open", 1],
    ]);
  });

  test("une sortie répartie sur plusieurs trades, en FIFO", () => {
    const r = allocate([
      fill("a1", "A", "buy", 2, 100, 0),
      fill("b1", "B", "buy", 1, 101, 1),
      fill("x1", "X", "sell", 3, 105, 2),
    ]);
    expect(r.trades.every((t) => t.status === "closed")).toBe(true);
    expect(qty(r.trades[0].exits)).toBe(2);
    expect(qty(r.trades[1].exits)).toBe(1);
    // Jamais la même quantité allouée deux fois.
    expect(qty(r.trades.flatMap((t) => t.exits))).toBe(3);
  });

  test("plusieurs sorties sur un trade, clôture partielle puis complète", () => {
    const partial = allocate([
      fill("a1", "A", "buy", 2, 100, 0),
      fill("x1", "X1", "sell", 1, 104, 5),
    ]);
    expect(partial.trades[0]).toMatchObject({ status: "open", openQuantity: 1 });
    const full = allocate([
      fill("a1", "A", "buy", 2, 100, 0),
      fill("x1", "X1", "sell", 1, 104, 5),
      fill("x2", "X2", "sell", 1, 106, 9),
    ]);
    expect(full.trades[0]).toMatchObject({ status: "closed", exitOrderIds: ["X1", "X2"] });
    expect(positionFigures("long", tradeLegs(full.trades[0])).avgExitPrice).toBe(105);
  });

  test("retournement : la clôture et la nouvelle position ne se mélangent pas", () => {
    const r = allocate([fill("a1", "A", "buy", 1, 100, 0), fill("x1", "X", "sell", 3, 99, 5)]);
    expect(r.trades).toHaveLength(2);
    expect(r.trades[0]).toMatchObject({ id: "A", direction: "long", status: "closed" });
    expect(r.trades[1]).toMatchObject({ direction: "short", status: "open", openQuantity: 2 });
    // Un fill de plus du même ordre rejoint la position retournée.
    const more = allocate([
      fill("a1", "A", "buy", 1, 100, 0),
      fill("x1", "X", "sell", 3, 99, 5),
      fill("x1b", "X", "sell", 1, 98.5, 6),
    ]);
    expect(more.trades).toHaveLength(2);
    expect(more.trades[1].entryQuantity).toBe(3);
  });

  test("un fill reçu deux fois ne compte qu'une fois", () => {
    const f = fill("a1", "A", "buy", 1, 100, 0);
    const r = allocate([f, { ...f, seq: 99 }, fill("x1", "X", "sell", 1, 101, 5)]);
    expect(r.duplicates).toBe(1);
    expect(r.trades[0]).toMatchObject({ entryQuantity: 1, status: "closed" });
  });

  test("événements dans le désordre : même résultat que dans l'ordre", () => {
    const list = [
      fill("a1", "A", "buy", 2, 100, 0),
      fill("b1", "B", "buy", 1, 101, 10),
      fill("x1", "X1", "sell", 2, 103, 20),
      fill("x2", "X2", "sell", 1, 104, 30),
    ];
    const shuffled = [list[3], list[1], list[0], list[2]];
    expect(allocate(shuffled).trades).toEqual(allocate(list).trades);
  });

  test("même instant, même contenu, identités différentes : deux fills distincts", () => {
    const r = allocate([fill("f1", "A", "buy", 1, 100, 0), fill("f2", "B", "buy", 1, 100, 0)]);
    expect(r.trades).toHaveLength(2);
  });

  test("lien explicite de la plateforme : la sortie ferme le trade désigné, pas le plus ancien", () => {
    const r = allocate([
      fill("a1", "A", "buy", 1, 100, 0),
      fill("b1", "B", "buy", 1, 101, 1),
      fill("x1", "X", "sell", 1, 105, 2, { closesOrderId: "B" }),
    ]);
    expect(r.trades.find((t) => t.id === "B")?.status).toBe("closed");
    expect(r.trades.find((t) => t.id === "A")?.status).toBe("open");
  });

  test("une sortie sans trade ouvert, que la plateforme dit « de clôture » : gardée, signalée", () => {
    const r = allocate([fill("x1", "X", "sell", 1, 100, 0, { intent: "close" })]);
    expect(r.trades).toHaveLength(0);
    expect(r.unmatched.map((e) => e.id)).toEqual(["x1"]);
  });
});

describe("niveaux et P&L rattachés au BON trade", () => {
  const level = (
    kind: "stop" | "target",
    price: number,
    sec: number,
    extra: Partial<LevelEvent> = {},
  ): LevelEvent => ({
    symbol: "NQ",
    kind,
    price,
    at: at(sec),
    seq: seq++,
    source: "dom",
    ...extra,
  });
  const two = [fill("a1", "A", "buy", 1, 100, 0), fill("b1", "B", "buy", 1, 110, 60)];

  test("bracket posé avec l'entrée B : stop initial de B seulement", () => {
    const r = allocate(two, [level("stop", 105, 61)]);
    expect(r.trades[1].initialStopLoss).toBe(105);
    expect(r.trades[0].initialStopLoss).toBeNull();
  });

  test("stop de position (loin de toute entrée) : tous les trades ouverts", () => {
    const r = allocate(two, [level("stop", 95, 120)]);
    expect(r.trades.map((t) => t.currentStopLoss)).toEqual([95, 95]);
  });

  test("stop lié par la plateforme : le trade désigné seulement", () => {
    const r = allocate(two, [level("stop", 97, 120, { linkedOrderId: "A" })]);
    expect(r.trades.map((t) => t.currentStopLoss)).toEqual([97, null]);
  });

  test("le stop INITIAL reste, le stop COURANT suit", () => {
    const r = allocate([two[0]], [level("stop", 95, 1), level("stop", 98, 30)]);
    expect(r.trades[0]).toMatchObject({ initialStopLoss: 95, currentStopLoss: 98 });
  });

  const pnl = (value: number, sec: number): PnlEvent => ({
    symbol: "NQ",
    pnl: value,
    at: at(sec),
    seq: seq++,
    source: "dom",
  });

  test("P&L annoncé après une sortie qui ferme UN trade : appliqué à ce trade", () => {
    const r = allocate(
      [fill("a1", "A", "buy", 1, 100, 0), fill("x1", "X", "sell", 1, 101, 5)],
      [],
      [pnl(19.5, 6)],
    );
    expect(r.trades[0].announcedPnl).toBe(19.5);
  });

  test("P&L annoncé après une sortie qui ferme DEUX trades : ambigu, jamais réparti au hasard", () => {
    const r = allocate([...two, fill("x1", "X", "sell", 2, 120, 90)], [], [pnl(300, 91)]);
    expect(r.ambiguousPnl).toBe(1);
    expect(r.trades.map((t) => t.announcedPnl)).toEqual([null, null]);
  });
});

describe("identités", () => {
  test("un identifiant hors contrat devient sûr et reste déterministe", () => {
    expect(safeId("Order #42/7")).toBe("Order__42_7");
    expect(safeId("x".repeat(200))).toBe(safeId("x".repeat(200)));
    expect(safeId("x".repeat(200)).length).toBeLessThanOrEqual(120);
  });
  test("les exécutions d'un trade forment un relevé valide : à plat → à plat", () => {
    const r = allocate([fill("a1", "A", "buy", 2, 100, 0), fill("x1", "X", "sell", 3, 101, 0)]);
    const legs = tradeLegs(r.trades[0]);
    expect(legs.map((l) => l.side)).toEqual(["buy", "sell"]);
    const fig = positionFigures("long", legs);
    expect(fig.openQuantity).toBe(0);
    expect(fig.crossesZero).toBe(false);
  });
});

import { validateSnapshot } from "../src/modules/platforms/snapshot";
import { initialRiskOf, positionToTradeRows } from "../src/modules/platforms/toTrade";
import type { PositionSnapshot } from "../src/modules/platforms/types";

describe("un trade du moteur est un relevé valide pour le serveur", () => {
  const r = allocate([
    fill("a1", "A", "buy", 1, 12000, 0),
    fill("a2", "A", "buy", 1, 12002, 1),
    fill("b1", "B", "buy", 1, 12010, 30),
    fill("x1", "X", "sell", 3, 12020, 60),
  ]);
  const snap = (i: number, extra: Partial<PositionSnapshot> = {}): PositionSnapshot => ({
    platform: "app.example.com",
    externalId: r.trades[i].id,
    sessionId: "app.example.com:2023-03-14",
    revision: 1,
    status: r.trades[i].status,
    symbol: "NQ",
    direction: "long",
    sourceTimezone: "America/New_York",
    legs: tradeLegs(r.trades[i]),
    initialStopLoss: 11990,
    observedAt: "2026-11-29T10:00:00.000Z",
    model: "entry_order",
    entryOrderId: r.trades[i].id,
    provenance: { entryPrice: "dom", netPnl: "calculated" },
    discrepancies: [
      { field: "netPnl", kept: 398, keptSource: "dom", other: 400, otherSource: "calculated" },
    ],
    ...extra,
  });

  test("validé avec son modèle, sa provenance, ses écarts", () => {
    const v = validateSnapshot(snap(0));
    expect(v.ok).toBe(true);
    if (v.ok) {
      expect(v.value.model).toBe("entry_order");
      expect(v.value.provenance).toEqual({ entryPrice: "dom", netPnl: "calculated" });
    }
  });

  test("provenance ou écart hors liste : refusé, jamais « à peu près »", () => {
    expect(validateSnapshot(snap(0, { provenance: { entryPrice: "guess" } as never })).ok).toBe(
      false,
    );
    expect(validateSnapshot(snap(0, { provenance: { color: "dom" } as never })).ok).toBe(false);
    expect(validateSnapshot(snap(0, { model: "bundle" as never })).ok).toBe(false);
  });

  test("risque de l'ordre ENTIER (2 fills au prix moyen), pas du premier fill seul", () => {
    // NQ : 20 $ le point. Entrée moyenne 12 001, stop 11 990 → 11 pts × 2 × 20 $.
    expect(initialRiskOf(snap(0))).toBe(440);
    // Position historique : la première entrée seule (10 pts × 1 × 20 $).
    expect(initialRiskOf(snap(0, { model: "position" }))).toBe(200);
  });

  test("deux trades, deux lignes de journal, P&L chacun le sien", () => {
    const a = positionToTradeRows(snap(0));
    const b = positionToTradeRows(snap(1, { initialStopLoss: null }));
    expect(a.ok && b.ok).toBe(true);
    if (a.ok && b.ok) {
      expect(a.update.pnl).toBe((12020 - 12001) * 2 * 20);
      expect(b.update.pnl).toBe((12020 - 12010) * 20);
      expect(b.update.risk_amount).toBe(0);
      expect(a.insert.external_id).not.toBe(b.insert.external_id);
    }
  });
});
