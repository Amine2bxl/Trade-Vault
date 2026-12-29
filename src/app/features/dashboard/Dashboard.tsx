import { withFrenchFirst } from "@/shared/calendar-date";
import { fill } from "@/shared/plural";
import { numericText } from "@/shared/ui/NumericText";
import { RBar } from "@/app/trading/RBar";
import { SymbolLogo } from "@/app/trading/SymbolLogo";
import { lazyPage } from "@/shared/lazy-page";
import { useEffect, useMemo, useState, Suspense, type CSSProperties } from "react";
import {
  Bot,
  ChevronRight,
  ClipboardCheck,
  Target,
  TrendingDown,
  TrendingUp,
  Upload,
} from "@/shared/ui/icons";
import { Trade, isBreakEven } from "@/app/types";
import { measuredR } from "@/domain/trade";
import {
  computeStats,
  formatPnl,
  formatPct,
  formatWinRate,
  formatShortDate,
} from "@/domain/tradeCalcs";

import { loadOnboarding, MONTHLY_TARGET_EVENT } from "@/app/store/profile";
import { useAuth } from "@/app/contexts/AuthContext";
import { useAccounts } from "@/app/contexts/AccountContext";
import { useToast } from "@/app/contexts/ToastContext";
import { nsKey, useHasTradeDraft, usePersistedValue, writeJSON } from "@/app/utils/persistence";
import { recentChecklistPeriods } from "@/app/features/checklist/checklistStreak";
import { ExamplesNotice, FirstRun, FirstSteps } from "./FirstRun";
import { firstSteps } from "./firstSteps";
import { useDailyFocus } from "@/app/features/jarvis/insights/useDailyFocus";
import { Button, Graduation, PageContainer, RollingFigure, density } from "@/shared/ui";
import { usePageActions, usePageLead } from "@/app/contexts/PageActionsContext";
import { DeferredFallback } from "@/app/shell/PageTransition";
import { cn } from "@/shared/ui/cn";
import { useT } from "@/app/i18n/LanguageContext";
import type { TKey } from "@/app/i18n/translations";
import { newestFirst } from "@/app/trading/tradeOrder";
import { formatMoney } from "@/shared/currency";
import { useLiveTable } from "@/app/hooks/useLiveTable";
import AccountSwitcher from "@/app/shell/AccountSwitcher";
import { monthlyObjective } from "@/domain/monthlyObjective";

// recharts (~150-200 KB) is loaded on demand: the Dashboard shell is eager
// (landing page), but the equity chart — below the fold — is code-split so it
// no longer weighs on the initial bundle.
const EquityChart = lazyPage(() => import("@/app/trading/EquityChart"));
interface DashboardProps {
  trades: Trade[];
  onAddTrade: () => void;
  tradesLoading?: boolean;
  onOpenChecklist?: () => void;
  /** Ouvre le plan de trading sur « Risque », où se règle l'objectif mensuel. */
  onSetObjective?: () => void;
  onOpenImport?: () => void;
  /** Charge, puis retire, les trades d'exemple. */
  onLoadExamples?: () => void;
  onRemoveExamples?: () => void;
  /** Ouvre un trade récent en édition. La liste affichait déjà un état `hover`
   *  qui promettait cette interaction sans la fournir. */
  onEditTrade?: (trade: Trade) => void;
  /** « Tout voir » — la liste est tronquée à 4, il faut un accès au reste. */
  onOpenJournal?: () => void;
}

/* 7J · 30J · 1A · TOUT. « YTD » (depuis le 1er janvier) laissait en janvier
   une courbe de quelques jours sous un bouton qui promettait l'année : 1A est
   une fenêtre glissante, toujours pleine. Un « ytd » mémorisé devient « 1y ». */
/* LES PÉRIODES DU TABLEAU DE BORD SONT CALENDAIRES (maquette Liquid v1) :
   « Mois » veut dire le mois en cours — « P&L net · octobre » —, pas les
   trente derniers jours. Les anciens choix enregistrés (fenêtres glissantes)
   sont convertis vers leur équivalent calendaire à la lecture. */
