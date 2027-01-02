import { useEffect, useId, useMemo, useReducer, useState, type CSSProperties } from "react";
import {
  Area,
  AreaChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ChevronDown, ShieldCheck, SlidersHorizontal, Sparkles } from "@/shared/ui/icons";
import { EmptyState, Kpi, KpiGrid, PageContainer, ScrollArea, cn } from "@/shared/ui";
import { formatMoney } from "@/shared/currency";
import { usePageView } from "@/app/hooks/usePageView";
import { useLiveTable } from "@/app/hooks/useLiveTable";
import { useAuth } from "@/app/contexts/AuthContext";
import { useAccounts } from "@/app/contexts/AccountContext";
import { loadStartingBalance } from "@/app/store";
import { nsKey, usePersistedValue, writeJSON } from "@/app/utils/persistence";
import { useT } from "@/app/i18n/LanguageContext";
import { weekdayNames } from "@/shared/weekday";
import StatsEquityChart from "./StatsEquityChart";
import { AXIS_TICK, CHART_RED, formatAxisDate } from "@/app/trading/chartTheme";
import type { Trade } from "@/domain/trade";
import { computeStats } from "@/domain/tradeCalcs";
import { computeQuantStats } from "@/domain/quantStats";
import {
  addDays,
  computeBehavior,
  computeLiquidScore,
  computeRiskStats,
  filterByRange,
  localDateStr,
  parseCivilDate,
  rangeForPeriod,
  type CustomRange,
  type PeriodKey,
} from "@/domain/journalAnalytics";
import {
  AvgRrCard,
  BestWorstCard,
  HidePnlButton,
  JournalEmpty,
  JournalPanel,
  JournalSectionHeading,
  LiquidScoreRadar,
  MiniStat,
  PnlCalendar,
  ProfitFactorCard,
  TotalPnlKpi,
  WinRateCard,
  countLabel,
  pctText,
  signedPercent,
  signedR,
  usePnlPrivacy,
} from "./JournalUI";
import {
  HabitsTab,
  InsightsTab,
  PerformanceTab,
  PsychologyTab,
  TimeTab,
} from "./JournalAnalyticsTabs";

interface AnalyticsProps {
  trades: Trade[];
}

const ANALYTICS_VIEWS = [
  "overview",
  "performance",
  "time",
  "habits",
  "psychology",
  "insights",
  "risk",
] as const;

type AnalyticsView = (typeof ANALYTICS_VIEWS)[number];

const TABS: { id: AnalyticsView; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "performance", label: "Performance" },
  { id: "time", label: "Time" },
  { id: "habits", label: "Habits" },
  { id: "psychology", label: "Psychology" },
  { id: "insights", label: "Insights" },
  { id: "risk", label: "Risk" },
];

const PERIOD_OPTIONS: { key: PeriodKey; label: string }[] = [
  { key: "all", label: "All time" },
  { key: "week", label: "This week" },
  { key: "month", label: "This month" },
  { key: "year", label: "This year" },
  { key: "7d", label: "7D" },
  { key: "30d", label: "30D" },
  { key: "90d", label: "90D" },
  { key: "custom", label: "Custom" },
];

const PERIOD_KEYS = new Set(PERIOD_OPTIONS.map((p) => p.key));
const NO_DAYS: string[] = [];
const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

