import { isBreakEven, measuredR, type Trade } from "./trade";
import { compareChronological, verifiedPriorClosedTrade } from "./tradeOrder";
import { bucketTrades, type BucketRow } from "./journalAnalytics";

/* ── Comportement du trader ───────────────────────────────────────────────── */

export interface SequenceStat {
  count: number;
  pnl: number;
  avgPnl: number;
  wins: number;
  decided: number;
  winRate: number | null;
}

export interface SizingStat {
  count: number;
  riskCount: number;
  avgRisk: number | null;
  pnl: number;
}

export interface DayShapeStat {
  days: number;
  pnl: number;
}

export interface TradeNumberStat {
  index: number;
  count: number;
  pnl: number;
  avgPnl: number;
  winRate: number | null;
}

export interface MistakeCost {
  name: string;
  count: number;
  totalPnl: number;
  avgPnl: number;
}

export interface BehaviorSummary {
  cleanRate: number | null;
  cleanCount: number;
  total: number;
  tradingDays: number;
  maxTradesDay: number;
  avgTradesPerDay: number | null;
  afterWin: SequenceStat;
  afterLoss: SequenceStat;
  after2Loss: SequenceStat;
  sizing: {
    first: SizingStat;
    afterWin: SizingStat;
    afterLoss: SizingStat;
    after2Loss: SizingStat;
  };
  dayShapes: {
    greenAllDay: DayShapeStat;
    gaveBack: DayShapeStat;
    cameBack: DayShapeStat;
    redAllDay: DayShapeStat;
  };
  givebackTotal: number;
  tradeNumbers: TradeNumberStat[];
  overtrading: {
    threshold: number | null;
    aboveDays: number;
    abovePnl: number;
    belowDays: number;
    belowPnl: number;
  };
  mistakes: MistakeCost[];
  fees: {
    total: number;
    coverage: number;
    avgPerTrade: number | null;
  };
}

function emptySequence(): SequenceStat {
  return { count: 0, pnl: 0, avgPnl: 0, wins: 0, decided: 0, winRate: null };
}

function pushSequence(seq: SequenceStat, t: Trade) {
  seq.count += 1;
  seq.pnl += t.pnl;
  if (!isBreakEven(t)) {
    seq.decided += 1;
    if (t.pnl > 0) seq.wins += 1;
  }
}

function finalizeSequence(seq: SequenceStat): SequenceStat {
  return {
    ...seq,
    pnl: Math.round(seq.pnl * 100) / 100,
    avgPnl: seq.count > 0 ? Math.round((seq.pnl / seq.count) * 100) / 100 : 0,
    winRate: seq.decided > 0 ? seq.wins / seq.decided : null,
  };
}

function emptySizing(): SizingStat {
  return { count: 0, riskCount: 0, avgRisk: null, pnl: 0 };
}

function pushSizing(stat: SizingStat, t: Trade) {
  stat.count += 1;
  stat.pnl += t.pnl;
  if (Number.isFinite(t.riskAmount) && t.riskAmount > 0) {
    const prev = stat.avgRisk ?? 0;
    stat.riskCount += 1;
    stat.avgRisk = (prev * (stat.riskCount - 1) + t.riskAmount) / stat.riskCount;
  }
}

function finalizeSizing(stat: SizingStat): SizingStat {
  return {
    ...stat,
    pnl: Math.round(stat.pnl * 100) / 100,
    avgRisk:
      stat.riskCount > 0 && stat.avgRisk !== null ? Math.round(stat.avgRisk * 100) / 100 : null,
  };
}

export function chronological(trades: readonly Trade[]): Trade[] {
  return [...trades].sort((a, b) => compareChronological(a, b) || a.id.localeCompare(b.id));
}

