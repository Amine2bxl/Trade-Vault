import { Suspense, useEffect, useMemo, useState, type CSSProperties } from "react";
import { withFrenchFirst } from "@/shared/calendar-date";
import { lazyPage } from "@/shared/lazy-page";
import { ChevronRight, ArrowUpRight, CalendarDays } from "@/shared/ui/icons";
import { Trade } from "@/app/types";
import { computeStats, formatPnl } from "@/domain/tradeCalcs";
import { monthlyObjective } from "@/domain/monthlyObjective";
import { computeQuantStats } from "@/domain/quantStats";
import { CHART_GREEN, CHART_RED } from "@/app/trading/chartTheme";
import { useAuth } from "@/app/contexts/AuthContext";
import { useAccounts } from "@/app/contexts/AccountContext";
import { useHasTradeDraft, usePersistedValue, writeJSON, nsKey } from "@/app/utils/persistence";
import { PageContainer, Odometer, cn } from "@/shared/ui";
import { usePageActions, usePageLead } from "@/app/contexts/PageActionsContext";
import { useT } from "@/app/i18n/LanguageContext";
import { formatMoney } from "@/shared/currency";
import { navigateTo } from "@/app/utils/navigate";
import { useLiveTable } from "@/app/hooks/useLiveTable";
import { loadOnboarding, MONTHLY_TARGET_EVENT } from "@/app/store/profile";
import { recentChecklistPeriods } from "@/app/features/checklist/checklistStreak";
import AccountSwitcher from "@/app/shell/AccountSwitcher";
import { ExamplesNotice, FirstRun, FirstSteps } from "./FirstRun";
import { firstSteps } from "./firstSteps";
import {
  addDays,
  computeBehavior,
  computeLiquidScore,
  computeThisWeek,
  filterByRange,
  localDateStr,
  parseCivilDate,
  rangeForPeriod,
  type CustomRange,
  type PeriodKey,
} from "@/domain/journalAnalytics";
import {
  AvgRrCard,
  AvgWinLossCard,
  BehaviorCard,
  BestWorstCard,
  HidePnlButton,
  JournalEmpty,
  JournalPanel,
  LiquidScoreRadar,
  PnlCalendar,
  ProfitFactorCard,
  WeeklyPnlCard,
  WinRateCard,
  signedPercent,
  usePnlPrivacy,
} from "../analytics/JournalUI";

const EquityChart = lazyPage(() => import("@/app/trading/EquityChartLegacy"));

interface DashboardProps {
  trades: Trade[];
  onAddTrade: () => void;
  tradesLoading?: boolean;
  onOpenChecklist?: () => void;
  onSetObjective?: () => void;
  onOpenImport?: () => void;
  onLoadExamples?: () => void;
  onRemoveExamples?: () => void;
  onEditTrade?: (trade: Trade) => void;
  onOpenJournal?: () => void;
}

const PERIOD_OPTIONS: { key: PeriodKey; label: string }[] = [
  { key: "day", label: "Day" },
  { key: "week", label: "Week" },
  { key: "month", label: "Month" },
  { key: "year", label: "Year" },
  { key: "all", label: "All" },
  { key: "custom", label: "Custom" },
];

const QUICK_CUSTOM: { days: number; label: string }[] = [
  { days: 7, label: "7D" },
  { days: 30, label: "30D" },
  { days: 90, label: "90D" },
];

const PERIOD_KEYS = new Set(PERIOD_OPTIONS.map((p) => p.key));

