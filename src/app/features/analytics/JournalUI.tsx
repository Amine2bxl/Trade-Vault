import { useMemo, useState, useId, type CSSProperties, type ReactNode } from "react";
import "./journal-ui.css";
import "./journal-calendar.css";
import "./journal-analytics.css";
import { Modal, InfoTip, cn } from "@/shared/ui";
import { formatMoney, currencySymbol, useFiguresHidden, setFiguresHidden } from "@/shared/currency";
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  ArrowUpRight,
  TrendingUp,
  TrendingDown,
  Sparkles,
} from "@/shared/ui/icons";
import { SymbolLogo } from "@/app/trading/SymbolLogo";
import { monthGrid, weekTotals, type GridDay } from "../calendar/calendarGrid";
import {
  aggregateDays,
  parseCivilDate,
  type BehaviorSummary,
  type DayAgg,
  type LiquidScore,
  type ThisWeekSummary,
} from "@/domain/journalAnalytics";
import { measuredR, isBreakEven, type Trade } from "@/domain/trade";
import { compareChronological } from "@/domain/tradeOrder";

/* ── Formatage partagé ────────────────────────────────────────────────────── */

export function pnlText(
  v: number,
  hidden = false,
  opts: { signed?: boolean; compact?: boolean; whole?: boolean } = {},
): string {
  if (hidden) return "••••";
  return formatMoney(v, {
    signed: opts.signed ?? true,
    compact: opts.compact,
    whole: opts.whole ?? true,
  });
}

export function signedNumber(v: number, digits = 2, suffix = ""): string {
  const sign = v > 0 ? "+" : v < 0 ? "−" : "";
  return `${sign}${Math.abs(v).toFixed(digits)}${suffix}`;
}

export function signedPercent(v: number, digits = 2): string {
  return signedNumber(v * 100, digits, "%");
}

export function pctText(v: number | null, digits = 0): string {
  if (v === null || !Number.isFinite(v)) return "—";
  return `${(v * 100).toFixed(digits)}%`;
}

export function pctDigits(v: number | null, digits = 1): string {
  if (v === null || !Number.isFinite(v)) return "—";
  return `${v.toFixed(digits)}%`;
}

export function signedR(v: number, digits = 2): string {
  return signedNumber(v, digits, "R");
}

export function countLabel(n: number, singular = "trade", plural = "trades"): string {
  return `${n} ${n === 1 ? singular : plural}`;
}

/* ── Préférences persistées ───────────────────────────────────────────────── */

export function usePnlPrivacy(_userId?: string | null) {
  /* L'œil de la barre du haut et ce bouton pilotent le même masque global
     (`formatMoney` remplace alors chaque montant par des points). */
  const hidden = useFiguresHidden();
  return {
    hidden,
    toggle: () => setFiguresHidden(!hidden),
    set: (v: boolean) => setFiguresHidden(v),
  };
}

export function HidePnlButton({ hidden, onToggle }: { hidden: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      className="lj-soft-btn"
      onClick={onToggle}
      aria-pressed={hidden}
      title={hidden ? "Show P&L amounts" : "Hide every P&L amount"}
    >
      <Eye className="h-3.5 w-3.5" />
      <span>{hidden ? "Show P&L" : "Hide P&L"}</span>
    </button>
  );
}

/* ── Panneaux & titres ────────────────────────────────────────────────────── */

