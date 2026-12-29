import { describe, expect, test } from "bun:test";
import { fanScale, sliceAt, streakBins } from "../src/app/features/monte-carlo/monteCarloViz";
import {
  historicalModel,
  plannedModel,
  projectStrategy,
  strategyEdge,
  type StrategyConfig,
} from "../src/modules/probability/strategy";

/**
 * Ce que le laboratoire Monte Carlo affiche est calculé, jamais plafonné.
 *
 * Lot 6 : l'ancien moteur (`monteCarloEngine`) est retiré ; les garanties du
 * lot 0 sur le profit factor portent désormais sur le moteur monté
 * (`strategyEdge`, lu par `StrategyDetails`).
 */

const CONFIG: StrategyConfig = {
  balance: 10_000,
  risk: 100,
  trades: 60,
  perDay: 2,
  extraCost: 0,
  target: 1000,
  lossLimit: 600,
  dailyLimit: 0,
  drawdownType: "static",
  seed: 7,
};
const projection = projectStrategy(
  plannedModel({ winRate: 0.45, avgWinR: 1.6, avgLossR: 1, breakEvenRate: 0.1 }),
  CONFIG,
);
const last = projection.points.length - 1;
/** Un cadre assez large pour ne rogner aucune trajectoire. */
const WIDE = { top: 100_000, bottom: -100_000 };
const total = (s: ReturnType<typeof sliceAt>) =>
  s.bins.reduce((n, b) => n + b.gain + b.neutral + b.loss, 0);

describe("Monte-Carlo : ce que le graphe montre est calculé", () => {
  test("la tranche finale donne les probabilités du moteur", () => {
    const capital = sliceAt(projection, "capital", last, WIDE, 40);
    expect(total(capital)).toBe(projection.runs);
    expect(capital.share).toBeCloseTo(projection.profitProbability, 10);
    const objective = sliceAt(projection, "objective", last, WIDE, 40);
    expect(objective.share).toBeCloseTo(projection.passProbability, 10);
    const failed = objective.bins.reduce((n, b) => n + b.loss, 0) / projection.runs;
    expect(failed).toBeCloseTo(projection.failProbability, 10);
  });

  test("au départ, toutes les trajectoires sont au capital : ni gain ni perte", () => {
    const s = sliceAt(projection, "capital", 0, WIDE, 40);
    expect(s.share).toBe(0);
    expect(s.peak).toBe(projection.runs);
    expect(s.bins.every((b) => b.gain === 0 && b.loss === 0)).toBe(true);
  });

  test("une trajectoire hors cadre est rognée, pas rangée au bord", () => {
    const s = sliceAt(projection, "capital", last, { top: 10_100, bottom: 9_900 }, 4);
    expect(total(s)).toBeLessThan(projection.runs);
    // La part ne dépend pas du cadre : elle compte les 10 000 trajectoires.
    expect(s.share).toBeCloseTo(projection.profitProbability, 10);
  });

  test("un repli se lit vers le bas et la perte admise sépare les tons", () => {
    const range = fanScale(
      projection.drawdowns.map((b) => b.p95),
      "drawdown",
    );
    expect(range.top).toBe(0);
    expect(range.bottom).toBeGreaterThan(0);
    const s = sliceAt(projection, "drawdown", last, WIDE, 2000);
    for (const b of s.bins) {
      if (b.loss) expect(b.to).toBeGreaterThanOrEqual(CONFIG.lossLimit);
      if (b.neutral) expect(b.from).toBeLessThan(CONFIG.lossLimit);
      expect(b.gain).toBe(0);
    }
  });

  test("l'axe des montants a des paliers ronds et réguliers", () => {
    const { ticks, top, bottom } = fanScale([8_812, 10_000, 17_900], "capital");
    expect(ticks[0]).toBe(bottom);
    expect(ticks.at(-1)).toBe(top);
    const step = ticks[1] - ticks[0];
    expect(ticks.every((v, i) => i === 0 || v - ticks[i - 1] === step)).toBe(true);
    expect(ticks.every((v) => v % 500 === 0)).toBe(true);
  });

  test("les séries de pertes gardent leur queue dans la dernière classe", () => {
    const bars = streakBins([2, 2, 3, 9], 4);
    expect(bars.map((b) => b.label)).toEqual(["2", "3", "4", "5+"]);
    expect(bars.map((b) => b.probability)).toEqual([50, 25, 0, 25]);
    expect(streakBins([])).toEqual([]);
  });
});

describe("Lot 0 — intégrité du profit factor (moteur canonique)", () => {
  test("sans perte observée, le profit factor est inconnu — pas 99", () => {
    const m = historicalModel([
      { pnl: 200, rMultiple: 2 },
      { pnl: 100, rMultiple: 1 },
    ]);
    expect(strategyEdge(m, 100, 0).netProfitFactor).toBeNull();
  });

  test("un scénario n'utilise jamais de plafond fabriqué", () => {
    const pf = (winRate: number) =>
      strategyEdge(plannedModel({ winRate, avgWinR: 2, avgLossR: 1, breakEvenRate: 0 }), 100, 0)
        .netProfitFactor;
    expect(pf(1)).toBeNull();
    expect(pf(0.5)).toBeCloseTo(2);
    expect(pf(0.99)).toBeCloseTo(198);
  });

  test("le profit factor reste exact, y compris au-delà de 99", () => {
    const pf = (values: [number, number][]) =>
      strategyEdge(historicalModel(values.map(([pnl, rMultiple]) => ({ pnl, rMultiple }))), 100, 0)
        .netProfitFactor;
    expect(
      pf([
        [500, 5],
        [-300, -3],
      ]),
    ).toBeCloseTo(5 / 3);
    expect(
      pf([
        [120, 1.2],
        [-1, -0.01],
      ]),
    ).toBeCloseTo(120);
  });
});
