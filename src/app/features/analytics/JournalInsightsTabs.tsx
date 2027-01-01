import { useMemo, useState, type ReactNode } from "react";
import { cn } from "@/shared/ui";
import { formatMoney } from "@/shared/currency";
import {
  ArrowUpRight,
  Brain,
  CalendarDays,
  Clock,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
} from "@/shared/ui/icons";
import { openTrades } from "@/app/utils/navigate";
import { SymbolLogo } from "@/app/trading/SymbolLogo";
import { computeStats } from "@/domain/tradeCalcs";
import {
  byCombo,
  byConfluence,
  byDirection,
  byGrade,
  byStrategy,
  bySymbol,
  computeHoldStats,
  computeLiquidScore,
  computePsychology as computePsych,
  computeTimeStats,
  formatDurationMinutes,
  formatHalfHour,
  simulateHabitRules,
  SESSION_WINDOWS,
  type BehaviorSummary,
  type BucketRow,
  type SequenceStat,
  type SessionKey,
} from "@/domain/journalAnalytics";
import { computeQuantStats } from "@/domain/quantStats";
import { analyticsInsights } from "@/domain/analyticsInsights";
import type { Trade } from "@/domain/trade";
import {
  countLabel,
  JournalEmpty,
  JournalPanel,
  JournalSectionHeading,
  MiniStat,
  pctText,
  signedR,
} from "./JournalUI";
import { NewsDaysCard } from "./NewsDaysCard";
import { EdgeLabCard } from "./EdgeLabCard";
import {
  RankedRow,
  BucketRowView,
  EmptyMini,
  moneyText,
  pnlTone,
  clampRatio,
  maxAbs,
  SESSION_LABEL,
  sessionToFilter,
} from "./JournalTabsShared";

