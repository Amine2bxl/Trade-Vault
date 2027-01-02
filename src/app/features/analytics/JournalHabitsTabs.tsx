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
} from "./JournalTabsShared";
export function HabitsTab({
  trades,
  behavior,
  hidden,
}: {
  trades: Trade[];
  behavior: BehaviorSummary;
  hidden: boolean;
}) {
  const [maxTrades, setMaxTrades] = useState(0);
  const [stopAfter, setStopAfter] = useState(0);
  const [dailyLimit, setDailyLimit] = useState(0);
  const sim = useMemo(
    () =>
      simulateHabitRules(trades, {
        maxTradesPerDay: maxTrades,
        stopAfterLosses: stopAfter,
        dailyLossLimit: dailyLimit,
      }),
    [trades, maxTrades, stopAfter, dailyLimit],
  );
  const shapes = [
    {
      key: "greenAllDay",
      label: "Green all day",
      data: behavior.dayShapes.greenAllDay,
      tone: "is-pos",
    },
    { key: "gaveBack", label: "Gave it back", data: behavior.dayShapes.gaveBack, tone: "is-neg" },
    { key: "cameBack", label: "Came back", data: behavior.dayShapes.cameBack, tone: "is-pos" },
    { key: "redAllDay", label: "Red all day", data: behavior.dayShapes.redAllDay, tone: "is-neg" },
  ];
  const sequences: { key: string; label: string; data: SequenceStat }[] = [
    { key: "afterWin", label: "Next trade after a win", data: behavior.afterWin },
    { key: "afterLoss", label: "Next trade after a loss", data: behavior.afterLoss },
    { key: "after2Loss", label: "After 2 losses in a row", data: behavior.after2Loss },
  ];
  const sizingRows = [
    {
      key: "first",
      label: "First trade of the day",
      sizing: behavior.sizing.first,
      stat: null as SequenceStat | null,
    },
    {
      key: "afterWin",
      label: "After a win",
      sizing: behavior.sizing.afterWin,
      stat: behavior.afterWin,
    },
    {
      key: "afterLoss",
      label: "After a loss",
      sizing: behavior.sizing.afterLoss,
      stat: behavior.afterLoss,
    },
    {
      key: "after2Loss",
      label: "After 2 losses in a row",
      sizing: behavior.sizing.after2Loss,
      stat: behavior.after2Loss,
    },
  ];
  const maxNumberPnl = Math.max(1, ...behavior.tradeNumbers.map((n) => Math.abs(n.avgPnl)));
  const maxMistake = Math.max(1, ...behavior.mistakes.map((m) => Math.abs(m.totalPnl)));

  return (
    <div className="lj-tab-content" role="region" aria-label="Habits">
      <JournalSectionHeading
        title="What you do around your trades."
        sub="Your rules, your day shape, your sequence, your sizing."
      />

      <div className="lj-grid-12">
        <JournalPanel
          className="lg:col-span-12"
          title="What if you had rules?"
          subtitle="Enter 0 to switch a rule off · applied day by day to the trades in view"
        >
          <div className="lj-rules">
            <label className="lj-rule-field">
              <span>Max trades a day</span>
              <input
                type="number"
                min={0}
                step={1}
                inputMode="numeric"
                value={maxTrades || ""}
                placeholder="Off"
                onChange={(e) => setMaxTrades(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
              />
            </label>
            <label className="lj-rule-field">
              <span>Stop after losses in a row</span>
              <input
                type="number"
                min={0}
                step={1}
                inputMode="numeric"
                value={stopAfter || ""}
                placeholder="Off"
                onChange={(e) => setStopAfter(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
              />
            </label>
            <label className="lj-rule-field">
              <span>Daily loss limit</span>
              <input
                type="number"
                min={0}
                step={25}
                inputMode="numeric"
                value={dailyLimit || ""}
                placeholder="Off"
                onChange={(e) => setDailyLimit(Math.max(0, Number(e.target.value) || 0))}
              />
            </label>
          </div>
          <div className="lj-rules-result">
            <div>
              <span className="lj-behavior-label">You made</span>
              <b className={pnlTone(sim.actualPnl)}>{moneyText(sim.actualPnl, hidden)}</b>
            </div>
            <div>
              <span className="lj-behavior-label">With your rules</span>
              <b className={pnlTone(sim.rulePnl)}>{moneyText(sim.rulePnl, hidden)}</b>
            </div>
            <div className="lj-rules-delta">
              <span className="lj-behavior-label">Difference</span>
              <b className={sim.delta > 0 ? "is-pos" : sim.delta < 0 ? "is-neg" : ""}>
                {Math.abs(sim.delta) < 0.005
                  ? "No difference"
                  : `${sim.delta > 0 ? "Saved" : "Cost"} ${moneyText(Math.abs(sim.delta), hidden, { signed: false })}`}
              </b>
              <span className="lj-rule-note">
                {sim.skipped > 0
                  ? `${sim.skipped} of ${sim.total} trades skipped`
                  : "No trade skipped by these rules"}
              </span>
            </div>
          </div>
        </JournalPanel>

        <JournalPanel
          className="lg:col-span-5"
          title="Day shape"
          subtitle="How each trading day unfolds"
        >
          <div className="lj-shape-grid">
            {shapes.map((s) => (
              <div key={s.key} className="lj-shape-cell">
                <span className="lj-behavior-label">{s.label}</span>
                <span className="lj-shape-days">
                  {s.data.days} <small>{s.data.days === 1 ? "day" : "days"}</small>
                </span>
                <span className={cn("lj-shape-pnl", s.tone)}>
                  {s.data.days > 0 ? moneyText(s.data.pnl, hidden) : "—"}
                </span>
              </div>
            ))}
          </div>
          <p className="lj-panel-foot">
            {behavior.dayShapes.gaveBack.days > 0
              ? `Peak-to-close give-back: ${moneyText(behavior.givebackTotal, hidden, { signed: false })} across ${countLabel(behavior.dayShapes.gaveBack.days, "day", "days")}.`
              : "No give-back day in this selection."}
          </p>
        </JournalPanel>

        <JournalPanel
          className="lg:col-span-7"
          title="Trade number of the day"
          subtitle="Average P&L of the 1st, 2nd, 3rd… trade of a session"
        >
          {behavior.tradeNumbers.length ? (
            <div className="lj-rank-list">
              {behavior.tradeNumbers.slice(0, 6).map((n) => (
                <RankedRow
                  key={n.index}
                  label={
                    <span className="inline-flex items-center gap-2">
                      <span className="lj-index-badge">{n.index}</span>
                      Trade #{n.index}
                    </span>
                  }
                  sub={`${countLabel(n.count)} · ${pctText(n.winRate)} win`}
                  value={moneyText(n.avgPnl, hidden, { compact: false })}
                  secondary="avg a trade"
                  ratio={Math.abs(n.avgPnl) / maxNumberPnl}
                  tone={pnlTone(n.avgPnl)}
                  valueTone={`lj-val ${pnlTone(n.avgPnl)}`}
                  hidden={hidden}
                />
              ))}
            </div>
          ) : (
            <EmptyMini>No trade sequence yet.</EmptyMini>
          )}
        </JournalPanel>

        <JournalPanel
          className="lg:col-span-5"
          title="Next trade after…"
          subtitle="What follows a win, a loss, or two losses"
        >
          <div className="lj-seq-grid">
            {sequences.map((s) => (
              <div key={s.key} className="lj-seq-cell">
                <span className="lj-behavior-label">{s.label}</span>
                {s.data.count > 0 ? (
                  <>
                    <span className={cn("lj-seq-pnl", pnlTone(s.data.pnl))}>
                      {moneyText(s.data.pnl, hidden)}
                    </span>
                    <span className="lj-seq-sub">
                      {pctText(s.data.winRate)} win · {countLabel(s.data.count)}
                    </span>
                  </>
                ) : (
                  <>
                    <span className="lj-seq-pnl">—</span>
                    <span className="lj-seq-sub">No trades yet</span>
                  </>
                )}
              </div>
            ))}
          </div>
        </JournalPanel>

        <JournalPanel
          className="lg:col-span-7"
          title="Sizing ladder"
          subtitle="Average risk by moment in the sequence"
        >
          <div className="lj-rank-list">
            {sizingRows.map((r) => {
              const active = r.sizing.count > 0;
              const avgRisk = r.sizing.avgRisk;
              return (
                <div key={r.key} className={cn("lj-sizing-row", !active && "is-empty")}>
                  <div className="lj-rank-main">
                    <span className="lj-rank-label">{r.label}</span>
                    <span className="lj-rank-sub">
                      {active
                        ? `${countLabel(r.sizing.count)} · risk on ${r.sizing.riskCount}`
                        : "No trades yet"}
                    </span>
                  </div>
                  <div className="lj-sizing-value">
                    <b>
                      {active && avgRisk !== null
                        ? moneyText(avgRisk, hidden, { signed: false })
                        : "—"}
                    </b>
                    <span>
                      {active && r.stat
                        ? `${pctText(r.stat.winRate)} win`
                        : active
                          ? "avg risk"
                          : ""}
                    </span>
                  </div>
                  <div className="lj-rank-end">
                    <b className={active ? pnlTone(r.stat?.pnl ?? r.sizing.pnl) : ""}>
                      {active
                        ? moneyText(r.stat?.pnl ?? r.sizing.pnl, hidden, { compact: true })
                        : "—"}
                    </b>
                    <span>P&amp;L</span>
                  </div>
                </div>
              );
            })}
          </div>
          {behavior.sizing.first.avgRisk === null && (
            <p className="lj-panel-foot">
              Add a risk amount on your trades to read the sizing ladder.
            </p>
          )}
        </JournalPanel>

        <JournalPanel
          className="lg:col-span-7"
          title="What your mistakes cost"
          subtitle="Net P&L of trades where each mistake was ticked"
        >
          {behavior.mistakes.length ? (
            <div className="lj-rank-list">
              {behavior.mistakes.slice(0, 8).map((m) => (
                <RankedRow
                  key={m.name}
                  label={m.name}
                  sub={`${countLabel(m.count)} · avg ${moneyText(m.avgPnl, hidden, { compact: true })}`}
                  value={moneyText(m.totalPnl, hidden)}
                  secondary={`${Math.abs(m.totalPnl) > 0 ? "net cost" : "neutral"}`}
                  ratio={Math.abs(m.totalPnl) / maxMistake}
                  tone={pnlTone(m.totalPnl)}
                  valueTone={`lj-val ${pnlTone(m.totalPnl)}`}
                  hidden={hidden}
                  onClick={() => openTrades({ mistake: m.name })}
                />
              ))}
            </div>
          ) : (
            <JournalEmpty
              title="No mistake tagged in this selection"
              body="Tag mistakes on your trades to see what each one costs you."
            />
          )}
        </JournalPanel>

        <JournalPanel
          className="lg:col-span-5"
          title="Fees & no-trade days"
          subtitle="The friction you pay, and the days you stand aside"
        >
          <div className="lj-behavior-grid lj-behavior-grid-2">
            <MiniStat
              label="Total fees paid"
              value={
                behavior.fees.coverage > 0
                  ? moneyText(behavior.fees.total, hidden, { signed: false })
                  : "—"
              }
              sub={
                behavior.fees.coverage > 0
                  ? `${behavior.fees.coverage} of ${behavior.total} trades with fees · avg ${
                      behavior.fees.avgPerTrade !== null
                        ? moneyText(behavior.fees.avgPerTrade, hidden, { signed: false })
                        : "—"
                    }`
                  : "No fees logged on these trades"
              }
            />
            <MiniStat
              label="Largest single day"
              value={
                behavior.overtrading.threshold !== null
                  ? `${behavior.overtrading.threshold} trades`
                  : "—"
              }
              sub={
                behavior.overtrading.threshold !== null && behavior.overtrading.aboveDays > 0
                  ? `${behavior.overtrading.aboveDays} day${behavior.overtrading.aboveDays === 1 ? "" : "s"} at or above · ${
                      hidden
                        ? "••••"
                        : formatMoney(behavior.overtrading.abovePnl, { signed: true, whole: true })
                    }`
                  : "No day reached the threshold"
              }
            />
          </div>
          <div className="lj-inline-note">
            <Brain className="h-3.5 w-3.5" />
            <span>No-trade days are not tracked in this journal yet.</span>
          </div>
        </JournalPanel>
      </div>
    </div>
  );
}

/* ── PSYCHOLOGY ───────────────────────────────────────────────────────────── */

const BAND_LABEL: Record<string, string> = {
  high: "80–100 · very confident",
  good: "65–79 · confident",
  mid: "50–64 · neutral",
  low: "0–49 · unsure",
};
