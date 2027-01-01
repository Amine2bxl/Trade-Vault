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
  CLOCK_SEGMENTS,
  sessionToFilter,
} from "./JournalTabsShared";
export function TimeTab({ trades, hidden }: { trades: Trade[]; hidden: boolean }) {
  const time = useMemo(() => computeTimeStats(trades), [trades]);
  const hold = useMemo(() => computeHoldStats(trades), [trades]);
  const hasEntries = time.entryCoverage > 0;
  const maxSession = Math.max(1, ...time.sessions.map((s) => Math.abs(s.pnl)));
  const bestHemisphere = time.bestHalfHour;
  const worstHemisphere = time.worstHalfHour;
  const maxHold = Math.max(1, ...hold.buckets.map((b) => Math.abs(b.pnl)));
  const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri"];
  const monthRows = useMemo(() => seasonalityRows(trades), [trades]);

  return (
    <div className="lj-tab-content" role="region" aria-label="Time">
      <JournalSectionHeading
        title="When you trade best."
        sub="Sessions, half-hours, weekdays and how long you hold."
      />

      <div className="lj-grid-12">
        <JournalPanel
          className="lg:col-span-4"
          title="Sessions, ranked"
          subtitle="New York time · entry hour"
        >
          {hasEntries ? (
            <div className="lj-session-list">
              {time.sessions.map((s, i) => {
                const active = s.count > 0;
                return (
                  <button
                    key={s.key}
                    type="button"
                    className={cn("lj-session-row", !active && "is-empty")}
                    disabled={!active}
                    onClick={() => active && openTrades({ session: sessionToFilter(s.key) })}
                    title={
                      active
                        ? `Open the ${SESSION_LABEL[s.key]} trades`
                        : "No trades in this session"
                    }
                  >
                    <span className="lj-session-rank">{String(i + 1).padStart(2, "0")}</span>
                    <span className="lj-session-main">
                      <span className="lj-session-name">{SESSION_LABEL[s.key]}</span>
                      <span className="lj-session-window">{s.window}</span>
                      <span className="lj-session-track" aria-hidden="true">
                        <span
                          className={pnlTone(s.pnl)}
                          style={{
                            width: `${hidden || !active ? 0 : clampRatio(Math.abs(s.pnl) / maxSession) * 100}%`,
                          }}
                        />
                      </span>
                    </span>
                    <span className="lj-session-end">
                      <b className={pnlTone(s.pnl)}>{active ? moneyText(s.pnl, hidden) : "—"}</b>
                      <span>
                        {active
                          ? `${pctText(s.winRate)} win · ${countLabel(s.count)}`
                          : "No trades"}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <JournalEmpty
              icon={<Clock className="h-4 w-4" />}
              title="No entry time logged"
              body="Add entry and exit times to your trades to rank sessions and half-hours."
            />
          )}
        </JournalPanel>

        <JournalPanel
          className="lg:col-span-8"
          title="Session clock"
          subtitle="Where the 24 hours of a trading day sit"
        >
          <div className="lj-clock">
            <div className="lj-clock-bar" role="img" aria-label="Session clock across 24 hours">
              {CLOCK_SEGMENTS.map((seg, i) => (
                <span
                  key={`${seg.key}-${i}`}
                  className={cn("lj-clock-seg", `is-${seg.key}`)}
                  style={{ left: `${seg.left}%`, width: `${seg.width}%` }}
                />
              ))}
              <span
                className="lj-clock-now"
                style={{ left: `${(new Date().getHours() / 24) * 100}%` }}
                aria-hidden="true"
              />
            </div>
            <div className="lj-clock-ticks" aria-hidden="true">
              {[0, 3, 6, 9, 12, 15, 18, 21].map((h) => (
                <span key={h}>{String(h).padStart(2, "0")}</span>
              ))}
            </div>
            <div className="lj-session-legend">
              {(Object.keys(SESSION_LABEL) as SessionKey[]).map((key) => (
                <div key={key} className="lj-session-legend-item">
                  <span className={cn("lj-session-dot", `is-${key}`)} aria-hidden="true" />
                  <div>
                    <b>{SESSION_LABEL[key]}</b>
                    <span>{SESSION_WINDOWS[key]}</span>
                  </div>
                  <em className={pnlTone(time.sessionByKey[key].pnl)}>
                    {hasEntries && time.sessionByKey[key].count > 0
                      ? moneyText(time.sessionByKey[key].pnl, hidden, { compact: true })
                      : "—"}
                  </em>
                </div>
              ))}
            </div>
          </div>
        </JournalPanel>

        <JournalPanel className="lg:col-span-4" title="Best half hour" subtitle="Highest net P&L">
          {bestHemisphere ? (
            <div className="lj-highlight-tile is-pos">
              <span className="lj-highlight-window">{formatHalfHour(bestHemisphere.minute)}</span>
              <span className="lj-highlight-value">{moneyText(bestHemisphere.pnl, hidden)}</span>
              <span className="lj-highlight-sub">
                {countLabel(bestHemisphere.count)} · {pctText(bestHemisphere.winRate)} win rate
              </span>
            </div>
          ) : (
            <EmptyMini>Entry times are needed to find your best half hour.</EmptyMini>
          )}
        </JournalPanel>

        <JournalPanel className="lg:col-span-4" title="Worst half hour" subtitle="Lowest net P&L">
          {worstHemisphere ? (
            <div
              className={cn("lj-highlight-tile", worstHemisphere.pnl < 0 ? "is-neg" : "is-neutral")}
            >
              <span className="lj-highlight-window">{formatHalfHour(worstHemisphere.minute)}</span>
              <span className="lj-highlight-value">{moneyText(worstHemisphere.pnl, hidden)}</span>
              <span className="lj-highlight-sub">
                {countLabel(worstHemisphere.count)} · {pctText(worstHemisphere.winRate)} win rate
              </span>
            </div>
          ) : (
            <EmptyMini>Entry times are needed to find your worst half hour.</EmptyMini>
          )}
        </JournalPanel>

        <JournalPanel className="lg:col-span-4" title="Hold time" subtitle="From entry to exit">
          <div className="lj-hold-top">
            <div>
              <span className="lj-behavior-label">All trades</span>
              <span className="lj-behavior-value">{formatDurationMinutes(hold.avgMinutes)}</span>
            </div>
            <div>
              <span className="lj-behavior-label">Winners</span>
              <span className="lj-behavior-value">{formatDurationMinutes(hold.avgWinMinutes)}</span>
            </div>
            <div>
              <span className="lj-behavior-label">Losers</span>
              <span className="lj-behavior-value">
                {formatDurationMinutes(hold.avgLossMinutes)}
              </span>
            </div>
          </div>
          <p className="lj-panel-foot">
            {hold.coverage > 0
              ? `Based on ${hold.coverage} of ${hold.total} trades with both times.`
              : "Add entry and exit times to measure how long you hold."}
          </p>
        </JournalPanel>

        <JournalPanel
          className="lg:col-span-8"
          title="Hour by weekday"
          subtitle="New York entry hour · net P&L per hour"
        >
          {hasEntries ? (
            <div className="lj-heat-scroll">
              <div
                className="lj-heat"
                role="img"
                aria-label="P&L heatmap by weekday and entry hour"
              >
                <div className="lj-heat-head" aria-hidden="true">
                  <span />
                  {[0, 3, 6, 9, 12, 15, 18, 21].map((h) => (
                    <span key={h} style={{ gridColumn: h + 2 }}>
                      {String(h).padStart(2, "0")}
                    </span>
                  ))}
                </div>
                {weekdays.map((day, wd) => (
                  <div key={day} className="lj-heat-row">
                    <span className="lj-heat-day">{day}</span>
                    {Array.from({ length: 24 }, (_, hour) => {
                      const cell = time.hourWeekday[`${wd}-${hour}`];
                      const intensity =
                        cell && time.hourWeekdayMaxAbs > 0
                          ? Math.min(1, Math.abs(cell.pnl) / time.hourWeekdayMaxAbs)
                          : 0;
                      const style =
                        cell && !hidden
                          ? {
                              background:
                                cell.pnl >= 0
                                  ? `rgb(var(--tv-chart-green-rgb) / ${0.1 + intensity * 0.62})`
                                  : `rgb(var(--tv-chart-red-rgb) / ${0.1 + intensity * 0.62})`,
                            }
                          : undefined;
                      return (
                        <span
                          key={hour}
                          className={cn("lj-heat-cell", !cell && "is-empty")}
                          style={style}
                          title={
                            cell
                              ? `${day} ${String(hour).padStart(2, "0")}:00 · ${countLabel(cell.count)} · ${
                                  hidden
                                    ? "P&L hidden"
                                    : formatMoney(cell.pnl, { signed: true, whole: true })
                                }`
                              : `${day} ${String(hour).padStart(2, "0")}:00 · no trade`
                          }
                        />
                      );
                    })}
                  </div>
                ))}
                <div className="lj-heat-row is-total">
                  <span className="lj-heat-day">Total</span>
                  {Array.from({ length: 24 }, (_, hour) => {
                    const cell = time.hourTotals.find((h) => h.hour === hour);
                    return (
                      <span key={hour} className={cn("lj-heat-total", pnlTone(cell?.pnl ?? 0))}>
                        {cell && !hidden
                          ? formatMoney(cell.pnl, { signed: true, compact: true })
                          : ""}
                      </span>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : (
            <EmptyMini>Entry times are needed to build the hour-by-weekday map.</EmptyMini>
          )}
        </JournalPanel>

        <JournalPanel
          className="lg:col-span-12"
          title="P&L by hold time"
          subtitle="How long you stay in the trade"
        >
          {hold.coverage > 0 ? (
            <div className="lj-rank-list lj-rank-cols">
              {hold.buckets.map((b) => (
                <RankedRow
                  key={b.key}
                  label={b.label}
                  sub={`${countLabel(b.count)}${
                    b.avgPnl && b.count > 0
                      ? ` · avg ${hidden ? "•••" : formatMoney(b.avgPnl, { signed: true, compact: true })}`
                      : ""
                  }`}
                  value={
                    b.count > 0
                      ? hidden
                        ? "••••"
                        : formatMoney(b.pnl, { signed: true, whole: true })
                      : "—"
                  }
                  secondary={b.count > 0 ? `WR ${pctText(b.winRate)}` : undefined}
                  ratio={b.count > 0 ? Math.abs(b.pnl) / maxHold : 0}
                  tone={b.count > 0 ? pnlTone(b.pnl) : "is-flat"}
                  valueTone={b.count > 0 ? `lj-val ${pnlTone(b.pnl)}` : "lj-val"}
                  hidden={hidden}
                />
              ))}
            </div>
          ) : (
            <EmptyMini>No hold time yet — add entry and exit times on your trades.</EmptyMini>
          )}
        </JournalPanel>

        <JournalPanel
          className="lg:col-span-12"
          title="Seasonality by month"
          subtitle="Net P&L per calendar month across the selected trades"
        >
          <div className="lj-month-grid">
            {monthRows.map((m) => (
              <div
                key={m.month}
                className={cn(
                  "lj-month-cell",
                  m.count === 0 && "is-empty",
                  m.count > 0 && pnlTone(m.pnl),
                )}
              >
                <span className="lj-month-name">{m.label}</span>
                <span className="lj-month-value">
                  {m.count === 0
                    ? "—"
                    : hidden
                      ? "••••"
                      : formatMoney(m.pnl, { signed: true, compact: true })}
                </span>
                <span className="lj-month-sub">
                  {m.count === 0 ? "No trade" : countLabel(m.count)}
                </span>
              </div>
            ))}
          </div>
        </JournalPanel>

        <div className="lg:col-span-12">
          <NewsDaysCard trades={trades} />
        </div>
      </div>
    </div>
  );
}

function seasonalityRows(
  trades: Trade[],
): { month: number; label: string; pnl: number; count: number }[] {
  const acc = Array.from({ length: 12 }, () => ({ pnl: 0, count: 0 }));
  for (const t of trades) {
    const d = new Date(`${t.date}T12:00:00`);
    if (Number.isNaN(d.getTime()) || !Number.isFinite(t.pnl)) continue;
    acc[d.getMonth()].pnl += t.pnl;
    acc[d.getMonth()].count += 1;
  }
  return acc.map((v, i) => ({
    month: i,
    label: new Date(2026, i, 1).toLocaleDateString(undefined, { month: "short" }),
    pnl: Math.round(v.pnl * 100) / 100,
    count: v.count,
  }));
}

/* ── HABITS ───────────────────────────────────────────────────────────────── */