const BAND_LABEL: Record<string, string> = {
  high: "80–100 · very confident",
  good: "65–79 · confident",
  mid: "50–64 · neutral",
  low: "0–49 · unsure",
};
export function PsychologyTab({ trades, hidden }: { trades: Trade[]; hidden: boolean }) {
  const psych = useMemo(() => computePsych(trades), [trades]);
  const bandMax = Math.max(1, ...psych.bands.map((b) => Math.abs(b.pnl)));
  const maxFlags = Math.max(1, ...psych.flagsByMistake.map((m) => Math.abs(m.totalPnl)));
  const pct = (n: number) => (psych.total > 0 ? `${Math.round((n / psych.total) * 100)}%` : "—");

  return (
    <div className="lj-tab-content" role="region" aria-label="Psychology">
      <JournalSectionHeading
        title="How your head shows up in the numbers."
        sub="Confidence, execution quality and the mistakes that follow you."
      />

      <div className="lj-grid-12">
        <JournalPanel
          className="lg:col-span-6"
          title="Negative emotions"
          subtitle="What pulled you off plan"
        >
          <JournalEmpty
            icon={<Brain className="h-4 w-4" />}
            title="No negative emotions logged"
            body="Emotion tags are not part of TradeVault trades yet. Mistakes, confidence and notes still show how your head affects the numbers."
          />
        </JournalPanel>

        <JournalPanel
          className="lg:col-span-6"
          title="Positive emotions"
          subtitle="What kept you in the zone"
        >
          <JournalEmpty
            icon={<Sparkles className="h-4 w-4" />}
            title="No positive emotions logged"
            body="Emotion tags are not part of TradeVault trades yet. Confidence and clean execution are your closest read for now."
          />
        </JournalPanel>

        <JournalPanel
          className="lg:col-span-7"
          title="Confidence vs outcome"
          subtitle="The confidence score you log, split into bands"
        >
          {psych.confidenceCoverage > 0 ? (
            <>
              <div className="lj-rank-list">
                {psych.bands.map((b) => (
                  <RankedRow
                    key={b.key}
                    label={BAND_LABEL[b.key] ?? b.key}
                    sub={`${countLabel(b.count)} · ${pctText(b.winRate)} win`}
                    value={b.count > 0 ? moneyText(b.pnl, hidden) : "—"}
                    secondary={
                      b.count > 0
                        ? `avg ${moneyText(b.avgPnl, hidden, { compact: true })}`
                        : undefined
                    }
                    ratio={Math.abs(b.pnl) / bandMax}
                    tone={b.count > 0 ? pnlTone(b.pnl) : "is-flat"}
                    valueTone={b.count > 0 ? `lj-val ${pnlTone(b.pnl)}` : "lj-val"}
                    hidden={hidden}
                  />
                ))}
              </div>
              <p className="lj-panel-foot">
                {psych.confidenceCoverage} of {psych.total} trades carry a confidence score.
                {psych.avgConfidenceWinners !== null && psych.avgConfidenceLosers !== null && (
                  <>
                    {" "}
                    Avg confidence: {Math.round(psych.avgConfidenceWinners)} on winners vs{" "}
                    {Math.round(psych.avgConfidenceLosers)} on losers.
                  </>
                )}
              </p>
            </>
          ) : (
            <JournalEmpty
              title="No confidence score logged"
              body="Set the confidence slider on your trades to compare conviction with results."
            />
          )}
        </JournalPanel>

        <JournalPanel
          className="lg:col-span-5"
          title="Clean vs flagged"
          subtitle="Trades without a mistake vs the rest"
        >
          <div className="lj-psy-compare">
            {[
              { key: "clean", label: "Clean execution", row: psych.clean },
              { key: "flagged", label: "Mistake flagged", row: psych.flagged },
            ].map(({ key, label, row }) => (
              <div key={key} className={cn("lj-psy-cell", key === "flagged" && "is-warn")}>
                <span className="lj-behavior-label">{label}</span>
                <span className="lj-behavior-value">{row ? pctText(row.winRate) : "—"}</span>
                <span className="lj-behavior-sub">
                  {row
                    ? `${countLabel(row.count)} · avg ${moneyText(row.avgPnl, hidden, { compact: true })}`
                    : "No trade in this group"}
                </span>
                <span className={cn("lj-psy-pnl", row ? pnlTone(row.pnl) : "")}>
                  {row ? moneyText(row.pnl, hidden) : "—"}
                </span>
              </div>
            ))}
          </div>
          <p className="lj-panel-foot">
            {psych.mistakeRate !== null
              ? `${Math.round(psych.mistakeRate * 100)}% of trades carry at least one mistake flag.`
              : "No trade in this selection."}
          </p>
        </JournalPanel>

        <JournalPanel
          className="lg:col-span-6"
          title="Where mistakes show up"
          subtitle="Net P&L of trades carrying each mistake"
        >
          {psych.flagsByMistake.length ? (
            <div className="lj-rank-list">
              {psych.flagsByMistake.slice(0, 8).map((m) => (
                <RankedRow
                  key={m.name}
                  label={m.name}
                  sub={`${countLabel(m.count)} · avg ${moneyText(m.avgPnl, hidden, { compact: true })}`}
                  value={moneyText(m.totalPnl, hidden)}
                  ratio={Math.abs(m.totalPnl) / maxFlags}
                  tone={pnlTone(m.totalPnl)}
                  valueTone={`lj-val ${pnlTone(m.totalPnl)}`}
                  hidden={hidden}
                  onClick={() => openTrades({ mistake: m.name })}
                />
              ))}
            </div>
          ) : (
            <JournalEmpty
              title="No mistake flagged"
              body="Tag mistakes on a trade to see which ones keep coming back."
            />
          )}
        </JournalPanel>

        <JournalPanel
          className="lg:col-span-6"
          title="Journal completeness"
          subtitle="What your psychology read is built on"
        >
          <div className="lj-completeness">
            {[
              { label: "Confidence score", n: psych.confidenceCoverage },
              { label: "Notes written", n: psych.notesCoverage },
              { label: "Screenshot attached", n: psych.screenshotCoverage },
            ].map((row) => (
              <div key={row.label} className="lj-completeness-row">
                <div className="lj-completeness-head">
                  <span>{row.label}</span>
                  <b>{pct(row.n)}</b>
                </div>
                <div className="lj-completeness-track" aria-hidden="true">
                  <span style={{ width: pct(row.n) === "—" ? "0%" : pct(row.n) }} />
                </div>
                <span className="lj-completeness-sub">
                  {row.n} of {psych.total} trades
                </span>
              </div>
            ))}
          </div>
          <div className="lj-inline-note">
            <CalendarDays className="h-3.5 w-3.5" />
            <span>Sleep, mood and daily habits are not logged in this journal yet.</span>
          </div>
        </JournalPanel>
      </div>
    </div>
  );
}

