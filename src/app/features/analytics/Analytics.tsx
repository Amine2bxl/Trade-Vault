import { fill } from "@/shared/plural";
import { lazyPage } from "@/shared/lazy-page";
import { Suspense, useEffect, useMemo, useReducer, useState, type ReactNode } from "react";
import type { Trade } from "@/app/types";
import { computeStats, formatPct } from "@/domain/tradeCalcs";
import { computeQuantStats, MIN_BUCKET_SAMPLE } from "@/domain/quantStats";
import { analyticsInsights, type InsightBucket } from "@/domain/analyticsInsights";
import { loadStartingBalance } from "@/app/store";
import { useAuth } from "@/app/contexts/AuthContext";
import { useAccounts } from "@/app/contexts/AccountContext";
import { usePageActions } from "@/app/contexts/PageActionsContext";
import { nsKey, usePersistedValue, writeJSON } from "@/app/utils/persistence";
import { useLiveTable } from "@/app/hooks/useLiveTable";
import { useT } from "@/app/i18n/LanguageContext";
import { LockedBlock, usePageLock } from "@/app/features/billing/PremiumGate";
import { formatMoney } from "@/shared/currency";
import { isoDayName, weekdayNames } from "@/shared/weekday";
import {
  EmptyState,
  PageContainer,
  FilterControls,
  FilterSection,
  Kpi,
  KpiGrid,
  RangePicker,
  MultiPicker,
  rangeBounds,
  type RangeValue,
} from "@/shared/ui";
import { ActivityHeatmap } from "./ActivityHeatmap";
import { EdgeTable } from "./EdgeTable";
import { ExecutionMatrixCard } from "./ExecutionMatrixCard";
import { NewsDaysCard } from "./NewsDaysCard";
import { ProfileCard } from "./ProfileCard";
import { ResultDotsCard } from "./ResultDotsCard";
import { RhythmCard } from "./RhythmCard";
import { SessionGridCard } from "./SessionGridCard";
import { StatsResult } from "./StatsResult";
import { weekDaysWith } from "./statsModel";
import "./analytics.css";

const SeasonalitySection = lazyPage(() =>
  import("@/app/features/seasonality/Seasonality").then((m) => ({
    default: m.SeasonalitySection,
  })),
);

/** Sous ce nombre, un seul trade déplace encore visiblement chaque ratio. */
const MIN_READABLE_SAMPLE = 20;

