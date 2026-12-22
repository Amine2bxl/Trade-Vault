import { fill } from "@/shared/plural";
import { useCallback, useMemo, useState } from "react";
import { useAuth } from "@/app/contexts/AuthContext";
import { useTradingRules } from "@/app/trading/useTradingRules";
import { useGoalProgress } from "../goals/useGoalProgress";
import { inspectRuleAdherence, ADHERENCE_WINDOW_DAYS } from "@/app/trading/ruleAdherence";
import { useVerifiedBalances } from "@/app/trading/useBalanceLedger";
import { Trade, isBreakEven } from "@/app/types";
import { computeBehavioral } from "@/domain/behavioral";
import { winRateOf } from "@/domain/quantStats";
import { formatPct } from "@/domain/tradeCalcs";
import { openTrades } from "@/app/utils/navigate";
import {
  buildMistakePlan,
  computeAfterLoss,
  computeCleanStreak,
  computeIncidentRate,
} from "./mistakePlan";
import { clusterBreakdown } from "@/app/trading/mistakeClusters";
import { cn } from "@/shared/ui/cn";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer } from "recharts";
import { useT } from "@/app/i18n/LanguageContext";
import { AXIS_TICK, BAR_RADIUS, useChartAnimation, tooltipStyle } from "@/app/trading/chartTheme";
import { PageContainer, EmptyState, Card, ScrollArea, Kpi, KpiGrid } from "@/shared/ui";
import { ChevronDown } from "@/shared/ui/icons";
import { formatMoney } from "@/shared/currency";
import { BehaviorScenarioCard } from "./BehaviorScenarioCard";
import { ProgressExperimentCard } from "./ProgressExperimentCard";
import { MistakesCurve } from "./MistakesCurve";
import { Voie, BandeFamilles, ApresPerte, TON_VOIE, type VoieId } from "./MistakePlanParts";

interface MistakesProps {
  trades: Trade[];
  embedded?: boolean;
}

// Mistake names are stored data (fixed English presets); their coaching tips
// live in the i18n dicts so the advice follows the app language.
const MISTAKE_TIP_KEYS: Record<string, string> = {
  "No stop loss": "mistakes.tipNoStop",
  Overtrading: "mistakes.tipOvertrading",
  "Revenge trade": "mistakes.tipRevenge",
  "FOMO entry": "mistakes.tipFomo",
  "Premature exit": "mistakes.tipPrematureExit",
  "Holding too long": "mistakes.tipHolding",
  "Size too large": "mistakes.tipSize",
  "Ignored plan": "mistakes.tipIgnoredPlan",
  "Chased entry": "mistakes.tipChased",
  "Averaged down": "mistakes.tipAveraged",
  "Ignored market conditions": "mistakes.tipConditions",
  "Low liquidity": "mistakes.tipLiquidity",
};

/**
 * ERREURS — trois questions, dans l'ordre où un trader se les pose :
 *
 *   1. QUELLE erreur me coûte le plus ? → le classement (tri par fréquence ou
 *      par P&L), avec la consigne et le lien vers les trades concernés.
 *   2. QUE FAIRE ? → le plan en trois voies (à bannir, à travailler, arrêtées),
 *      les familles d'erreurs et ce qui se passe après une perte.
 *   3. EST-CE QUE ÇA S'AMÉLIORE ? → le rythme par trade, la tendance
 *      hebdomadaire, la tenue des règles, puis la courbe d'equity.
 *
 * Chaque chiffre vient d'un moteur existant (`computeBehavioral`,
 * `mistakePlan`, `analyticsInsights`) ; rien n'est recalculé à l'écran.
 */
