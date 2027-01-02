import { isBreakEven, measuredR, type Trade, type TradeStats } from "./trade";
import { computeStats } from "./tradeCalcs";
import { compareChronological } from "./tradeOrder";
import { computeDrawdown, type DrawdownSeries } from "./journalAnalytics";
import { chronological } from "./journalAnalyticsBehavior";

/* ── Risque ───────────────────────────────────────────────────────────────── */

export interface RiskStats {
  stats: TradeStats;
  drawdown: DrawdownSeries;
  riskCoverage: number;
  avgRisk: number | null;
  medianRisk: number | null;
  maxRisk: number | null;
  totalRisk: number;
  heatCoverage: number;
  heatCount: number;
  avgMfe: number | null;
  avgMae: number | null;
  mfeCapture: number | null;
  longestLossStreak: number;
  worstDay: { date: string; pnl: number } | null;
  bestDay: { date: string; pnl: number } | null;
  greenDays: number;
  redDays: number;
  tradingDays: number;
}

export function computeRiskStats(trades: readonly Trade[], startingBalance = 0): RiskStats {
  const stats = computeStats([...trades]);
  const drawdown = computeDrawdown(stats.equityCurve, startingBalance);

  const risks: number[] = [];
  let riskCoverage = 0;
  for (const t of trades) {
    if (measuredR(t) !== null && Number.isFinite(t.riskAmount) && t.riskAmount > 0) {
      risks.push(t.riskAmount);
      riskCoverage += 1;
    }
  }
  risks.sort((a, b) => a - b);
  const totalRisk = risks.reduce((s, v) => s + v, 0);
  const avgRisk = risks.length ? totalRisk / risks.length : null;
  const medianRisk = risks.length
    ? risks.length % 2
      ? risks[(risks.length - 1) / 2]
      : (risks[risks.length / 2 - 1] + risks[risks.length / 2]) / 2
    : null;
  const maxRisk = risks.length ? risks[risks.length - 1] : null;

  let mfeSum = 0;
  let maeSum = 0;
  let mfeCount = 0;
  let maeCount = 0;
  let pnlWithMfe = 0;
  let mfeTotal = 0;
  let heatCoverage = 0;
  for (const t of trades) {
    const hasMfe = t.mfe !== null && t.mfe !== undefined && Number.isFinite(t.mfe);
    const hasMae = t.mae !== null && t.mae !== undefined && Number.isFinite(t.mae);
    if (hasMfe || hasMae) heatCoverage += 1;
    if (hasMfe && hasMae) {
      mfeSum += t.mfe as number;
      maeSum += t.mae as number;
      mfeCount += 1;
      maeCount += 1;
      if ((t.mfe as number) > 0) {
        pnlWithMfe += t.pnl;
        mfeTotal += t.mfe as number;
      }
    }
  }

  const ordered = chronological(trades);
  let run = 0;
  let longestLossStreak = 0;
  for (const t of ordered) {
    if (isBreakEven(t)) {
      run = 0;
      continue;
    }
    if (t.pnl < 0) {
      run += 1;
      longestLossStreak = Math.max(longestLossStreak, run);
    } else run = 0;
  }

  const daily = Object.entries(stats.dailyPnl);
  const worstDay = daily.length ? daily.reduce((a, b) => (b[1] < a[1] ? b : a)) : null;
  const bestDay = daily.length ? daily.reduce((a, b) => (b[1] > a[1] ? b : a)) : null;

  return {
    stats,
    drawdown,
    riskCoverage,
    avgRisk: avgRisk !== null ? Math.round(avgRisk * 100) / 100 : null,
    medianRisk: medianRisk !== null ? Math.round(medianRisk * 100) / 100 : null,
    maxRisk: maxRisk !== null ? Math.round(maxRisk * 100) / 100 : null,
    totalRisk: Math.round(totalRisk * 100) / 100,
    heatCoverage,
    heatCount: mfeCount,
    avgMfe: mfeCount > 0 ? Math.round((mfeSum / mfeCount) * 100) / 100 : null,
    avgMae: maeCount > 0 ? Math.round((maeSum / maeCount) * 100) / 100 : null,
    mfeCapture: mfeTotal > 0 ? pnlWithMfe / mfeTotal : null,
    longestLossStreak,
    worstDay: worstDay ? { date: worstDay[0], pnl: Math.round(worstDay[1] * 100) / 100 } : null,
    bestDay: bestDay ? { date: bestDay[0], pnl: Math.round(bestDay[1] * 100) / 100 } : null,
    greenDays: daily.filter(([, v]) => v > 0).length,
    redDays: daily.filter(([, v]) => v < 0).length,
    tradingDays: daily.length,
  };
}

/* ── Score composite « Liquid Score » ─────────────────────────────────────── */

export type ScoreSpokeKey = "winRate" | "profitFactor" | "avgR" | "consistency" | "discipline";

export interface ScoreSpoke {
  key: ScoreSpokeKey;
  label: string;
  /** 0–100, ou 0 sans échantillon. */
  value: number;
  available: boolean;
}

export interface LiquidScore {
  overall: number;
  spokes: ScoreSpoke[];
  weakest: ScoreSpoke;
  hasSample: boolean;
}

const clamp100 = (v: number) => Math.max(0, Math.min(100, v));

export function computeLiquidScore(
  stats: TradeStats,
  consistency: number | null,
  cleanRate: number | null,
): LiquidScore {
  const decided = stats.wins + stats.losses;
  const hasWin = decided > 0;
  const grossProfit = stats.avgWin * stats.wins;
  const grossLoss = Math.abs(stats.avgLoss) * stats.losses;
  const hasPf = stats.profitFactor !== null || (grossProfit > 0 && grossLoss === 0);
  const spokes: ScoreSpoke[] = [
    {
      key: "winRate",
      label: "Win rate",
      value: hasWin ? clamp100(stats.winRate * 100) : 0,
      available: hasWin,
    },
    {
      key: "profitFactor",
      label: "Profit factor",
      value:
        stats.profitFactor !== null
          ? clamp100((stats.profitFactor / 3) * 100)
          : grossProfit > 0 && grossLoss === 0
            ? 100
            : 0,
      available: hasPf,
    },
    {
      key: "avgR",
      label: "Avg R",
      value: stats.avgRR !== null ? clamp100(((stats.avgRR + 1) / 3) * 100) : 0,
      available: stats.rSampleSize > 0,
    },
    {
      key: "consistency",
      label: "Consistency",
      value: consistency !== null ? clamp100(consistency) : 0,
      available: consistency !== null,
    },
    {
      key: "discipline",
      label: "Discipline",
      value: cleanRate !== null ? clamp100(cleanRate * 100) : 0,
      available: cleanRate !== null,
    },
  ];
  const overall = Math.round(spokes.reduce((s, sp) => s + sp.value, 0) / spokes.length);
  const weakest = spokes.reduce((a, b) => (b.value < a.value ? b : a));
  return { overall, spokes, weakest, hasSample: stats.totalTrades > 0 };
}
