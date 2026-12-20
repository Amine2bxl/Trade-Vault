import { useCallback, useMemo, useState } from "react";
import { useAuth } from "@/app/contexts/AuthContext";
import { useTradingRules } from "@/app/trading/useTradingRules";
import { useGoalProgress } from "../goals/useGoalProgress";
import { inspectRuleAdherence, ADHERENCE_WINDOW_DAYS } from "@/app/trading/ruleAdherence";
import { useVerifiedBalances } from "@/app/trading/useBalanceLedger";
import { Trade } from "@/app/types";
import { computeBehavioral } from "@/domain/behavioral";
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
import { PageContainer, EmptyState, Card, ScrollArea } from "@/shared/ui";
import { useAvailableHeight } from "@/app/hooks/useAvailableHeight";
import { BehaviorScenarioCard } from "./BehaviorScenarioCard";
import { ProgressExperimentCard } from "./ProgressExperimentCard";
import MistakeMap from "./MistakeMap";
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

export default function Mistakes({ trades, embedded = false }: MistakesProps) {
  const { boxRef, height } = useAvailableHeight();
  const chartAnimation = useChartAnimation();
  const { t, lang } = useT();
  const locale =
    (
      {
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
      } as Record<string, string>
    )[lang] || "en-US";
  const DAY_NAMES = useMemo(
    () =>
      Array.from({ length: 7 }, (_, i) =>
        new Intl.DateTimeFormat(locale, { weekday: "short" }).format(new Date(2023, 0, 1 + i)),
      ),
    [locale],
  );

  const b = useMemo(() => computeBehavioral(trades), [trades]);

  // ── Tenue des règles ────────────────────────────────────────────────────
  // Complément naturel des erreurs : cette page dit ce qui va mal, l'adhérence
  // dit ce que le trader TIENT. Sans elle, la page ne parle que d'échecs.
  // Le solde vient de `useGoalProgress`, qui le charge déjà — pas de second
  // chargement, pas de seconde définition de « solde du compte ».
  const { user } = useAuth();
  const rules = useTradingRules();
  const { ctx: measureCtx } = useGoalProgress(trades, user?.id);
  // Le risque en % se juge sur le solde AVANT l'entrée, et seulement quand il
  // est prouvé (`domain/balanceAtEntry`) — sinon le verdict reste inconnu.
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
  /* ── LE PLAN, LA SÉRIE, LE RYTHME ───────────────────────────────────────
     Les trois calculs vivent dans `mistakePlan.ts`, pas ici : ce sont eux qui
     décident ce que la page affirme, et une règle de classement écrite dans du
     JSX ne se teste pas. Voir `tests/mistakePlan.test.ts`. */
  const plan = useMemo(() => buildMistakePlan(trades), [trades]);
  /* LA PENTE DE CHAQUE ERREUR, semaine par semaine.
     Elle vient de `computeBehavioral`, déjà calculé au-dessus : la ventilation
     hebdomadaire y existe pour toutes les erreurs sur un axe unique, et la
     recalculer ici en produirait une seconde, qui divergerait le jour où l'une
     des deux changerait de fenêtre. */
  const semainesDe = useMemo(() => {
    const parErreur = new Map(b.rows.map((r) => [r.mistake, r.weekly]));
    return (mistake: string) => parErreur.get(mistake) ?? [];
  }, [b.rows]);
  const streak = useMemo(() => computeCleanStreak(trades), [trades]);
  const rate = useMemo(() => computeIncidentRate(trades), [trades]);
  /* DEUX LENTILLES DE PLUS, SANS UNE CARTE DE PLUS.
     Le plan dit QUELLE erreur revient ; il ne disait ni d'où elle vient, ni
     quand. Les familles répondent à la première question (« FOMO entry » et
     « Chased entry » sont le même défaut vu sous deux angles : comptées
     séparément, chacune reste sous le seuil où l'on peut dire quelque chose) ;
     le trade qui suit une perte répond à la seconde — c'est le seul
     déclencheur lisible dans le journal sans rien demander de plus. */
  const familles = useMemo(() => clusterBreakdown(trades), [trades]);
  const apresPerte = useMemo(() => computeAfterLoss(trades), [trades]);

  /* La consigne d'une erreur — la seule chose de cette page qui dise quoi
     FAIRE. Elle vivait repliée en douzième position d'une liste. */
  const tipDe = useCallback(
    (mistake: string) =>
      MISTAKE_TIP_KEYS[mistake] ? t(MISTAKE_TIP_KEYS[mistake] as never) : t("mistakes.defaultTip"),
    [t],
  );

  const dayData = useMemo(
    () =>
      Array.from({ length: 5 }, (_, i) => i + 1).map((d) => ({
        day: DAY_NAMES[d],
        count: b.byDay[d] || 0,
      })),
    [b.byDay, DAY_NAMES],
  );
  const sessionData = useMemo(
    () =>
      (["london", "newyork", "asia"] as const).map((s) => ({
        session: t(`session.${s}` as never),
        count: b.bySession[s],
      })),
    [b.bySession, t],
  );
  const maxSessionCount = Math.max(...sessionData.map((s) => s.count), 1);

  /* ── SUR TÉLÉPHONE, UNE VOIE À LA FOIS ──────────────────────────────────
     Les trois colonnes du bureau, empilées dans 375px, faisaient un rouleau
     de trois écrans où la voie « arrêtées » — la seule qui récompense — se
     trouvait tout en bas. Le téléphone reçoit un TABLEAU DE SCORE : les trois
     comptes côte à côte, lisibles d'un coup d'œil, et chacun ouvre sa voie.
     Par défaut, la plus urgente qui ait quelque chose à dire. Sur bureau,
     rien ne change : les trois colonnes restent visibles ensemble. */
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

  return (
    <PageContainer
      ref={boxRef}
      fit={!embedded}
      height={height}
      className={embedded ? "max-w-none p-0 pt-2 md:p-0 md:pt-2" : undefined}
    >
      <ScrollArea className="tv-grow animate-fade-in space-y-3 md:space-y-4">
        <MistakeMap trades={trades} report={b} tipDe={tipDe} />
        <>
          <section className="glass animate-fade-in-up overflow-hidden rounded-3xl">
            <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-white/[0.05] px-4 py-3.5 sm:px-5">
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
                /* La première consigne de la voie la plus grave est OUVERTE :
                 c'est la seule action qu'on demande maintenant. */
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
              <div className="grid gap-x-6 gap-y-4 border-t border-white/[0.05] px-4 py-4 sm:px-5 md:grid-cols-2">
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
          </section>

          <section className="glass animate-fade-in-up stagger-1 rounded-3xl px-4 py-4 sm:px-5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h2 className="tv-title">{t("mistakes.progressTitle")}</h2>

              <p className="tv-row-label">{t("mistakes.declared")}</p>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-5 lg:grid-cols-[auto_auto_minmax(0,1fr)] lg:gap-8">
              <div className="min-w-0">
                <div className="tv-label text-slate-500">{t("mistakes.streak")}</div>
                <div
                  className={cn(
                    "tv-figure mt-1.5 text-[2rem] leading-none md:text-[2.5rem]",
                    streak.current > 0 ? "rp-pos" : "text-slate-500",
                  )}
                >
                  {streak.current}
                </div>
                <p className="tv-row-label mt-1.5 max-w-[190px]">{t("mistakes.streakUnit")}</p>
                <p className="tv-row-label mt-0.5">
                  {t("mistakes.streakBest").replace("{n}", String(streak.best))}
                </p>
              </div>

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
                            ? "rp-pos"
                            : rate.deltaPct > 0
                              ? "rp-neg"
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
                <div className="col-span-full min-w-0 lg:col-span-1">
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
                          fill="#f59e0b"
                          fillOpacity={0.55}
                          {...chartAnimation}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}
            </div>
          </section>
        </>
        <BehaviorScenarioCard trades={trades} />
        <ProgressExperimentCard trades={trades} />
        <>
          {adherence.length > 0 && (
            <Card className="p-3 md:p-4">
              <h3 className="tv-title mb-1">{t("mistakes.adherence")}</h3>
              <p className="tv-row-label mb-3">
                {t("mistakes.adherenceSub").replace("{n}", String(ADHERENCE_WINDOW_DAYS))}
              </p>
              <div className="space-y-2.5">
                {adherence.map((a) => (
                  <div key={a.ruleId} className="flex items-center gap-3">
                    <span className="text-[11px] text-slate-400 flex-1 min-w-0 truncate">
                      {a.text}
                    </span>
                    <div className="w-20 md:w-28 h-1.5 bg-white/[0.06] rounded-full overflow-hidden shrink-0">
                      <div
                        className={cn(
                          "h-full rounded-full transition-[width] duration-250",
                          a.ratePct === null
                            ? "bg-slate-500"
                            : a.ratePct >= 80
                              ? "bg-emerald-400"
                              : a.ratePct >= 50
                                ? "bg-amber-400"
                                : "bg-red-400",
                        )}
                        style={{ width: `${a.ratePct ?? 0}%` }}
                      />
                    </div>
                    <div className="flex w-20 shrink-0 flex-col items-end gap-0.5">
                      <span
                        className={cn(
                          "tv-figure tv-figure-secondary text-[11px] text-right",
                          a.ratePct === null
                            ? "text-slate-500"
                            : a.ratePct >= 80
                              ? "text-emerald-400"
                              : a.ratePct >= 50
                                ? "text-amber-400"
                                : "text-red-400",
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

          {b.totalIncidents > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Card className="p-3 md:p-4 animate-fade-in-up stagger-6 space-y-4">
                <div>
                  <h3 className="tv-title mb-2">{t("mistakes.bySession")}</h3>
                  <div className="space-y-2">
                    {sessionData.map((s) => (
                      <div key={s.session} className="flex items-center gap-2">
                        <span className="text-[10px] text-slate-500 w-16 shrink-0">
                          {s.session}
                        </span>
                        <div className="flex-1 h-1.5 bg-white/[0.05] rounded-full overflow-hidden">
                          <div
                            className="h-full rounded-full bg-amber-500/50"
                            style={{ width: `${(s.count / maxSessionCount) * 100}%` }}
                          />
                        </div>
                        <span className="tv-figure tv-figure-secondary text-[10px] text-slate-400 w-6 text-right">
                          {s.count}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
                <div>
                  <h3 className="tv-title mb-2">{t("mistakes.byDay")}</h3>
                  <div className="h-28">
                    <ResponsiveContainer debounce={100} width="100%" height="100%">
                      <BarChart data={dayData}>
                        <XAxis dataKey="day" tick={AXIS_TICK} axisLine={false} tickLine={false} />
                        <YAxis hide allowDecimals={false} />
                        <Tooltip
                          {...tooltipStyle}
                          formatter={(value: number | string) => [
                            `${value}`,
                            t("mistakes.incidents"),
                          ]}
                        />
                        <Bar
                          dataKey="count"
                          radius={BAR_RADIUS}
                          fill="#f59e0b"
                          fillOpacity={0.5}
                          {...chartAnimation}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </Card>
            </div>
          )}
        </>
        {/* En bas : la courbe d'equity en particules et ses chiffres. */}
        <MistakesCurve trades={trades} />
      </ScrollArea>
    </PageContainer>
  );
}
