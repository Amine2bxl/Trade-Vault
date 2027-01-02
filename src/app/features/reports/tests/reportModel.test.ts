import { describe, expect, test } from "bun:test";
import { buildMonthlyReport } from "@/domain/monthlyReport";
import type { Trade } from "@/app/types";
import { dayScale, matchesReport, monthWeeks, railMonths, railYears } from "../reportModel";

const trade = (date: string, pnl: number) =>
  ({ id: `${date}${pnl}`, date, pnl, strategy: "ORB", mistakes: [], tags: [] }) as unknown as Trade;

describe("la frise de l'année", () => {
  test("chaque mois a un seul état, et un rapport l'emporte sur un mois à générer", () => {
    const months = railMonths(
      2026,
      [
        { month: "2026-09", live: false, pnl: -120, trades: 6 },
        { month: "2026-12", live: true, pnl: 80, trades: 3 },
      ],
      ["2026-10", "2026-09"],
      new Map([
        ["2026-09", 9],
        ["2026-10", 14],
      ]),
    );
    expect(months).toHaveLength(12);
    expect(months[8]).toEqual({ month: "2026-09", state: "archived", pnl: -120, trades: 6 });
    expect(months[9]).toEqual({ month: "2026-10", state: "missing", pnl: null, trades: 14 });
    expect(months[11].state).toBe("live");
    expect(months[0]).toEqual({ month: "2026-01", state: "empty", pnl: null, trades: 0 });
  });

  test("les années viennent des mois, sans doublon et dans l'ordre", () => {
    expect(railYears(["2026-01", "2024-12", "2026-07"])).toEqual([2024, 2026]);
  });
});

describe("le mois jour par jour", () => {
  test("tous les jours du mois sont là, février et mois de 31 jours compris", () => {
    const count = (m: string) => monthWeeks(m, []).reduce((n, w) => n + w.days.length, 0);
    expect(count("2026-02")).toBe(28);
    expect(monthWeeks("2026-02", [])).toHaveLength(4);
    expect(count("2028-02")).toBe(29);
    expect(count("2026-12")).toBe(31);
    expect(monthWeeks("2026-12", [])[4].days).toHaveLength(3);
  });

  test("les semaines donnent les mêmes sommes que le rapport", () => {
    const trades = [
      trade("2026-10-01", 100.1),
      trade("2026-10-01", -40.05),
      trade("2026-10-07", 10),
      trade("2026-10-08", -75),
      trade("2026-10-31", 33.33),
      trade("2026-09-30", 999),
    ];
    const month = trades.filter((t) => t.date.startsWith("2026-10"));
    const report = buildMonthlyReport("2026-10", month, [], 0);
    const weeks = monthWeeks("2026-10", trades);
    const traded = weeks.filter((w) => w.trades > 0);
    expect(traded.map(({ week, pnl, trades: n }) => ({ week, pnl, trades: n }))).toEqual(
      report.weekly,
    );
    expect(matchesReport(weeks, report)).toBe(true);
  });

  test("gains et pertes partagent une échelle qui remplit la hauteur", () => {
    const weeks = monthWeeks("2026-10", [trade("2026-10-02", 300), trade("2026-10-09", -100)]);
    expect(dayScale(weeks)).toEqual({ zero: 75, perCent: 0.25 });
    expect(dayScale(monthWeeks("2026-10", [trade("2026-10-02", -80)])).zero).toBe(0);
    expect(dayScale(monthWeeks("2026-10", []))).toEqual({ zero: 50, perCent: 0 });
  });

  test("un autre périmètre est reconnu, même quand le total tombe juste", () => {
    const weeks = monthWeeks("2026-10", [trade("2026-10-02", 50)]);
    expect(matchesReport(weeks, { totalPnl: 50, trades: 1 })).toBe(true);
    expect(matchesReport(weeks, { totalPnl: 50, trades: 2 })).toBe(false);
    expect(matchesReport(weeks, { totalPnl: 49, trades: 1 })).toBe(false);
  });
});