export function computeBehavior(trades: readonly Trade[]): BehaviorSummary {
  const ordered = chronological(trades);
  const cleanCount = ordered.filter((t) => (t.mistakes?.length ?? 0) === 0).length;
  const cleanRate = ordered.length > 0 ? cleanCount / ordered.length : null;

  // Regroupement par jour, dans l'ordre de la journée.
  const byDay = new Map<string, Trade[]>();
  for (const t of ordered) {
    const list = byDay.get(t.date) ?? [];
    list.push(t);
    byDay.set(t.date, list);
  }
  const dayEntries = [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b));
  const tradingDays = dayEntries.length;
  const maxTradesDay = dayEntries.reduce((m, [, list]) => Math.max(m, list.length), 0);
  const avgTradesPerDay = tradingDays > 0 ? ordered.length / tradingDays : null;

  const afterWin = emptySequence();
  const afterLoss = emptySequence();
  const after2Loss = emptySequence();
  const sizing = {
    first: emptySizing(),
    afterWin: emptySizing(),
    afterLoss: emptySizing(),
    after2Loss: emptySizing(),
  };

  for (let i = 0; i < ordered.length; i++) {
    const current = ordered[i];
    const prev = verifiedPriorClosedTrade(ordered, i);
    if (i === 0 || (prev === null && current.date !== ordered[i - 1]?.date)) {
      // Premier trade d'une journée : c'est la référence de la sizing ladder.
    }
    if (prev) {
      if (prev.pnl > 0) {
        pushSequence(afterWin, current);
        pushSizing(sizing.afterWin, current);
      } else if (prev.pnl < 0) {
        pushSequence(afterLoss, current);
        pushSizing(sizing.afterLoss, current);
        const prevPrev = verifiedPriorClosedTrade(ordered, i - 1);
        if (prevPrev && prevPrev.pnl < 0) {
          pushSequence(after2Loss, current);
          pushSizing(sizing.after2Loss, current);
        }
      }
    }
  }

  // Formes de journée + sizing du premier trade + numéro du trade dans la journée.
  const shape = {
    greenAllDay: { days: 0, pnl: 0 },
    gaveBack: { days: 0, pnl: 0 },
    cameBack: { days: 0, pnl: 0 },
    redAllDay: { days: 0, pnl: 0 },
  };
  let givebackTotal = 0;
  const tradeNumberAcc = new Map<number, SequenceStat>();
  const avg = avgTradesPerDay ?? 0;
  const threshold = avg > 0 ? Math.max(2, Math.ceil(avg)) : null;
  const overtrading = { threshold, aboveDays: 0, abovePnl: 0, belowDays: 0, belowPnl: 0 };

  for (const [, list] of dayEntries) {
    let running = 0;
    let peak = 0;
    let trough = 0;
    for (let j = 0; j < list.length; j++) {
      running += list[j].pnl;
      if (running > peak) peak = running;
      if (running < trough) trough = running;
      const num = tradeNumberAcc.get(j + 1) ?? emptySequence();
      pushSequence(num, list[j]);
      tradeNumberAcc.set(j + 1, num);
    }
    const close = running;
    const pnl = Math.round(close * 100) / 100;
    if (close > 0 && trough >= -0.005) {
      shape.greenAllDay.days += 1;
      shape.greenAllDay.pnl += close;
    }
    if (peak > 0.005 && close < peak - 0.005) {
      const given = peak - close;
      shape.gaveBack.days += 1;
      shape.gaveBack.pnl += close;
      givebackTotal += given;
    }
    if (trough < -0.005 && close > 0.005) {
      shape.cameBack.days += 1;
      shape.cameBack.pnl += close;
    }
    if (close < -0.005 && peak <= 0.005) {
      shape.redAllDay.days += 1;
      shape.redAllDay.pnl += close;
    }
    pushSizing(sizing.first, list[0]);
    if (threshold !== null) {
      if (list.length >= threshold) {
        overtrading.aboveDays += 1;
        overtrading.abovePnl += pnl;
      } else {
        overtrading.belowDays += 1;
        overtrading.belowPnl += pnl;
      }
    }
  }

  // Coûts des erreurs + frais.
  const mistakeMap = new Map<string, { count: number; totalPnl: number }>();
  for (const t of ordered) {
    for (const m of t.mistakes ?? []) {
      const key = m.trim();
      if (!key) continue;
      const entry = mistakeMap.get(key) ?? { count: 0, totalPnl: 0 };
      entry.count += 1;
      entry.totalPnl += t.pnl;
      mistakeMap.set(key, entry);
    }
  }
  const mistakes: MistakeCost[] = [...mistakeMap.entries()]
    .map(([name, v]) => ({
      name,
      count: v.count,
      totalPnl: Math.round(v.totalPnl * 100) / 100,
      avgPnl: v.count > 0 ? Math.round((v.totalPnl / v.count) * 100) / 100 : 0,
    }))
    .sort((a, b) => a.totalPnl - b.totalPnl || b.count - a.count);

  let feeTotal = 0;
  let feeCoverage = 0;
  for (const t of ordered) {
    if (t.fees !== null && t.fees !== undefined && Number.isFinite(t.fees)) {
      feeTotal += t.fees;
      feeCoverage += 1;
    }
  }

  return {
    cleanRate,
    cleanCount,
    total: ordered.length,
    tradingDays,
    maxTradesDay,
    avgTradesPerDay,
    afterWin: finalizeSequence(afterWin),
    afterLoss: finalizeSequence(afterLoss),
    after2Loss: finalizeSequence(after2Loss),
    sizing: {
      first: finalizeSizing(sizing.first),
      afterWin: finalizeSizing(sizing.afterWin),
      afterLoss: finalizeSizing(sizing.afterLoss),
      after2Loss: finalizeSizing(sizing.after2Loss),
    },
    dayShapes: {
      greenAllDay: {
        days: shape.greenAllDay.days,
        pnl: Math.round(shape.greenAllDay.pnl * 100) / 100,
      },
      gaveBack: { days: shape.gaveBack.days, pnl: Math.round(shape.gaveBack.pnl * 100) / 100 },
      cameBack: { days: shape.cameBack.days, pnl: Math.round(shape.cameBack.pnl * 100) / 100 },
      redAllDay: { days: shape.redAllDay.days, pnl: Math.round(shape.redAllDay.pnl * 100) / 100 },
    },
    givebackTotal: Math.round(givebackTotal * 100) / 100,
    tradeNumbers: [...tradeNumberAcc.entries()]
      .sort(([a], [b]) => a - b)
      .map(([index, seq]) => {
        const s = finalizeSequence(seq);
        return { index, count: s.count, pnl: s.pnl, avgPnl: s.avgPnl, winRate: s.winRate };
      }),
    overtrading: {
      threshold,
      aboveDays: overtrading.aboveDays,
      abovePnl: Math.round(overtrading.abovePnl * 100) / 100,
      belowDays: overtrading.belowDays,
      belowPnl: Math.round(overtrading.belowPnl * 100) / 100,
    },
    mistakes,
    fees: {
      total: Math.round(feeTotal * 100) / 100,
      coverage: feeCoverage,
      avgPerTrade: feeCoverage > 0 ? Math.round((feeTotal / ordered.length) * 100) / 100 : null,
    },
  };
}