export function JournalPanel({
  children,
  className,
  title,
  subtitle,
  action,
  delay = 0,
}: {
  children: ReactNode;
  className?: string;
  title?: ReactNode;
  subtitle?: ReactNode;
  action?: ReactNode;
  delay?: number;
}) {
  return (
    <section
      className={cn("lj-panel dash-arrive", className)}
      style={{ "--d": `${delay}ms` } as CSSProperties}
    >
      {(title || action) && (
        <header className="lj-panel-head">
          <div className="min-w-0">
            {title && <h3 className="lj-panel-title">{title}</h3>}
            {subtitle && <p className="lj-panel-sub">{subtitle}</p>}
          </div>
          {action && <div className="lj-panel-action">{action}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

export function JournalSectionHeading({
  title,
  sub,
  children,
}: {
  title: string;
  sub?: string;
  children?: ReactNode;
}) {
  return (
    <div className="lj-section-heading dash-arrive">
      <h2>{title}</h2>
      {sub && <p>{sub}</p>}
      {children}
    </div>
  );
}

export function JournalEmpty({
  title,
  body,
  icon,
  action,
}: {
  title: string;
  body?: string;
  icon?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="lj-empty">
      <span className="lj-empty-icon">{icon ?? <Sparkles className="h-4 w-4" />}</span>
      <p className="lj-empty-title">{title}</p>
      {body && <p className="lj-empty-body">{body}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

/* ── KPI ──────────────────────────────────────────────────────────────────── */

export function TotalPnlKpi({
  pnl,
  count,
  hidden,
}: {
  pnl: number;
  count: number;
  hidden: boolean;
}) {
  const tone = pnl > 0 ? "is-pos" : pnl < 0 ? "is-neg" : "is-flat";
  return (
    <div className="lj-kpi lj-kpi-total">
      <div className="lj-kpi-top">
        <span className="lj-kpi-label">
          Total P&amp;L{" "}
          <InfoTip text="Net result of every closed trade in the selected period, fees included." />
        </span>
      </div>
      <div className={cn("lj-kpi-value", tone)}>
        {hidden ? "••••" : formatMoney(pnl, { signed: true, whole: true })}
      </div>
      <span className="lj-kpi-sub">{countLabel(count)}</span>
    </div>
  );
}

export function WinRateCard({
  wins,
  losses,
  breakEven,
  winRate,
  hidden = false,
}: {
  wins: number;
  losses: number;
  breakEven: number;
  winRate: number | null;
  hidden?: boolean;
}) {
  const decided = wins + losses;
  const pct = winRate !== null ? Math.round(winRate * 100) : null;
  const total = wins + losses + breakEven;
  const ringPct = hidden ? 0 : (pct ?? 0);
  const r = 25;
  const c = 2 * Math.PI * r;
  return (
    <div className="lj-kpi lj-kpi-win">
      <div className="lj-kpi-top">
        <span className="lj-kpi-label">
          Win rate{" "}
          <InfoTip text="Decisive wins divided by decisive trades. Break-even trades are excluded." />
        </span>
        <span className="lj-mini-chip">{countLabel(total)}</span>
      </div>
      <div className="lj-win-wrap">
        <div className="lj-ring" aria-hidden="true">
          <svg viewBox="0 0 60 60" className="h-full w-full -rotate-90">
            <circle
              cx="30"
              cy="30"
              r={r}
              fill="none"
              stroke="rgba(255,255,255,.08)"
              strokeWidth="4.5"
            />
            <circle
              cx="30"
              cy="30"
              r={r}
              fill="none"
              stroke="var(--tv-text-primary)"
              strokeWidth="4.5"
              strokeLinecap="round"
              strokeDasharray={c}
              strokeDashoffset={c * (1 - ringPct / 100)}
              className="lj-ring-fill"
            />
          </svg>
          <span className="lj-ring-value">{hidden ? "••" : pct !== null ? `${pct}%` : "—"}</span>
        </div>
        <div className="lj-win-side">
          <div className="lj-win-head">
            <span>Wins / losses</span>
            <span>{decided > 0 ? `${wins}W · ${losses}L` : "No decisive trade"}</span>
          </div>
          <div className="lj-wl-track" aria-hidden="true">
            {decided > 0 ? (
              <>
                <span className="win" style={{ flexGrow: Math.max(wins, 0.001) }} />
                <span className="loss" style={{ flexGrow: Math.max(losses, 0.001) }} />
              </>
            ) : (
              <span className="empty" />
            )}
          </div>
          <div className="lj-wl-foot">
            <span className="pos">{wins}W</span>
            {breakEven > 0 && <span className="be">{breakEven} BE</span>}
            <span className="neg">{losses}L</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export function AvgRrCard({
  avgRR,
  rCount,
  total,
  profitFactor,
  chip,
}: {
  avgRR: number | null;
  rCount: number;
  total: number;
  profitFactor?: number | null;
  chip?: string;
}) {
  const value = avgRR !== null ? `${avgRR.toFixed(2)}R` : "—";
  const pos = avgRR !== null ? Math.max(0, Math.min(1, avgRR / 3)) : 0;
  return (
    <div className="lj-kpi lj-kpi-rr">
      <div className="lj-kpi-top">
        <span className="lj-kpi-label">
          Avg win RR{" "}
          <InfoTip text="Average realized R multiple: net P&L divided by the initial risk. Needs a measurable risk on the trade." />
        </span>
        {chip ? (
          <span className="lj-mini-chip">{chip}</span>
        ) : profitFactor !== undefined && profitFactor !== null ? (
          <span className="lj-mini-chip">PF {profitFactor.toFixed(2)}</span>
        ) : null}
      </div>
      <div className="lj-kpi-value">{value}</div>
      <div className="lj-gauge">
        <div className="lj-gauge-track">
          <span className="lj-gauge-fill" style={{ width: `${pos * 100}%` }} />
          {avgRR !== null && <span className="lj-gauge-dot" style={{ left: `${pos * 100}%` }} />}
        </div>
        <div className="lj-gauge-labels" aria-hidden="true">
          <span>0</span>
          <span>1R</span>
          <span>2R</span>
          <span>3R</span>
        </div>
      </div>
      <span className="lj-kpi-sub">
        {rCount > 0 ? `${rCount} of ${total} with measurable R` : "No measurable risk yet"}
      </span>
    </div>
  );
}

export function ProfitFactorCard({
  profitFactor,
  grossProfit,
  grossLoss,
}: {
  profitFactor: number | null;
  grossProfit: number;
  grossLoss: number;
}) {
  const hasLoss = grossLoss > 0;
  const value = profitFactor !== null ? profitFactor.toFixed(2) : grossProfit > 0 ? "∞" : "—";
  const fill =
    profitFactor !== null ? Math.max(0.04, Math.min(1, profitFactor / 5)) : grossProfit > 0 ? 1 : 0;
  return (
    <div className="lj-kpi lj-kpi-pf">
      <div className="lj-kpi-top">
        <span className="lj-kpi-label">
          Profit factor{" "}
          <InfoTip text="Gross wins divided by gross losses. Above 1 means the wins outweigh the losses." />
        </span>
      </div>
      <div className="lj-kpi-value">{value}</div>
      <div className="lj-gauge">
        <div className="lj-gauge-track">
          <span className="lj-gauge-fill" style={{ width: `${fill * 100}%` }} />
        </div>
      </div>
      <span className="lj-kpi-sub">
        {hasLoss
          ? "Gross wins ÷ gross losses"
          : grossProfit > 0
            ? "No losing trade in this period"
            : "No closed trade yet"}
      </span>
    </div>
  );
}

export function AvgWinLossCard({
  avgWin,
  avgLoss,
  hidden = false,
}: {
  avgWin: number;
  avgLoss: number;
  hidden?: boolean;
}) {
  const hasWin = avgWin > 0;
  const hasLoss = avgLoss < 0;
  const ratio = hasWin && hasLoss ? Math.abs(avgWin / avgLoss) : null;
  const lossShare = hasWin && hasLoss ? Math.min(1, Math.abs(avgLoss) / avgWin) : hasLoss ? 1 : 0;
  return (
    <div className="lj-kpi lj-kpi-awl">
      <div className="lj-kpi-top">
        <span className="lj-kpi-label">
          Avg win / loss{" "}
          <InfoTip text="Average winning trade compared with the average losing trade. The ratio shows how many dollars you win per dollar lost." />
        </span>
        {ratio !== null && <span className="lj-mini-chip">{ratio.toFixed(1)} : 1</span>}
      </div>
      <div className="lj-awl-rows">
        <div className="lj-awl-row">
          <span className="lj-awl-label">Win</span>
          <span className="lj-awl-track">
            <span
              className="lj-awl-fill is-win"
              style={{ width: hasWin && !hidden ? "100%" : "0%" }}
            />
          </span>
          <span className="lj-awl-value">
            {hasWin ? (hidden ? "••••" : formatMoney(avgWin, { signed: false, whole: true })) : "—"}
          </span>
        </div>
        <div className="lj-awl-row">
          <span className="lj-awl-label">Loss</span>
          <span className="lj-awl-track">
            <span
              className="lj-awl-fill is-loss"
              style={{ width: hasLoss && !hidden ? `${lossShare * 100}%` : "0%" }}
            />
          </span>
          <span className="lj-awl-value">
            {hasLoss
              ? hidden
                ? "••••"
                : formatMoney(Math.abs(avgLoss), { signed: false, whole: true })
              : "—"}
          </span>
        </div>
      </div>
      <span className="lj-kpi-sub">
        {ratio === null ? "Needs at least one win and one loss" : "Dollars won per dollar lost"}
      </span>
    </div>
  );
}
export function BestWorstCard({
  kind,
  trade,
  hidden,
}: {
  kind: "best" | "worst";
  trade: Trade | null;
  hidden: boolean;
}) {
  const isBest = kind === "best";
  const pnl = trade?.pnl ?? 0;
  return (
    <div className={cn("lj-kpi lj-kpi-extreme", isBest ? "is-best" : "is-worst")}>
      <div className="lj-kpi-top">
        <span className="lj-kpi-label">
          {isBest ? "Best trade" : "Worst trade"}
          <InfoTip text="Single largest winning / losing trade in the selected period." />
        </span>
      </div>
      {trade ? (
        <>
          <div className={cn("lj-kpi-value", isBest ? "is-pos" : "is-neg")}>
            {hidden ? "••••" : formatMoney(pnl, { signed: true, whole: true })}
          </div>
          <div className="lj-extreme-foot">
            <span className={cn("lj-pill", isBest ? "is-pos" : "is-neg")}>
              {isBest ? "Best" : "Worst"}
            </span>
            <span className="truncate text-[11px] text-slate-500">
              {trade.symbol} {trade.strategy ? `· ${trade.strategy}` : ""}
            </span>
          </div>
        </>
      ) : (
        <>
          <div className="lj-kpi-value">—</div>
          <span className="lj-kpi-sub">No trade in this period</span>
        </>
      )}
    </div>
  );
}

export function MiniStat({
  label,
  value,
  sub,
  tone = "neutral",
  info,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  tone?: "neutral" | "pos" | "neg";
  info?: string;
}) {
  return (
    <div className="lj-mini-stat">
      <span className="lj-mini-stat-label">
        {label} {info && <InfoTip text={info} />}
      </span>
      <span
        className={cn("lj-mini-stat-value", tone === "pos" && "is-pos", tone === "neg" && "is-neg")}
      >
        {value}
      </span>
      {sub && <span className="lj-mini-stat-sub">{sub}</span>}
    </div>
  );
}

/* ── Score radar ──────────────────────────────────────────────────────────── */

export function LiquidScoreRadar({
  score,
  trades,
  hidden = false,
}: {
  score: LiquidScore;
  trades: number;
  hidden?: boolean;
}) {
  const cx = 150;
  const cy = 118;
  const radius = 82;
  const n = score.spokes.length;
  const angle = (i: number) => (Math.PI * 2 * i) / n - Math.PI / 2;
  const point = (i: number, r: number): [number, number] => [
    cx + r * Math.cos(angle(i)),
    cy + r * Math.sin(angle(i)),
  ];
  const ring = (r: number) => score.spokes.map((_, i) => point(i, r).join(",")).join(" ");
  const dataPoints = score.spokes
    .map((s, i) => point(i, (Math.max(0, Math.min(100, s.value)) / 100) * radius).join(","))
    .join(" ");
  return (
    <div className="lj-score">
      <div className="lj-score-top">
        <div>
          <div className="lj-kpi-label">
            Liquid score{" "}
            <InfoTip text="Composite out of 100 across five axes: win rate, profit factor, average R, consistency and discipline. It is a reading aid, not a promise." />
          </div>
          <div className="lj-score-sub">All trades in view · {countLabel(trades)}</div>
        </div>
        <div className="lj-score-overall" aria-label={`Liquid score ${score.overall} out of 100`}>
          {hidden ? "••" : score.hasSample ? score.overall : "—"}
        </div>
      </div>

      <div className="lj-radar-wrap">
        <svg
          viewBox="0 0 300 236"
          className="lj-radar-svg"
          role="img"
          aria-label="Liquid score radar"
        >
          {[0.25, 0.5, 0.75, 1].map((f) => (
            <polygon
              key={f}
              points={ring(radius * f)}
              fill="none"
              stroke="rgba(255,255,255,.075)"
              strokeWidth="1"
            />
          ))}
          {score.spokes.map((s, i) => {
            const [x, y] = point(i, radius);
            return (
              <line
                key={s.key}
                x1={cx}
                y1={cy}
                x2={x}
                y2={y}
                stroke="rgba(255,255,255,.07)"
                strokeWidth="1"
              />
            );
          })}
          <polygon
            points={dataPoints}
            fill="rgba(255,255,255,.10)"
            stroke={hidden ? "rgba(255,255,255,.35)" : "rgba(255,255,255,.88)"}
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          {score.spokes.map((s, i) => {
            const [x, y] = point(i, (Math.max(0, Math.min(100, s.value)) / 100) * radius);
            return (
              <circle
                key={s.key}
                cx={x}
                cy={y}
                r={2.6}
                fill={hidden ? "rgba(255,255,255,.35)" : "var(--tv-text-primary)"}
                stroke="var(--tv-plate-1)"
                strokeWidth="1"
              />
            );
          })}
          {score.spokes.map((s, i) => {
            const [x, y] = point(i, radius + 22);
            const anchor =
              Math.cos(angle(i)) > 0.25 ? "start" : Math.cos(angle(i)) < -0.25 ? "end" : "middle";
            return (
              <text
                key={s.key}
                x={x}
                y={y + 3}
                textAnchor={anchor}
                fill="rgba(255,255,255,.58)"
                fontSize="10"
                fontWeight="600"
              >
                {s.label}
              </text>
            );
          })}
        </svg>
      </div>

      <div className="lj-spoke-grid">
        {score.spokes.map((s) => (
          <div key={s.key} className="lj-spoke">
            <span className="lj-spoke-label">{s.label}</span>
            <span className="lj-spoke-value">{s.available ? Math.round(s.value) : "—"}</span>
            <span className="lj-spoke-track" aria-hidden="true">
              <span style={{ width: `${s.available && !hidden ? s.value : 0}%` }} />
            </span>
          </div>
        ))}
      </div>
      <p className="lj-score-hint">
        {score.hasSample ? (
          <>
            Weakest spoke: <b>{score.weakest.label}</b>{" "}
            {score.weakest.available ? `${Math.round(score.weakest.value)}/100` : "— no sample"}.
            Work on it first; the score follows.
          </>
        ) : (
          "Log closed trades to light up the five spokes."
        )}
      </p>
    </div>
  );
}

/* ── P&L de la semaine ────────────────────────────────────────────────────── */

export function WeeklyPnlCard({ week, hidden }: { week: ThisWeekSummary; hidden: boolean }) {
  const maxAbs = Math.max(1, ...week.days.map((d) => Math.abs(d.pnl)));
  const letters = ["M", "T", "W", "T", "F", "S", "S"];
  return (
    <div className="lj-week">
      <div className="lj-week-head">
        <div>
          <div className="lj-kpi-label">This week</div>
          <div className="lj-week-range">{formatDayRange(week.start, week.end)}</div>
        </div>
        <span className="lj-mini-chip">{countLabel(week.count)}</span>
      </div>
      <div
        className={cn(
          "lj-week-total",
          week.totalPnl > 0 ? "is-pos" : week.totalPnl < 0 ? "is-neg" : "",
        )}
      >
        {hidden ? "••••" : formatMoney(week.totalPnl, { signed: true, whole: true })}
      </div>
      <div className="lj-week-chips">
        <span className="lj-chip">
          Trades <b>{week.count}</b>
        </span>
        <span className="lj-chip">
          Win rate <b>{hidden ? "••" : pctText(week.winRate)}</b>
        </span>
        <span className="lj-chip">
          {week.wins}W · {week.losses}L
        </span>
      </div>
      <div className="lj-week-bars" role="img" aria-label="Daily P&L of the current week">
        {week.days.map((d) => {
          const has = d.count > 0;
          const height = has ? Math.max(7, (Math.abs(d.pnl) / maxAbs) * 100) : 0;
          const tone = !has ? "is-empty" : d.pnl > 0 ? "is-pos" : d.pnl < 0 ? "is-neg" : "is-flat";
          return (
            <div
              key={d.date}
              className={cn("lj-week-col", d.isToday && "is-today", d.isFuture && "is-future")}
            >
              <span className={cn("lj-week-val", tone)}>
                {!has
                  ? "—"
                  : hidden
                    ? "•••"
                    : formatMoney(d.pnl, {
                        signed: true,
                        whole: true,
                        compact: Math.abs(d.pnl) >= 1000,
                      })}
              </span>
              <div className="lj-week-track">
                {has && (
                  <span className={cn("lj-week-fill", tone)} style={{ height: `${height}%` }} />
                )}
              </div>
              <span className="lj-week-day">{letters[d.dayIndex]}</span>
              <span className="lj-week-date">{Number(d.date.slice(8, 10))}</span>
            </div>
          );
        })}
      </div>
      <div className="lj-week-foot">
        {week.bestDay ? (
          <>
            <span>
              Best day <b>{formatShortDay(week.bestDay.date)}</b>{" "}
              <em className={week.bestDay.pnl >= 0 ? "is-pos" : "is-neg"}>
                {hidden ? "•••" : formatMoney(week.bestDay.pnl, { signed: true, compact: true })}
              </em>
            </span>
            {week.worstDay && week.worstDay.date !== week.bestDay.date && (
              <span>
                Worst <b>{formatShortDay(week.worstDay.date)}</b>{" "}
                <em className={week.worstDay.pnl >= 0 ? "is-pos" : "is-neg"}>
                  {hidden ? "•••" : formatMoney(week.worstDay.pnl, { signed: true, compact: true })}
                </em>
              </span>
            )}
          </>
        ) : (
          <span>No trade this week yet.</span>
        )}
      </div>
    </div>
  );
}

function formatShortDay(date: string): string {
  const d = parseCivilDate(date);
  if (Number.isNaN(d.getTime())) return date;
  return d.toLocaleDateString(undefined, { weekday: "short" });
}

function formatDayRange(start: string, end: string): string {
  const a = parseCivilDate(start);
  const b = parseCivilDate(end);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return `${start} → ${end}`;
  const fmt = (d: Date, withYear: boolean) =>
    d.toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      ...(withYear ? { year: "numeric" } : {}),
    });
  return `${fmt(a, a.getFullYear() !== b.getFullYear())} – ${fmt(b, true)}`;
}

/* ── Comportement du trader ───────────────────────────────────────────────── */

export function BehaviorCard({ behavior, hidden }: { behavior: BehaviorSummary; hidden: boolean }) {
  const cleanPct = behavior.cleanRate !== null ? Math.round(behavior.cleanRate * 100) : null;
  const riskFirst = behavior.sizing.first.avgRisk;
  const riskAfterLoss = behavior.sizing.afterLoss.avgRisk;
  const lossSizingPct =
    riskFirst && riskFirst > 0 && riskAfterLoss !== null
      ? ((riskAfterLoss - riskFirst) / riskFirst) * 100
      : null;
  return (
    <div className="lj-behavior">
      <div className="lj-behavior-grid">
        <div className="lj-behavior-cell">
          <span className="lj-behavior-label">Clean execution</span>
          <span className="lj-behavior-value">{cleanPct !== null ? `${cleanPct}%` : "—"}</span>
          <span className="lj-behavior-sub">
            {behavior.cleanCount} of {behavior.total} trades with no mistake
          </span>
          <span className="lj-behavior-track" aria-hidden="true">
            <span style={{ width: `${cleanPct ?? 0}%` }} />
          </span>
        </div>
        <div className="lj-behavior-cell">
          <span className="lj-behavior-label">After a loss</span>
          <span className="lj-behavior-value">
            {behavior.afterLoss.count > 0 ? pctText(behavior.afterLoss.winRate) : "—"}
          </span>
          <span className="lj-behavior-sub">
            {behavior.afterLoss.count > 0
              ? `${countLabel(behavior.afterLoss.count)} · avg ${hidden ? "•••" : formatMoney(behavior.afterLoss.avgPnl, { signed: true, whole: true })}`
              : "No trade taken after a loss yet"}
          </span>
        </div>
        <div className="lj-behavior-cell">
          <span className="lj-behavior-label">After a win</span>
          <span className="lj-behavior-value">
            {behavior.afterWin.count > 0 ? pctText(behavior.afterWin.winRate) : "—"}
          </span>
          <span className="lj-behavior-sub">
            {behavior.afterWin.count > 0
              ? `${countLabel(behavior.afterWin.count)} · avg ${hidden ? "•••" : formatMoney(behavior.afterWin.avgPnl, { signed: true, whole: true })}`
              : "No trade taken after a win yet"}
          </span>
        </div>
        <div className="lj-behavior-cell">
          <span className="lj-behavior-label">Max trades / day</span>
          <span className="lj-behavior-value">{behavior.maxTradesDay || "—"}</span>
          <span className="lj-behavior-sub">
            {behavior.avgTradesPerDay !== null
              ? `avg ${behavior.avgTradesPerDay.toFixed(1)} over ${countLabel(behavior.tradingDays, "trading day", "trading days")}`
              : "No trading day yet"}
          </span>
        </div>
        <div className="lj-behavior-cell">
          <span className="lj-behavior-label">Profit given back</span>
          <span className="lj-behavior-value">
            {behavior.dayShapes.gaveBack.days > 0
              ? hidden
                ? "••••"
                : formatMoney(behavior.givebackTotal, { signed: false, whole: true })
              : "—"}
          </span>
          <span className="lj-behavior-sub">
            {behavior.dayShapes.gaveBack.days > 0
              ? `${countLabel(behavior.dayShapes.gaveBack.days, "day", "days")} closed below their peak`
              : "No day closed below its peak"}
          </span>
        </div>
        <div className="lj-behavior-cell">
          <span className="lj-behavior-label">Fees paid</span>
          <span className="lj-behavior-value">
            {behavior.fees.coverage > 0
              ? hidden
                ? "••••"
                : formatMoney(behavior.fees.total, { signed: false, whole: true })
              : "—"}
          </span>
          <span className="lj-behavior-sub">
            {behavior.fees.coverage > 0
              ? `avg ${
                  behavior.fees.avgPerTrade !== null && !hidden
                    ? formatMoney(behavior.fees.avgPerTrade, { signed: false, whole: true })
                    : "•••"
                } per trade`
              : "No fees logged on these trades"}
          </span>
        </div>
      </div>
      <div className="lj-behavior-foot">
        {lossSizingPct !== null && Math.abs(lossSizingPct) >= 8 ? (
          <span className={lossSizingPct > 0 ? "is-warn" : "is-good"}>
            {lossSizingPct > 0
              ? `You size ${Math.round(lossSizingPct)}% bigger after a loss (${
                  hidden ? "•••" : formatMoney(riskAfterLoss ?? 0, { whole: true })
                } vs ${hidden ? "•••" : formatMoney(riskFirst ?? 0, { whole: true })}).`
              : `You size ${Math.abs(Math.round(lossSizingPct))}% smaller after a loss.`}
          </span>
        ) : behavior.dayShapes.gaveBack.days > 0 ? (
          <span className="is-warn">
            Gave back profit on {countLabel(behavior.dayShapes.gaveBack.days, "day", "days")}
            {hidden
              ? ""
              : ` · ${formatMoney(behavior.givebackTotal, { signed: false, whole: true })} off the peak`}
            .
          </span>
        ) : (
          <span className="is-good">No revenge sizing or give-back pattern detected.</span>
        )}
      </div>
    </div>
  );
}

/* ── Calendrier P&L ───────────────────────────────────────────────────────── */

type CalendarMetric = "$" | "R" | "%";

export { PnlCalendar } from "./JournalCalendar";