interface AnalyticsProps {
  trades: Trade[];
}
const LOCALE_MAP: Record<string, string> = {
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

type AnalyticsPeriod = "all" | "7d" | "30d" | "90d" | "1y";
const PERIOD_DAYS: Record<AnalyticsPeriod, number | null> = {
  all: null,
  "7d": 7,
  "30d": 30,
  "90d": 90,
  "1y": 365,
};

/** Le jour d'un trade — midi local : `new Date("YYYY-MM-DD")` est minuit UTC,
 *  donc LA VEILLE à New York. Le lundi d'un trader de Chicago tombait dimanche. */
const weekdayOf = (date: string) => new Date(`${date}T12:00:00`).getDay();

const ALL_PERIOD: RangeValue<AnalyticsPeriod> = { kind: "preset", preset: "all" };
const NO_DAYS: string[] = [];

export default function Analytics({ trades }: AnalyticsProps) {
  const { t, lang } = useT();
  const { user } = useAuth();
  const { activeId } = useAccounts();
  const locale = LOCALE_MAP[lang] || "en-US";
  /* Filtres MÉMORISÉS (par utilisateur, sur cet appareil) : la page rouvre
     sur la question que le trader se posait la dernière fois. */
  const periodKey = nsKey(user?.id, "analytics.period");
  const daysKey = nsKey(user?.id, "analytics.days");
  const period = usePersistedValue<RangeValue<AnalyticsPeriod>>(periodKey, ALL_PERIOD);
  const setPeriod = (v: RangeValue<AnalyticsPeriod>) => writeJSON(periodKey, v);
  /* LE JOUR DE LA SEMAINE — la deuxième moitié de la question.
     La page ne savait filtrer qu'une DURÉE : « les trente derniers jours ».
     Or la question qu'un trader se pose sur ses statistiques est presque
     toujours croisée — « mes lundis sur trente jours », « mes vendredis sur
     l'année » —, et c'est exactement ce qu'il faut pour décider d'arrêter de
     trader un jour donné. Le filtre s'applique EN AMONT de tous les calculs de
     la page : chaque chiffre, chaque graphe répond alors à la question posée,
     et pas seulement l'un d'entre eux. */
  /** Jours retenus (1 = lundi … 5 = vendredi) — vide : tous. */
  const days = usePersistedValue<string[]>(daysKey, NO_DAYS);
  const setDays = (v: string[]) => writeJSON(daysKey, v);
  const [startingBalance, setStartingBalance] = useState(0);

  /** Premier axe : la PÉRIODE — un raccourci, ou des bornes choisies. Les
   *  bornes sont des dates CIVILES comparées en chaînes : aucun décalage de
   *  fuseau ne fait entrer ou sortir un jour. */
  const dureeTrades = useMemo(() => {
    const bounds = rangeBounds(period, PERIOD_DAYS);
    if (!bounds) return trades;
    return trades.filter((t) => t.date >= bounds.from && t.date <= bounds.to);
  }, [trades, period]);

  /* Second axe : les JOURS — un, plusieurs, ou tous. Le croisement porte le
     nom `cutoffTrades` — celui que toute la page consomme déjà —, donc chaque
     chiffre et chaque graphe (profit factor compris) répond à la question
     posée, et pas seulement l'un d'entre eux. */
  const cutoffTrades = useMemo(
    () =>
      days.length === 0
        ? dureeTrades
        : dureeTrades.filter((tr) => days.includes(String(weekdayOf(tr.date)))),
    [dureeTrades, days],
  );

  /** Combien de trades chaque jour porte DANS LA PÉRIODE — le compteur des
   *  options de jour. */
  const periodDayCount = useMemo(() => {
    const acc: Record<number, number> = {};
    for (const tr of dureeTrades) {
      const d = weekdayOf(tr.date);
      acc[d] = (acc[d] ?? 0) + 1;
    }
    return acc;
  }, [dureeTrades]);

  /** Les noms de jours dans la langue de l'app — jamais une liste écrite ici. */
  const jours = useMemo(() => weekdayNames(locale), [locale]);
  // Solde de départ modifié sur un autre appareil (profil ou compte) : relu.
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
  const seasonalityLocked = usePageLock("seasonality");
  // Mémoïsés : recalculés à chaque rendu, ils donneraient de nouvelles
  // identités aux séries, et la courbe rejouerait son animation.
  const stats = useMemo(() => computeStats(cutoffTrades), [cutoffTrades]);
  const quant = useMemo(
    () => computeQuantStats(cutoffTrades, startingBalance),
    [cutoffTrades, startingBalance],
  );
  const insights = useMemo(() => analyticsInsights(cutoffTrades), [cutoffTrades]);

  const pageControls = useMemo(
    () => (
      <div className="flex items-center gap-1">
        <FilterControls
          label={t("common.filters")}
          summary={[
            period.kind === "custom"
              ? `${period.from} – ${period.to}`
              : period.preset !== "all"
                ? t(`common.${period.preset}`)
                : "",
            ...days.map((d) => jours[Number(d)]),
          ]
            .filter(Boolean)
            .join(" · ")}
          onReset={() => {
            setDays([]);
            setPeriod({ kind: "preset", preset: "all" });
          }}
          resetLabel={t("common.reset")}
          doneLabel={t("common.done")}
          liveLabel={t("filters.live")}
          count={days.length + (period.kind === "custom" || period.preset !== "all" ? 1 : 0)}
        >
          <FilterSection
            label={t("common.period")}
            summary={
              period.kind === "custom"
                ? `${period.from} – ${period.to}`
                : t(`common.${period.preset}`)
            }
            defaultOpen
          >
            <RangePicker
              inline
              label={t("common.period")}
              value={period}
              onChange={setPeriod}
              neutralPreset="all"
              presets={[
                { value: "all", label: t("common.all") },
                { value: "7d", label: t("common.7d") },
                { value: "30d", label: t("common.30d") },
                { value: "90d", label: t("common.90d") },
                { value: "1y", label: t("common.1y") },
              ]}
              customLabel={t("picker.custom")}
              fromLabel={t("picker.from")}
              toLabel={t("picker.to")}
              applyLabel={t("picker.apply")}
              todayLabel={t("calendar.today")}
              locale={locale}
            />
          </FilterSection>
          <FilterSection
            label={t("journal.filterDay")}
            summary={days.length ? days.map((d) => jours[Number(d)]).join(", ") : t("common.all")}
          >
            {/* Lundi à vendredi, plus samedi ou dimanche s'il y a des trades
            (futures du dimanche soir, crypto). Un jour, plusieurs, ou tous. */}
            <MultiPicker
              inline
              label={t("journal.filterDay")}
              values={days}
              onChange={setDays}
              options={weekDaysWith(periodDayCount).map((d) => ({
                value: String(d),
                label: jours[d].charAt(0).toUpperCase() + jours[d].slice(1),
                count: periodDayCount[d] ?? 0,
              }))}
              allLabel={t("common.all")}
              clearLabel={t("common.clear")}
              doneLabel={t("common.done")}
              countLabel={t("picker.nSelected")}
            />
          </FilterSection>
        </FilterControls>
      </div>
    ),
    [t, days, period, locale, jours, periodDayCount],
  );
  usePageActions(trades.length > 0 ? pageControls : null);

  if (trades.length === 0)
    return (
      <div className="p-3 md:p-4">
        <EmptyState title={t("analytics.noTrades")} />
      </div>
    );

  /* LES REPÈRES — calculés par `domain/analyticsInsights` (pur, testé), chacun
     au pied de la partie qu'il résume. La valeur est un NOM : encre blanche,
     son P&L signé est dans la mention. */
  const best = (label: string, b: InsightBucket | null, name = (k: string) => k) => (
    <Kpi
      key={label}
      label={label}
      value={b ? name(b.key) : "—"}
      hint={
        b
          ? fill(t("analytics.s.tileHint"), {
              pnl: formatMoney(b.pnl, { signed: true }),
              n: b.count,
              wr: b.winRate === null ? "—" : formatPct(b.winRate),
            })
          : t("analytics.s.needN").replace("{n}", String(MIN_BUCKET_SAMPLE))
      }
      wrapHint
    />
  );
  const streak = (label: string, n: number) => (
    <Kpi
      label={label}
      value={String(n)}
      hint={fill(t("analytics.ob.nTrades"), { n: cutoffTrades.length })}
    />
  );
  const hourName = (k: string) => `${k.padStart(2, "0")}:00`;

  return (
    <PageContainer>
      <div className="tv-col st-page space-y-8">
        <div className="space-y-3">
          <StatsResult stats={stats} quant={quant} />
          {stats.totalTrades < MIN_READABLE_SAMPLE && (
            <p className="tv-row-label px-1">
              {fill(t("analytics.s.smallSample"), { n: stats.totalTrades })}
            </p>
          )}
        </div>

        <Part id="edge" title={t("analytics.viewEdge")}>
          <div className="st-row is-edge">
            <EdgeTable
              trades={cutoffTrades}
              footer={
                <KpiGrid className="st-facts">
                  {best(t("analytics.s.bestSetup"), insights.setup.best)}
                  {best(t("analytics.s.worstSetup"), insights.setup.worst)}
                  {best(t("analytics.s.bestSymbol"), insights.symbol.best)}
                </KpiGrid>
              }
            />
            <ResultDotsCard trades={cutoffTrades} stats={stats} />
          </div>
        </Part>

        <Part id="timing" title={t("analytics.viewTiming")}>
          <div className="st-row is-timing">
            <RhythmCard
              trades={cutoffTrades}
              stats={stats}
              locale={locale}
              footer={
                <KpiGrid className="st-facts">
                  {best(t("analytics.s.bestDay"), insights.day.best, (k) => isoDayName(locale, k))}
                  {best(t("analytics.s.bestHour"), insights.hour.best, hourName)}
                  {best(t("analytics.s.worstHour"), insights.hour.worst, hourName)}
                </KpiGrid>
              }
            />
            <SessionGridCard trades={cutoffTrades} locale={locale} />
          </div>
          <div className="st-row is-edge">
            <ActivityHeatmap trades={cutoffTrades} locale={locale} />
            <NewsDaysCard trades={cutoffTrades} />
          </div>
          <div id="seasonality" className="scroll-mt-24">
            {seasonalityLocked ? (
              <LockedBlock page="seasonality" />
            ) : (
              <Suspense fallback={null}>
                <SeasonalitySection trades={cutoffTrades} />
              </Suspense>
            )}
          </div>
        </Part>

        <Part id="discipline" title={t("analytics.viewDiscipline")}>
          <div className="st-row is-half">
            <ExecutionMatrixCard
              trades={cutoffTrades}
              footer={
                <KpiGrid cols={2} className="st-facts">
                  {streak(t("analytics.s.winStreak"), insights.longestWinStreak)}
                  {streak(t("analytics.s.lossStreak"), insights.longestLossStreak)}
                </KpiGrid>
              }
            />
            <ProfileCard stats={stats} quant={quant} />
          </div>
        </Part>
      </div>
    </PageContainer>
  );
}

/** Une partie de la page : son titre, seul sur son filet (D-028). */
function Part({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-24 space-y-3" aria-label={title}>
      <h2 className="tv-title border-b border-[var(--tv-border)] pb-2">{title}</h2>
      {children}
    </section>
  );
}