/** Applique des règles hypothétiques (jour par jour) et compare au P&L réel. */
export interface RuleSimulationInput {
  maxTradesPerDay: number;
  stopAfterLosses: number;
  dailyLossLimit: number;
  /** 0 = désactivé pour chaque règle. */
}

export interface RuleSimulationResult {
  actualPnl: number;
  rulePnl: number;
  delta: number;
  taken: number;
  skipped: number;
  total: number;
}

export function simulateHabitRules(
  trades: readonly Trade[],
  rules: RuleSimulationInput,
): RuleSimulationResult {
  const ordered = chronological(trades);
  const byDay = new Map<string, Trade[]>();
  for (const t of ordered) {
    const list = byDay.get(t.date) ?? [];
    list.push(t);
    byDay.set(t.date, list);
  }
  let actualPnl = 0;
  let rulePnl = 0;
  let taken = 0;
  let skipped = 0;
  for (const [, list] of [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    let count = 0;
    let consecutiveLosses = 0;
    let dayPnl = 0;
    let stopped = false;
    for (const t of list) {
      actualPnl += t.pnl;
      const tooMany = rules.maxTradesPerDay > 0 && count >= rules.maxTradesPerDay;
      const lossStreakHit = rules.stopAfterLosses > 0 && consecutiveLosses >= rules.stopAfterLosses;
      const dailyLossHit = rules.dailyLossLimit > 0 && dayPnl <= -rules.dailyLossLimit;
      if (stopped || tooMany || lossStreakHit || dailyLossHit) {
        skipped += 1;
        if (lossStreakHit || dailyLossHit) stopped = true;
        continue;
      }
      rulePnl += t.pnl;
      dayPnl += t.pnl;
      count += 1;
      taken += 1;
      if (isBreakEven(t)) continue;
      if (t.pnl < 0) consecutiveLosses += 1;
      else consecutiveLosses = 0;
    }
  }
  return {
    actualPnl: Math.round(actualPnl * 100) / 100,
    rulePnl: Math.round(rulePnl * 100) / 100,
    delta: Math.round((rulePnl - actualPnl) * 100) / 100,
    taken,
    skipped,
    total: ordered.length,
  };
}

/* ── Psychologie (confiance, qualité, erreurs) ────────────────────────────── */

export interface ConfidenceBand {
  key: string;
  count: number;
  pnl: number;
  wins: number;
  decided: number;
  winRate: number | null;
  avgPnl: number;
}

export interface PsychologyStats {
  bands: ConfidenceBand[];
  avgConfidenceWinners: number | null;
  avgConfidenceLosers: number | null;
  avgConfidenceAll: number | null;
  confidenceCoverage: number;
  total: number;
  clean: BucketRow | null;
  flagged: BucketRow | null;
  mistakeRate: number | null;
  flagsByMistake: MistakeCost[];
  notesCoverage: number;
  screenshotCoverage: number;
}

export function computePsychology(trades: readonly Trade[]): PsychologyStats {
  const defs: { key: string; test: (c: number) => boolean }[] = [
    { key: "high", test: (c) => c >= 80 },
    { key: "good", test: (c) => c >= 65 && c < 80 },
    { key: "mid", test: (c) => c >= 50 && c < 65 },
    { key: "low", test: (c) => c < 50 },
  ];
  const acc = new Map<string, ConfidenceBand>(
    defs.map((d) => [
      d.key,
      { key: d.key, count: 0, pnl: 0, wins: 0, decided: 0, winRate: null, avgPnl: 0 },
    ]),
  );
  let confWinners = 0;
  let winCount = 0;
  let confLosers = 0;
  let lossCount = 0;
  let confAll = 0;
  let confCoverage = 0;
  let notesCoverage = 0;
  let screenshotCoverage = 0;
  for (const t of trades) {
    if (t.notes?.trim()) notesCoverage += 1;
    if ((t.screenshots?.length ?? 0) > 0) screenshotCoverage += 1;
    const conf = Number(t.confidence);
    if (!Number.isFinite(conf) || conf <= 0) continue;
    confCoverage += 1;
    confAll += conf;
    if (!isBreakEven(t)) {
      if (t.pnl > 0) {
        confWinners += conf;
        winCount += 1;
      } else {
        confLosers += conf;
        lossCount += 1;
      }
    }
    const bandKey = defs.find((d) => d.test(conf))?.key;
    if (!bandKey) continue;
    const band = acc.get(bandKey)!;
    band.count += 1;
    band.pnl += t.pnl;
    if (!isBreakEven(t)) {
      band.decided += 1;
      if (t.pnl > 0) band.wins += 1;
    }
  }
  const bands = defs.map((d) => {
    const b = acc.get(d.key)!;
    return {
      ...b,
      pnl: Math.round(b.pnl * 100) / 100,
      avgPnl: b.count > 0 ? Math.round((b.pnl / b.count) * 100) / 100 : 0,
      winRate: b.decided > 0 ? b.wins / b.decided : null,
    };
  });
  const cleanTrades = trades.filter((t) => (t.mistakes?.length ?? 0) === 0);
  const flaggedTrades = trades.filter((t) => (t.mistakes?.length ?? 0) > 0);
  const flaggedClean = bucketTrades(cleanTrades, () => "clean")[0] ?? null;
  const flagged = bucketTrades(flaggedTrades, () => "flagged")[0] ?? null;
  const mistakeMap = new Map<string, { count: number; totalPnl: number }>();
  for (const t of flaggedTrades) {
    for (const m of t.mistakes ?? []) {
      const key = m.trim();
      if (!key) continue;
      const e = mistakeMap.get(key) ?? { count: 0, totalPnl: 0 };
      e.count += 1;
      e.totalPnl += t.pnl;
      mistakeMap.set(key, e);
    }
  }
  const flagsByMistake = [...mistakeMap.entries()]
    .map(([name, v]) => ({
      name,
      count: v.count,
      totalPnl: Math.round(v.totalPnl * 100) / 100,
      avgPnl: v.count > 0 ? Math.round((v.totalPnl / v.count) * 100) / 100 : 0,
    }))
    .sort((a, b) => a.totalPnl - b.totalPnl);

  return {
    bands,
    avgConfidenceWinners: winCount > 0 ? confWinners / winCount : null,
    avgConfidenceLosers: lossCount > 0 ? confLosers / lossCount : null,
    avgConfidenceAll: confCoverage > 0 ? confAll / confCoverage : null,
    confidenceCoverage: confCoverage,
    total: trades.length,
    clean: flaggedClean,
    flagged,
    mistakeRate: trades.length > 0 ? flaggedTrades.length / trades.length : null,
    flagsByMistake,
    notesCoverage,
    screenshotCoverage,
  };
}
