import { usePageActions } from "@/app/contexts/PageActionsContext";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { useServerFn } from "@tanstack/react-start";
import { fetchMarketSeasonality } from "@/backend/market-history.functions";
import { MIN_YEARS_PER_MONTH } from "@/domain/marketSeasonality";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Cell,
  ReferenceLine,
  CartesianGrid,
} from "recharts";
import {
  CalendarRange,
  TrendingUp,
  TrendingDown,
  Clock,
  CalendarDays,
  Info,
  Sparkles,
  Layers,
} from "@/shared/ui/icons";
import { Trade } from "@/app/types";
import { formatPnl } from "@/domain/tradeCalcs";
import { MIN_BUCKET_SAMPLE, easternEntryMinute } from "@/domain/quantStats";
import {
  AXIS_TICK,
  BAR_FILL_GREEN,
  BAR_FILL_RED,
  BAR_RADIUS,
  CHART_GREEN,
  CHART_RED,
  useChartAnimation,
  EQUITY_GRID,
  moneyAxisProps,
  tooltipStyle,
} from "@/app/trading/chartTheme";
import {
  CATEGORY_LABELS,
  MONTHS_SHORT,
  computeSeasonalStats,
  type AssetCategory,
  type SeasonalAsset,
} from "./assetSeasonality";
import { useT } from "@/app/i18n/LanguageContext";
import { Skeleton } from "@/app/components/Skeleton";
import { usePersistedValue, nsKey, writeJSON } from "@/app/utils/persistence";
import { useAuth } from "@/app/contexts/AuthContext";
import { cn } from "@/shared/ui/cn";
import {
  FilterControls,
  FilterSection,
  PageContainer,
  Card,
  Kpi,
  KpiGrid,
  ScrollArea,
  SelectPicker,
  SubNav,
} from "@/shared/ui";
import { useAvailableHeight } from "@/app/hooks/useAvailableHeight";
import { usePageView } from "@/app/hooks/usePageView";
import { useIsNarrow } from "@/app/hooks/useIsNarrow";
import { formatMoney } from "@/shared/currency";
import { SeasonalEquity } from "./SeasonalEquity";

interface SeasonalityProps {
  trades: Trade[];
  tradesLoading?: boolean;
}

const SOURCE_VIEWS = ["market", "journal"] as const;
const SOURCE_NAME = { yahoo: "Yahoo Finance", stooq: "Stooq", fred: "FRED" } as const;

/**
 * Les marchés synchronisés (voir `backend/market-history.functions.ts`) —
 * seuls les actifs dont CHAQUE mois porte au moins cinq années mesurées : la
 * page n'affiche jamais une moyenne bâtie sur trois Septembre.
 */
function useMarketAssets(): SeasonalAsset[] | null {
  const read = useServerFn(fetchMarketSeasonality);
  const [assets, setAssets] = useState<SeasonalAsset[] | null>(null);
  useEffect(() => {
    let live = true;
    read()
      .then((payload) => {
        if (!live) return;
        setAssets(
          payload.assets
            .filter(
              (a) =>
                a.seasonality.monthlyAvg.every((v) => v !== null) &&
                a.seasonality.years >= MIN_YEARS_PER_MONTH,
            )
            .map((a) => ({
              symbol: a.symbol,
              name: a.name,
              category: a.category,
              monthlyAvg: a.seasonality.monthlyAvg as number[],
              monthlyWin: a.seasonality.monthlyWin as number[],
              years: a.seasonality.years,
              source: a.source,
              witness: a.witness,
            })),
        );
      })
      .catch(() => live && setAssets([]));
    return () => {
      live = false;
    };
  }, [read]);
  return assets;
}

export default function Seasonality({ trades, tradesLoading }: SeasonalityProps) {
  const { t } = useT();
  const { boxRef, height } = useAvailableHeight();
  const market = useMarketAssets();
  const [source, setSource] = usePageView("seasonality.source", SOURCE_VIEWS, "market");
  const hasMarket = !!market && market.length > 0;
  return (
    <PageContainer ref={boxRef} fit height={height}>
      {hasMarket && (
        <SubNav
          ariaLabel={t("common.viewMode")}
          value={source}
          onChange={setSource}
          items={[
            { id: "market", label: t("seasonality.viewMarket") },
            { id: "journal", label: t("seasonality.viewJournal") },
          ]}
          className="dash-arrive mb-3 w-fit max-w-full shrink-0 self-start"
        />
      )}
      {hasMarket && source === "market" ? (
        <ScrollArea className="tv-grow">
          <AssetSeasonality trades={trades} assets={market} />
        </ScrollArea>
      ) : (
        <JournalSeasonality trades={trades} tradesLoading={tradesLoading} />
      )}
    </PageContainer>
  );
}