function shortDate(date: string): string {
  const d = parseCivilDate(date);
  if (Number.isNaN(d.getTime())) return date;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function formatPeriodLabel(
  period: PeriodKey,
  range: { from: string | null; to: string | null },
): string {
  const now = new Date();
  switch (period) {
    case "all":
      return "All time";
    case "week":
      return range.from && range.to
        ? `${shortDate(range.from)} – ${shortDate(range.to)}`
        : "This week";
    case "month":
      return now.toLocaleDateString(undefined, { month: "long", year: "numeric" });
    case "year":
      return String(now.getFullYear());
    case "7d":
      return "Last 7 days";
    case "30d":
      return "Last 30 days";
    case "90d":
      return "Last 90 days";
    case "custom":
      return range.from && range.to
        ? `${shortDate(range.from)} – ${shortDate(range.to)}`
        : "Custom range";
    default:
      return "All time";
  }
}

function weekdayOf(date: string): number {
  const d = parseCivilDate(date);
  return Number.isNaN(d.getTime()) ? -1 : d.getDay();
}

function quantStatus(
  status: "unverified_returns" | "insufficient" | "no_variance" | "no_downside" | "available",
  kind: "sharpe" | "sortino",
): string {
  if (status === "available") return "Annualized on verified daily returns";
  if (status === "unverified_returns") return "Needs verified daily returns";
  if (status === "insufficient") return "At least 10 sessions needed";
  return kind === "sharpe" ? "No return variance" : "No downside observed";
}

export default function Analytics({ trades }: AnalyticsProps) {
  const { t, lang } = useT();
  const { user } = useAuth();
  const { activeId, accounts } = useAccounts();
  const [view, setView] = usePageView("analytics", ANALYTICS_VIEWS, "overview");
  const { hidden, toggle } = usePnlPrivacy(user?.id);

  /* Filtres mémorisés par utilisateur : période, bornes custom, jours. */
  const periodKey = nsKey(user?.id, "analytics.period.v2");
  const daysKey = nsKey(user?.id, "analytics.days");
  const customKey = nsKey(user?.id, "analytics.customRange");
  const accountSizeKey = nsKey(user?.id, "journal.accountSize");
  const storedPeriod = usePersistedValue<string>(periodKey, "all");
  const period: PeriodKey = PERIOD_KEYS.has(storedPeriod as PeriodKey)
    ? (storedPeriod as PeriodKey)
    : "all";
  const setPeriodKey = (p: PeriodKey) => writeJSON(periodKey, p);
  const days = usePersistedValue<string[]>(daysKey, NO_DAYS);
  const setDays = (v: string[]) => writeJSON(daysKey, v);

  const today = useMemo(() => localDateStr(), []);
  const defaultCustom = useMemo<CustomRange>(
    () => ({ from: addDays(today, -29), to: today }),
    [today],
  );
  const storedCustom = usePersistedValue<Partial<CustomRange> | null>(customKey, defaultCustom);
  const customRange: CustomRange = {
    from:
      typeof storedCustom?.from === "string" && /^\d{4}-\d{2}-\d{2}$/.test(storedCustom.from)
        ? storedCustom.from
        : defaultCustom.from,
    to:
      typeof storedCustom?.to === "string" && /^\d{4}-\d{2}-\d{2}$/.test(storedCustom.to)
        ? storedCustom.to
        : defaultCustom.to,
  };
  const setCustomRange = (next: CustomRange) => writeJSON(customKey, next);

  const storedAccountSize = usePersistedValue<number>(accountSizeKey, 25000);
  const accountSize =
    Number.isFinite(storedAccountSize) && storedAccountSize >= 0 ? storedAccountSize : 25000;

  const [filtersOpen, setFiltersOpen] = useState(false);

  const now = useMemo(() => new Date(), []);
  const range = useMemo(() => rangeForPeriod(period, customRange, now), [period, customRange, now]);
  const dureeTrades = useMemo(() => filterByRange(trades, range), [trades, range]);
  const cutoffTrades = useMemo(
    () =>
      days.length === 0
        ? dureeTrades
        : dureeTrades.filter((tr) => days.includes(String(weekdayOf(tr.date)))),
    [dureeTrades, days],
  );

  const periodDayCount = useMemo(() => {
    const acc: Record<number, number> = {};
    for (const tr of dureeTrades) {
      const d = weekdayOf(tr.date);
      if (d >= 0) acc[d] = (acc[d] ?? 0) + 1;
    }
    return acc;
  }, [dureeTrades]);

  const locale = useMemo(() => {
    const map: Record<string, string> = {
      en: "en-US",
      es: "es-ES",
      pt: "pt-PT",
      fr: "fr-FR",
      de: "de-DE",
      it: "it-IT",
      nl: "nl-NL",
      ru: "ru-RU",
      zh: "zh-CN",
      ja: "ja-JP",
      ar: "ar-SA",
      hi: "hi-IN",
    };
    return map[lang] ?? "en-US";
  }, [lang]);
  const dayNames = useMemo(() => weekdayNames(locale, "short"), [locale]);

  /* Solde de départ (profil / compte) : suit les changements live. */
  const [startingBalance, setStartingBalance] = useState(0);
  const [liveRev, bumpLive] = useReducer((n: number) => n + 1, 0);
  useLiveTable("profiles", bumpLive);
  useLiveTable("accounts", bumpLive);
  useEffect(() => {
    if (!user?.id) return;
    let active = true;
    loadStartingBalance(user.id)
      .then((b) => {
        if (active) setStartingBalance(b);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user?.id, activeId, liveRev]);

  const stats = useMemo(() => computeStats(cutoffTrades), [cutoffTrades]);
  const quant = useMemo(
    () => computeQuantStats(cutoffTrades, startingBalance),
    [cutoffTrades, startingBalance],
  );
  const behavior = useMemo(() => computeBehavior(cutoffTrades), [cutoffTrades]);
  const score = useMemo(
    () => computeLiquidScore(stats, quant.consistencyScore, behavior.cleanRate),
    [stats, quant.consistencyScore, behavior.cleanRate],
  );
  const risk = useMemo(
    () => computeRiskStats(cutoffTrades, startingBalance),
    [cutoffTrades, startingBalance],
  );

  /* Calendrier : mois affiché, indépendant de la période pour permettre
     d'explorer un mois même quand la page est filtrée sur 7 jours. */
  const [calMonth, setCalMonth] = useState(() => {
    const d = new Date();
    return { year: d.getFullYear(), month: d.getMonth() };
  });
  const shiftMonth = (delta: number) =>
    setCalMonth((prev) => {
      const d = new Date(prev.year, prev.month + delta, 1);
      return { year: d.getFullYear(), month: d.getMonth() };
    });

  const periodLabel = formatPeriodLabel(period, range);
  const activeFilterCount = (period !== "all" ? 1 : 0) + (days.length > 0 ? 1 : 0);
  const hasTrades = trades.length > 0;

  const toggleDay = (day: number) => {
    const key = String(day);
    setDays(days.includes(key) ? days.filter((d) => d !== key) : [...days, key]);
  };
  const resetFilters = () => {
    setPeriodKey("all");
    setDays([]);
  };

  const filterPanel = filtersOpen && (
    <div className="lj-filter-panel dash-arrive">
      <div className="lj-filter-group">
        <span className="lj-filter-label">Period</span>
        <div className="lj-filter-chips" role="group" aria-label="Period">
          {PERIOD_OPTIONS.map((p) => (
            <button
              key={p.key}
              type="button"
              className={cn("lj-filter-chip", period === p.key && "is-active")}
              onClick={() => setPeriodKey(p.key)}
              aria-pressed={period === p.key}
            >
              {p.label}
            </button>
          ))}
        </div>
        {period === "custom" && (
          <div className="lj-filter-dates">
            <label className="lj-period-field">
              <span>From</span>
              <input
                type="date"
                className="lj-date-input"
                value={customRange.from}
                max={today}
                onChange={(e) => setCustomRange({ from: e.target.value, to: customRange.to })}
              />
            </label>
            <label className="lj-period-field">
              <span>To</span>
              <input
                type="date"
                className="lj-date-input"
                value={customRange.to}
                max={today}
                onChange={(e) => setCustomRange({ from: customRange.from, to: e.target.value })}
              />
            </label>
          </div>
        )}
      </div>

      <div className="lj-filter-group">
        <span className="lj-filter-label">Weekdays</span>
        <div className="lj-filter-chips" role="group" aria-label="Weekdays">
          {WEEKDAY_ORDER.map((d) => {
            const key = String(d);
            const active = days.includes(key);
            return (
              <button
                key={d}
                type="button"
                className={cn("lj-filter-chip is-day", active && "is-active")}
                onClick={() => toggleDay(d)}
                aria-pressed={active}
              >
                {dayNames[d]}
                <em>{periodDayCount[d] ?? 0}</em>
              </button>
            );
          })}
          {days.length > 0 && (
            <button type="button" className="lj-filter-link" onClick={() => setDays([])}>
              All days
            </button>
          )}
        </div>
      </div>

      <div className="lj-filter-foot">
        <span>
          {cutoffTrades.length} of {dureeTrades.length} trades match · {periodLabel}
          {days.length > 0 ? ` · ${days.length} weekday${days.length === 1 ? "" : "s"}` : ""}
        </span>
        <button type="button" className="lj-soft-btn" onClick={resetFilters}>
          Reset filters
        </button>
      </div>
    </div>
  );

  if (!hasTrades) {
    return (
      <div className="p-3 md:p-4">
        <EmptyState title={t("analytics.noTrades")} />
      </div>
    );
  }

  return (
    <PageContainer className="lj-analytics">
      <div className="lj-analytics-top dash-arrive">
        <div className="lj-analytics-heading">
          <p className="lj-analytics-sub">
            Full analytics · {countLabel(cutoffTrades.length)} analyzed · {periodLabel}
            {days.length > 0 ? ` · ${days.length} weekday${days.length === 1 ? "" : "s"}` : ""}
          </p>
        </div>
        <div className="lj-analytics-actions">
          <button
            type="button"
            className={cn("lj-soft-btn", filtersOpen && "is-on")}
            onClick={() => setFiltersOpen((v) => !v)}
            aria-expanded={filtersOpen}
            aria-controls="lj-analytics-filters"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>Filters</span>
            {activeFilterCount > 0 && <span className="lj-filter-count">{activeFilterCount}</span>}
            <ChevronDown
              className={cn("h-3.5 w-3.5 transition-transform", filtersOpen && "rotate-180")}
            />
          </button>
          <HidePnlButton hidden={hidden} onToggle={toggle} />
        </div>
      </div>

      <div className="lj-analytics-tabsrow dash-arrive" style={{ "--d": "40ms" } as CSSProperties}>
        <div className="lj-tabs" role="tablist" aria-label="Analytics sections">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`lj-tab-${tab.id}`}
              aria-selected={view === tab.id}
              aria-controls={`lj-panel-${tab.id}`}
              tabIndex={view === tab.id ? 0 : -1}
              className={cn("lj-tab", view === tab.id && "is-active")}
              onClick={() => setView(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <span className="lj-tabs-info">
          {activeFilterCount > 0
            ? `${activeFilterCount} filter${activeFilterCount === 1 ? "" : "s"} on`
            : "Full journal"}
        </span>
      </div>

      <div id="lj-analytics-filters">{filterPanel}</div>

      <ScrollArea key={view} className="tv-grow lj-analytics-scroll">
        <div
          id={`lj-panel-${view}`}
          role="tabpanel"
          aria-labelledby={`lj-tab-${view}`}
          className="lj-analytics-panel"
        >
          {view === "overview" && (
            <div className="lj-tab-content" role="region" aria-label="Overview">
              <div className="lj-kpi-grid lj-kpi-grid-6">
                <div className="dash-arrive" style={{ "--d": "60ms" } as CSSProperties}>
                  <TotalPnlKpi pnl={stats.totalPnl} count={cutoffTrades.length} hidden={hidden} />
                </div>
                <div className="dash-arrive" style={{ "--d": "80ms" } as CSSProperties}>
                  <WinRateCard
                    wins={stats.wins}
                    losses={stats.losses}
                    breakEven={stats.breakEven}
                    winRate={stats.wins + stats.losses > 0 ? stats.winRate : null}
                    hidden={hidden}
                  />
                </div>
                <div className="dash-arrive" style={{ "--d": "100ms" } as CSSProperties}>
                  <AvgRrCard
                    avgRR={stats.avgRR}
                    rCount={stats.rSampleSize}
                    total={stats.totalTrades}
                  />
                </div>
                <div className="dash-arrive" style={{ "--d": "120ms" } as CSSProperties}>
                  <ProfitFactorCard
                    profitFactor={stats.profitFactor}
                    grossProfit={stats.avgWin * stats.wins}
                    grossLoss={Math.abs(stats.avgLoss) * stats.losses}
                  />
                </div>
                <div className="dash-arrive" style={{ "--d": "140ms" } as CSSProperties}>
                  <BestWorstCard kind="best" trade={stats.bestTrade} hidden={hidden} />
                </div>
                <div className="dash-arrive" style={{ "--d": "160ms" } as CSSProperties}>
                  <BestWorstCard kind="worst" trade={stats.worstTrade} hidden={hidden} />
                </div>
              </div>

              <div className="lj-grid-12">
                <JournalPanel
                  className="lg:col-span-7 lj-equity-panel"
                  title="Cumulative P&L"
                  subtitle={periodLabel}
                  action={
                    <span
                      className={cn(
                        "lj-panel-metric",
                        stats.totalPnl > 0 ? "is-pos" : stats.totalPnl < 0 ? "is-neg" : "",
                      )}
                    >
                      {hidden ? "••••" : formatMoney(stats.totalPnl, { signed: true, whole: true })}
                    </span>
                  }
                >
                  {stats.equityCurve.length > 0 ? (
                    <div className="lj-chart-frame">
                      <StatsEquityChart data={stats.equityCurve} />
                    </div>
                  ) : (
                    <div className="lj-chart-frame">
                      <JournalEmpty
                        title="No closed trade in this selection"
                        body="Pick another period or clear a weekday filter to draw the curve."
                      />
                    </div>
                  )}
                </JournalPanel>

                <JournalPanel className="lg:col-span-5 lj-score-panel">
                  <LiquidScoreRadar score={score} trades={cutoffTrades.length} hidden={hidden} />
                </JournalPanel>
              </div>

              <JournalPanel className="lj-cal-panel">
                <PnlCalendar
                  trades={cutoffTrades}
                  year={calMonth.year}
                  month={calMonth.month}
                  onMonthChange={shiftMonth}
                  accountSize={accountSize}
                  onAccountSizeChange={(v) => writeJSON(accountSizeKey, v)}
                  hidden={hidden}
                />
              </JournalPanel>
            </div>
          )}

          {view === "performance" && (
            <PerformanceTab
              trades={cutoffTrades}
              allTrades={trades}
              hidden={hidden}
              accountId={activeId ?? null}
              accountName={(id) => accounts.find((a) => a.id === id)?.name ?? id}
            />
          )}

          {view === "time" && <TimeTab trades={cutoffTrades} hidden={hidden} />}

          {view === "habits" && (
            <HabitsTab trades={cutoffTrades} behavior={behavior} hidden={hidden} />
          )}

          {view === "psychology" && <PsychologyTab trades={cutoffTrades} hidden={hidden} />}

          {view === "insights" && (
            <InsightsTab trades={cutoffTrades} behavior={behavior} hidden={hidden} />
          )}

          {view === "risk" && (
            <RiskTab
              trades={cutoffTrades}
              stats={stats}
              quant={quant}
              risk={risk}
              hidden={hidden}
              startingBalance={startingBalance}
            />
          )}
        </div>
      </ScrollArea>
    </PageContainer>
  );
}

/* ── RISK ─────────────────────────────────────────────────────────────────── */

function RiskTab({
  trades,
  stats,
  quant,
  risk,
  hidden,
  startingBalance,
}: {
  trades: Trade[];
  stats: ReturnType<typeof computeStats>;
  quant: ReturnType<typeof computeQuantStats>;
  risk: ReturnType<typeof computeRiskStats>;
  hidden: boolean;
  startingBalance: number;
}) {
  const { lang } = useT();
  const uid = useId().replace(/:/g, "");
  const gradId = `ljDdGrad-${uid}`;
  const ddData = useMemo(
    () => risk.drawdown.points.map((p) => ({ date: p.date, dd: p.drawdown })),
    [risk.drawdown.points],
  );
  const minDd = Math.min(-1, ...ddData.map((d) => d.dd));
  const money = (v: number) => (hidden ? "••••" : formatMoney(v, { signed: true, whole: true }));
  const moneyAbs = (v: number) =>
    hidden ? "••••" : formatMoney(v, { signed: false, whole: true });

  return (
    <div className="lj-tab-content" role="region" aria-label="Risk">
      <JournalSectionHeading
        title="How much you put on the line."
        sub="Drawdown, heat, risk sizing and what a bad day really costs."
      />

      <KpiGrid cols={4}>
        <Kpi
          label="Expectancy"
          value={hidden ? "••••" : formatMoney(quant.expectancy, { signed: true, whole: true })}
          hint={
            quant.expectancyR !== null
              ? `${signedR(quant.expectancyR)} per trade`
              : "R needs a measurable risk"
          }
          tone={quant.expectancy >= 0 ? "pos" : "neg"}
        />
        <Kpi
          label="Sharpe"
          value={quant.sharpe !== null ? quant.sharpe.toFixed(2) : "—"}
          hint={quantStatus(quant.sharpeStatus, "sharpe")}
          tone={quant.sharpe !== null && quant.sharpe > 0 ? "pos" : "neutral"}
        />
        <Kpi
          label="Max drawdown"
          value={
            hidden ? "••••" : formatMoney(risk.drawdown.maxDrawdown, { signed: false, whole: true })
          }
          hint={
            risk.drawdown.maxDrawdown > 0
              ? risk.drawdown.maxDrawdownPct !== null
                ? `${pctText(risk.drawdown.maxDrawdownPct, 1)} of peak equity`
                : "From peak to trough"
              : "No drawdown in this selection"
          }
          tone={risk.drawdown.maxDrawdown > 0 ? "neg" : "neutral"}
        />
        <Kpi
          label="Longest losing streak"
          value={String(risk.longestLossStreak)}
          hint={`${risk.redDays} red day${risk.redDays === 1 ? "" : "s"} · ${risk.greenDays} green day${risk.greenDays === 1 ? "" : "s"}`}
          tone={risk.longestLossStreak >= 3 ? "warn" : "neutral"}
        />
      </KpiGrid>

      <div className="lj-grid-12">
        <JournalPanel
          className="lg:col-span-6"
          title="Heat vs best run"
          subtitle="How far each trade went against you (MAE) and in your favour (MFE)"
        >
          {risk.heatCount > 0 ? (
            <>
              <div className="lj-mini-grid">
                <MiniStat
                  label="Avg best run (MFE)"
                  value={risk.avgMfe !== null ? moneyAbs(risk.avgMfe) : "—"}
                />
                <MiniStat
                  label="Avg heat (MAE)"
                  value={risk.avgMae !== null ? moneyAbs(risk.avgMae) : "—"}
                />
                <MiniStat
                  label="MFE capture"
                  value={risk.mfeCapture !== null ? pctText(risk.mfeCapture, 0) : "—"}
                  tone={risk.mfeCapture !== null && risk.mfeCapture >= 0.5 ? "pos" : "neutral"}
                />
                <MiniStat
                  label="Trades covered"
                  value={`${risk.heatCount}`}
                  sub={`of ${countLabel(trades.length)}`}
                />
              </div>
              <p className="lj-panel-foot">
                MAE/MFE coverage: {risk.heatCoverage} of {trades.length} trades.
              </p>
            </>
          ) : (
            <JournalEmpty
              icon={<ShieldCheck className="h-4 w-4" />}
              title="Add a stop and a best run (MFE) and heat (MAE) to your trades to see this."
              body={`${trades.length} trade${trades.length === 1 ? " has" : "s have"} no best run or heat yet. Log MAE and MFE on your trades — or connect a market-data source — to compare heat with the run you left on the table.`}
            />
          )}
        </JournalPanel>

        <JournalPanel
          className="lg:col-span-6"
          title="Equity drawdown"
          subtitle="Distance below the running equity high"
          action={
            <span className={cn("lj-panel-metric", risk.drawdown.maxDrawdown > 0 ? "is-neg" : "")}>
              {risk.drawdown.maxDrawdown > 0
                ? `Deepest −${moneyAbs(risk.drawdown.maxDrawdown)}`
                : "No drawdown"}
            </span>
          }
        >
          {ddData.length > 0 ? (
            <>
              <div className="lj-dd-chart">
                <ResponsiveContainer width="100%" height="100%" debounce={100}>
                  <AreaChart data={ddData} margin={{ top: 6, right: 6, bottom: 0, left: 0 }}>
                    <defs>
                      <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={CHART_RED} stopOpacity={0.05} />
                        <stop offset="100%" stopColor={CHART_RED} stopOpacity={0.32} />
                      </linearGradient>
                    </defs>
                    <XAxis
                      dataKey="date"
                      tick={AXIS_TICK}
                      minTickGap={40}
                      tickMargin={8}
                      tickFormatter={(v) => formatAxisDate(v as string, lang)}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      width={48}
                      domain={[minDd, 0]}
                      tick={AXIS_TICK}
                      tickFormatter={(v) => formatMoney(Number(v), { compact: true })}
                      axisLine={false}
                      tickLine={false}
                    />
                    <ReferenceLine y={0} stroke="rgba(148,163,184,.16)" />
                    <Tooltip
                      cursor={{ stroke: "#94a3b8", strokeWidth: 1, strokeOpacity: 0.18 }}
                      content={({ active, payload, label }) => {
                        if (!active || !payload?.length) return null;
                        const v = Number(payload[0].value);
                        return (
                          <div className="lj-chart-tip">
                            <p className="lj-chart-tip-date">
                              {formatAxisDate(String(label), lang)}
                            </p>
                            <p className="lj-chart-tip-value is-neg">
                              {hidden ? "••••" : formatMoney(v, { signed: true, whole: true })}
                            </p>
                          </div>
                        );
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="dd"
                      stroke={CHART_RED}
                      strokeWidth={1.8}
                      fill={`url(#${gradId})`}
                      baseValue={0}
                      isAnimationActive={false}
                      dot={false}
                      activeDot={{
                        r: 3.5,
                        strokeWidth: 2,
                        stroke: "var(--tv-plate-1)",
                        fill: CHART_RED,
                      }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
              <div className="lj-mini-grid lj-mini-grid-3">
                <MiniStat
                  label="Current drawdown"
                  value={
                    risk.drawdown.currentDrawdown < 0
                      ? hidden
                        ? "••••"
                        : formatMoney(risk.drawdown.currentDrawdown, { signed: false, whole: true })
                      : "At high"
                  }
                  tone={risk.drawdown.currentDrawdown < 0 ? "neg" : "pos"}
                />
                <MiniStat
                  label="Longest loss streak"
                  value={`${risk.longestLossStreak} trade${risk.longestLossStreak === 1 ? "" : "s"}`}
                  sub={`${risk.redDays} red ${risk.redDays === 1 ? "day" : "days"}`}
                />
                <MiniStat
                  label="Trough date"
                  value={risk.drawdown.deepestDate ? shortDate(risk.drawdown.deepestDate) : "—"}
                  sub={
                    risk.drawdown.maxDrawdownPct !== null
                      ? `${pctText(risk.drawdown.maxDrawdownPct, 1)} below peak`
                      : "No starting balance needed for $"
                  }
                />
              </div>
            </>
          ) : (
            <EmptyPanel text="No equity point in this selection." />
          )}
        </JournalPanel>

        <JournalPanel
          className="lg:col-span-6"
          title="Risk per trade"
          subtitle="What a measurable stop risks on average"
        >
          {risk.riskCoverage > 0 ? (
            <>
              <div className="lj-mini-grid">
                <MiniStat
                  label="Average risk"
                  value={risk.avgRisk !== null ? moneyAbs(risk.avgRisk) : "—"}
                />
                <MiniStat
                  label="Median risk"
                  value={risk.medianRisk !== null ? moneyAbs(risk.medianRisk) : "—"}
                />
                <MiniStat
                  label="Largest risk"
                  value={risk.maxRisk !== null ? moneyAbs(risk.maxRisk) : "—"}
                  tone={
                    risk.maxRisk !== null &&
                    risk.avgRisk !== null &&
                    risk.maxRisk > risk.avgRisk * 2
                      ? "neg"
                      : "neutral"
                  }
                />
                <MiniStat
                  label="Capital at risk"
                  value={moneyAbs(risk.totalRisk)}
                  sub={`${risk.riskCoverage} of ${trades.length} trades with measurable risk`}
                />
              </div>
              {startingBalance > 0 && risk.avgRisk !== null && (
                <p className="lj-panel-foot">
                  Average risk is {pctText(risk.avgRisk / startingBalance, 2)} of your starting
                  balance.
                </p>
              )}
            </>
          ) : (
            <JournalEmpty
              icon={<ShieldCheck className="h-4 w-4" />}
              title="No measurable risk yet"
              body="Add a stop or a risk amount on your trades to see how much you put on the line."
            />
          )}
        </JournalPanel>

        <JournalPanel
          className="lg:col-span-6"
          title="Daily loss & streaks"
          subtitle="The worst day, the best day and how many red days add up"
        >
          <div className="lj-mini-grid">
            <MiniStat
              label="Worst day"
              value={risk.worstDay ? money(risk.worstDay.pnl) : "—"}
              sub={risk.worstDay ? shortDate(risk.worstDay.date) : "No trading day yet"}
              tone={risk.worstDay && risk.worstDay.pnl < 0 ? "neg" : "neutral"}
            />
            <MiniStat
              label="Best day"
              value={risk.bestDay ? money(risk.bestDay.pnl) : "—"}
              sub={risk.bestDay ? shortDate(risk.bestDay.date) : "No trading day yet"}
              tone={risk.bestDay && risk.bestDay.pnl > 0 ? "pos" : "neutral"}
            />
            <MiniStat
              label="Green / red days"
              value={`${risk.greenDays} / ${risk.redDays}`}
              sub={`${countLabel(risk.tradingDays, "trading day", "trading days")}`}
            />
            <MiniStat
              label="Max daily loss"
              value={
                risk.worstDay && risk.worstDay.pnl < 0
                  ? startingBalance > 0
                    ? signedPercent(risk.worstDay.pnl / startingBalance, 2)
                    : money(risk.worstDay.pnl)
                  : "—"
              }
              sub={startingBalance > 0 ? "of starting balance" : "Set a starting balance for %"}
            />
          </div>
          {stats.maxDrawdownOrderVerified === false && (
            <p className="lj-panel-foot">
              Trade clocks are not all verifiable: peak-to-trough depth is an estimate of the
              realized order.
            </p>
          )}
        </JournalPanel>
      </div>
    </div>
  );
}

function EmptyPanel({ text }: { text: string }) {
  return (
    <p className="lj-inline-empty">
      <Sparkles className="mr-1.5 inline h-3.5 w-3.5" />
      {text}
    </p>
  );
}
