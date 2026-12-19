import { useCallback, useMemo, useState } from "react";
import { openTrades } from "@/app/utils/navigate";
import { useAuth } from "@/app/contexts/AuthContext";
import { useTradingRules } from "@/app/trading/useTradingRules";
import { useGoalProgress } from "../goals/useGoalProgress";
import { inspectRuleAdherence, ADHERENCE_WINDOW_DAYS } from "@/app/trading/ruleAdherence";
import { useVerifiedBalances } from "@/app/trading/useBalanceLedger";
import {
  TrendingDown,
  CheckCircle2,
  Ban,
  Wrench,
  TrendingUp,
  ChevronDown,
} from "@/shared/ui/icons";
import { Trade } from "@/app/types";
import { computeBehavioral } from "@/domain/behavioral";
import {
  buildMistakePlan,
  computeAfterLoss,
  computeCleanStreak,
  computeIncidentRate,
  type PlanItem,
} from "./mistakePlan";
import { MISTAKE_CLUSTERS, clusterBreakdown } from "@/app/trading/mistakeClusters";
import { cn } from "@/shared/ui/cn";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer } from "recharts";
import { useT } from "@/app/i18n/LanguageContext";
import { AXIS_TICK, BAR_RADIUS, useChartAnimation, tooltipStyle } from "@/app/trading/chartTheme";
import { PageContainer, EmptyState, Card, ScrollArea, SubNav } from "@/shared/ui";
import { useAvailableHeight } from "@/app/hooks/useAvailableHeight";
import { usePageView } from "@/app/hooks/usePageView";
import { BehaviorScenarioCard } from "./BehaviorScenarioCard";
import { ProgressExperimentCard } from "./ProgressExperimentCard";
import MistakeMap from "./MistakeMap";
import { useMistakeMapT } from "./mistakeMapI18n";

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

const MISTAKES_VIEWS = ["plan", "test", "when", "map"] as const;

