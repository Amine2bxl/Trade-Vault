type CalendarMetric = "$" | "R" | "%";

import { useId, useMemo, useState, type CSSProperties } from "react";
import { Modal, cn } from "@/shared/ui";
import { formatMoney, currencySymbol } from "@/shared/currency";
import {
  ChevronLeft,
  ChevronRight,
  ArrowUpRight,
  TrendingUp,
  TrendingDown,
  Eye,
} from "@/shared/ui/icons";
import { SymbolLogo } from "@/app/trading/SymbolLogo";
import { monthGrid, weekTotals, type GridDay } from "../calendar/calendarGrid";
import { aggregateDays, parseCivilDate, type DayAgg } from "@/domain/journalAnalytics";
import { measuredR, isBreakEven, type Trade } from "@/domain/trade";
import { compareChronological } from "@/domain/tradeOrder";
import { countLabel, pctText, signedPercent, signedR } from "./JournalUI";

interface WeekSummary {
  pnl: number;
  rSum: number;
  rCount: number;
  trades: number;
  days: number;
  wins: number;
  decided: number;
}

export function PnlCalendar({
  trades,
  year,
  month,
  onMonthChange,
  accountSize,
  onAccountSizeChange,
  hidden,
  onEditTrade,
}: {
  trades: Trade[];
  year: number;
  month: number;
  onMonthChange: (delta: number) => void;
  accountSize: number;
  onAccountSizeChange?: (value: number) => void;
  hidden: boolean;
  onEditTrade?: (trade: Trade) => void;
}) {
  const [metric, setMetric] = useState<CalendarMetric>("$");
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const titleId = useId();

  const byDate = useMemo(() => aggregateDays(trades), [trades]);
  const monthPrefix = `${year}-${String(month + 1).padStart(2, "0")}`;
  const monthDays = useMemo(
    () =>
      Object.values(byDate)
        .filter((d) => d.date.startsWith(monthPrefix))
        .sort((a, b) => a.date.localeCompare(b.date)),
    [byDate, monthPrefix],
  );
  const grid = useMemo(() => monthGrid(year, month), [year, month]);

  const monthPnl = monthDays.reduce((s, d) => s + d.pnl, 0);
  const monthCount = monthDays.reduce((s, d) => s + d.count, 0);
  const monthWins = monthDays.reduce((s, d) => s + d.wins, 0);
  const monthDecided = monthDays.reduce((s, d) => s + d.decided, 0);
  const monthR = monthDays.reduce((s, d) => s + d.rSum, 0);
  const monthWR = monthDecided > 0 ? monthWins / monthDecided : null;
  const maxAbs = Math.max(0, ...monthDays.map((d) => Math.abs(d.pnl)));
  const bestPositive =
    monthDays.filter((d) => d.pnl > 0).sort((a, b) => b.pnl - a.pnl)[0]?.date ?? null;
  const today = useMemo(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }, []);

  const monthTitle = new Date(year, month, 1).toLocaleDateString(undefined, {
    month: "long",
    year: "numeric",
  });
  const monthReturn = accountSize > 0 ? monthPnl / accountSize : null;

  const formatCellValue = (agg: DayAgg): string => {
    if (hidden) return "•••";
    if (metric === "R") {
      if (agg.rCount === 0) return "—";
      return signedR(agg.rSum);
    }
    if (metric === "%") {
      if (accountSize <= 0) return "—";
      return signedPercent(agg.pnl / accountSize);
    }
    return formatMoney(agg.pnl, { signed: true, whole: true });
  };

  const weekSummary = (row: GridDay[]): WeekSummary => {
    const totals = weekTotals(row, byDate);
    let rSum = 0;
    let rCount = 0;
    let wins = 0;
    let decided = 0;
    for (const cell of row) {
      if (!cell.inMonth) continue;
      const agg = byDate[cell.date];
      if (!agg) continue;
      rSum += agg.rSum;
      rCount += agg.rCount;
      wins += agg.wins;
      decided += agg.decided;
    }
    return {
      pnl: totals.pnl,
      rSum,
      rCount,
      trades: totals.trades,
      days: totals.days,
      wins,
      decided,
    };
  };

  const formatWeekValue = (w: WeekSummary): string => {
    if (hidden) return "•••";
    if (metric === "R") return w.rCount > 0 ? signedR(w.rSum) : "—";
    if (metric === "%") return accountSize > 0 ? signedPercent(w.pnl / accountSize) : "—";
    return formatMoney(w.pnl, { signed: true, whole: true });
  };

  const selectedAgg = selectedDate ? byDate[selectedDate] : undefined;
  const selectedTrades = useMemo(() => {
    if (!selectedDate) return [];
    return trades
      .filter((t) => t.date === selectedDate)
      .sort((a, b) => compareChronological(b, a) || a.id.localeCompare(b.id));
  }, [trades, selectedDate]);
  const selectedLabel = selectedDate
    ? parseCivilDate(selectedDate).toLocaleDateString(undefined, {
        weekday: "long",
        month: "long",
        day: "numeric",
        year: "numeric",
      })
    : "";

  return (
    <div className="lj-cal">
      <div className="lj-cal-head">
        <div className="min-w-0">
          <h3 className="lj-panel-title">P&amp;L Calendar</h3>
          <p className="lj-panel-sub">Click a day to see its trades</p>
        </div>
        <div className="lj-cal-controls">
          <div className="lj-seg" role="group" aria-label="Calendar metric">
            {(["$", "R", "%"] as CalendarMetric[]).map((m) => (
              <button
                key={m}
                type="button"
                className={cn("lj-seg-btn", metric === m && "is-active")}
                onClick={() => setMetric(m)}
                aria-pressed={metric === m}
              >
                {m}
              </button>
            ))}
          </div>
          <div className="lj-cal-nav">
            <button
              type="button"
              className="lj-icon-btn"
              onClick={() => onMonthChange(-1)}
              aria-label="Previous month"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="lj-cal-month">{monthTitle}</span>
            <button
              type="button"
              className="lj-icon-btn"
              onClick={() => onMonthChange(1)}
              aria-label="Next month"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      <div className="lj-cal-summary">
        <h4 className="lj-cal-month-title">{monthTitle}</h4>
        <span className={cn("lj-cal-return", monthPnl > 0 && "is-pos", monthPnl < 0 && "is-neg")}>
          {hidden
            ? "••••"
            : monthReturn !== null
              ? signedPercent(monthReturn, 1)
              : formatMoney(monthPnl, { signed: true, whole: true })}
        </span>
        <span className="lj-cal-summary-sep" aria-hidden="true" />
        <span className="lj-cal-summary-meta">
          {countLabel(monthDays.length, "trading day", "trading days")} · {countLabel(monthCount)}
          {monthCount > 0 && <> · Win rate {hidden ? "••" : pctText(monthWR)}</>}
        </span>
      </div>

      <div className="lj-cal-scroll">
        <div className="lj-cal-grid" role="grid" aria-label={`P&L calendar for ${monthTitle}`}>
          <div className="lj-cal-weekdays" role="row">
            {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
              <span key={d} role="columnheader" className="lj-cal-weekday">
                {d}
              </span>
            ))}
            <span role="columnheader" className="lj-cal-weekday is-week">
              Week
            </span>
          </div>

          {grid.map((row, rowIndex) => {
            const week = weekSummary(row);
            return (
              <div key={rowIndex} className="lj-cal-row" role="row">
                {row.map((cell) => {
                  const agg = byDate[cell.date];
                  const has = !!agg && agg.count > 0;
                  const isBest = !hidden && cell.inMonth && has && cell.date === bestPositive;
                  const tone = hidden
                    ? "masked"
                    : !has
                      ? "empty"
                      : agg!.pnl > 0
                        ? "win"
                        : agg!.pnl < 0
                          ? "loss"
                          : "flat";
                  const intensity =
                    has && !hidden && maxAbs > 0
                      ? 0.22 + 0.78 * Math.min(1, Math.abs(agg!.pnl) / maxAbs)
                      : 0.25;
                  const wr = agg?.winRate ?? null;
                  const isToday = cell.date === today;
                  return (
                    <button
                      key={cell.date}
                      type="button"
                      role="gridcell"
                      disabled={!has}
                      onClick={() => has && setSelectedDate(cell.date)}
                      className={cn(
                        "lj-cal-cell",
                        `is-${tone}`,
                        !cell.inMonth && "is-out",
                        isBest && "is-best",
                        isToday && "is-today",
                      )}
                      style={{ "--lj-i": intensity } as CSSProperties}
                      aria-label={
                        has
                          ? `${cell.date}, ${countLabel(agg!.count)}, ${hidden ? "P&L hidden" : formatMoney(agg!.pnl, { signed: true })}`
                          : `${cell.date}, no trade`
                      }
                    >
                      <span className="lj-cal-date">{cell.day}</span>
                      {has ? (
                        <>
                          <span className="lj-cal-value">{formatCellValue(agg!)}</span>
                          <span className="lj-cal-meta">
                            {hidden
                              ? countLabel(agg!.count)
                              : `${countLabel(agg!.count)} · ${pctText(wr)}`}
                          </span>
                          <span className="lj-cal-bar" aria-hidden="true">
                            <span style={{ width: `${hidden ? 0 : (wr ?? 0) * 100}%` }} />
                          </span>
                        </>
                      ) : (
                        <span className="lj-cal-nodata" aria-hidden="true">
                          —
                        </span>
                      )}
                    </button>
                  );
                })}
                <div
                  className={cn("lj-cal-week", week.pnl > 0 && "is-pos", week.pnl < 0 && "is-neg")}
                >
                  <span className="lj-cal-week-label">Week</span>
                  <span className="lj-cal-week-value">{formatWeekValue(week)}</span>
                  <span className="lj-cal-week-meta">
                    {week.trades > 0
                      ? `${countLabel(week.trades)} · ${countLabel(week.days, "day", "days")}`
                      : "No trades"}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="lj-cal-foot">
        <label className="lj-account">
          <span className="lj-account-label">
            Account size for trades with no prop or live account
          </span>
          <span className="lj-account-input">
            <span aria-hidden="true">{currencySymbol()}</span>
            <input
              type="number"
              min={0}
              step={500}
              inputMode="numeric"
              value={accountSize}
              disabled={!onAccountSizeChange}
              onChange={(e) => {
                const next = Number(e.target.value);
                onAccountSizeChange?.(Number.isFinite(next) && next >= 0 ? next : 0);
              }}
              aria-label="Account size for percentage returns"
            />
          </span>
        </label>
        {monthCount > 0 && (
          <div className="lj-cal-foot-stats">
            <span>
              Month R <b>{hidden ? "••" : signedR(monthR)}</b>
            </span>
            <span>
              Win rate <b>{hidden ? "••" : pctText(monthWR)}</b>
            </span>
          </div>
        )}
      </div>

      <Modal
        open={!!selectedDate && !!selectedAgg}
        onClose={() => setSelectedDate(null)}
        size="sm"
        labelledBy={titleId}
        className="lj-day-modal"
      >
        {selectedDate && selectedAgg && (
          <div className="lj-day-modal-body">
            <div className="lj-day-modal-head">
              <div>
                <p className="lj-kpi-label">Day detail</p>
                <h3 id={titleId} className="lj-day-modal-title">
                  {selectedLabel}
                </h3>
              </div>
              <div className="text-right">
                <div
                  className={cn(
                    "lj-day-modal-pnl",
                    selectedAgg.pnl > 0 ? "is-pos" : selectedAgg.pnl < 0 ? "is-neg" : "",
                  )}
                >
                  {hidden ? "••••" : formatMoney(selectedAgg.pnl, { signed: true, whole: true })}
                </div>
                <div className="lj-day-modal-meta">
                  {countLabel(selectedAgg.count)} · Win rate{" "}
                  {hidden ? "••" : pctText(selectedAgg.winRate)}
                  {selectedAgg.rCount > 0 && !hidden ? ` · ${signedR(selectedAgg.rSum)}` : ""}
                </div>
              </div>
            </div>

            <div className="lj-day-trades">
              {selectedTrades.map((t) => {
                const r = measuredR(t);
                const tone = isBreakEven(t) ? "" : t.pnl > 0 ? "is-pos" : "is-neg";
                const row = (
                  <>
                    <SymbolLogo symbol={t.symbol} size="sm" />
                    <span className="lj-day-trade-main">
                      <span className="lj-day-trade-symbol">
                        {t.symbol}
                        <span
                          className={cn("lj-day-trade-side", t.direction === "short" && "is-short")}
                        >
                          {t.direction === "short"
                            ? "Short"
                            : t.direction === "long"
                              ? "Long"
                              : "BE"}
                        </span>
                      </span>
                      <span className="lj-day-trade-sub">
                        {[
                          t.entryTime,
                          t.strategy,
                          t.setupQuality > 0 ? `Grade ${gradeLetter(t.setupQuality)}` : "",
                        ]
                          .filter(Boolean)
                          .join(" · ") || "No detail"}
                      </span>
                    </span>
                    <span className="lj-day-trade-right">
                      <span className={cn("lj-day-trade-pnl", tone)}>
                        {hidden ? "••••" : formatMoney(t.pnl, { signed: true, whole: true })}
                      </span>
                      <span className="lj-day-trade-r">
                        {r !== null && !hidden ? signedR(r) : ""}
                      </span>
                    </span>
                    {onEditTrade && (
                      <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-slate-600" />
                    )}
                  </>
                );
                return onEditTrade ? (
                  <button
                    key={t.id}
                    type="button"
                    className="lj-day-trade is-clickable"
                    onClick={() => {
                      setSelectedDate(null);
                      onEditTrade(t);
                    }}
                  >
                    {row}
                  </button>
                ) : (
                  <div key={t.id} className="lj-day-trade">
                    {row}
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              className="lj-soft-btn w-full justify-center"
              onClick={() => setSelectedDate(null)}
            >
              Close
            </button>
          </div>
        )}
      </Modal>
    </div>
  );
}

function gradeLetter(q: number): string {
  return (
    ({ 5: "A+", 4: "A", 3: "B", 2: "C", 1: "D" } as Record<number, string>)[Math.round(q)] ?? "—"
  );
}

/* ── Petits blocs réutilisables (Analytics) ───────────────────────────────── */

export function ToneValue({
  value,
  hidden = false,
  className,
}: {
  value: number;
  hidden?: boolean;
  className?: string;
}) {
  return (
    <span className={cn("tv-num", value > 0 ? "is-pos" : value < 0 ? "is-neg" : "", className)}>
      {hidden ? "••••" : formatMoney(value, { signed: true, whole: true })}
    </span>
  );
}

export function TrendBadge({ value, hidden = false }: { value: number; hidden?: boolean }) {
  const pos = value >= 0;
  return (
    <span className={cn("lj-trend-badge", pos ? "is-pos" : "is-neg")}>
      {pos ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
      {hidden ? "•••" : formatMoney(value, { signed: true, compact: true })}
    </span>
  );
}

export { Eye };