function shortDate(date: string): string {
  const d = parseCivilDate(date);
  if (Number.isNaN(d.getTime())) return date;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function formatRangeLabel(period: PeriodKey, from: string | null, to: string | null): string {
  const now = new Date();
  switch (period) {
    case "day":
      return shortDate(localDateStr(now));
    case "week":
      return from && to ? `${shortDate(from)} – ${shortDate(to)}` : "This week";
    case "month":
      return now.toLocaleDateString(undefined, { month: "long", year: "numeric" });
    case "year":
      return String(now.getFullYear());
    case "all":
      return "All time";
    case "7d":
      return "Last 7 days";
    case "30d":
      return "Last 30 days";
    case "90d":
      return "Last 90 days";
    case "custom":
      return from && to ? `${shortDate(from)} – ${shortDate(to)}` : "Custom range";
    default:
      return "This week";
  }
}

export default function Dashboard({
  trades,
  onAddTrade,
  tradesLoading,
  onOpenChecklist,
  onSetObjective,
  onOpenImport,
  onLoadExamples,
  onRemoveExamples,
  onEditTrade,
}: DashboardProps) {
  const { t, lang } = useT();
  const { user } = useAuth();
  const { activeAccount } = useAccounts();
  const hasDraft = useHasTradeDraft(user?.id);
  const { hidden, toggle } = usePnlPrivacy(user?.id);
  const startingBalance = activeAccount?.startingBalance ?? 0;

  /* Objectif mensuel et étapes de départ : repris de la PR #276. */
  const [monthlyTarget, setMonthlyTarget] = useState<number | null>(null);
  const [targetLoaded, setTargetLoaded] = useState(false);
  useLiveTable("profiles", () => {
    if (!user?.id) return;
    loadOnboarding(user.id)
      .then((o) => setMonthlyTarget(o.monthlyTarget ?? null))
      .catch(() => {});
  });
  useEffect(() => {
    if (!user?.id) return;
    let active = true;
    loadOnboarding(user.id)
      .then((o) => {
        if (!active) return;
        setMonthlyTarget(o.monthlyTarget ?? null);
        setTargetLoaded(true);
      })
      .catch(() => {
        if (active) setTargetLoaded(true);
      });
    const onTarget = (e: Event) => {
      const v = (e as CustomEvent<number | null>).detail;
      setMonthlyTarget(typeof v === "number" ? v : null);
    };
    window.addEventListener(MONTHLY_TARGET_EVENT, onTarget);
    return () => {
      active = false;
      window.removeEventListener(MONTHLY_TARGET_EVENT, onTarget);
    };
  }, [user?.id]);
  const examples = useMemo(() => trades.filter((tr) => tr.isExample).length, [trades]);
  const stepsKey = nsKey(user?.id, "firstSteps.closed");
  const stepsClosed = usePersistedValue(stepsKey, false);
  const steps = useMemo(() => {
    if (stepsClosed || !user?.id || !targetLoaded) return null;
    return firstSteps(
      trades,
      monthlyTarget !== null,
      recentChecklistPeriods(window.localStorage, user.id, 30).length > 0,
    );
  }, [trades, monthlyTarget, targetLoaded, stepsClosed, user?.id]);

  const now = useMemo(() => new Date(), []);
  const today = useMemo(() => localDateStr(now), [now]);
  const defaultCustom = useMemo<CustomRange>(
    () => ({ from: addDays(today, -29), to: today }),
    [today],
  );

  /* Période : la SEMAINE en natif, mémorisée par utilisateur. Le choix
     personnalisé garde ses propres bornes, donc revenir sur « Custom »
     retrouve exactement la fenêtre que le trader avait choisie. */
  const periodKey = nsKey(user?.id, "dashboard.period.v2");
  const storedPeriod = usePersistedValue<string>(periodKey, "week");
  const period: PeriodKey = PERIOD_KEYS.has(storedPeriod as PeriodKey)
    ? (storedPeriod as PeriodKey)
    : "week";
  const customKey = nsKey(user?.id, "dashboard.customRange");
  const customRange = usePersistedValue<CustomRange>(customKey, defaultCustom);
  const accountSizeKey = nsKey(user?.id, "journal.accountSize");
  const storedAccountSize = usePersistedValue<number>(accountSizeKey, 25000);
  const accountSize =
    Number.isFinite(storedAccountSize) && storedAccountSize >= 0 ? storedAccountSize : 25000;

  const setPeriod = (next: PeriodKey) => writeJSON(periodKey, next);
  const setCustomRange = (next: CustomRange) => writeJSON(customKey, next);

  const range = useMemo(() => rangeForPeriod(period, customRange, now), [period, customRange, now]);
  const filtered = useMemo(() => filterByRange(trades, range), [trades, range]);
  const pnlBefore = useMemo(() => {
    if (!range.from) return 0;
    let before = 0;
    for (const tr of trades) if (tr.date < range.from) before += tr.pnl;
    return before;
  }, [trades, range.from]);

  const stats = useMemo(() => computeStats(filtered), [filtered]);
  const objective = useMemo(() => {
    const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    return monthlyObjective(trades, startingBalance, monthlyTarget, month);
  }, [trades, startingBalance, monthlyTarget, now]);
  const hasObjective = objective.targetAmount !== null;
  const baseline = startingBalance + pnlBefore;
  const quant = useMemo(
    () => computeQuantStats(filtered, Math.max(0, baseline)),
    [filtered, baseline],
  );
  const behavior = useMemo(() => computeBehavior(filtered), [filtered]);
  const score = useMemo(
    () => computeLiquidScore(stats, quant.consistencyScore, behavior.cleanRate),
    [stats, quant.consistencyScore, behavior.cleanRate],
  );
  const week = useMemo(() => computeThisWeek(trades, now), [trades, now]);

  const grossProfit = stats.avgWin * stats.wins;
  const grossLoss = Math.abs(stats.avgLoss) * stats.losses;
  const periodPct = baseline > 0 ? stats.totalPnl / baseline : null;
  const periodLabel = formatRangeLabel(period, range.from, range.to);
  const hasTrades = trades.length > 0 && !tradesLoading;

  /* Calendrier : il garde tout l'historique pour permettre de naviguer d'un
     mois à l'autre, même quand la période du tableau de bord est « Week ». */
  const [calMonth, setCalMonth] = useState(() => {
    const d = new Date();
    return { year: d.getFullYear(), month: d.getMonth() };
  });
  const shiftMonth = (delta: number) =>
    setCalMonth((prev) => {
      const d = new Date(prev.year, prev.month + delta, 1);
      return { year: d.getFullYear(), month: d.getMonth() };
    });

  /* Le lundi de la semaine en cours sert de raccourci dans la fenêtre Custom. */
  const quickCustom = (days: number) => {
    setCustomRange({ from: addDays(today, -(days - 1)), to: today });
    setPeriod("custom");
  };

  const headerActions = useMemo(
    () =>
      hasDraft ? (
        <button type="button" onClick={onAddTrade} className="tv-draft-badge">
          <span className="h-1.5 w-1.5 rounded-full bg-current" />
          {t("trade.draftBadge")}
        </button>
      ) : null,
    [onAddTrade, hasDraft, t],
  );
  usePageActions(headerActions);

  const jour = useMemo(() => {
    const duJour = trades.filter((tr) => tr.date === today);
    return { pnl: duJour.reduce((s, tr) => s + tr.pnl, 0), n: duJour.length };
  }, [trades, today]);
  const dateLongue = useMemo(
    () =>
      withFrenchFirst(
        new Date().toLocaleDateString(lang, {
          weekday: "long",
          day: "numeric",
          month: "long",
        }),
        lang,
      ),
    [lang],
  );
  const lead = useMemo(
    () => (
      <p className="dash-lead">
        <span className="dash-lead-date">{dateLongue}</span>
        <span aria-hidden>·</span>
        {jour.n === 0 ? (
          <span>{t("dashboard.noTradeToday")}</span>
        ) : (
          <>
            <span className={cn("tv-figure", jour.pnl >= 0 ? "text-emerald-400" : "text-red-400")}>
              {formatPnl(jour.pnl)}
            </span>
            <span className="tv-num">
              {jour.n} {jour.n > 1 ? t("dashboard.tradesToday") : t("dashboard.tradeToday")}
            </span>
          </>
        )}
      </p>
    ),
    [dateLongue, jour.n, jour.pnl, t],
  );
  usePageLead(lead);

  const gain = stats.totalPnl >= 0;
  const showCustomPanel = period === "custom" && hasTrades;
  const activePeriodLabel = PERIOD_OPTIONS.find((p) => p.key === period)?.label ?? "Week";

  return (
    <PageContainer>
      {!hasTrades ? (
        tradesLoading ? (
          <div className="lj-dash space-y-3">
            <div className="lj-panel h-56 skeleton" />
            <div className="lj-kpi-grid">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="lj-kpi h-32 skeleton" />
              ))}
            </div>
            <div className="lj-grid-12">
              <div className="lj-panel h-80 skeleton lg:col-span-7" />
              <div className="lj-panel h-80 skeleton lg:col-span-5" />
            </div>
          </div>
        ) : (
          <FirstRun
            onAddTrade={onAddTrade}
            onOpenImport={onOpenImport}
            onLoadExamples={onLoadExamples}
          />
        )
      ) : (
        <>
          {examples > 0 && onRemoveExamples && (
            <ExamplesNotice count={examples} onRemove={onRemoveExamples} />
          )}
          {steps && (
            <FirstSteps
              steps={steps}
              onRun={(id) =>
                id === "trade"
                  ? onAddTrade()
                  : id === "goal"
                    ? onSetObjective?.()
                    : onOpenChecklist?.()
              }
              onDismiss={() => writeJSON(stepsKey, true)}
            />
          )}
          <div className="lj-dash">
            {/* ── LE HÉROS ─────────────────────────────────────────────────── */}
            <section className="lj-hero dash-arrive" aria-label="Period result">
              <AccountSwitcher variant="pill" balance={startingBalance + stats.totalPnl} />
              <div className="lj-hero-label">
                Total P&amp;L
                <span className="lj-hero-period">{periodLabel}</span>
              </div>
              <div
                className="lj-hero-figure"
                style={{
                  color: hidden ? "var(--tv-text-secondary)" : gain ? CHART_GREEN : CHART_RED,
                }}
              >
                <Odometer
                  value={
                    hidden ? "••••" : formatMoney(stats.totalPnl, { signed: true, whole: true })
                  }
                  digits={7}
                />
              </div>
              <div className="lj-hero-chips">
                {periodPct !== null && (
                  <span className={cn("lj-chip is-strong", periodPct >= 0 ? "is-pos" : "is-neg")}>
                    {hidden ? "••" : signedPercent(periodPct, 1)} in {periodLabel}
                  </span>
                )}
                <span className="lj-chip">
                  {stats.wins}W / {stats.losses}L
                </span>
                <span className="lj-chip">
                  {stats.totalTrades} trade{stats.totalTrades === 1 ? "" : "s"}
                </span>
              </div>
              {hasObjective && (
                <div className="lj-hero-goal">
                  <span className="lj-hero-goal-label">Monthly objective</span>
                  <span className="lj-hero-goal-track" aria-hidden="true">
                    <span
                      style={{
                        width: `${Math.round(Math.min(1, objective.share) * 100)}%`,
                        background: hidden
                          ? "var(--tv-text-secondary)"
                          : objective.monthPnl >= 0
                            ? CHART_GREEN
                            : CHART_RED,
                      }}
                    />
                  </span>
                  <span className="lj-hero-goal-value">
                    {hidden ? "••" : `${Math.round(objective.share * 100)}%`}
                    <span className="lj-hero-goal-sep">·</span>
                    {hidden
                      ? "••••"
                      : formatMoney(objective.monthPnl, { signed: true, whole: true })}
                    {" / "}
                    {hidden
                      ? "••••"
                      : formatMoney(objective.targetAmount as number, { whole: true })}
                  </span>
                </div>
              )}
              <div className="lj-hero-actions">
                <button
                  type="button"
                  className="lj-soft-btn is-primary-soft"
                  onClick={() => navigateTo({ page: "analytics" })}
                >
                  Full analytics
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
                <HidePnlButton hidden={hidden} onToggle={toggle} />
              </div>
            </section>

            {/* ── SÉLECTEUR DE PÉRIODE ─────────────────────────────────────── */}
            <div className="lj-period-block dash-arrive" style={{ "--d": "40ms" } as CSSProperties}>
              <div className="lj-period-row">
                <div className="lj-seg lj-period-seg" role="group" aria-label="Dashboard period">
                  {PERIOD_OPTIONS.map((p) => (
                    <button
                      key={p.key}
                      type="button"
                      className={cn("lj-seg-btn", period === p.key && "is-active")}
                      onClick={() => setPeriod(p.key)}
                      aria-pressed={period === p.key}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                <div className="lj-period-quick" role="group" aria-label="Quick custom ranges">
                  {QUICK_CUSTOM.map((q) => (
                    <button
                      key={q.days}
                      type="button"
                      className="lj-quick-btn"
                      onClick={() => quickCustom(q.days)}
                      title={`Last ${q.days} days, including today`}
                    >
                      {q.label}
                    </button>
                  ))}
                </div>
              </div>
              {showCustomPanel && (
                <div className="lj-period-panel dash-arrive">
                  <label className="lj-period-field">
                    <span>From</span>
                    <input
                      type="date"
                      className="lj-date-input"
                      value={customRange.from || ""}
                      max={today}
                      onChange={(e) =>
                        setCustomRange({ from: e.target.value, to: customRange.to || today })
                      }
                    />
                  </label>
                  <label className="lj-period-field">
                    <span>To</span>
                    <input
                      type="date"
                      className="lj-date-input"
                      value={customRange.to || ""}
                      max={today}
                      onChange={(e) =>
                        setCustomRange({ from: customRange.from || today, to: e.target.value })
                      }
                    />
                  </label>
                  <span className="lj-period-hint">
                    Exact window · {filtered.length} trade{filtered.length === 1 ? "" : "s"} in
                    range
                  </span>
                </div>
              )}
            </div>

            {/* ── KPI ──────────────────────────────────────────────────────── */}
            <div className="lj-kpi-grid lj-kpi-grid-4">
              <div className="dash-arrive" style={{ "--d": "70ms" } as CSSProperties}>
                <AvgRrCard
                  avgRR={stats.avgRR}
                  rCount={stats.rSampleSize}
                  total={stats.totalTrades}
                  profitFactor={stats.profitFactor}
                />
              </div>
              <div className="dash-arrive" style={{ "--d": "95ms" } as CSSProperties}>
                <WinRateCard
                  wins={stats.wins}
                  losses={stats.losses}
                  breakEven={stats.breakEven}
                  winRate={stats.wins + stats.losses > 0 ? stats.winRate : null}
                  hidden={hidden}
                />
              </div>
              <div className="dash-arrive" style={{ "--d": "120ms" } as CSSProperties}>
                <ProfitFactorCard
                  profitFactor={stats.profitFactor}
                  grossProfit={grossProfit}
                  grossLoss={grossLoss}
                />
              </div>
              <div className="dash-arrive" style={{ "--d": "145ms" } as CSSProperties}>
                <AvgWinLossCard avgWin={stats.avgWin} avgLoss={stats.avgLoss} hidden={hidden} />
              </div>
            </div>

            {/* ── COURBE + SEMAINE ─────────────────────────────────────────── */}
            <div className="lj-grid-12">
              <JournalPanel
                className="lg:col-span-7 lj-equity-panel"
                title="Cumulative P&L"
                subtitle={periodLabel}
                action={
                  <span className={cn("lj-panel-metric", gain ? "is-pos" : "is-neg")}>
                    {hidden ? "••••" : formatMoney(stats.totalPnl, { signed: true, whole: true })}
                  </span>
                }
                delay={170}
              >
                {stats.equityCurve.length > 0 ? (
                  <div className="lj-chart-frame">
                    <Suspense
                      fallback={<div className="lj-chart-skeleton skeleton" aria-hidden="true" />}
                    >
                      <EquityChart data={stats.equityCurve} legend={false} />
                    </Suspense>
                  </div>
                ) : (
                  <div className="lj-chart-frame">
                    <JournalEmpty
                      icon={<CalendarDays className="h-4 w-4" />}
                      title="No closed trade in this window"
                      body="Pick another period, or log a trade to start the curve."
                    />
                  </div>
                )}
              </JournalPanel>

              <JournalPanel className="lg:col-span-5 lj-week-panel" delay={195}>
                <WeeklyPnlCard week={week} hidden={hidden} />
              </JournalPanel>
            </div>

            {/* ── COMPORTEMENT + SCORE ─────────────────────────────────────── */}
            <div className="lj-grid-12">
              <JournalPanel
                className="lg:col-span-7"
                title="Trader behavior"
                subtitle="What you do around your trades"
                action={<span className="lj-mini-chip">{activePeriodLabel}</span>}
                delay={220}
              >
                <BehaviorCard behavior={behavior} hidden={hidden} />
              </JournalPanel>

              <JournalPanel className="lg:col-span-5 lj-score-panel" delay={245}>
                <LiquidScoreRadar score={score} trades={stats.totalTrades} hidden={hidden} />
              </JournalPanel>
            </div>

            {/* ── CALENDRIER P&L ───────────────────────────────────────────── */}
            <JournalPanel className="lj-cal-panel" delay={270}>
              <PnlCalendar
                trades={trades}
                year={calMonth.year}
                month={calMonth.month}
                onMonthChange={shiftMonth}
                accountSize={accountSize}
                onAccountSizeChange={(v) => writeJSON(accountSizeKey, v)}
                hidden={hidden}
                onEditTrade={onEditTrade}
              />
            </JournalPanel>

            {/* ── MEILLEUR / PIRE TRADE + LIEN ANALYTICS ───────────────────── */}
            <div className="lj-bottom-row dash-arrive" style={{ "--d": "290ms" } as CSSProperties}>
              <div className="lj-kpi-grid lj-kpi-grid-2 lj-flex-1">
                <BestWorstCard kind="best" trade={stats.bestTrade} hidden={hidden} />
                <BestWorstCard kind="worst" trade={stats.worstTrade} hidden={hidden} />
              </div>
              <button
                type="button"
                className="lj-analytics-cta"
                onClick={() => navigateTo({ page: "analytics" })}
              >
                <span className="lj-analytics-cta-copy">
                  <span className="lj-analytics-cta-label">Go deeper</span>
                  <span className="lj-analytics-cta-title">Full analytics</span>
                  <span className="lj-analytics-cta-sub">
                    Performance, time, habits, psychology, insights &amp; risk.
                  </span>
                </span>
                <span className="lj-analytics-cta-arrow">
                  <ChevronRight className="h-4 w-4" />
                </span>
              </button>
            </div>
          </div>
        </>
      )}
    </PageContainer>
  );
}