export default function Mistakes({ trades, embedded = false }: MistakesProps) {
  const { boxRef, height } = useAvailableHeight();
  const [view, setView] = usePageView("mistakes", MISTAKES_VIEWS, "plan");
  const chartAnimation = useChartAnimation();
  const { t, lang } = useT();
  const mapT = useMistakeMapT();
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
      {/* TROIS SOUS-VUES, UN ÉCRAN. Les cinq blocs s'empilaient sur près de
          deux écrans : le plan et la progression (ce qu'on vient chercher),
          les règles à tester, puis le « quand ». Chacun a maintenant sa vue,
          et la page tient dans la fenêtre. */}
      <SubNav
        ariaLabel={t("mistakes.viewsLabel")}
        value={view}
        onChange={setView}
        items={[
          { id: "plan", label: t("mistakes.viewPlan") },
          { id: "test", label: t("mistakes.viewTest") },
          { id: "when", label: t("mistakes.viewWhen") },
          { id: "map", label: mapT("tab") },
        ]}
        className="dash-arrive mb-3 w-fit max-w-full shrink-0 self-start"
      />
      <ScrollArea key={view} className="tv-grow animate-fade-in space-y-3 md:space-y-4">
        {view === "plan" && (
          <>
            {/* ══ 1 · LE PLAN DE CORRECTION ═══════════════════════════════════
            CE BLOC REMPLACE LE COUPLE « MONTANT PERDU + BARRES DE COÛT ».

            La page ouvrait sur le P&L des trades marqués, puis classait les
            erreurs par ce qu'elles avaient coûté. Deux réponses à la même
            question — COMBIEN ÇA M'A COÛTÉ — et la bonne objection est venue
            telle quelle : « ce n'est pas ça qu'un trader veut voir ».

            Le coût d'une erreur passée n'est pas actionnable. Il ne dit ni quoi
            faire demain, ni si l'on progresse ; le tableau de bord chiffre déjà
            les pertes, et mieux.

            Trois voies, reprises mot pour mot de ce qu'on attend de cette page
            — « les choses qu'on ne fait pas bien, les choses qu'on peut
            améliorer, les choses à ne plus reproduire du tout » :

              • À NE PLUS REPRODUIRE — grave, et encore commise.
              • À TRAVAILLER — encore présente, réparable.
              • ARRÊTÉES — présente avant, absente depuis. La seule colonne qui
                récompense, et la seule preuve que la page serve à quelque
                chose.

            Aucune erreur journalisée ne peut tomber hors des trois voies :
            `tests/mistakePlan.test.ts` en fait un invariant, parce qu'une
            erreur oubliée par un filtre disparaîtrait de l'écran sans que rien
            ne l'indique. */}
            <section className="glass animate-fade-in-up overflow-hidden rounded-3xl">
              <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-white/[0.05] px-4 py-3.5 sm:px-5">
                <h2 className="tv-title">{t("mistakes.planTitle")}</h2>
                {/* CE QUE LA FENÊTRE PERMET DE DIRE.
                Sans fenêtre précédente, aucune des flèches de tendance n'est
                calculable et la colonne « arrêtées » est vide par
                construction. Le dire évite qu'on lise ce vide comme un
                sans-faute. */}
                <p className="tv-row-label">
                  {plan.hasPrevious
                    ? t("mistakes.planSub").replace("{n}", String(plan.windowDays))
                    : t("mistakes.rateNoBase")}
                </p>
              </header>

              {/* Le tableau de score — téléphone uniquement. */}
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

              {/* Trois colonnes séparées par un filet sur bureau ; une seule voie,
              celle du tableau de score, sur téléphone. Chacune se lit seule :
              son titre dit ce qu'elle demande, et son vide dit qu'il n'y a
              rien — jamais un espace blanc muet. */}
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

              {/* ══ D'OÙ ÇA VIENT, ET QUAND ══════════════════════════════════
              Deux lentilles de plus, dans le PIED de la carte existante —
              pas dans deux cartes de plus. La demande était « rajouter de la
              valeur sans alourdir la page » : une bande de 2 lignes ajoute
              deux angles d'analyse pour la hauteur d'un paragraphe.

              À GAUCHE, LES FAMILLES. « FOMO entry » et « Chased entry »
              décrivent le même défaut vu sous deux angles ; comptées
              séparément, chacune reste sous le seuil où l'on peut dire quoi
              que ce soit. Regroupées, la première cause devient visible. La
              table vit dans `mistakeClusters.ts` et la CI échoue si une
              erreur n'y est pas classée.

              À DROITE, LE DÉCLENCHEUR. Le plan dit quelle erreur revient ; il
              ne disait pas QUAND. Le trade qui suit une perte est le seul
              moment qu'on puisse lire dans le journal sans rien demander de
              plus au trader. */}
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

            {/* ══ 2 · EST-CE QUE TU PROGRESSES ? ══════════════════════════════
            L'ancien deuxième bloc classait les fuites par coût. Celui-ci
            répond à la seule question qui fasse revenir sur cette page.

            Trois mesures, et pas une de plus :

              • LA SÉRIE PROPRE. Un score sur 100 dit où l'on en est ; il ne
                donne aucune raison d'ouvrir la page demain. « Quatorze trades
                sans une erreur » en donne une — le quinzième compte.
              • LE RYTHME, PAR TRADE. En valeur absolue, augmenter son activité
                suffirait à faire croire qu'on régresse.
              • LES HUIT DERNIÈRES SEMAINES. Ce graphe existait plus bas, dans
                sa propre carte, à côté d'une courbe qui redessinait sa propre
                barre. Il appartient ici : c'est la progression. */}
            <section className="glass animate-fade-in-up stagger-1 rounded-3xl px-4 py-4 sm:px-5">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <h2 className="tv-title">{t("mistakes.progressTitle")}</h2>
                {/* CE QUE LA MESURE VAUT, écrit à côté d'elle. Ces chiffres portent
                sur ce que le trader a bien voulu COCHER, pas sur sa discipline
                réelle — et la page ne doit pas laisser croire l'inverse. */}
                <p className="tv-row-label">{t("mistakes.declared")}</p>
              </div>

              {/* Deux chiffres côte à côte dès le téléphone : empilés, ils prenaient
              chacun une rangée entière pour un nombre de deux caractères. */}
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

                {/* LES HUIT DERNIÈRES SEMAINES — des barres, sans axe ni légende.
                Une hauteur en pixels, pas une chaîne flex : un
                `ResponsiveContainer` en hauteur 100 % ne dessine rien quand son
                parent n'a pas de hauteur définie, et cette panne-là est
                muette. */}
                {b.weeklyTrend.length > 1 && (
                  <div className="col-span-full min-w-0 lg:col-span-1">
                    <div className="tv-label mb-1.5 text-slate-500">
                      {t("mistakes.weeklyTrend")}
                    </div>
                    <div className="h-[104px]">
                      <ResponsiveContainer debounce={100} width="100%" height="100%">
                        <BarChart
                          data={b.weeklyTrend}
                          margin={{ top: 4, right: 0, bottom: 0, left: 0 }}
                        >
                          <XAxis
                            dataKey="week"
                            tick={AXIS_TICK}
                            axisLine={false}
                            tickLine={false}
                          />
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
        )}
        {view === "map" && <MistakeMap trades={trades} report={b} tipDe={tipDe} />}
        {view === "test" && (
          <>
            <BehaviorScenarioCard trades={trades} />
            <ProgressExperimentCard trades={trades} />
          </>
        )}
        {view === "when" && (
          <>
            {/* ── Tenue des règles ──
            Le pendant POSITIF des erreurs : « tu l'as tenue 11 fois sur 12 ».
            Affiché seulement si des règles vérifiables ont réellement été
            éprouvées — une section vide vaudrait mieux qu'un 100 % inventé. */}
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

            {/* ── QUAND LES ERREURS ARRIVENT ──────────────────────────────────
            La tendance hebdomadaire a quitté cette rangée : elle appartient au
            bloc « Est-ce que tu progresses ? », qui EST la question qu'elle
            pose. Elle traçait par ailleurs la même série DEUX FOIS (une barre
            et une courbe, même ambre, superposées).
            Restent les deux répartitions qui disent OÙ se concentrent les
            erreurs — la séance et le jour. */}
            {b.totalIncidents > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Session + day distribution */}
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
        )}
      </ScrollArea>
    </PageContainer>
  );
}

/* ────────────────────────────────────────────────────────────────────────────
   UNE VOIE DU PLAN
   ──────────────────────────────────────────────────────────────────────────*/

/**
 * LE TON D'UNE VOIE — sa couleur, son icône, et ce que la colonne demande.
 *
 * Trois voies, trois registres : on INTERDIT, on TRAVAILLE, on FÉLICITE. La
 * couleur porte cette différence avant que le titre ne soit lu — c'est tout ce
 * qu'on lui demande, et c'est la raison pour laquelle « arrêtées » est en vert
 * plein alors que rien d'autre sur cette page ne l'est.
 */
type VoieId = "banish" | "work" | "stopped";

const TON_VOIE = {
  banish: { Icone: Ban, texte: "text-red-400", pastille: "bg-red-400" },
  work: { Icone: Wrench, texte: "text-amber-400", pastille: "bg-amber-400" },
  stopped: { Icone: CheckCircle2, texte: "text-emerald-400", pastille: "bg-emerald-400" },
} as const satisfies Record<VoieId, unknown>;

/**
 * UNE COLONNE DU PLAN.
 *
 * Elle affiche TOUJOURS quelque chose. Une colonne vide qui disparaîtrait
 * laisserait croire que la page n'a rien mesuré, alors qu'elle a mesuré et n'a
 * rien trouvé — deux choses différentes, et la seconde est une bonne nouvelle
 * dans deux colonnes sur trois.
 */
function Voie({
  ton,
  titre,
  sous,
  items,
  vide,
  tipDe,
  semainesDe,
  ouvrirPremier = false,
  masqueMobile = false,
}: {
  ton: VoieId;
  titre: string;
  sous: string;
  items: PlanItem[];
  vide: string;
  tipDe: (mistake: string) => string;
  /** La série hebdomadaire d'une erreur, sur l'axe commun à la page. */
  semainesDe: (mistake: string) => number[];
  ouvrirPremier?: boolean;
  /** Sur téléphone, seule la voie choisie au tableau de score est montrée. */
  masqueMobile?: boolean;
}) {
  const { Icone, texte, pastille } = TON_VOIE[ton];
  return (
    <div
      role="tabpanel"
      className={cn("min-w-0 px-4 py-4 sm:px-5", masqueMobile && "max-md:hidden")}
    >
      {/* Le titre est déjà sur l'onglet du tableau de score, sur téléphone. */}
      <div className="hidden items-center gap-2 md:flex">
        <Icone className={cn("h-4 w-4 shrink-0", texte)} />
        <h3 className={cn("text-sm font-bold", texte)}>{titre}</h3>
        {items.length > 0 && (
          <span className="tv-figure tv-figure-secondary ml-auto shrink-0 text-xs text-slate-500">
            {items.length}
          </span>
        )}
      </div>
      <p className="tv-row-label md:mt-0.5">{sous}</p>

      {items.length === 0 ? (
        <p className="tv-prose mt-3 text-slate-500">{vide}</p>
      ) : (
        <div className="mt-3 space-y-1">
          {items.map((item, i) => (
            <ItemPlan
              key={item.mistake}
              item={item}
              semaines={semainesDe(item.mistake)}
              pastille={pastille}
              tip={tipDe(item.mistake)}
              /* La consigne ne s'affiche pas partout : douze erreurs × deux
                 lignes de conseil rendraient la colonne illisible, ce qui est
                 exactement le reproche fait à la version précédente. Une seule
                 est ouverte — celle sur laquelle on demande d'agir. */
              ouvert={ouvrirPremier && i === 0}
              /* Rien à corriger sur une erreur arrêtée : elle porte son nom et
                 sa preuve, pas une consigne. */
              consigne={ton !== "stopped"}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * UNE ERREUR DANS SA VOIE.
 *
 * Trois faits, jamais plus : combien de fois SUR LA FENÊTRE (pas depuis
 * toujours — une habitude morte n'a rien à corriger), dans quel sens elle va,
 * et la consigne pour l'arrêter.
 *
 * Le COÛT n'y figure plus. Il était le héros de cette page, et c'est la seule
 * chose qu'on ne peut pas changer : il décrit un passé. Il reste lisible dans
 * le journal, où il qualifie des trades.
 */
/**
 * LA PENTE — huit semaines, huit barres.
 *
 * ── POURQUOI UN DESSIN PLUTÔT QU'UN POURCENTAGE ─────────────────────────────
 *
 * « −40 % » est un verdict : on le lit, on le croit ou non, on l'oublie. Une
 * suite de barres qui descendent est une HISTOIRE, et c'est elle qui donne
 * envie de tenir la semaine suivante. Cette page est la seule du produit dont
 * le but est d'encourager : elle doit montrer le chemin parcouru, pas
 * seulement l'écart entre deux moyennes.
 *
 * ── CE QUI EST VOLONTAIRE ───────────────────────────────────────────────────
 *
 *  • L'AXE EST PARTAGÉ avec toutes les autres erreurs (voir `axeSemaines` dans
 *    `behavioral.ts`) : deux pentes côte à côte couvrent les mêmes semaines,
 *    sinon la comparaison qu'elles invitent à faire serait fausse.
 *  • UNE SEMAINE SANS ERREUR EST UNE BARRE À ZÉRO, pas une barre absente. Un
 *    trou se lit comme une donnée manquante ; un socle vide se lit comme une
 *    semaine réussie — et c'est bien de cela qu'il s'agit.
 *  • LA COULEUR SUIT LE SENS, pas la gravité : la dernière semaine sous la
 *    précédente teinte la série en vert. Le rouge reste possible, parce qu'une
 *    page qui ne sait dire que « bravo » ne se lit plus.
 *  • AUCUNE ÉCHELLE AFFICHÉE. C'est une forme, pas une mesure ; le compte
 *    exact vit dans l'infobulle et dans le « n× » juste à côté.
 */
function Pente({ semaines, legende }: { semaines: number[]; legende: string }) {
  // Sous trois semaines, il n'y a pas de pente — il y a deux points. On se tait
  // plutôt que de dessiner une tendance que la donnée ne porte pas.
  if (semaines.length < 3) return null;
  const max = Math.max(...semaines);
  if (max === 0) return null;

  const dernier = semaines[semaines.length - 1];
  const avant = semaines[semaines.length - 2];
  const ton =
    dernier < avant
      ? "bg-[var(--tv-chart-green)]/70"
      : dernier > avant
        ? "bg-[var(--tv-chart-red)]/60"
        : "bg-slate-600";

  return (
    <span
      className="flex h-4 shrink-0 items-end gap-[2px]"
      title={`${legende} : ${semaines.join(" · ")}`}
      aria-label={`${legende} : ${semaines.join(", ")}`}
    >
      {semaines.map((n, i) => (
        <span
          key={i}
          className={cn("w-[3px] rounded-[1px]", n === 0 ? "bg-white/[.07]" : ton)}
          /* Une occurrence ne doit pas rendre une barre invisible : le plancher
             à 2px dit « il s'est passé quelque chose », la hauteur dit combien. */
          style={{ height: n === 0 ? 2 : `${Math.max(2, (n / max) * 16)}px` }}
        />
      ))}
    </span>
  );
}

function ItemPlan({
  item,
  semaines,
  pastille,
  tip,
  ouvert: ouvertParDefaut,
  consigne,
}: {
  item: PlanItem;
  /** Les occurrences semaine par semaine — l'axe est commun à toute la page. */
  semaines: number[];
  pastille: string;
  tip: string;
  ouvert: boolean;
  consigne: boolean;
}) {
  const { t } = useT();
  const [ouvert, setOuvert] = useState(ouvertParDefaut);
  /* Une erreur arrêtée n'est pas cliquable : il n'y a rien à déplier. Un
     bouton qui ne fait rien coûte plus qu'il ne rapporte. */
  const cliquable = consigne;
  const compte = consigne ? item.recent : item.previous;

  const corps = (
    <span className="flex w-full flex-wrap items-baseline gap-x-2 gap-y-1">
      <span aria-hidden className={cn("h-1.5 w-1.5 shrink-0 self-center rounded-full", pastille)} />
      <span className="min-w-0 flex-1 truncate text-sm font-semibold text-white">
        {item.mistake}
      </span>
      <span className="tv-figure tv-figure-secondary shrink-0 text-xs text-slate-500">
        {compte}×
      </span>
      <Pente semaines={semaines} legende={t("mistakes.weeklySlope")} />
      {/* LA TENDANCE — la seule information de cette page qui dise si l'on
          progresse. Elle était calculée pour chaque erreur et affichée pour
          trois. */}
      {item.deltaPct !== null && item.deltaPct !== 0 && (
        <span
          className={cn(
            "tv-num",
            "inline-flex shrink-0 items-center gap-0.5 text-[11px] font-bold",
            item.deltaPct < 0 ? "rp-pos" : "rp-neg",
          )}
          title={t("mistakes.trendWindow")}
        >
          {item.deltaPct < 0 ? (
            <TrendingDown className="h-3 w-3" />
          ) : (
            <TrendingUp className="h-3 w-3" />
          )}
          {item.deltaPct > 0 ? "+" : ""}
          {item.deltaPct}%
        </span>
      )}
      {cliquable && (
        <ChevronDown
          aria-hidden
          className={cn(
            "h-3.5 w-3.5 shrink-0 self-center text-slate-600 transition-transform",
            ouvert && "rotate-180",
          )}
        />
      )}
    </span>
  );

  return (
    <article>
      {cliquable ? (
        <button
          type="button"
          onClick={() => setOuvert((v) => !v)}
          aria-expanded={ouvert}
          className="tv-row-toggle -mx-2 block w-[calc(100%+1rem)] rounded-lg px-2 py-1.5 text-left"
        >
          {corps}
        </button>
      ) : (
        <div className="px-2 py-1.5">{corps}</div>
      )}
      {cliquable && ouvert && (
        <div className="animate-fade-in mt-0.5 px-2 pb-1">
          <p className="tv-prose text-slate-400">{tip}</p>
          <button
            type="button"
            onClick={() => openTrades({ mistake: item.mistake })}
            className="mt-1 inline-flex min-h-[32px] items-center text-[12px] font-semibold text-[var(--tv-highlight)] underline-offset-2 hover:underline"
          >
            {t("links.seeTrades")}
          </button>
        </div>
      )}
    </article>
  );
}

/* ────────────────────────────────────────────────────────────────────────────
   D'OÙ ÇA VIENT — LES QUATRE FAMILLES
   ──────────────────────────────────────────────────────────────────────────*/

/** La teinte d'une famille. La gravité de `MISTAKE_CLUSTERS` donne l'ordre du
 *  rouge au gris : le risque d'abord, la sortie en dernier. */
const FAM_TEINTE: Record<string, string> = {
  risk: "#f87171",
  fomo: "#fb923c",
  plan_violation: "#f59e0b",
  exit: "#94a3b8",
};

/**
 * LES QUATRE FAMILLES, EN UNE SEULE BARRE.
 *
 * Une barre segmentée plutôt que quatre lignes : la question est « laquelle
 * pèse le plus », et une proportion se lit d'un coup d'œil sur un segment,
 * jamais sur quatre nombres alignés.
 *
 * Les familles à ZÉRO ne prennent aucun segment mais gardent leur entrée de
 * légende, en gris : « aucune erreur de ce type » est une information, et une
 * famille disparue se lirait comme « pas de données ».
 */
function BandeFamilles({ counts }: { counts: Record<string, number> }) {
  const { t } = useT();
  const total = Object.values(counts).reduce((s, n) => s + n, 0);
  if (total === 0) return null;

  const rangs = [...MISTAKE_CLUSTERS]
    .map((c) => ({ ...c, n: counts[c.id] ?? 0 }))
    .sort((a, b) => b.n - a.n);

  return (
    <div>
      <div className="flex h-2 overflow-hidden rounded-full bg-white/[0.06]">
        {rangs
          .filter((c) => c.n > 0)
          .map((c) => (
            <span
              key={c.id}
              style={{ width: `${(c.n / total) * 100}%`, background: FAM_TEINTE[c.id] }}
              className="h-full"
            />
          ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-3.5 gap-y-1">
        {rangs.map((c) => (
          <span key={c.id} className="flex items-center gap-1.5">
            <span
              aria-hidden
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ background: c.n > 0 ? FAM_TEINTE[c.id] : "rgb(255 255 255 / 0.14)" }}
            />
            <span className={cn("tv-row-label", c.n === 0 && "opacity-50")}>{t(c.labelKey)}</span>
            {c.n > 0 && (
              <span className="tv-figure tv-figure-secondary text-[11px] text-slate-400">
                {Math.round((c.n / total) * 100)}%
              </span>
            )}
          </span>
        ))}
      </div>
    </div>
  );
}

/* ────────────────────────────────────────────────────────────────────────────
   CE QUI SE PASSE JUSTE APRÈS UNE PERTE
   ──────────────────────────────────────────────────────────────────────────*/

/**
 * DEUX TAUX, CÔTE À CÔTE — et une phrase qui ne promet pas de cause.
 *
 * Le produit observe une ASSOCIATION sur des erreurs que le trader coche
 * lui-même. « Après une perte, X % de tes trades portent une erreur, contre
 * Y % des autres » est un constat ; « une perte te fait commettre des erreurs »
 * serait une affirmation que la donnée ne porte pas. La taille d'échantillon
 * est écrite dessous, pour la même raison.
 */
function ApresPerte({
  data,
}: {
  data: {
    apres: { avecErreur: number; total: number };
    autres: { avecErreur: number; total: number };
  };
}) {
  const { t } = useT();
  const a = Math.round((data.apres.avecErreur / data.apres.total) * 100);
  const b = Math.round((data.autres.avecErreur / data.autres.total) * 100);
  const ecart = a - b;

  return (
    <div>
      <div className="flex items-end gap-4">
        <Colonne pct={a} ton={ecart > 0 ? "neg" : "neutre"} />
        <Colonne pct={b} ton="neutre" />
        <p className="tv-prose min-w-0 flex-1 text-slate-300">
          {/* Sous cinq points d'écart, on ne raconte pas une différence : le
              bruit d'échantillonnage suffit à l'expliquer. */}
          {Math.abs(ecart) < 5
            ? t("mistakes.afterLossFlat")
            : t("mistakes.afterLossBody").replace("{a}", String(a)).replace("{b}", String(b))}
        </p>
      </div>
      <p className="tv-row-label mt-2">
        {t("mistakes.observed").replace("{n}", String(data.apres.total + data.autres.total))}
      </p>
    </div>
  );
}

/** Une des deux colonnes du comparatif — sa hauteur EST son pourcentage. */
function Colonne({ pct, ton }: { pct: number; ton: "neg" | "neutre" }) {
  return (
    <span className="flex w-8 shrink-0 flex-col items-center gap-1">
      <span
        className={cn(
          "tv-figure tv-figure-secondary text-xs",
          ton === "neg" ? "rp-neg" : "text-slate-400",
        )}
      >
        {pct}%
      </span>
      <span className="flex h-10 w-4 items-end overflow-hidden rounded-sm bg-white/[0.05]">
        <span
          className={cn("w-full rounded-sm", ton === "neg" ? "bg-red-400/70" : "bg-slate-400/50")}
          style={{ height: `${Math.max(4, pct)}%` }}
        />
      </span>
    </span>
  );
}
