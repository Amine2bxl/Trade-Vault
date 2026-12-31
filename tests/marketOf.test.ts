import { describe, expect, test } from "bun:test";
import { marketOf } from "@/domain/futuresContracts";
import { analyticsInsights } from "@/domain/analyticsInsights";
import type { Trade } from "@/app/types";

describe("un marché, plusieurs écritures", () => {
  test("les échéances d'un même contrat se regroupent, le micro reste à part", () => {
    for (const s of ["MNQ", "MNQZ5", "mnqh6", "CME_MINI:MNQ1!", "MNQ DEC25"])
      expect(marketOf(s)).toBe("MNQ");
    expect(marketOf("NQZ5")).toBe("NQ");
    expect(marketOf("EUR/USD")).toBe("EURUSD");
    expect(marketOf("FX:EURUSD")).toBe("EURUSD");
  });

  test("un CFD ou une action gardent leur nom ; rien reste rien", () => {
    expect(marketOf("CAPITALCOM:US100")).toBe("US100");
    expect(marketOf("BRK.B")).toBe("BRK.B");
    expect(marketOf("  ")).toBeNull();
    expect(marketOf(undefined)).toBeNull();
  });

  test("le meilleur marché additionne ses échéances", () => {
    const trade = (symbol: string, i: number) =>
      ({
        id: `${i}`,
        date: "2026-10-01",
        symbol,
        pnl: 10,
        strategy: "ORB",
        entryTime: "",
      }) as Trade;
    const trades = ["NQZ5", "NQH6", "NQ1!", "NQ", "CME_MINI:NQ1!"].map(trade);
    expect(analyticsInsights(trades).symbol.best).toMatchObject({ key: "NQ", count: 5 });
  });
});