export default function Mistakes({ trades, embedded = false }: MistakesProps) {
  const chartAnimation = useChartAnimation();
  const { t } = useT();

  const b = useMemo(() => computeBehavioral(trades), [trades]);

  // ── Tenue des règles ────────────────────────────────────────────────────
  const { user } = useAuth();
  const rules = useTradingRules();
  const { ctx: measureCtx } = useGoalProgress(trades, user?.id);
  const verifiedBalances = useVerifiedBalances(trades);
  const adherence = useMemo(
    () =>
      inspectRuleAdherence(
        trades,
        rules,
        measureCtx.startingBalance + measureCtx.stats.totalPnl,
        ADHERENCE_WINDOW_DAYS,
        verifiedBalances,
      ),
    [trades, rules, measureCtx.startingBalance, measureCtx.stats.totalPnl, verifiedBalances],
  );

  const plan = useMemo(() => buildMistakePlan(trades), [trades]);
  const semainesDe = useMemo(() => {
    const parErreur = new Map(b.rows.map((r) => [r.mistake, r.weekly]));
    return (mistake: string) => parErreur.get(mistake) ?? [];
  }, [b.rows]);
  const streak = useMemo(() => computeCleanStreak(trades), [trades]);
  const rate = useMemo(() => computeIncidentRate(trades), [trades]);
  const familles = useMemo(() => clusterBreakdown(trades), [trades]);
  const apresPerte = useMemo(() => computeAfterLoss(trades), [trades]);

  const tipDe = useCallback(
    (mistake: string) =>
      MISTAKE_TIP_KEYS[mistake] ? t(MISTAKE_TIP_KEYS[mistake] as never) : t("mistakes.defaultTip"),
    [t],
  );

  /* ── LE CLASSEMENT — une erreur, son nombre, son taux, son P&L ────────── */
  const [sortBy, setSortBy] = useState<"count" | "cost">("count");
  const [openMistake, setOpenMistake] = useState<string | null>(null);

  const ranking = useMemo(() => {
    const buckets: Record<string, { pnl: number; count: number; wins: number; breakEven: number }> =
      {};
    for (const tr of trades) {
      for (const m of tr.mistakes) {
        const bkt = (buckets[m] ??= { pnl: 0, count: 0, wins: 0, breakEven: 0 });
        bkt.pnl += tr.pnl;
        bkt.count += 1;
        if (isBreakEven(tr)) bkt.breakEven += 1;
        else if (tr.pnl > 0) bkt.wins += 1;
      }
    }
    const planByMistake = new Map(
      [...plan.banish, ...plan.work, ...plan.stopped].map((i) => [i.mistake, i]),
    );
    return Object.entries(buckets).map(([mistake, bkt]) => {
      const item = planByMistake.get(mistake);
      return {
        mistake,
        count: bkt.count,
        pnl: bkt.pnl,
        winRate: winRateOf(bkt),
        deltaPct: item?.deltaPct ?? null,
      };
    });
  }, [trades, plan]);

  const sortedRanking = useMemo(
    () =>
      [...ranking].sort((a, c) =>
        sortBy === "count"
          ? c.count - a.count || a.pnl - c.pnl
          : a.pnl - c.pnl || c.count - a.count,
      ),
    [ranking, sortBy],
  );

  /* ── SUR TÉLÉPHONE, UNE VOIE À LA FOIS ────────────────────────────────── */
  const [voieChoisie, setVoie] = useState<VoieId | null>(null);
  const voieDefaut: VoieId =
    plan.banish.length > 0 ? "banish" : plan.work.length > 0 ? "work" : "stopped";
  const voie = voieChoisie ?? voieDefaut;
  const voies: { id: VoieId; label: string; n: number }[] = [
    { id: "banish", label: t("mistakes.tabBanish"), n: plan.banish.length },
    { id: "work", label: t("mistakes.tabWork"), n: plan.work.length },
    { id: "stopped", label: t("mistakes.tabStopped"), n: plan.stopped.length },
  ];

  if (trades.length === 0) {
    if (embedded) return null;
    return (
      <div className="p-3 md:p-4">
        <EmptyState title={t("mistakes.noTrades")} />
      </div>
    );
  }

  const costTone = b.totalCost > 0 ? "pos" : b.totalCost < 0 ? "neg" : "neutral";

  return (
    <PageContainer className={embedded ? "max-w-none p-0 pt-2 md:p-0 md:pt-2" : undefined}>
      <ScrollArea className="animate-fade-in space-y-3 md:space-y-4">
        {/* ── LES QUATRE CHIFFRES DE LA PAGE ── */}
        <KpiGrid cols={4}>
          <Kpi
            label={t("mistakes.flaggedPnl")}
            value={formatMoney(b.totalCost, { signed: true })}
            hint={`${b.tradesWithMistakes} / ${fill(t("count.trades"), { n: trades.length })}`}
            tone={costTone}
            wrapHint
          />
          <Kpi
            label={t("mistakes.totalMistakes")}
            value={String(b.totalIncidents)}
            hint={t("mistakes.declared")}
            tone="neutral"
            wrapHint
          />
          <Kpi
            label={t("mistakes.streak")}
            value={String(streak.current)}
            hint={t("mistakes.streakBest").replace("{n}", String(streak.best))}
            tone="neutral"
            wrapHint
          />
          <Kpi
            label={t("mistakes.ratePerTrade")}
            value={rate.recent ? (rate.recent.incidents / rate.recent.trades).toFixed(2) : "—"}
            hint={
              rate.deltaPct === null
                ? t("mistakes.rateNoBase")
                : `${rate.deltaPct > 0 ? "+" : ""}${rate.deltaPct}% ${
                    rate.deltaPct < 0
                      ? t("mistakes.rateImproving")
                      : rate.deltaPct > 0
                        ? t("mistakes.rateWorsening")
                        : t("mistakes.rateStable")
                  }`
            }
            tone="neutral"
            wrapHint
          />
        </KpiGrid>

        {/* ── 1 · LE CLASSEMENT DES ERREURS ── */}
        <Card className="animate-fade-in-up overflow-hidden">
          <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 px-4 py-3.5 md:px-5">
            <div className="min-w-0">
              <h2 className="tv-title">{t("mistakes.leaks")}</h2>
              <p className="tv-hint mt-0.5">{t("mistakes.rankingSub")}</p>
            </div>
            <div
              role="tablist"
              aria-label={t("mistakes.leaks")}
              className="flex shrink-0 items-center gap-0.5 rounded-full border border-[var(--tv-border)] bg-white/[0.02] p-0.5"
            >
              {(["count", "cost"] as const).map((v) => {
                const active = sortBy === v;
                return (
                  <button
                    key={v}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setSortBy(v)}
                    className={cn(
                      "rounded-full px-3 py-1 text-[11px] font-semibold transition-colors duration-150",
                      active ? "bg-white/[0.10] text-white" : "text-slate-500 hover:text-slate-300",
                    )}
                  >
                    {v === "count" ? t("mistakes.rankFrequent") : t("mistakes.rankCostly")}
                  </button>
                );
              })}
            </div>
          </div>

          {sortedRanking.length === 0 ? (
            <p className="tv-prose border-t border-[var(--tv-border)] px-4 py-4 text-slate-500 md:px-5">
              {t("mistakes.noMistakesGreat")}
            </p>
          ) : (
            <>
              <div className="flex items-center gap-3 border-y border-[var(--tv-border)] px-4 py-2 md:px-5">
                <span className="tv-label flex-1 text-slate-500">{t("mistakes.colMistake")}</span>
                <span className="tv-label w-10 shrink-0 text-right text-slate-500">
                  {t("mistakes.colTimes")}
                </span>
                <span className="tv-label hidden w-14 shrink-0 text-right text-slate-500 sm:block">
                  {t("analytics.wrCol")}
                </span>
                <span className="tv-label w-24 shrink-0 text-right text-slate-500">
                  {t("mistakes.colPnl")}
                </span>
                <span className="hidden w-12 shrink-0 sm:block" aria-hidden />
                <span className="w-3.5 shrink-0" aria-hidden />
              </div>
              <ul className="divide-y divide-white/[0.04]">
                {sortedRanking.map((row) => {
                  const open = openMistake === row.mistake;
                  return (
                    <li key={row.mistake}>
                      <button
                        type="button"
                        aria-expanded={open}
                        onClick={() => setOpenMistake(open ? null : row.mistake)}
                        className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-white/[0.02] md:px-5"
                      >
                        <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-white">
                          {row.mistake}
                        </span>
                        <span className="tv-figure tv-figure-secondary w-10 shrink-0 text-right text-xs text-slate-400">
                          {row.count}×
                        </span>
                        <span className="tv-num hidden w-14 shrink-0 text-right text-[11px] text-slate-400 sm:block">
                          {row.winRate === null ? "—" : formatPct(row.winRate)}
                        </span>
                        <span
                          className={cn(
                            "tv-figure w-24 shrink-0 text-right text-xs font-semibold",
                            row.pnl > 0
                              ? "text-[var(--tv-chart-green)]"
                              : row.pnl < 0
                                ? "text-[var(--tv-chart-red)]"
                                : "text-slate-300",
                          )}
                        >
                          {formatMoney(row.pnl, { signed: true, compact: true })}
                        </span>
                        <span
                          className={cn(
                            "tv-num hidden w-12 shrink-0 justify-end text-right text-[11px] font-semibold sm:flex",
                            row.deltaPct !== null && row.deltaPct > 0
                              ? "text-[var(--tv-chart-red)]"
                              : "text-slate-400",
                          )}
                          title={row.deltaPct === null ? undefined : t("mistakes.trendWindow")}
                        >
                          {row.deltaPct === null || row.deltaPct === 0
                            ? ""
                            : `${row.deltaPct > 0 ? "+" : ""}${row.deltaPct}%`}
                        </span>
                        <ChevronDown
                          aria-hidden
                          className={cn(
                            "h-3.5 w-3.5 shrink-0 text-slate-600 transition-transform duration-150",
                            open && "rotate-180",
                          )}
                        />
                      </button>
                      {open && (
                        <div className="animate-fade-in px-4 pb-3 md:px-5">
                          <p className="tv-prose max-w-2xl text-slate-300">{tipDe(row.mistake)}</p>
                          <button
                            type="button"
                            onClick={() => openTrades({ mistake: row.mistake })}
                            className="mt-1 inline-flex min-h-[32px] items-center text-[12px] font-semibold text-[var(--tv-highlight)] underline-offset-2 hover:underline"
                          >
                            {t("links.seeTrades")}
                          </button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </Card>

        {/* ── 2 · LE PLAN DE CORRECTION ── */}
        <Card className="animate-fade-in-up overflow-hidden">
          <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-[var(--tv-border)] px-4 py-3.5 md:px-5">
            <h2 className="tv-title">{t("mistakes.planTitle")}</h2>
            <p className="tv-row-label">
              {plan.hasPrevious
                ? t("mistakes.planSub").replace("{n}", String(plan.windowDays))
                : t("mistakes.rateNoBase")}
            </p>
          </header>

          <div
            role="tablist"
            aria-label={t("mistakes.planTitle")}
            className="grid grid-cols-3 gap-1.5 px-3 pt-3 md:hidden"
          >
            {voies.map((v) => {
              const { Icone, texte } = TON_VOIE[v.id];
              const actif = v.id === voie;
              return (
                <button
                  key={v.id}
                  type="button"
                  role="tab"
                  aria-selected={actif}
                  onClick={() => setVoie(v.id)}
                  className="mst-lane-tab"
                >
                  <span className="flex w-full items-center justify-between gap-1">
                    <span
                      className={cn(
                        "tv-figure text-[1.375rem] leading-none",
                        v.n > 0 ? texte : "text-slate-600",
                      )}
                    >
                      {v.n}
                    </span>
                    <Icone
                      className={cn("h-3.5 w-3.5 shrink-0", actif ? texte : "text-slate-600")}
                    />
                  </span>
                  <span className="w-full truncate text-[11px] font-semibold">{v.label}</span>
                </button>
              );
            })}
          </div>

          <div className="grid md:grid-cols-3 md:divide-x md:divide-white/[0.05]">
            <Voie
              ton="banish"
              masqueMobile={voie !== "banish"}
              titre={t("mistakes.laneBanish")}
              sous={t("mistakes.laneBanishSub")}
              items={plan.banish}
              vide={t("mistakes.laneEmptyBanish")}
              tipDe={tipDe}
              semainesDe={semainesDe}
              ouvrirPremier
            />
            <Voie
              ton="work"
              masqueMobile={voie !== "work"}
              titre={t("mistakes.laneWork")}
              sous={t("mistakes.laneWorkSub")}
              items={plan.work}
              vide={t("mistakes.laneEmptyWork")}
              tipDe={tipDe}
              semainesDe={semainesDe}
              ouvrirPremier={plan.banish.length === 0}
            />
            <Voie
              ton="stopped"
              masqueMobile={voie !== "stopped"}
              titre={t("mistakes.laneStopped")}
              sous={t("mistakes.laneStoppedSub").replace("{n}", String(plan.windowDays))}
              items={plan.stopped}
              vide={t("mistakes.laneEmptyStopped")}
              tipDe={tipDe}
              semainesDe={semainesDe}
            />
          </div>

          {(familles.n > 0 || apresPerte) && (
            <div className="grid gap-x-6 gap-y-4 border-t border-[var(--tv-border)] px-4 py-4 md:grid-cols-2 md:px-5">
              {familles.n > 0 && (
                <div className="min-w-0">
                  <div className="tv-label mb-2 text-slate-500">{t("mistakes.families")}</div>
                  <BandeFamilles counts={familles.counts} />
                </div>
              )}
              {apresPerte && (
                <div className="min-w-0">
                  <div className="tv-label mb-2 text-slate-500">{t("mistakes.afterLoss")}</div>
                  <ApresPerte data={apresPerte} />
                </div>
              )}
            </div>
          )}
        </Card>

        {/* Large (xl) : les cartes de suivi vont par deux au lieu de
            s'empiler sur toute la largeur — la page raccourcit (D-028). */}
        <div className="grid items-start gap-3 md:gap-4 xl:grid-cols-2">
          {/* ── 3 · EST-CE QUE ÇA S'AMÉLIORE ? ── */}
          <Card className="animate-fade-in-up stagger-1 px-4 py-4 md:px-5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h2 className="tv-title">{t("mistakes.progressTitle")}</h2>
              <p className="tv-row-label">{t("mistakes.weeklyTrendSub")}</p>
            </div>

            <div className="mt-4 grid gap-x-4 gap-y-5 lg:grid-cols-[auto_minmax(0,1fr)] lg:gap-8">
              <div className="min-w-0">
                <div className="tv-label text-slate-500">{t("mistakes.ratePerTrade")}</div>
                {rate.recent ? (
                  <>
                    <div className="tv-figure mt-1.5 text-[2rem] leading-none text-white md:text-[2.5rem]">
                      {(rate.recent.incidents / rate.recent.trades).toFixed(2)}
                    </div>
                    {rate.deltaPct === null ? (
                      <p className="tv-row-label mt-1.5 max-w-[190px]">
                        {t("mistakes.rateNoBase")}
                      </p>
                    ) : (
                      <p
                        className={cn(
                          "mt-1.5 flex max-w-[190px] items-baseline gap-1.5 text-xs font-bold",
                          rate.deltaPct < 0
                            ? "text-slate-200"
                            : rate.deltaPct > 0
                              ? "text-[var(--tv-chart-red)]"
                              : "text-slate-400",
                        )}
                      >
                        <span className="tv-figure">
                          {rate.deltaPct > 0 ? "+" : ""}
                          {rate.deltaPct}%
                        </span>
                        <span className="font-normal text-slate-500">
                          {rate.deltaPct < 0
                            ? t("mistakes.rateImproving")
                            : rate.deltaPct > 0
                              ? t("mistakes.rateWorsening")
                              : t("mistakes.rateStable")}
                        </span>
                      </p>
                    )}
                  </>
                ) : (
                  <p className="tv-row-label mt-1.5 max-w-[190px]">{t("mistakes.rateNoBase")}</p>
                )}
              </div>

              {b.weeklyTrend.length > 1 && (
                <div className="min-w-0">
                  <div className="tv-label mb-1.5 text-slate-500">{t("mistakes.weeklyTrend")}</div>
                  <div className="h-[104px]">
                    <ResponsiveContainer debounce={100} width="100%" height="100%">
                      <BarChart
                        data={b.weeklyTrend}
                        margin={{ top: 4, right: 0, bottom: 0, left: 0 }}
                      >
                        <XAxis dataKey="week" tick={AXIS_TICK} axisLine={false} tickLine={false} />
                        <YAxis hide allowDecimals={false} />
                        <Tooltip
                          {...tooltipStyle}
                          cursor={{ fill: "rgba(148,163,184,.06)" }}
                          formatter={(value: number | string) => [
                            `${value}`,
                            t("mistakes.incidents"),
                          ]}
                        />
                        <Bar
                          dataKey="count"
                          radius={BAR_RADIUS}
                          fill="rgba(255,255,255,0.30)"
                          {...chartAnimation}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}
            </div>
          </Card>

          <BehaviorScenarioCard trades={trades} />
          <ProgressExperimentCard trades={trades} />

          {adherence.length > 0 && (
            <Card className="p-3 md:p-4">
              <h3 className="tv-title mb-1">{t("mistakes.adherence")}</h3>
              <p className="tv-row-label mb-3">
                {t("mistakes.adherenceSub").replace("{n}", String(ADHERENCE_WINDOW_DAYS))}
              </p>
              <div className="space-y-2.5">
                {adherence.map((a) => (
                  <div key={a.ruleId} className="flex items-center gap-3">
                    <span className="min-w-0 flex-1 truncate text-[11px] text-slate-400">
                      {a.text}
                    </span>
                    <div className="h-1.5 w-20 shrink-0 overflow-hidden rounded-full bg-white/[0.06] md:w-28">
                      <div
                        className={cn(
                          "h-full rounded-full transition-[width] duration-150",
                          a.ratePct === null
                            ? "bg-slate-500"
                            : a.ratePct >= 80
                              ? "bg-white/65"
                              : a.ratePct >= 50
                                ? "bg-white/35"
                                : "bg-[var(--tv-chart-red)]/70",
                        )}
                        style={{ width: `${a.ratePct ?? 0}%` }}
                      />
                    </div>
                    <div className="flex w-20 shrink-0 flex-col items-end gap-0.5">
                      <span
                        className={cn(
                          "tv-figure tv-figure-secondary text-right text-[11px]",
                          a.ratePct === null
                            ? "text-slate-500"
                            : a.ratePct >= 80
                              ? "text-slate-200"
                              : a.ratePct >= 50
                                ? "text-slate-400"
                                : "text-[var(--tv-chart-red)]",
                        )}
                      >
                        {a.ratePct === null ? "—" : `${a.kept}/${a.applicable}`}
                      </span>
                      {a.unknown > 0 && (
                        <span className="text-[10px] text-slate-500">
                          {t("mistakes.verifiedPct").replace("{pct}", String(a.coveragePct))}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          )}
        </div>
        {/* En bas : la courbe d'equity en particules et ses chiffres. */}
        <MistakesCurve trades={trades} />
      </ScrollArea>
    </PageContainer>
  );
}