/* ============================================================
 * Asset seasonal tendencies (curated historical dataset)
 * ============================================================ */

function AssetSeasonality({ trades, assets }: { trades: Trade[]; assets: SeasonalAsset[] }) {
  const chartAnimation = useChartAnimation();
  const { t, lang } = useT();
  const { user } = useAuth();
  const catKey = nsKey(user?.id, "seasonality.cat");
  const symKey = nsKey(user?.id, "seasonality.sym");
  const savedCat = usePersistedValue<AssetCategory>(catKey, "indices");
  // Seules les familles qui ont des actifs mesurés sont proposées.
  const categories = useMemo(
    () =>
      (Object.keys(CATEGORY_LABELS) as AssetCategory[]).filter((c) =>
        assets.some((a) => a.category === c),
      ),
    [assets],
  );
  const category: AssetCategory = categories.includes(savedCat) ? savedCat : categories[0];
  const inCategory = useMemo(
    () => assets.filter((a) => a.category === category),
    [assets, category],
  );

  const savedSym = usePersistedValue<string>(symKey, "");
  const asset: SeasonalAsset = inCategory.find((a) => a.symbol === savedSym) ?? inCategory[0];

  const currentMonth = new Date().getMonth();
  const monthRows = useMonthRows();
  const monthLabel = (m: number) =>
    new Date(2026, m, 1).toLocaleDateString(lang, { month: "long" });

  const chartData = useMemo(
    () =>
      asset.monthlyAvg.map((avg, i) => ({
        month: MONTHS_SHORT[i],
        avg,
        win: asset.monthlyWin[i],
        current: i === currentMonth,
      })),
    [asset, currentMonth],
  );

  const stats = useMemo(() => computeSeasonalStats(asset, currentMonth), [asset, currentMonth]);

  const pageControls = useMemo(
    () => (
      <FilterControls
        label={t("common.filters")}
        summary={`${CATEGORY_LABELS[category]} · ${asset.symbol}`}
        count={category !== "indices" || asset.symbol !== inCategory[0]?.symbol ? 1 : 0}
        onReset={() => {
          writeJSON(catKey, "indices");
          writeJSON(symKey, "");
        }}
        resetLabel={t("common.reset")}
        doneLabel={t("common.done")}
        liveLabel={t("filters.live")}
      >
        <FilterSection label={t("seasonality.category")} summary={CATEGORY_LABELS[category]}>
          <SelectPicker
            inline
            label={t("seasonality.category")}
            value={category}
            onChange={(v) => {
              writeJSON(catKey, v);
              writeJSON(symKey, "");
            }}
            options={categories.map((c) => ({
              value: c,
              label: CATEGORY_LABELS[c],
            }))}
          />
        </FilterSection>
        <FilterSection label={t("seasonality.asset")} summary={asset.symbol} defaultOpen>
          <SelectPicker
            inline
            label={t("seasonality.asset")}
            value={asset.symbol}
            onChange={(v) => writeJSON(symKey, v)}
            searchLabel={t("picker.search")}
            moreLabel={t("filters.more")}
            lessLabel={t("filters.less")}
            options={inCategory.map((a) => ({ value: a.symbol, label: a.symbol, hint: a.name }))}
          />
        </FilterSection>
      </FilterControls>
    ),
    [t, category, asset.symbol, inCategory, catKey, symKey],
  );
  usePageActions(pageControls);

  return (
    <div>
      {/* Highlight cards */}
      <KpiGrid cols={4} className="mb-5">
        <HighlightCard
          icon={<Sparkles className="w-4 h-4" />}
          label={t("seasonality.thisMonth")}
          value={monthLabel(currentMonth)}
          sub={`${stats.currentMonthAvg >= 0 ? "+" : ""}${stats.currentMonthAvg.toFixed(1)}% · ${stats.currentMonthWin}% ${t("seasonality.win")}`}
          positive={stats.currentMonthAvg >= 0}
        />
        <HighlightCard
          icon={<TrendingUp className="w-4 h-4" />}
          label={t("seasonality.bestMonth")}
          value={monthLabel(stats.bestMonth.month)}
          sub={`${stats.bestMonth.avg >= 0 ? "+" : ""}${stats.bestMonth.avg.toFixed(1)}%`}
          positive={stats.bestMonth.avg >= 0}
        />
        <HighlightCard
          icon={<TrendingDown className="w-4 h-4" />}
          label={t("seasonality.worstMonth")}
          value={monthLabel(stats.worstMonth.month)}
          sub={`${stats.worstMonth.avg >= 0 ? "+" : ""}${stats.worstMonth.avg.toFixed(1)}%`}
          // La couleur suit le signe, pas le rang : un « pire mois » gagnant
          // reste vert.
          positive={stats.worstMonth.avg >= 0}
        />
        <HighlightCard
          icon={<CalendarRange className="w-4 h-4" />}
          label={t("seasonality.annualBias")}
          value={`${stats.annualAvg >= 0 ? "+" : ""}${stats.annualAvg.toFixed(1)}%`}
          sub={`${asset.years} ${t("seasonality.years")}`}
          positive={stats.annualAvg >= 0}
        />
      </KpiGrid>

      {/* Monthly avg return chart */}
      <div
        className="glass dash-arrive rounded-3xl p-3 md:p-4 mb-5"
        style={{ "--d": "0.06s" } as CSSProperties}
      >
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="tv-title mb-0.5">
              {asset.name} — {t("seasonality.monthlyBias")}
            </h3>
          </div>
          {/* La provenance, toujours : qui a servi la série, et qui l'a
              confirmée. */}
          <span className="tv-figure tv-figure-secondary text-[10px] text-slate-500 shrink-0">
            {asset.years} {t("seasonality.years")}
            {asset.source && ` · ${SOURCE_NAME[asset.source]}`}
            {asset.witness && ` ✓ ${SOURCE_NAME[asset.witness]}`}
          </span>
        </div>
        <div className="h-60 md:h-72">
          <ResponsiveContainer debounce={100} width="100%" height="100%">
            <BarChart data={chartData} margin={{ top: 4, right: 4, bottom: 0, left: 4 }}>
              <CartesianGrid {...EQUITY_GRID} />
              <XAxis
                dataKey="month"
                tick={AXIS_TICK}
                axisLine={false}
                tickLine={false}
                interval={0}
              />
              <YAxis
                tick={AXIS_TICK}
                axisLine={false}
                tickLine={false}
                width={40}
                tickFormatter={(v: number) => `${v}%`}
              />
              <Tooltip
                {...tooltipStyle}
                formatter={
                  ((value: unknown, _n: unknown, item: unknown) => {
                    const win = (item as { payload?: { win?: number } })?.payload?.win;
                    return [
                      `${Number(value) >= 0 ? "+" : ""}${Number(value).toFixed(1)}%  ·  ${win}% ${t("seasonality.win")}`,
                      t("seasonality.avgReturn"),
                    ];
                  }) as never
                }
              />
              <ReferenceLine y={0} stroke="rgba(148,163,184,0.25)" />
              <Bar dataKey="avg" radius={BAR_RADIUS} {...chartAnimation}>
                {chartData.map((d, i) => (
                  <Cell
                    key={i}
                    fill={d.avg >= 0 ? BAR_FILL_GREEN : BAR_FILL_RED}
                    stroke={d.current ? "var(--tv-highlight)" : "transparent"}
                    strokeWidth={d.current ? 1.5 : 0}
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
        {/* Win-rate strip */}
        <div className="mt-3 pt-3 border-t border-white/[0.05] grid grid-cols-12 gap-1">
          {chartData.map((d, i) => (
            <div key={i} className="text-center">
              <div className="text-[11px] text-slate-600 font-semibold">{d.month.slice(0, 1)}</div>
              <div
                className={cn(
                  "tv-figure tv-figure-secondary text-[11px]",
                  d.win >= 60
                    ? "text-emerald-400"
                    : d.win >= 50
                      ? "text-slate-300"
                      : "text-red-400/80",
                )}
              >
                {d.win}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Les courbes : la saison composée de l'actif, et l'equity réelle du
          trader sur ce même actif. */}
      <div className="dash-arrive" style={{ "--d": "0.14s" } as CSSProperties}>
        <SeasonalEquity
          asset={asset}
          peers={inCategory}
          currentMonth={currentMonth}
          trades={trades}
        />
      </div>

      {/* Category heatmap */}
      <div
        className="glass dash-arrive rounded-3xl p-3 md:p-4"
        style={{ "--d": "0.2s" } as CSSProperties}
      >
        <div className="flex items-center gap-2 mb-4">
          <Layers className="w-4 h-4 text-cyan-400/70" />
          <div>
            <h3 className="tv-title">
              {CATEGORY_LABELS[category]} — {t("seasonality.heatmapAll")}
            </h3>
            <p className="tv-hint">{t("seasonality.heatmapAllSub")}</p>
          </div>
        </div>
        <div className="space-y-3">
          {monthRows.map((months) => (
            <div
              key={months[0]}
              className="grid gap-1"
              style={{ gridTemplateColumns: `4.2rem repeat(${months.length}, minmax(0,1fr))` }}
            >
              <div />
              {months.map((i) => (
                <div
                  key={i}
                  className={cn(
                    "tv-label text-center pb-1",
                    i === currentMonth ? "text-cyan-300" : "text-slate-500",
                  )}
                >
                  {MONTHS_SHORT[i]}
                </div>
              ))}
              {inCategory.map((a) => (
                <AssetHeatRow
                  key={a.symbol}
                  asset={a}
                  currentMonth={currentMonth}
                  selected={a.symbol === asset.symbol}
                  onSelect={() => writeJSON(symKey, a.symbol)}
                  months={months}
                />
              ))}
            </div>
          ))}
        </div>
      </div>

      {/* Disclaimer — moved to the bottom, out of the way of the data. */}
      <Card className="px-4 py-3 mt-4 flex items-start gap-2.5 border border-cyan-500/10">
        <Info className="w-4 h-4 text-cyan-400/80 shrink-0 mt-0.5" />
        <p className="text-[11px] leading-relaxed text-slate-400">
          {t("seasonality.assetDisclaimer")}
        </p>
      </Card>
    </div>
  );
}

/**
 * LES MOIS PAR RANGÉE. Douze colonnes tiennent sur une tablette ; sur un
 * téléphone elles imposaient une largeur minimale de 560–620px et faisaient
 * glisser la page de côté. Sous 640px, l'année se lit en deux semestres de
 * six colonnes, l'un sous l'autre — toutes les cases restent lisibles.
 */
const ALL_MONTHS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
function useMonthRows(): number[][] {
  const narrow = useIsNarrow("(max-width: 639px)");
  return narrow ? [ALL_MONTHS.slice(0, 6), ALL_MONTHS.slice(6)] : [ALL_MONTHS];
}

function AssetHeatRow({
  asset,
  currentMonth,
  selected,
  onSelect,
  months,
}: {
  asset: SeasonalAsset;
  currentMonth: number;
  selected: boolean;
  onSelect: () => void;
  months: number[];
}) {
  const max = Math.max(...asset.monthlyAvg.map(Math.abs), 0.1);
  return (
    <>
      <button
        onClick={onSelect}
        className={cn(
          "tv-figure tv-figure-secondary flex items-center text-[10px] truncate pr-1 transition-colors",
          selected ? "text-cyan-300" : "text-slate-400 hover:text-white",
        )}
      >
        {asset.symbol}
      </button>
      {months.map((i) => {
        const v = asset.monthlyAvg[i];
        const intensity = Math.min(Math.abs(v) / max, 1);
        const bg =
          v >= 0
            ? `rgb(var(--tv-accent-rgb) / ${0.1 + intensity * 0.6})`
            : `rgba(239,68,68, ${0.1 + intensity * 0.55})`;
        return (
          <div
            key={i}
            title={`${asset.symbol} ${MONTHS_SHORT[i]}: ${v >= 0 ? "+" : ""}${v.toFixed(1)}%`}
            className={cn(
              "tv-figure tv-figure-secondary h-8 rounded-md flex items-center justify-center text-[11px] cursor-default transition-transform hover:scale-[1.08]",
              i === currentMonth && "ring-1 ring-cyan-400/50",
            )}
            style={{ background: bg, color: "#f1f5f9" }}
          >
            {v >= 0 ? "+" : ""}
            {v.toFixed(1)}
          </div>
        );
      })}
    </>
  );
}

/* ============================================================
 * Personal seasonality — patterns from the user's own journal
 * ============================================================ */

const MONTH_KEYS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

const SEASONALITY_VIEWS = ["year", "week"] as const;

function JournalSeasonality({ trades, tradesLoading }: SeasonalityProps) {
  const chartAnimation = useChartAnimation();
  const { t, lang } = useT();
  const [view, setView] = usePageView("seasonality", SEASONALITY_VIEWS, "year");
  const monthRows = useMonthRows();

  const monthLabel = (m: number) =>
    new Date(2026, m, 1).toLocaleDateString(lang, { month: "short" });
  const weekdayLabel = (dow: number) =>
    new Date(2026, 1, 2 + dow).toLocaleDateString(lang, { weekday: "short" });

  const data = useMemo(() => {
    const byMonth = Array.from({ length: 12 }, () => ({ pnl: 0, count: 0, wins: 0 }));
    const byYearMonth = new Map<number, number[]>();
    const byDow = Array.from({ length: 7 }, () => ({ pnl: 0, count: 0 }));
    const byHour = new Map<number, { pnl: number; count: number }>();

    for (const tr of trades) {
      const d = new Date(tr.date + "T00:00:00");
      if (Number.isNaN(d.getTime())) continue;
      const m = d.getMonth();
      const y = d.getFullYear();
      byMonth[m].pnl += tr.pnl;
      byMonth[m].count += 1;
      if (tr.direction !== "be" && tr.pnl > 0) byMonth[m].wins += 1;

      if (!byYearMonth.has(y))
        byYearMonth.set(
          y,
          Array.from({ length: 12 }, () => 0),
        );
      byYearMonth.get(y)![m] += tr.pnl;

      byDow[d.getDay()].pnl += tr.pnl;
      byDow[d.getDay()].count += 1;

      // Même base horaire qu'Analytics (`statsByHour`) : l'heure Eastern
      // établie — jamais l'heure brute d'un import, ni « 9:60 ».
      const minute = easternEntryMinute(tr);
      const h = minute === null ? NaN : Math.floor(minute / 60);
      if (!Number.isNaN(h)) {
        const cur = byHour.get(h) ?? { pnl: 0, count: 0 };
        cur.pnl += tr.pnl;
        cur.count += 1;
        byHour.set(h, cur);
      }
    }

    const monthly = byMonth.map((m, i) => ({
      month: monthLabel(i),
      key: MONTH_KEYS[i],
      pnl: Math.round(m.pnl * 100) / 100,
      count: m.count,
    }));
    const years = [...byYearMonth.entries()].sort((a, b) => b[0] - a[0]);
    const heatMax = Math.max(1, ...years.flatMap(([, arr]) => arr.map(Math.abs)));

    const dowOrder = [1, 2, 3, 4, 5, 6, 0].filter((d) => byDow[d].count > 0 || (d >= 1 && d <= 5));
    const weekdays = dowOrder.map((d) => ({
      day: weekdayLabel(d),
      pnl: Math.round(byDow[d].pnl * 100) / 100,
      count: byDow[d].count,
    }));

    const hours = [...byHour.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([h, v]) => ({
        hour: `${String(h).padStart(2, "0")}h`,
        pnl: Math.round(v.pnl * 100) / 100,
        count: v.count,
      }));

    // COURONNER un bucket est une INFÉRENCE, pas une lecture.
    //
    // Le P&L d'une heure est vrai quel que soit le nombre de trades — une somme
    // ne ment pas. Mais déclarer cette heure « ta meilleure » sur UN trade est
    // exactement le sur-apprentissage corrigé sur Analytics, en plus insidieux :
    // ici le chiffre est irréprochable, c'est le classement qui ne veut rien
    // dire. Un trader qui réorganise sa journée là-dessus optimise du bruit.
    //
    // On exige donc le même plancher d'échantillon que partout ailleurs avant
    // de désigner un vainqueur. Aucun bucket qualifié → aucun superlatif : ne
    // rien dire vaut mieux que couronner au hasard.
    const traded = monthly.filter((m) => m.count >= MIN_BUCKET_SAMPLE);
    const best = traded.length ? traded.reduce((a, b) => (b.pnl > a.pnl ? b : a)) : null;
    const worst = traded.length ? traded.reduce((a, b) => (b.pnl < a.pnl ? b : a)) : null;
    const tradedDays = weekdays.filter((d) => d.count >= MIN_BUCKET_SAMPLE);
    const bestDay = tradedDays.length ? tradedDays.reduce((a, b) => (b.pnl > a.pnl ? b : a)) : null;
    const qualifiedHours = hours.filter((h) => h.count >= MIN_BUCKET_SAMPLE);
    const bestHour = qualifiedHours.length
      ? qualifiedHours.reduce((a, b) => (b.pnl > a.pnl ? b : a))
      : null;

    return { monthly, years, heatMax, weekdays, hours, best, worst, bestDay, bestHour };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trades, lang]);

  if (tradesLoading) {
    return (
      <div className="animate-fade-in" aria-busy="true">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-24 rounded-2xl" />
          ))}
        </div>
        <Skeleton className="h-72 w-full rounded-3xl mb-5" />
        <div className="grid md:grid-cols-2 gap-5">
          <Skeleton className="h-64 rounded-3xl" />
          <Skeleton className="h-64 rounded-3xl" />
        </div>
      </div>
    );
  }

  if (trades.length < 5) {
    return (
      <div className="glass rounded-3xl p-14 text-center animate-fade-in">
        <div className="w-16 h-16 mx-auto rounded-2xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center mb-5">
          <CalendarRange className="w-7 h-7 text-cyan-400" />
        </div>
        <h3 className="tv-title mb-1.5">{t("seasonality.empty")}</h3>
        <p className="text-sm text-slate-500 max-w-sm mx-auto">{t("seasonality.emptySub")}</p>
      </div>
    );
  }

  const { monthly, years, heatMax, weekdays, hours, best, worst, bestDay, bestHour } = data;

  return (
    <div className="tv-fit-col">
      <KpiGrid cols={4} className="mb-4 shrink-0">
        <HighlightCard
          icon={<TrendingUp className="w-4 h-4" />}
          label={t("seasonality.bestMonth")}
          value={best ? best.month : "—"}
          sub={best ? formatPnl(best.pnl) : ""}
          positive={!!best && best.pnl >= 0}
        />
        <HighlightCard
          icon={<TrendingDown className="w-4 h-4" />}
          label={t("seasonality.worstMonth")}
          value={worst ? worst.month : "—"}
          sub={worst ? formatPnl(worst.pnl) : ""}
          positive={!!worst && worst.pnl >= 0}
        />
        <HighlightCard
          icon={<CalendarDays className="w-4 h-4" />}
          label={t("seasonality.bestDay")}
          value={bestDay ? bestDay.day : "—"}
          sub={bestDay ? formatPnl(bestDay.pnl) : ""}
          positive={!!bestDay && bestDay.pnl >= 0}
        />
        <HighlightCard
          icon={<Clock className="w-4 h-4" />}
          label={t("seasonality.bestHour")}
          value={bestHour ? bestHour.hour : "—"}
          sub={bestHour ? formatPnl(bestHour.pnl) : ""}
          positive={!!bestHour && bestHour.pnl >= 0}
        />
      </KpiGrid>

      {/* DEUX VUES, UN ÉCRAN : l'année (mois + carte de chaleur) et la
          semaine (jours + heures). Les quatre graphes s'empilaient sur plus
          d'un écran. */}
      <SubNav
        ariaLabel={t("seasonality.viewsLabel")}
        value={view}
        onChange={setView}
        items={[
          { id: "year", label: t("seasonality.viewYear") },
          { id: "week", label: t("seasonality.viewWeek") },
        ]}
        className="dash-arrive mb-3 w-fit max-w-full shrink-0 self-start"
      />
      <ScrollArea key={view} className="tv-grow animate-fade-in">
        {view === "year" && (
          <>
            <div
              className="glass dash-arrive rounded-3xl p-3 md:p-4 mb-4"
              style={{ "--d": "0.06s" } as CSSProperties}
            >
              <h3 className="tv-title mb-0.5">{t("seasonality.monthly")}</h3>
              <p className="tv-hint mb-4 max-md:mb-2 max-md:h-0 max-md:overflow-hidden">
                {t("seasonality.monthlySub")}
              </p>
              <div className="h-56 md:h-64">
                <ResponsiveContainer debounce={100} width="100%" height="100%">
                  <BarChart data={monthly} margin={{ top: 4, right: 4, bottom: 0, left: 4 }}>
                    <CartesianGrid {...EQUITY_GRID} />
                    <XAxis
                      dataKey="month"
                      tick={AXIS_TICK}
                      axisLine={false}
                      tickLine={false}
                      interval={0}
                    />
                    <YAxis {...moneyAxisProps(monthly.map((d) => d.pnl))} />
                    <Tooltip
                      {...tooltipStyle}
                      formatter={
                        ((value: unknown) => [
                          formatMoney(Number(value)),
                          t("journal.colPnl" as never),
                        ]) as never
                      }
                    />
                    <ReferenceLine y={0} stroke="rgba(148,163,184,0.25)" />
                    <Bar dataKey="pnl" radius={BAR_RADIUS} {...chartAnimation}>
                      {monthly.map((m, i) => (
                        <Cell
                          key={i}
                          /* Le vert de la DONNÉE, pas l'accent du thème : un mois
                       gagnant est vert sur Amber comme sur Steel. */
                          fill={
                            m.count === 0
                              ? "rgba(100,116,139,0.15)"
                              : m.pnl >= 0
                                ? BAR_FILL_GREEN
                                : BAR_FILL_RED
                          }
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div
              className="glass dash-arrive rounded-3xl p-3 md:p-4"
              style={{ "--d": "0.12s" } as CSSProperties}
            >
              <h3 className="tv-title mb-0.5">{t("seasonality.heatmap")}</h3>
              <p className="tv-hint mb-4 max-md:mb-2 max-md:h-0 max-md:overflow-hidden">
                {t("seasonality.heatmapSub")}
              </p>
              <div className="space-y-3">
                {monthRows.map((months) => (
                  <div
                    key={months[0]}
                    className="grid gap-1"
                    style={{
                      gridTemplateColumns: `3.2rem repeat(${months.length}, minmax(0,1fr))`,
                    }}
                  >
                    <div />
                    {months.map((i) => (
                      <div
                        key={monthly[i].key}
                        className="tv-label text-center text-slate-500 pb-1"
                      >
                        {monthly[i].month}
                      </div>
                    ))}
                    {years.map(([year, arr]) => (
                      <YearRow
                        key={year}
                        year={year}
                        values={arr}
                        heatMax={heatMax}
                        months={months}
                      />
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </>
        )}
        {view === "week" && (
          <div
            className="grid md:grid-cols-2 gap-4 dash-arrive"
            style={{ "--d": "0.06s" } as CSSProperties}
          >
            <div className="glass rounded-3xl p-3 md:p-4">
              <h3 className="tv-title mb-0.5">{t("seasonality.weekday")}</h3>
              <p className="tv-hint mb-4 max-md:mb-2 max-md:h-0 max-md:overflow-hidden">
                {t("seasonality.weekdaySub")}
              </p>
              <div className="h-48">
                <ResponsiveContainer debounce={100} width="100%" height="100%">
                  <BarChart data={weekdays} margin={{ top: 4, right: 4, bottom: 0, left: 4 }}>
                    <CartesianGrid {...EQUITY_GRID} />
                    <XAxis dataKey="day" tick={AXIS_TICK} axisLine={false} tickLine={false} />
                    <YAxis {...moneyAxisProps(weekdays.map((d) => d.pnl))} />
                    <Tooltip
                      {...tooltipStyle}
                      formatter={
                        ((value: unknown) => [
                          formatMoney(Number(value)),
                          t("journal.colPnl" as never),
                        ]) as never
                      }
                    />
                    <ReferenceLine y={0} stroke="rgba(148,163,184,0.25)" />
                    <Bar dataKey="pnl" radius={BAR_RADIUS} {...chartAnimation}>
                      {weekdays.map((d, i) => (
                        <Cell key={i} fill={d.pnl >= 0 ? BAR_FILL_GREEN : BAR_FILL_RED} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="glass rounded-3xl p-3 md:p-4">
              <h3 className="tv-title mb-0.5">{t("seasonality.hourly")}</h3>
              <p className="tv-hint mb-4 max-md:mb-2 max-md:h-0 max-md:overflow-hidden">
                {t("seasonality.hourlySub")}
              </p>
              <div className="h-48">
                <ResponsiveContainer debounce={100} width="100%" height="100%">
                  <BarChart data={hours} margin={{ top: 4, right: 4, bottom: 0, left: 4 }}>
                    <CartesianGrid {...EQUITY_GRID} />
                    <XAxis dataKey="hour" tick={AXIS_TICK} axisLine={false} tickLine={false} />
                    <YAxis {...moneyAxisProps(hours.map((d) => d.pnl))} />
                    <Tooltip
                      {...tooltipStyle}
                      formatter={
                        ((value: unknown) => [
                          formatMoney(Number(value)),
                          t("journal.colPnl" as never),
                        ]) as never
                      }
                    />
                    <ReferenceLine y={0} stroke="rgba(148,163,184,0.25)" />
                    <Bar dataKey="pnl" radius={BAR_RADIUS} {...chartAnimation}>
                      {hours.map((h, i) => (
                        <Cell key={i} fill={h.pnl >= 0 ? BAR_FILL_GREEN : BAR_FILL_RED} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        )}
      </ScrollArea>
    </div>
  );
}

function YearRow({
  year,
  values,
  heatMax,
  months,
}: {
  year: number;
  values: number[];
  heatMax: number;
  months: number[];
}) {
  return (
    <>
      <div className="tv-figure tv-figure-secondary flex items-center text-[10px] text-slate-400">
        {year}
      </div>
      {months.map((i) => {
        const v = values[i] ?? 0;
        const intensity = Math.min(Math.abs(v) / heatMax, 1);
        const bg =
          v === 0
            ? "rgba(100,116,139,0.08)"
            : v > 0
              ? `rgb(var(--tv-accent-rgb) / ${0.12 + intensity * 0.55})`
              : `rgba(239,68,68, ${0.12 + intensity * 0.5})`;
        return (
          <div
            key={i}
            title={v === 0 ? "—" : formatMoney(v)}
            className="tv-figure tv-figure-secondary h-9 rounded-lg flex items-center justify-center text-[11px] transition-transform hover:scale-[1.06] cursor-default"
            style={{ background: bg, color: v === 0 ? "#475569" : "#f1f5f9" }}
          >
            {v === 0 ? "" : `${v > 0 ? "+" : ""}${Math.round(v)}`}
          </div>
        );
      })}
    </>
  );
}

function HighlightCard({
  icon,
  label,
  value,
  sub,
  positive,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  sub: string;
  positive: boolean;
}) {
  /* UNE CARTE QUI NE RÉPOND À RIEN NE S'ÉCLAIRE PAS AU SURVOL.
     Elle portait `hover` : la carte s'éclaircissait sous le curseur, ce qui
     dans ce produit annonce « je réponds au clic ». Elle ne répond à rien —
     c'est un mois et son résultat. Le survol était donc une promesse fausse,
     et le rembourrage de carte pleine (~92px) celui d'une surface qui
     n'affiche que trois lignes de texte.

     C'est `Kpi` : la case statique du produit, avec sa compaction et son
     libellé. L'icône passe en ornement du libellé, à la place exacte qu'elle
     occupait. */
  return (
    <Kpi
      label={label}
      value={value}
      /* Le chiffre garde son SIGNE — c'est lui qui porte la couleur, pas le
         nom du mois au-dessus. */
      hint={sub ? <span className={positive ? "rp-pos" : "rp-neg"}>{sub}</span> : undefined}
      adornment={
        <span className={cn("shrink-0", positive ? "text-emerald-400" : "text-red-400")}>
          {icon}
        </span>
      }
    />
  );
}
