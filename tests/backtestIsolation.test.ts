import { describe, expect, test } from "bun:test";
import { loadTradesWithMeta } from "../src/backend/ai-tools/trades";
import { planTransfer } from "../src/app/trading/tradeTransfer";
import { hasMeasuredRisk } from "../src/domain/trade";
import { provenanceFromRow } from "../src/domain/tradeProvenance";
import type { Trade } from "../src/app/types";

/**
 * UN BACKTEST NE SE MÊLE JAMAIS À LA PERFORMANCE RÉELLE.
 *
 * Le compte de backtest isole déjà les statistiques de l'app (elles se
 * calculent par compte). Restent les chemins qui lisent TOUS les comptes —
 * rapport mensuel, Jarvis sans compte actif, motifs — et les transferts entre
 * comptes : ce fichier les verrouille.
 */

function fakeTradesClient(rows: Record<string, unknown>[]) {
  const calls: unknown[][] = [];
  const chain = {
    select: () => chain,
    eq: (...a: unknown[]) => (calls.push(a), chain),
    gte: () => chain,
    lte: () => chain,
    order: () => chain,
    range: async () => ({ data: rows, error: null }),
  };
  // Client factice : seule la chaîne de lecture des trades est fournie.
  return { calls, from: () => chain } as unknown as Parameters<typeof loadTradesWithMeta>[0];
}

const row = (id: string, source: string | null, account: string) => ({
  id,
  account_id: account,
  trade_date: "2023-03-14",
  symbol: "NQ",
  direction: "long",
  pnl: 100,
  risk_amount: 50,
  r_multiple: 2,
  strategy: "Other",
  mistakes: [],
  setup_quality: 3,
  entry_time: "09:31",
  exit_time: "09:45",
  confluences: [],
  confidence: 50,
  mae: null,
  mfe: null,
  broker: null,
  review_pending: false,
  source,
});

describe("isolation des backtests", () => {
  const rows = [row("real-1", "manual", "acc-real"), row("bt-1", "backtest", "acc-bt")];

  test("tous comptes confondus (rapport mensuel, Jarvis sans compte) : backtests écartés", async () => {
    const { trades } = await loadTradesWithMeta(fakeTradesClient(rows), "u1");
    expect(trades.map((t) => t.id)).toEqual(["real-1"]);
  });

  test("sur le compte de backtest lui-même : visibles", async () => {
    const sb = fakeTradesClient([rows[1]]);
    const { trades } = await loadTradesWithMeta(sb, "u1", { accountId: "acc-bt" });
    expect(trades.map((t) => t.id)).toEqual(["bt-1"]);
    expect(trades[0].source).toBe("backtest");
  });

  test("un transfert (copie ou déplacement) n'emporte jamais un backtest", () => {
    const trades = [
      { id: "a", date: "2023-03-14", pnl: 10, source: "manual" },
      { id: "b", date: "2023-03-14", pnl: 20, source: "backtest", platform: "alltra_optimizer" },
    ] as unknown as Trade[];
    for (const mode of ["copy", "move"] as const) {
      const plan = planTransfer(
        trades,
        { mode, targetAccountId: "t", factor: 1, from: null, to: null, skipAlreadyCopied: false },
        new Set(),
        () => "new",
      );
      expect(plan.trades.map((t) => t.copiedFrom ?? t.id)).toEqual(["a"]);
    }
  });

  test("la provenance `backtest` et le risque `platform_stop` se relisent ; ce risque mesure un R une fois relu", () => {
    expect(provenanceFromRow({ source: "backtest", risk_source: "platform_stop" })).toMatchObject({
      source: "backtest",
      riskSource: "platform_stop",
    });
    expect(
      hasMeasuredRisk({
        riskAmount: 200,
        broker: null,
        reviewPending: false,
        riskSource: "platform_stop",
      }),
    ).toBe(true);
    expect(
      hasMeasuredRisk({
        riskAmount: 200,
        broker: null,
        reviewPending: true,
        riskSource: "platform_stop",
      }),
    ).toBe(false);
  });
});
