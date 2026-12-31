import type { Trade } from "../../src/domain/trade";

let id = 0;
/** Un trade minimal, tel que l'import CSV le produit. */
export function rowToExample(
  date: string,
  entryTime: string,
  exitTime: string,
  pnl: number,
): Trade {
  return {
    id: `t${id++}`,
    date,
    symbol: "NQ",
    direction: "long",
    pnl,
    riskAmount: 0,
    rMultiple: 0,
    strategy: "Other",
    mistakes: [],
    setupQuality: 3,
    notes: "",
    screenshots: [],
    entryTime,
    exitTime,
    confluences: [],
    confidence: 50,
  };
}