type Period = "day" | "week" | "month" | "year" | "all";
const PERIODS: Period[] = ["day", "week", "month", "year", "all"];
const PERIOD_STORAGE_KEY = "tv.dashboard.period";
const LEGACY_PERIOD: Record<string, Period> = {
  "7d": "week",
  "30d": "month",
  "1y": "year",
  ytd: "year",
};
const PERIOD_SHORT: Record<Period, TKey> = {
  day: "dashboard.pDay",
  week: "dashboard.pWeek",
  month: "dashboard.pMonth",
  year: "dashboard.pYear",
  all: "common.all",
};
const PERIOD_LONG: Record<Exclude<Period, "month">, TKey> = {
  day: "dashboard.pLongDay",
  week: "dashboard.pLongWeek",
  year: "dashboard.pLongYear",
  all: "dashboard.pLongAll",
};

/** Date locale `YYYY-MM-DD` — jamais `toISOString()` (UTC), qui décale le filtre
 *  d'un jour selon le fuseau et fait disparaître la journée la plus récente. */
function localDateStr(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Les derniers trades montrés ; le Journal porte les autres. */
const RECENT_ROWS = 6;

function periodCutoff(period: Period): string | null {
  const now = new Date();
  if (period === "day") return localDateStr(now);
  if (period === "week") {
    // La semaine de trading commence le lundi.
    const d = new Date(now);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return localDateStr(d);
  }
  if (period === "month") return localDateStr(new Date(now.getFullYear(), now.getMonth(), 1));
  if (period === "year") return localDateStr(new Date(now.getFullYear(), 0, 1));
  return null;
}

/** « +$4,280.50 » en « +$4,280 » et « .50 ». */
function splitCents(money: string): [string, string] {
  const m = /[.,]\d{2}(?=\D*$)/.exec(money);
  return m ? [money.slice(0, m.index), money.slice(m.index)] : [money, ""];
}

/** Jours ouvrés (lun.–ven.) qui restent dans le mois APRÈS aujourd'hui. */
function tradingDaysLeftInMonth(now = new Date()): number {
  const last = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  let n = 0;
  for (let day = now.getDate() + 1; day <= last; day++) {
    const wd = new Date(now.getFullYear(), now.getMonth(), day).getDay();
    if (wd !== 0 && wd !== 6) n++;
  }
  return n;
}

export default function Dashboard({
  trades,
  onAddTrade,
  tradesLoading,
  onOpenChecklist,
  onSetObjective,
  // Déclaré dans `DashboardProps` et UTILISÉ dans l'état vide, mais il n'était
  // pas destructuré : la référence levait un ReferenceError au rendu du premier
  // écran d'un nouvel utilisateur. Vite ne typecheckant pas au build, le défaut
  // passait la CI.
  onOpenImport,
  onLoadExamples,
  onRemoveExamples,
  onEditTrade,
  onOpenJournal,
}: DashboardProps) {
  const { t, lang } = useT();
  const { toast } = useToast();
  const { user } = useAuth();
  const { activeAccount } = useAccounts();
  const [period, setPeriod] = useState<Period>(() => {
    try {
      const raw = localStorage.getItem(PERIOD_STORAGE_KEY) ?? "";
      const saved = LEGACY_PERIOD[raw] ?? raw;
      return PERIODS.includes(saved as Period) ? (saved as Period) : "month";
    } catch {
      return "month";
    }
  });
  // Le solde de départ vient DU COMPTE ACTIF déjà chargé (AccountContext), pas
  // d'un `loadStartingBalance` séparé : cet aller-retour Supabase redondant se
  // résolvait APRÈS le premier rendu et re-peignait les chiffres (expectancy,
  // % de période, objectif) une seconde plus tard — le « chargement en deux
  // temps » du tableau de bord. La valeur est la même (même colonne `starting_balance`).
  const startingBalance = activeAccount?.startingBalance ?? 0;
  const [monthlyTarget, setMonthlyTarget] = useState<number | null>(null);
  const [targetLoaded, setTargetLoaded] = useState(false);
  const hasDraft = useHasTradeDraft(user?.id);
  // L'événement MONTHLY_TARGET_EVENT suit déjà les changements (ici ou ailleurs) ;
  // ceci couvre le rattrapage après une coupure, où aucun événement n'arrive.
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
        if (active) toast(t("dashboard.loadError"), "error");
      });
    // Réglé depuis le plan de trading ou les préférences : la jauge suit.
    const onTarget = (e: Event) => {
      const v = (e as CustomEvent<number | null>).detail;
      setMonthlyTarget(typeof v === "number" ? v : null);
    };
    window.addEventListener(MONTHLY_TARGET_EVENT, onTarget);
    return () => {
      active = false;
      window.removeEventListener(MONTHLY_TARGET_EVENT, onTarget);
    };
  }, [user?.id, toast, t]);

  const changePeriod = (p: Period) => {
    setPeriod(p);
    try {
      localStorage.setItem(PERIOD_STORAGE_KEY, p);
    } catch {
      /* best-effort persistence — ignore */
    }
  };

  const cutoff = periodCutoff(period);
  const { filtered, pnlBefore } = useMemo(() => {
    if (!cutoff) return { filtered: trades, pnlBefore: 0 };
    let before = 0;
    const list: Trade[] = [];
    for (const tr of trades) {
      if (tr.date >= cutoff) list.push(tr);
      else before += tr.pnl;
    }
    return { filtered: list, pnlBefore: before };
  }, [trades, cutoff]);

  const stats = useMemo(() => computeStats(filtered), [filtered]);
  const recentTrades = useMemo(
    () => [...filtered].sort(newestFirst).slice(0, RECENT_ROWS),
    [filtered],
  );

  const baseline = startingBalance + pnlBefore;
  const periodPct = baseline > 0 ? stats.totalPnl / baseline : null;

  /* LE TABLEAU DE BORD TIENT EN UN ÉCRAN (retour du propriétaire) : le
     copilote Jarvis et la série de checklist ont quitté la page — Jarvis
     reste à un appui (action ronde), la série vit sur la page Checklist. */
  const today = localDateStr(new Date());

  const objective = useMemo(() => {
    const now = new Date();
    const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    return monthlyObjective(trades, startingBalance, monthlyTarget, month);
  }, [trades, startingBalance, monthlyTarget]);
  const daysLeft = tradingDaysLeftInMonth();
  const focus = useDailyFocus(trades);

  /* LE DÉBUT : les étapes qui restent, et les exemples qu'on peut retirer. */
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
  const hasObjective = objective.targetAmount !== null;
  const objectiveShare = objective.share;

  /* LES QUATRE CHIFFRES — chacun dit sur sa seconde ligne d'où il vient, en
     données. La règle graduée situe la valeur sur son échelle ; son repère
     est le seuil à passer : l'équilibre du taux de réussite, un facteur de 1,
     un R moyen de 0. */
  const kpis = useMemo(() => {
    const decided = stats.wins + stats.losses;
    const clean = filtered.filter((tr) => !tr.mistakes?.length).length;
    const evenAt = stats.payoffRatio === null ? null : 1 / (1 + stats.payoffRatio);
    return [
      {
        id: "wr",
        label: t("stats.winRate"),
        short: t("dashboard.winRateShort"),
        value: formatWinRate(stats),
        sub: t("dashboard.winLoss")
          .replace("{w}", String(stats.wins))
          .replace("{l}", String(stats.losses)),
        share: stats.winRate,
        mark: evenAt,
        markTitle:
          evenAt === null
            ? undefined
            : t("analytics.s.breakEvenAt").replace("{pct}", formatPct(evenAt)),
      },
      {
        id: "pf",
        label: t("dashboard.profitFactor"),
        short: "PF",
        value: stats.profitFactor === null ? "—" : stats.profitFactor.toFixed(2),
        sub:
          decided > 0
            ? `${formatMoney(stats.grossProfit, { compact: true })} / ${formatMoney(-stats.grossLoss, { compact: true })}`
            : "—",
        share: stats.profitFactor === null ? 0 : stats.profitFactor / 3,
        mark: 1 / 3,
        markTitle: "1.00",
      },
      {
        id: "r",
        label: t("dashboard.avgR"),
        short: t("dashboard.avgR"),
        value:
          stats.avgRR === null
            ? "—"
            : `${stats.avgRR >= 0 ? "+" : "−"}${Math.abs(stats.avgRR).toFixed(2)} R`,
        sub: `${stats.rSampleSize} / ${stats.totalTrades}`,
        // De −1 R à +2 R : un R moyen négatif reste sous le repère.
        share: stats.avgRR === null ? 0 : (stats.avgRR + 1) / 3,
        mark: 1 / 3,
        markTitle: "0 R",
      },
      {
        /* Les trades sans aucune erreur cochée. L'ancien score de discipline
           exige des preuves que le journal ne collecte pas encore : la case
           restait vide pour tout le monde. */
        id: "clean",
        label: t("dashboard.cleanTrades"),
        short: t("dashboard.cleanShort"),
        value: filtered.length > 0 ? formatPct(clean / filtered.length) : "—",
        sub: `${clean} / ${filtered.length}`,
        share: filtered.length > 0 ? clean / filtered.length : 0,
        mark: null,
        markTitle: undefined,
      },
    ];
  }, [filtered, stats, t]);
  /* Le libellé de la période : « octobre » pour le mois en cours (le nom du
     mois dans la langue de l'app), sinon la période en toutes lettres. */
  const periodLabel =
    period === "month"
      ? new Date().toLocaleDateString(lang, { month: "long" })
      : t(PERIOD_LONG[period]);

  const gain = stats.totalPnl >= 0;
  // Les décimales se lisent après : elles s'effacent derrière le montant.
  const [pnlWhole, pnlCents] = splitCents(formatPnl(stats.totalPnl));
  // L'échelle commune des barres de R de la liste.
  const maxR = Math.max(1, ...recentTrades.map((tr) => Math.abs(measuredR(tr) ?? 0)));
  /* `streakLabel` / `streakColor` ont été supprimés : la série s'affichait en
     pied de tuile, dans la grille de détail ET dans la carte de série — trois
     fois sur le même écran. Elle ne vit plus que dans la carte qui lui est
     consacrée. */

  /* La recherche, la cloche et l'ajout vivent désormais dans la barre du haut
     (`TopNav`) : l'en-tête du tableau de bord ne les répète plus. Il ne garde
     que le brouillon en cours, qui n'a pas d'équivalent dans la barre. */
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

  /* ── LE RÉSUMÉ DU JOUR ──
     La barre de tête du Tableau de bord n'a pas d'onglets : sa moitié gauche
     était une bande vide au-dessus de la courbe. Elle porte maintenant la
     seule chose qu'un trader cherche avant tout le reste en ouvrant son
     journal — où en est LA JOURNÉE. Trois faits, une ligne, aucune phrase :
     la date, le P&L du jour, le nombre de trades. Rien qui ne soit déjà une
     donnée : ce n'est pas un message d'accueil. */
  const jour = useMemo(() => {
    const duJour = trades.filter((t) => t.date === today);
    return { pnl: duJour.reduce((s, t) => s + t.pnl, 0), n: duJour.length };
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
      /* Le SOUS-TITRE du grand titre : la date, puis où en est la journée —
         le P&L du jour et le nombre de trades, ou l'absence de trade. Rien
         qui ne soit déjà une donnée : ce n'est pas un message d'accueil. */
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

  return (
    <PageContainer>
      <div>
        {/* Le « Bonjour » horodaté a été retiré. C'était la PREMIÈRE chose que
          l'œil rencontrait sur la page la plus consultée du produit, et il ne
          portait aucune information : ni un chiffre, ni un état, ni une action.
          Le premier objet de la page est désormais le seul qui compte à
          l'ouverture — le P&L. */}
        {/* Frame paints instantly; data sections show a skeleton only while the
          first trades load. The skeleton is deferred (>320 ms) so it never
          flashes for the 50 ms it takes the React Query cache to re-read. */}
        {tradesLoading ? (
          <DeferredFallback reserve="min-h-[420px]">
            {/* Le squelette suit la MÊME hiérarchie que la page : la courbe et
              sa réglette, puis les derniers trades et l'objectif. */}
            <div className={cn(density.sectionGap)}>
              <div className="stat-card h-[26rem] skeleton md:h-[34rem]" />
            </div>
            <div className={cn("grid lg:grid-cols-[2fr_1fr]", density.gridGap)}>
              <div className="stat-card h-64 skeleton" />
              <div className="stat-card h-64 skeleton" />
            </div>
          </DeferredFallback>
        ) : (
          <>
            {/* LA HIÉRARCHIE (D-042) :
                1. le P&L de la période posé sur sa courbe, pleine largeur,
                   ses creux dessous, et la réglette des quatre chiffres ;
                2. le point du jour, une ligne ;
                3. les derniers trades (deux tiers) et l'objectif du mois. */}
            {trades.length === 0 ? (
              <FirstRun
                onAddTrade={onAddTrade}
                onOpenImport={onOpenImport}
                onLoadExamples={onLoadExamples}
              />
            ) : (
              <>
                {examples > 0 && onRemoveExamples && (
                  <ExamplesNotice count={examples} onRemove={onRemoveExamples} />
                )}
                <section className="ins-stage dash-arrive" aria-label={t("dashboard.netPnl")}>
                  <header className="ins-stage-head">
                    <div className="ins-read">
                      <p className="ins-read-meta">
                        <span>{t("dashboard.netPnl")}</span>
                        <span aria-hidden>·</span>
                        <span>{periodLabel}</span>
                        <span aria-hidden>·</span>
                        <span className="tv-num">
                          {fill(t("dashboard.periodTrades"), { n: stats.totalTrades })}
                        </span>
                      </p>
                      <p className="ins-read-row">
                        <span className="tv-figure ins-figure">
                          <RollingFigure value={pnlWhole} />
                          <span className="ins-figure-cents">{pnlCents}</span>
                        </span>
                        {/* La couleur ET le sens de la flèche : le résultat se
                            lit sans distinguer le vert du rouge. */}
                        <span className={cn("tv-figure ins-delta", gain ? "is-gain" : "is-loss")}>
                          {gain ? (
                            <TrendingUp className="h-3.5 w-3.5" aria-hidden />
                          ) : (
                            <TrendingDown className="h-3.5 w-3.5" aria-hidden />
                          )}
                          {periodPct !== null &&
                            `${periodPct >= 0 ? "+" : ""}${(periodPct * 100).toFixed(2)}%`}
                        </span>
                      </p>
                    </div>
                    <div className="ins-tools">
                      <div className="ins-tools-row">
                        <AccountSwitcher
                          variant="pill"
                          balance={startingBalance + stats.totalPnl}
                        />
                        <div
                          className="dash-period"
                          role="group"
                          aria-label={t("dashboard.periodAria")}
                        >
                          {PERIODS.map((p) => (
                            <button
                              key={p}
                              type="button"
                              onClick={() => changePeriod(p)}
                              aria-pressed={period === p}
                              className="dash-period-btn"
                            >
                              {t(PERIOD_SHORT[p])}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="ins-actions">
                        {onOpenImport && (
                          <Button variant="ghost" size="sm" onClick={onOpenImport}>
                            <Upload className="h-3.5 w-3.5" aria-hidden />
                            {t("dashboard.actionImport")}
                          </Button>
                        )}
                        {onOpenChecklist && (
                          <Button variant="ghost" size="sm" onClick={onOpenChecklist}>
                            <ClipboardCheck className="h-3.5 w-3.5" aria-hidden />
                            {t("dashboard.actionChecklist")}
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => window.dispatchEvent(new CustomEvent("tv:open-jarvis"))}
                        >
                          <Bot className="h-3.5 w-3.5" aria-hidden />
                          {t("nav.jarvis")}
                        </Button>
                      </div>
                    </div>
                  </header>

                  <div className="ins-chart chart-draw" aria-label={t("dashboard.equityCurve")}>
                    {stats.equityCurve.length > 0 ? (
                      <Suspense
                        fallback={
                          <div className="h-full w-full animate-pulse rounded-lg bg-white/[0.03]" />
                        }
                      >
                        <EquityChart data={stats.equityCurve} legend={false} underwater />
                      </Suspense>
                    ) : (
                      <div className="dash-empty">{t("dashboard.noTradesInPeriod")}</div>
                    )}
                  </div>

                  <div className="ins-strip">
                    {kpis.map((k) => (
                      <div key={k.id} className="ins-cell">
                        <span className="tv-label ins-cell-label">
                          <span className="max-sm:hidden">{k.label}</span>
                          <span className="sm:hidden">{k.short}</span>
                        </span>
                        <span className="tv-figure ins-cell-value">{k.value}</span>
                        <Graduation value={k.share} mark={k.mark} title={k.markTitle} />
                        <span className="tv-num ins-cell-sub">{k.sub}</span>
                      </div>
                    ))}
                  </div>
                </section>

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
                {/* LE POINT DU JOUR : une phrase, son échantillon, ses trades. */}
                {focus && (
                  <section className="dash-focus dash-arrive" aria-label={t("focus.title")}>
                    <span className="tv-label dash-focus-label">{t("focus.title")}</span>
                    <p className="dash-focus-text">{numericText(focus.text)}</p>
                    <button type="button" onClick={focus.open} className="dash-focus-link">
                      {fill(t("focus.see"), { n: focus.n })}
                      <ChevronRight className="h-3.5 w-3.5" aria-hidden />
                    </button>
                  </section>
                )}

                <div className="ins-lower">
                  <section
                    className="ins-block dash-arrive"
                    style={{ "--d": "0.08s" } as CSSProperties}
                  >
                    <div className="ins-block-head">
                      <h2 className="tv-title">{t("dashboard.recentTrades")}</h2>
                      {onOpenJournal && (
                        <button type="button" className="dash-link" onClick={onOpenJournal}>
                          {t("common.viewAll")}
                          <ChevronRight className="h-3.5 w-3.5" aria-hidden />
                        </button>
                      )}
                    </div>
                    {recentTrades.length === 0 ? (
                      <div className="dash-empty">{t("dashboard.noTradesInPeriod")}</div>
                    ) : (
                      <div className="ins-ledger">
                        {recentTrades.map((trade) => {
                          const be = isBreakEven(trade);
                          const RowTag = onEditTrade ? "button" : "div";
                          const side =
                            trade.direction === "long"
                              ? t("common.long")
                              : trade.direction === "short"
                                ? t("common.short")
                                : "BE";
                          // R MESURÉ seulement : « +0.0 R » pour un risque
                          // inconnu se lisait comme un trade neutre.
                          const r = measuredR(trade);
                          return (
                            <RowTag
                              key={trade.id}
                              {...(onEditTrade
                                ? {
                                    type: "button" as const,
                                    onClick: () => onEditTrade(trade),
                                    "aria-label": `${t("common.edit")} ${trade.symbol} ${formatShortDate(trade.date, lang)} · ${formatPnl(trade.pnl)}`,
                                  }
                                : {})}
                              className="ins-row"
                            >
                              <SymbolLogo symbol={trade.symbol} size="sm" />
                              <span className="ins-row-name">
                                <b>{trade.symbol}</b>
                                <span>{side}</span>
                              </span>
                              <span className="ins-row-wide ins-row-setup">{trade.strategy}</span>
                              <span className="ins-row-date tv-num">
                                {formatShortDate(trade.date, lang)}
                                {trade.entryTime ? ` · ${trade.entryTime.slice(0, 5)}` : ""}
                              </span>
                              <RBar r={be ? null : r} max={maxR} className="ins-row-wide" />
                              <span className="ins-row-r tv-num">
                                {r === null
                                  ? "—"
                                  : `${r >= 0 ? "+" : "−"}${Math.abs(r).toFixed(1)} R`}
                              </span>
                              <span
                                className={cn(
                                  "tv-figure ins-row-pnl",
                                  be
                                    ? "text-slate-300"
                                    : trade.pnl >= 0
                                      ? "text-emerald-400"
                                      : "text-red-400",
                                )}
                              >
                                {formatPnl(trade.pnl)}
                              </span>
                            </RowTag>
                          );
                        })}
                      </div>
                    )}
                  </section>

                  <section
                    className="ins-block ins-goal dash-arrive"
                    style={{ "--d": "0.14s" } as CSSProperties}
                  >
                    <div className="ins-block-head">
                      <h2 className="tv-title">{t("copilot.objTitle")}</h2>
                    </div>
                    {hasObjective ? (
                      <div className="ins-goal-gauge">
                        <span className="tv-figure ins-goal-pct">{formatPct(objectiveShare)}</span>
                        <Graduation value={objectiveShare} />
                        <span className="tv-num ins-cell-sub">
                          {t("dashboard.objOf")
                            .replace("{a}", formatMoney(objective.monthPnl, { whole: true }))
                            .replace(
                              "{b}",
                              formatMoney(objective.targetAmount as number, { whole: true }),
                            )}
                        </span>
                      </div>
                    ) : (
                      onSetObjective && (
                        <div className="ins-goal-gauge">
                          <Graduation value={0} />
                          <Button variant="accent" size="sm" onClick={onSetObjective}>
                            <Target className="h-3.5 w-3.5" aria-hidden />
                            {t("copilot.objNone")}
                          </Button>
                        </div>
                      )
                    )}
                    <dl className="ins-facts">
                      <div>
                        <dt>{t("dashboard.monthPnl")}</dt>
                        <dd
                          className={cn(
                            "tv-figure",
                            objective.monthTrades === 0
                              ? "text-slate-400"
                              : objective.monthPnl >= 0
                                ? "text-emerald-400"
                                : "text-red-400",
                          )}
                        >
                          {objective.monthTrades > 0
                            ? formatMoney(objective.monthPnl, { whole: true, signed: true })
                            : "—"}
                        </dd>
                      </div>
                      <div>
                        <dt>{t("dashboard.ddShort")}</dt>
                        <dd className="tv-figure">
                          {objective.monthTrades > 0
                            ? formatMoney(objective.monthDrawdown, { whole: true })
                            : "—"}
                        </dd>
                      </div>
                      <div>
                        <dt>{t("dashboard.daysShort")}</dt>
                        <dd className="tv-figure">{daysLeft}</dd>
                      </div>
                    </dl>
                  </section>
                </div>
              </>
            )}
          </>
        )}
      </div>
    </PageContainer>
  );
}
