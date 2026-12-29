import { describe, expect, test } from "bun:test";
import {
  edgeRows,
  monthBuckets,
  niceStep,
  resultDots,
  rhythmRow,
  sessionGrid,
  signedScale,
  sortEdgeRows,
} from "../src/app/features/analytics/statsModel";
import { computeStats } from "../src/domain/tradeCalcs";
import { marketOf } from "../src/domain/futuresContracts";
import { previewTrades } from "../src/app/utils/previewTrades";

const seedTrades = previewTrades();

const pnls = (...values: number[]) => values.map((pnl) => ({ pnl }));
const total = (columns: { count: number }[]) => columns.reduce((n, c) => n + c.count, 0);

describe("d'où vient le P&L", () => {
  for (const [nom, keyOf] of [
    ["setup", (t: (typeof seedTrades)[number]) => t.strategy],
    ["marché", (t: (typeof seedTrades)[number]) => marketOf(t.symbol)],
    ["sens", (t: (typeof seedTrades)[number]) => t.direction],
  ] as const) {
    test(`par ${nom}, les lignes redonnent exactement le total de la page`, () => {
      const rows = edgeRows(seedTrades, keyOf);
      expect(rows.reduce((s, r) => s + r.pnl, 0)).toBeCloseTo(computeStats(seedTrades).totalPnl, 6);
      expect(total(rows)).toBe(seedTrades.length);
    });
  }

  test("sous cinq trades décidés, le total reste et les taux se taisent", () => {
    const [row] = edgeRows(seedTrades.slice(0, 3), () => "un seul groupe");
    expect(row.count).toBe(3);
    expect(row.pnl).toBeCloseTo(
      seedTrades.slice(0, 3).reduce((s, t) => s + t.pnl, 0),
      6,
    );
    expect(row.winRate).toBeNull();
    expect(row.profitFactor).toBeNull();
    expect(row.avgR).toBeNull();
  });

  test("trié par une mesure, une ligne sans mesure reste en bas", () => {
    const base = { count: 1, pnl: 0, expectancy: 0, profitFactor: null, avgR: null };
    const rows = sortEdgeRows(
      [
        { ...base, key: "sans", winRate: null, pnl: 900 },
        { ...base, key: "bas", winRate: 0.2 },
        { ...base, key: "haut", winRate: 0.7 },
      ],
      "winRate",
    );
    expect(rows.map((r) => r.key)).toEqual(["haut", "bas", "sans"]);
  });
});

describe("chaque trade est un point", () => {
  test("aucun trade n'est perdu, gains et pertes restent de leur côté", () => {
    const { columns } = resultDots(seedTrades);
    const s = computeStats(seedTrades);
    const of = (side: number) => total(columns.filter((c) => c.side === side));
    expect([of(-1), of(0), of(1)]).toEqual([s.losses, s.breakEven, s.wins]);
  });

  test("les colonnes se suivent sans trou, des pertes vers les gains", () => {
    const { columns, step } = resultDots(pnls(-120, -40, 0, 30, 90, 210));
    const bounds = columns.map((c) => Math.min(c.from, c.to));
    expect(bounds).toEqual([...bounds].sort((a, b) => a - b));
    for (const c of columns.filter((c) => c.side !== 0))
      expect(Math.abs(c.to - c.from)).toBeCloseTo(step, 9);
  });

  test("un montant posé sur une borne va dans la colonne qui la nomme", () => {
    const { columns, step } = resultDots(pnls(100, 200, 300, 400));
    for (const v of [100, 200, 300, 400]) {
      const col = columns.find((c) => v > c.from + 1e-9 && v <= c.to + 1e-9);
      expect(col?.count).toBeGreaterThan(0);
    }
    expect(step).toBeGreaterThan(0);
  });

  test("un résultat hors norme n'écrase pas l'échelle : il va au bord, signalé", () => {
    const values = [...Array.from({ length: 99 }, (_, i) => 10 + i), 50_000];
    const { columns } = resultDots(pnls(...values));
    const last = columns.at(-1)!;
    expect(last.open).toBe(true);
    expect(last.to).toBeLessThan(500);
    expect(total(columns)).toBe(100);
  });

  test("une grande série tient : un point vaut alors plusieurs trades", () => {
    const { perDot, rows, columns } = resultDots(
      pnls(...Array.from({ length: 5000 }, (_, i) => ((i * 37) % 400) - 200)),
      { maxRows: 12 },
    );
    expect(perDot).toBeGreaterThan(1);
    expect(rows).toBeLessThanOrEqual(12);
    expect(total(columns)).toBe(5000);
  });

  test("rien à dessiner : aucune colonne, aucun calcul impossible", () => {
    expect(resultDots([])).toMatchObject({ columns: [], perDot: 1, rows: 0 });
    expect(resultDots(pnls(0, 0)).columns).toEqual([
      { from: 0, to: 0, side: 0, count: 2, open: false },
    ]);
  });
});

describe("les échelles", () => {
  test("le pas est rond et jamais plus petit que demandé", () => {
    for (const raw of [0.3, 1, 7, 18, 23, 51, 240, 999]) {
      const step = niceStep(raw);
      expect(step).toBeGreaterThanOrEqual(raw * (1 - 1e-6));
      expect(["1", "2", "25", "5"]).toContain(String(step).replace(/[.0]/g, ""));
    }
  });

  test("sans perte, le zéro est tout en bas", () => {
    expect(signedScale([10, 30])).toEqual({ up: 1, down: 0, top: 30 });
    expect(signedScale([-10, 30])).toEqual({ up: 0.75, down: 0.25, top: 40 });
    expect(signedScale([])).toEqual({ up: 1, down: 0, top: 1 });
  });
});

describe("quand vient le P&L", () => {
  test("les mois se suivent et redonnent le total", () => {
    const months = monthBuckets(seedTrades);
    const keys = months.map(([k]) => k);
    expect(keys).toEqual([...keys].sort());
    expect(months.reduce((s, [, b]) => s + b.pnl, 0)).toBeCloseTo(
      computeStats(seedTrades).totalPnl,
      6,
    );
  });

  test("une colonne garde son montant et tait son taux sous cinq trades décidés", () => {
    const bucket = { pnl: 120.456, count: 5, wins: 3, breakEven: 1 };
    expect(rhythmRow("9", "9h", bucket)).toEqual({
      key: "9",
      label: "9h",
      pnl: 120.46,
      trades: 5,
      winRate: null,
    });
    expect(rhythmRow("9", "9h", { ...bucket, count: 6 }).winRate).toBe(60);
  });

  test("la grille ne compte que les trades dont la session est connue", () => {
    const grid = sessionGrid(seedTrades);
    const cells = Object.values(grid.cells);
    expect(total(cells)).toBe(Object.values(grid.byDay).reduce((a, b) => a + b, 0));
    expect(total(cells)).toBeLessThanOrEqual(seedTrades.length);
    expect(grid.top).toBe(Math.max(...cells.map((c) => Math.abs(c.pnl))));
  });
});
