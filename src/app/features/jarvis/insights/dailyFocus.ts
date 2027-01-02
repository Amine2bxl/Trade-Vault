import type { Trade } from "@/app/types";
import type { UnifiedFilter } from "@/app/trading/tradeFilter";
import { computeStats } from "@/domain/tradeCalcs";
import { MIN_BUCKET_SAMPLE } from "@/domain/quantStats";
import { localDateDaysAgo, todayLocalDate } from "@/shared/calendar-date";
import { weekdayNames } from "@/shared/weekday";
import { computeBehaviorSignals, type SignalBucket } from "../behaviorSignals";
import { runInsightEngine } from "./engine";
import type { JarvisMemory } from "./types";

/**
 * LE POINT DU JOUR - la seule chose à corriger aujourd'hui.
 *
 * Le moteur d'insights savait déjà classer les fuites d'un journal, mais aucun
 * écran ne le lisait. Ce module en tire UNE phrase pour le tableau de bord et
 * la préparation, et les questions que la page vide de Jarvis propose : les
 * trois écrans parlent ainsi du même fait, avec le même nombre de trades.
 *
 * Déterministe : mêmes trades et même jour, même réponse. Rien n'est renvoyé
 * tant que l'échantillon ou l'effet ne suffit pas (`confidence.ts`).
 */

/** Au-delà, une habitude ancienne passerait pour celle d'aujourd'hui. */
export const FOCUS_WINDOW_DAYS = 90;

export type DailyFocus = {
  /** Les trades observés, retrouvables d'un clic dans le journal. */
  n: number;
  filter: UnifiedFilter;
} & (
  | { kind: "risk_after_loss"; driftPct: number }
  | { kind: "overtrading"; threshold: number; avgBusy: number; avgCalm: number }
  | { kind: "costliest_mistake"; mistake: string; pnl: number }
);

/* Les constats positifs (série, règle tenue) ne se corrigent pas. */
const MEMORY: JarvisMemory = {
  lastShownDate: "",
  lastPattern: null,
  lastPriority: null,
  ignoredPatterns: ["discipline_streak", "rule_kept"],
  seenCount: 0,
};

function recentWindow(trades: readonly Trade[], today: string): Trade[] {
  const from = localDateDaysAgo(FOCUS_WINDOW_DAYS, new Date(`${today}T12:00:00`));
  return trades.filter((t) => t.date > from && t.date <= today);
}

export function dailyFocus(
  trades: readonly Trade[],
  today: string = todayLocalDate(),
): DailyFocus | null {
  const recent = recentWindow(trades, today);
  const signals = computeBehaviorSignals(recent);
  const { confidence } = runInsightEngine(
    {
      trades: recent,
      stats: computeStats(recent),
      signals,
      rule: null,
      profile: null,
      onboarding: null,
    },
    MEMORY,
  );
  if (confidence.status !== "validated") return null;
  const { insight } = confidence;

  if (insight.pattern === "risk_after_loss" && signals.riskAfterLoss) {
    const { driftPct, tradesAfterLoss, afterLossTradeIds } = signals.riskAfterLoss;
    return {
      kind: "risk_after_loss",
      n: tradesAfterLoss,
      driftPct: Math.round(driftPct),
      filter: { trades: afterLossTradeIds },
    };
  }
  if (insight.pattern === "overtrading" && signals.overtrading) {
    const { busyDayThreshold, avgPnlPerTradeBusy, avgPnlPerTradeCalm } = signals.overtrading;
    const perDay = new Map<string, number>();
    for (const t of recent) perDay.set(t.date, (perDay.get(t.date) ?? 0) + 1);
    const busy = recent.filter((t) => (perDay.get(t.date) ?? 0) >= busyDayThreshold);
    return {
      kind: "overtrading",
      n: busy.length,
      threshold: busyDayThreshold,
      avgBusy: avgPnlPerTradeBusy,
      avgCalm: avgPnlPerTradeCalm,
      filter: { trades: busy.map((t) => t.id) },
    };
  }
  if (insight.pattern === "costliest_mistake") {
    const mistake = String(insight.evidence.mistake);
    const marked = recent.filter((t) => t.mistakes.includes(mistake));
    return {
      kind: "costliest_mistake",
      n: marked.length,
      mistake,
      pnl: Number(insight.evidence.totalPnl),
      filter: { trades: marked.map((t) => t.id) },
    };
  }
  return null;
}

export type ContextQuestion =
  | { kind: "risk_after_loss" }
  | { kind: "overtrading"; threshold: number }
  | { kind: "costliest_mistake"; mistake: string }
  | { kind: "weekday"; day: number }
  | { kind: "setup"; setup: string }
  | { kind: "recent_form" }
  | { kind: "last_day" };

export const MAX_QUESTIONS = 3;

const losing = (buckets: SignalBucket[] | undefined): SignalBucket | undefined =>
  // Les groupes arrivent triés du plus coûteux au plus rentable.
  buckets?.find((b) => b.pnl < 0 && b.trades >= MIN_BUCKET_SAMPLE);

/**
 * Trois questions au plus, tirées de ce que le journal contient vraiment.
 * Sans trade, il n'y a rien à demander : la liste est vide.
 */
export function contextQuestions(
  trades: readonly Trade[],
  today: string = todayLocalDate(),
): ContextQuestion[] {
  const recent = recentWindow(trades, today);
  if (recent.length === 0) return [];
  const out: ContextQuestion[] = [];

  const focus = dailyFocus(trades, today);
  if (focus?.kind === "risk_after_loss") out.push({ kind: "risk_after_loss" });
  if (focus?.kind === "overtrading") out.push({ kind: "overtrading", threshold: focus.threshold });
  if (focus?.kind === "costliest_mistake")
    out.push({ kind: "costliest_mistake", mistake: focus.mistake });

  const signals = computeBehaviorSignals(recent);
  const setup = losing(signals.byStrategy);
  if (setup) out.push({ kind: "setup", setup: setup.key });
  const weekday = losing(signals.byWeekday);
  if (weekday) {
    out.push({ kind: "weekday", day: weekdayNames("en-US", "long").indexOf(weekday.key) });
  }
  if (signals.recentForm) out.push({ kind: "recent_form" });
  out.push({ kind: "last_day" });
  return out.slice(0, MAX_QUESTIONS);
}