/* ── INSIGHTS ─────────────────────────────────────────────────────────────── */

type InsightAction = { label: string; onClick: () => void };

interface InsightCard {
  id: string;
  tone: "edge" | "leak" | "info";
  title: string;
  body: string;
  badge: string;
  action?: InsightAction;
}

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function InsightsTab({
  trades,
  hidden,
  behavior,
}: {
  trades: Trade[];
  hidden: boolean;
  behavior: BehaviorSummary;
}) {
  const stats = useMemo(() => computeStats(trades), [trades]);
  const quant = useMemo(() => computeQuantStats(trades, 0), [trades]);
  const directions = useMemo(() => byDirection(trades), [trades]);
  const strategies = useMemo(
    () => byStrategy(trades).filter((r) => r.key !== "Untagged"),
    [trades],
  );
  const time = useMemo(() => computeTimeStats(trades), [trades]);
  const hold = useMemo(() => computeHoldStats(trades), [trades]);
  const psych = useMemo(() => computePsych(trades), [trades]);
  const prInsights = useMemo(() => analyticsInsights(trades), [trades]);

  const long = directions.find((r) => r.key === "long");
  const short = directions.find((r) => r.key === "short");
  const sideTotal = (long?.count ?? 0) + (short?.count ?? 0);
  const longWr = long?.winRate ?? null;
  const shortWr = short?.winRate ?? null;
  const ppGap = longWr !== null && shortWr !== null ? Math.abs(shortWr - longWr) * 100 : null;
  const betterSide = (shortWr ?? 0) >= (longWr ?? 0) ? "short" : "long";
  const score = useMemo(
    () => computeLiquidScore(stats, quant.consistencyScore, behavior.cleanRate),
    [stats, quant.consistencyScore, behavior.cleanRate],
  );

  const insights: InsightCard[] = [];
  if (trades.length >= 1) {
    // Meilleur / pire setup, seulement avec au moins 3 trades.
    const rankedStrats = strategies.filter((r) => r.count >= 3);
    const bestStrat = rankedStrats[0];
    const worstStrat = [...rankedStrats].reverse()[0];
    if (bestStrat && bestStrat.pnl > 0) {
      insights.push({
        id: "best-strategy",
        tone: "edge",
        title: `“${bestStrat.key}” is carrying your period`,
        body: `${moneyText(bestStrat.pnl, hidden)} across ${countLabel(bestStrat.count)} · ${pctText(bestStrat.winRate)} win rate${
          bestStrat.profitFactor !== null ? ` · PF ${bestStrat.profitFactor.toFixed(2)}` : ""
        }.`,
        badge: `Best setup · ${countLabel(bestStrat.count)}`,
        action: {
          label: "View these trades",
          onClick: () => openTrades({ strategy: bestStrat.key }),
        },
      });
    } else if (worstStrat && worstStrat.pnl < 0) {
      insights.push({
        id: "worst-strategy",
        tone: "leak",
        title: `“${worstStrat.key}” is your heaviest leak`,
        body: `${moneyText(worstStrat.pnl, hidden)} across ${countLabel(worstStrat.count)} · ${pctText(worstStrat.winRate)} win rate. Consider pausing it until the setup is reviewed.`,
        badge: `Leak · ${countLabel(worstStrat.count)}`,
        action: {
          label: "View these trades",
          onClick: () => openTrades({ strategy: worstStrat.key }),
        },
      });
    }

    // Coût de l'erreur la plus chère.
    const costly = behavior.mistakes[0];
    if (costly) {
      insights.push({
        id: "mistake-cost",
        tone: "leak",
        title: `“${costly.name}” cost you ${moneyText(costly.totalPnl, hidden)}`,
        body: `${countLabel(costly.count)} flagged trade${costly.count === 1 ? "" : "s"} · average ${moneyText(costly.avgPnl, hidden, { compact: true })} per trade.`,
        badge: `Mistake · ${countLabel(costly.count)}`,
        action: {
          label: "See flagged trades",
          onClick: () => openTrades({ mistake: costly.name }),
        },
      });
    }

    // Taille après une perte.
    const firstRisk = behavior.sizing.first.avgRisk;
    const lossRisk = behavior.sizing.afterLoss.avgRisk;
    if (
      firstRisk !== null &&
      lossRisk !== null &&
      firstRisk > 0 &&
      behavior.sizing.afterLoss.count >= 2
    ) {
      const diff = ((lossRisk - firstRisk) / firstRisk) * 100;
      if (Math.abs(diff) >= 15) {
        insights.push({
          id: "sizing-after-loss",
          tone: diff > 0 ? "leak" : "edge",
          title: diff > 0 ? "You size up after a loss" : "You cut risk after a loss",
          body:
            diff > 0
              ? `Average risk goes from ${moneyText(firstRisk, hidden, { signed: false })} on the first trade to ${moneyText(lossRisk, hidden, { signed: false })} after a loss (${Math.round(diff)}% more).`
              : `Average risk drops ${Math.abs(Math.round(diff))}% after a loss (${moneyText(firstRisk, hidden, { signed: false })} → ${moneyText(lossRisk, hidden, { signed: false })}).`,
          badge: `Sizing · ${countLabel(behavior.sizing.afterLoss.count)} after a loss`,
          action: {
            label: "Trades after a loss",
            onClick: () => openTrades({ context: "after_loss" }),
          },
        });
      }
    }

    // Jour de semaine le plus fort.
    const dayEntries = Object.entries(stats.pnlByDayOfWeek)
      .map(([day, v]) => ({ day: Number(day), ...v }))
      .filter((d) => d.count >= 3);
    const bestDay = [...dayEntries].sort((a, b) => b.pnl - a.pnl)[0];
    if (bestDay && bestDay.pnl > 0) {
      const wr =
        bestDay.count > 0
          ? bestDay.wins /
            Math.max(1, bestDay.wins + (bestDay.count - bestDay.wins - (bestDay.breakEven ?? 0)))
          : null;
      insights.push({
        id: "best-weekday",
        tone: "edge",
        title: `${DAY_LABELS[bestDay.day]} is your strongest weekday`,
        body: `${moneyText(bestDay.pnl, hidden)} across ${countLabel(bestDay.count)}. ${wr !== null ? `${pctText(wr)} win rate.` : ""}`,
        badge: `Time edge · ${countLabel(bestDay.count)}`,
        action: {
          label: `View ${DAY_LABELS[bestDay.day]} trades`,
          onClick: () => openTrades({ weekday: bestDay.day }),
        },
      });
    }

    // Meilleure session (si échantillon suffisant).
    const bestSession = time.sessions.find((s) => s.count >= 3 && s.pnl > 0);
    if (bestSession) {
      const filterSession = sessionToFilter(bestSession.key);
      insights.push({
        id: "best-session",
        tone: "edge",
        title: `${SESSION_LABEL[bestSession.key]} is your best session`,
        body: `${moneyText(bestSession.pnl, hidden)} across ${countLabel(bestSession.count)} (${bestSession.window}) · ${pctText(bestSession.winRate)} win rate.`,
        badge: `Session edge · ${countLabel(bestSession.count)}`,
        action: {
          label: "View session trades",
          onClick: () => openTrades({ session: filterSession }),
        },
      });
    }

    // Overtrading.
    const ot = behavior.overtrading;
    if (
      ot.threshold !== null &&
      ot.aboveDays > 0 &&
      ot.belowDays > 0 &&
      ot.abovePnl < ot.belowPnl
    ) {
      insights.push({
        id: "overtrading",
        tone: "leak",
        title: `Days above ${ot.threshold} trades pay less`,
        body: `At or above ${ot.threshold} trades: ${moneyText(ot.abovePnl, hidden)} over ${countLabel(ot.aboveDays, "day", "days")}. Below: ${moneyText(ot.belowPnl, hidden)} over ${countLabel(ot.belowDays, "day", "days")}.`,
        badge: `Habit · ${countLabel(ot.aboveDays, "day", "days")} above threshold`,
      });
    }

    // Confidence gap.
    if (
      psych.confidenceCoverage >= 4 &&
      psych.avgConfidenceWinners !== null &&
      psych.avgConfidenceLosers !== null
    ) {
      const gap = psych.avgConfidenceWinners - psych.avgConfidenceLosers;
      insights.push({
        id: "confidence",
        tone: gap >= 0 ? "info" : "leak",
        title: `Confidence averages ${Math.round(psych.avgConfidenceWinners)} on winners, ${Math.round(psych.avgConfidenceLosers)} on losers`,
        body:
          gap >= 10
            ? "Your conviction score lines up with results — but do not use it as a size signal without a tested edge."
            : gap <= -5
              ? "High-confidence trades are not paying better. Review what you see in those setups before trusting the feeling."
              : "Your conviction score is close on both sides: the edge is in the setup, not the feeling.",
        badge: `Psychology · ${countLabel(psych.confidenceCoverage)} scored`,
      });
    }

    // Meilleure durée de détention.
    const holdBuckets = hold.buckets.filter((b) => b.count >= 3);
    const bestHold = [...holdBuckets].sort((a, b) => b.pnl - a.pnl)[0];
    if (bestHold && bestHold.pnl > 0) {
      insights.push({
        id: "hold-time",
        tone: "info",
        title: `${bestHold.label} is your best hold window`,
        body: `${moneyText(bestHold.pnl, hidden)} across ${countLabel(bestHold.count)} · ${pctText(bestHold.winRate)} win rate. Avg P&L ${moneyText(bestHold.avgPnl, hidden, { compact: true })}.`,
        badge: `Hold time · ${countLabel(bestHold.count)}`,
      });
    }

    // Série la plus longue : lecture directe du module d'insights de la PR.
    if (prInsights.longestWinStreak >= 3 || prInsights.longestLossStreak >= 3) {
      const isWin = prInsights.longestWinStreak >= prInsights.longestLossStreak;
      const streak = isWin ? prInsights.longestWinStreak : prInsights.longestLossStreak;
      insights.push({
        id: "streak",
        tone: isWin ? "edge" : "leak",
        title: isWin
          ? `Longest winning streak: ${streak} trades`
          : `Longest losing streak: ${streak} trades`,
        body: isWin
          ? "Review what you repeated in this run before you size it up."
          : "After a run like this, check size and setup rules before the next entry.",
        badge: `Streak · ${streak} trades`,
      });
    }
  }

  return (
    <div className="lj-tab-content" role="region" aria-label="Insights">
      <JournalSectionHeading
        title="Patterns your journal found."
        sub="Deterministic reads from your own trades. No promises, only what the sample shows."
      />

      {trades.length === 0 ? (
        <JournalPanel>
          <JournalEmpty
            icon={<Sparkles className="h-4 w-4" />}
            title="No trade in this selection"
            body="Widen the period or clear a day filter to let the journal look for patterns."
          />
        </JournalPanel>
      ) : (
        <>
          <JournalPanel
            className="lj-lvs-panel"
            title="Long vs short"
            subtitle="Win rate on each side of the market"
          >
            <div className="lj-lvs">
              <div className="lj-lvs-side">
                <div className="lj-lvs-head">
                  <span className="lj-lvs-label">
                    <span className="lj-lvs-dot is-long" /> Long
                  </span>
                  <b>{longWr !== null ? pctText(longWr) : "—"}</b>
                </div>
                <div className="lj-lvs-track">
                  <span
                    className="is-long"
                    style={{ width: `${hidden ? 0 : clampRatio(longWr ?? 0) * 100}%` }}
                  />
                </div>
                <span className="lj-lvs-sub">
                  {long
                    ? `${countLabel(long.count)} · ${moneyText(long.pnl, hidden)}`
                    : "No long trade"}
                </span>
              </div>
              <div className="lj-lvs-side">
                <div className="lj-lvs-head">
                  <span className="lj-lvs-label">
                    <span className="lj-lvs-dot is-short" /> Short
                  </span>
                  <b>{shortWr !== null ? pctText(shortWr) : "—"}</b>
                </div>
                <div className="lj-lvs-track">
                  <span
                    className="is-short"
                    style={{ width: `${hidden ? 0 : clampRatio(shortWr ?? 0) * 100}%` }}
                  />
                </div>
                <span className="lj-lvs-sub">
                  {short
                    ? `${countLabel(short.count)} · ${moneyText(short.pnl, hidden)}`
                    : "No short trade"}
                </span>
              </div>
            </div>
            <div className="lj-lvs-copy">
              <div>
                <h3>
                  {longWr !== null && shortWr !== null
                    ? betterSide === "short"
                      ? `Your shorts win ${pctText(shortWr)}, your longs win ${pctText(longWr)}`
                      : `Your longs win ${pctText(longWr)}, your shorts win ${pctText(shortWr)}`
                    : "Both sides do not have enough trades yet"}
                </h3>
                <p>
                  {longWr !== null && shortWr !== null ? (
                    <>
                      Long trades: {pctText(longWr)} ({long?.count ?? 0} trades). Short trades:{" "}
                      {pctText(shortWr)} ({short?.count ?? 0} trades).
                    </>
                  ) : (
                    "Log both long and short setups to compare the two sides."
                  )}
                </p>
                {ppGap !== null &&
                  ppGap >= 10 &&
                  (long?.count ?? 0) >= 3 &&
                  (short?.count ?? 0) >= 3 && (
                    <p>
                      Consider sizing up {betterSide} setups. Limit your{" "}
                      {betterSide === "short" ? "long" : "short"} trades or be more selective.
                    </p>
                  )}
                {ppGap !== null &&
                  (ppGap < 10 || (long?.count ?? 0) < 3 || (short?.count ?? 0) < 3) && (
                    <p>
                      The gap is not strong enough yet to call an edge — keep logging both sides.
                    </p>
                  )}
              </div>
              {longWr !== null && shortWr !== null && ppGap !== null && (
                <div className="lj-lvs-actions">
                  <span className="lj-insight-badge">
                    {ppGap >= 10
                      ? `${Math.round(ppGap)}pp edge on the ${betterSide} side · ${countLabel(sideTotal)}`
                      : `Too close to call · ${countLabel(sideTotal)}`}
                  </span>
                  <button
                    type="button"
                    className="lj-soft-btn is-primary-soft"
                    onClick={() => openTrades({ direction: betterSide })}
                  >
                    Apply this insight
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          </JournalPanel>

          {insights.length > 0 ? (
            <div className="lj-insights-grid">
              {insights.slice(0, 6).map((ins) => (
                <JournalPanel key={ins.id} className={cn("lj-insight-card", `is-${ins.tone}`)}>
                  <div className="lj-insight-top">
                    <span className="lj-insight-icon" aria-hidden="true">
                      {ins.tone === "edge" ? (
                        <TrendingUp className="h-3.5 w-3.5" />
                      ) : ins.tone === "leak" ? (
                        <TrendingDown className="h-3.5 w-3.5" />
                      ) : (
                        <Target className="h-3.5 w-3.5" />
                      )}
                    </span>
                    <span className="lj-insight-badge">{ins.badge}</span>
                  </div>
                  <h3 className="lj-insight-title">{ins.title}</h3>
                  <p className="lj-insight-body">{ins.body}</p>
                  {ins.action && (
                    <button
                      type="button"
                      className="lj-insight-action"
                      onClick={ins.action.onClick}
                    >
                      {ins.action.label}
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </button>
                  )}
                </JournalPanel>
              ))}
            </div>
          ) : (
            <JournalPanel>
              <JournalEmpty
                icon={<Sparkles className="h-4 w-4" />}
                title="Not enough trades for a pattern yet"
                body="A bucket needs at least 3 trades before it can be called an edge or a leak. Keep logging."
              />
            </JournalPanel>
          )}

          <JournalPanel
            className="lj-ai-panel"
            title="AI patterns"
            subtitle="A coach-style read on your edge, leaks and next move"
          >
            <div className="lj-ai-body">
              <div>
                <p className="lj-ai-copy">
                  {trades.length >= 15
                    ? `Jarvis can read your ${trades.length} trades and turn them into a written review.`
                    : `AI patterns work best with at least 15 trades. You have ${trades.length}. Jarvis can still read your journal right now.`}
                </p>
                <p className="lj-ai-note">
                  Your current liquid score is {score.overall}/100, weakest spoke:{" "}
                  {score.weakest.label.toLowerCase()}.
                </p>
              </div>
              <button
                type="button"
                className="lj-soft-btn is-primary-soft"
                onClick={() =>
                  window.dispatchEvent(
                    new CustomEvent("tv:navigate", { detail: { page: "insights" } }),
                  )
                }
              >
                <Sparkles className="h-3.5 w-3.5" />
                Open Jarvis
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </JournalPanel>
        </>
      )}
    </div>
  );
}
