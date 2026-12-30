import { describe, expect, test } from "bun:test";
import { pnlToKeep, resolveTradeResult } from "../src/domain/tradeResult";

describe("résultat d'un trade saisi à la main", () => {
  test("par le R : le montant suit le risque", () => {
    expect(resolveTradeResult(200, "2", "")).toEqual({ pnl: 400, r: 2 });
    expect(resolveTradeResult(200, "-1", "")).toEqual({ pnl: -200, r: -1 });
    expect(resolveTradeResult(200, "", "")).toEqual({ pnl: 0, r: 0 });
  });

  test("par le montant : il fait foi au centime, le R s'en déduit", () => {
    expect(resolveTradeResult(170, "", "100")).toEqual({ pnl: 100, r: 0.5882 });
    expect(resolveTradeResult(200, "5", "-50.25")).toEqual({ pnl: -50.25, r: -0.2512 });
  });

  test("sans risque connu, le montant reste et le R vaut 0", () => {
    expect(resolveTradeResult(0, "2", "120")).toEqual({ pnl: 120, r: 0 });
  });

  test("une saisie en cours (« - ») n'est pas un montant", () => {
    expect(resolveTradeResult(200, "1", "-")).toEqual({ pnl: 200, r: 1 });
  });

  test("rouvrir un trade ne change pas son montant", () => {
    const trade = { pnl: 100, riskAmount: 170, rMultiple: 0.5882 };
    const kept = pnlToKeep(trade);
    expect(resolveTradeResult(trade.riskAmount, String(trade.rMultiple), kept).pnl).toBe(100);
    expect(pnlToKeep({ pnl: 400, riskAmount: 200, rMultiple: 2 })).toBe("");
  });
});
