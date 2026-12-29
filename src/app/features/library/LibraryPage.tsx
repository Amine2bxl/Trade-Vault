import { fill } from "@/shared/plural";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { AlertTriangle, ClipboardCheck, Images, Search, Plus } from "@/shared/ui/icons";
import { isBreakEven, type Trade } from "@/app/types";
import { measuredR } from "@/domain/trade";
import { formatPnl, directionLabel, directionBadgeClass } from "@/domain/tradeCalcs";
import { compareChronological } from "@/app/trading/tradeOrder";
import { SymbolLogo } from "@/app/trading/SymbolLogo";
import { useTradeFilter } from "@/app/features/journal/useTradeFilter";
import { useScreenshotUrls } from "@/app/hooks/useScreenshotUrls";
import { ScreenshotImage } from "@/app/components/ScreenshotImage";
import TradeDetailModal from "@/app/features/journal/TradeDetailModal";
import { useT } from "@/app/i18n/LanguageContext";
import { intlLocale } from "@/app/i18n/locale";
import { stripRichText } from "@/shared/richText";
import { cn } from "@/shared/ui/cn";
import {
  Button,
  Card,
  EmptyState,
  FilterControls,
  FilterSection,
  MultiPicker,
  PageContainer,
  RangePicker,
  ScrollArea,
  SelectPicker,
  rangeBounds,
  type RangeValue,
} from "@/shared/ui";
import { FavoriteButton } from "@/app/features/favorites/FavoriteButton";
import { FavoriteFilterToggle } from "@/app/features/favorites/FavoriteFilterToggle";
import { useFavoriteIds } from "@/app/features/favorites/useFavoriteIds";
import { TRADE_FAVORITES_PREF } from "@/app/features/favorites/favoriteIds";
import "./library.css";

interface LibraryPageProps {
  trades: Trade[];
  /** Supprime un trade depuis la fiche ouverte (confirmation gérée par l'appelant). */
  onDelete?: (id: string) => void;
  /** Ouvre le formulaire de saisie depuis l'état vide ou la barre. */
  onAdd?: () => void;
  /** Ouvre le formulaire du trade affiché pour le corriger sur place. */
  onEditTrade?: (trade: Trade) => void;
}

type PeriodPreset = "all" | "7d" | "30d" | "90d" | "1y";
const PERIOD_DAYS: Record<PeriodPreset, number | null> = {
  all: null,
  "7d": 7,
  "30d": 30,
  "90d": 90,
  "1y": 365,
};
type ResultFilter = "all" | "win" | "loss" | "be";
type SortKey = "date" | "pnl" | "rMultiple" | "symbol";
type SortDir = "asc" | "desc";
type SortChoice =
  | "date-desc"
  | "date-asc"
  | "pnl-desc"
  | "pnl-asc"
  | "rMultiple-desc"
  | "symbol-asc";

const PAGE_SIZE = 24;

const PERIOD_PRESETS: {
  value: PeriodPreset;
  labelKey: "common.all" | "common.7d" | "common.30d" | "common.90d" | "common.1y";
}[] = [
  { value: "all", labelKey: "common.all" },
  { value: "7d", labelKey: "common.7d" },
  { value: "30d", labelKey: "common.30d" },
  { value: "90d", labelKey: "common.90d" },
  { value: "1y", labelKey: "common.1y" },
];

/**
 * LA BIBLIOTHÈQUE DES TRADES — toutes les journées de trading en cartes.
 *
 * Chaque carte montre la première capture en couverture (ou le symbole quand
 * le trade n'en a pas), le résultat, le R mesuré et le setup. Sur ordinateur,
 * le survol ouvre un aperçu agrandi qui affiche la capture directement ; un
 * clic ouvre la fiche complète, avec passage au trade précédent/suivant.
 * Seules les captures de la page visible sont signées, et les suivantes se
 * chargent au défilement.
 */
export default function LibraryPage({ trades, onDelete, onAdd, onEditTrade }: LibraryPageProps) {
  const { t, lang } = useT();
  const {
    filtered: deepLinked,
    filter: deepFilter,
    setFilter: setDeepFilter,
  } = useTradeFilter(trades);

  const [searchQuery, setSearchQuery] = useState("");
  const [period, setPeriod] = useState<RangeValue<PeriodPreset>>({ kind: "preset", preset: "all" });
  const [strategies, setStrategies] = useState<string[]>([]);
  const [resultFilter, setResultFilter] = useState<ResultFilter>("all");
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const {
    ids: favoriteTradeIds,
    isFavorite: isTradeFavorite,
    toggleFavorite: toggleTradeFavorite,
  } = useFavoriteIds(TRADE_FAVORITES_PREF);
  const [sortKey, setSortKey] = useState<SortKey>("date");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [viewingId, setViewingId] = useState<string | null>(null);

  const dayFmt = useMemo(
    () =>
      new Intl.DateTimeFormat(intlLocale(lang), {
        day: "numeric",
        month: "short",
        year: "numeric",
      }),
    [lang],
  );

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [deepLinked, searchQuery, period, strategies, resultFilter, sortKey, sortDir, favoritesOnly]);

  const filtered = useMemo(() => {
    let list = [...deepLinked];

    if (favoritesOnly) list = list.filter((tr) => favoriteTradeIds.has(tr.id));

    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      list = list.filter(
        (tr) =>
          tr.symbol.toLowerCase().includes(q) ||
          tr.strategy.toLowerCase().includes(q) ||
          stripRichText(tr.notes).toLowerCase().includes(q),
      );
    }

    const bounds = rangeBounds(period, PERIOD_DAYS);
    if (bounds) list = list.filter((tr) => tr.date >= bounds.from && tr.date <= bounds.to);

    if (strategies.length > 0) list = list.filter((tr) => strategies.includes(tr.strategy));

    if (resultFilter === "win") list = list.filter((tr) => !isBreakEven(tr) && tr.pnl > 0);
    if (resultFilter === "loss") list = list.filter((tr) => !isBreakEven(tr) && tr.pnl < 0);
    if (resultFilter === "be") list = list.filter((tr) => isBreakEven(tr));

    list.sort((a, b) => {
      let cmp = 0;
      if (sortKey === "date") cmp = compareChronological(a, b);
      else if (sortKey === "symbol") cmp = a.symbol.localeCompare(b.symbol);
      else if (sortKey === "pnl") cmp = a.pnl - b.pnl;
      else if (sortKey === "rMultiple") {
        const ra = measuredR(a);
        const rb = measuredR(b);
        cmp = (ra ?? Number.NEGATIVE_INFINITY) - (rb ?? Number.NEGATIVE_INFINITY);
      }
      return sortDir === "desc" ? -cmp : cmp;
    });
    // LES CAPTURES D'ABORD. La page montre des graphiques : les trades qui n'en
    // ont pas suivent en lignes, au lieu d'occuper une grande case vide. Le tri
    // choisi reste vrai dans chaque famille, et la fiche suit le même ordre.
    return [
      ...list.filter((tr) => tr.screenshots.length > 0),
      ...list.filter((tr) => tr.screenshots.length === 0),
    ];
  }, [
    deepLinked,
    favoritesOnly,
    favoriteTradeIds,
    searchQuery,
    period,
    strategies,
    resultFilter,
    sortKey,
    sortDir,
  ]);

  const counts = useMemo(() => {
    const base =
      strategies.length === 0 ? trades : trades.filter((tr) => strategies.includes(tr.strategy));
    return {
      all: base.length,
      win: base.filter((tr) => !isBreakEven(tr) && tr.pnl > 0).length,
      loss: base.filter((tr) => !isBreakEven(tr) && tr.pnl < 0).length,
      be: base.filter(isBreakEven).length,
    } as Record<ResultFilter, number>;
  }, [trades, strategies]);

  const strategyOptions = useMemo(() => {
    const count = new Map<string, number>();
    for (const tr of trades) {
      if (tr.strategy) count.set(tr.strategy, (count.get(tr.strategy) ?? 0) + 1);
    }
    for (const s of strategies) if (!count.has(s)) count.set(s, 0);
    return [...count.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([n, c]) => ({ value: n, label: n, count: c }));
  }, [trades, strategies]);

  const shown = useMemo(() => filtered.slice(0, visibleCount), [filtered, visibleCount]);
  const hasMore = filtered.length > visibleCount;
  const withShot = shown.filter((tr) => tr.screenshots.length > 0);
  const withoutShot = shown.filter((tr) => tr.screenshots.length === 0);
  const withoutShotTotal = filtered.filter((tr) => tr.screenshots.length === 0).length;

  /* Seules les premières captures de la page visible sont signées : ouvrir la
     bibliothèque ne déclenche pas une requête par trade sur tout le compte. */
  const coverPaths = useMemo(() => {
    const paths = new Set<string>();
    for (const tr of shown) {
      const first = tr.screenshots[0];
      if (first) paths.add(first);
    }
    return [...paths];
  }, [shown]);
  const screenshotUrls = useScreenshotUrls(coverPaths);

  const viewingIdx = viewingId ? filtered.findIndex((tr) => tr.id === viewingId) : -1;
  const viewing = viewingIdx >= 0 ? filtered[viewingIdx] : null;

  const onGridScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    if (hasMore && el.scrollTop + el.clientHeight >= el.scrollHeight - 240)
      setVisibleCount((c) => c + PAGE_SIZE);
  };

  const periodActive = period.kind === "custom" || period.preset !== "all";
  const activeFilterCount =
    (periodActive ? 1 : 0) +
    (strategies.length > 0 ? 1 : 0) +
    (resultFilter !== "all" ? 1 : 0) +
    (favoritesOnly ? 1 : 0);
  const periodPresets = PERIOD_PRESETS.map((p) => ({ value: p.value, label: t(p.labelKey) }));
  const periodLabel =
    period.kind === "custom"
      ? `${period.from} – ${period.to}`
      : periodPresets.find((p) => p.value === period.preset)?.label;
  const resultLabel = resultFilter === "all" ? t("common.all") : t(`common.${resultFilter}`);
  const strategySummary = strategies.length ? strategies.join(", ") : t("common.all");

  const resetFilters = () => {
    setPeriod({ kind: "preset", preset: "all" });
    setStrategies([]);
    setResultFilter("all");
    setFavoritesOnly(false);
    setSearchQuery("");
  };

  const pickerText = {
    allLabel: t("common.all"),
    clearLabel: t("common.clear"),
    doneLabel: t("common.done"),
    countLabel: t("picker.nSelected"),
    searchLabel: t("picker.search"),
  };
  const rangeText = {
    customLabel: t("picker.custom"),
    fromLabel: t("picker.from"),
    toLabel: t("picker.to"),
    applyLabel: t("picker.apply"),
    todayLabel: t("calendar.today"),
    locale: intlLocale(lang),
  };
  const sortChoice = `${sortKey}-${sortDir}` as SortChoice;
  const sortOptions: { value: SortChoice; label: string }[] = [
    { value: "date-desc", label: t("sort.newest") },
    { value: "date-asc", label: t("sort.oldest") },
    { value: "pnl-desc", label: t("sort.bestPnl") },
    { value: "pnl-asc", label: t("sort.worstPnl") },
    { value: "rMultiple-desc", label: t("sort.highestR") },
    { value: "symbol-asc", label: t("sort.symbol") },
  ];
  const pickSort = (v: SortChoice) => {
    const [k, d] = v.split("-") as [SortKey, SortDir];
    setSortKey(k);
    setSortDir(d);
  };

  const openTrade = (id: string) => {
    setViewingId(id);
  };

  const loadMore = hasMore && (
    <div className="py-3 text-center">
      <button
        type="button"
        onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
        className="tv-num rounded-xl border border-white/[0.08] bg-white/[0.04] px-5 py-2.5 text-xs font-semibold text-slate-300 transition hover:bg-white/[0.08]"
      >
        {t("journal.loadMore")} ({filtered.length - visibleCount})
      </button>
    </div>
  );

  return (
    <PageContainer className="flex flex-col">
      {/* Barre de recherche et filtres — une seule rangée légère, comme au journal. */}
      <div className="dash-arrive mb-2.5 flex shrink-0 flex-wrap items-center gap-2 md:mb-3">
        <div className="relative min-w-0 flex-1 max-sm:basis-full md:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t("library.searchPlaceholder")}
            aria-label={t("library.searchPlaceholder")}
            enterKeyHint="search"
            className="h-11 w-full rounded-xl border border-white/[0.06] bg-white/[0.03] pl-9 pr-3 text-sm text-slate-200 outline-none transition-colors placeholder:text-slate-600 focus:border-[var(--tv-border-accent)] md:h-9"
          />
        </div>
        <FavoriteFilterToggle active={favoritesOnly} onToggle={() => setFavoritesOnly((v) => !v)} />
        <FilterControls
          label={t("common.filters")}
          count={activeFilterCount}
          summary={[
            favoritesOnly ? t("favorites.only") : "",
            periodActive ? periodLabel : "",
            resultFilter !== "all" ? resultLabel : "",
            ...strategies,
          ]
            .filter(Boolean)
            .join(" · ")}
          onReset={resetFilters}
          resetLabel={t("common.reset")}
          doneLabel={t("common.done")}
          liveLabel={t("filters.live")}
        >
          <FilterSection label={t("common.period")} summary={periodLabel} defaultOpen>
            <RangePicker
              inline
              label={t("common.period")}
              value={period}
              presets={periodPresets}
              onChange={setPeriod}
              neutralPreset="all"
              {...rangeText}
            />
          </FilterSection>
          <FilterSection label={t("journal.filterResult")} summary={resultLabel}>
            <SelectPicker
              inline
              label={t("journal.filterResult")}
              value={resultFilter}
              onChange={setResultFilter}
              options={(["all", "win", "loss", "be"] as const).map((v) => ({
                value: v,
                label: t(`common.${v}`),
                count: counts[v],
              }))}
            />
          </FilterSection>
          {strategyOptions.length > 0 && (
            <FilterSection label={t("trade.strategy")} summary={strategySummary}>
              <MultiPicker
                inline
                label={t("trade.strategy")}
                values={strategies}
                options={strategyOptions}
                onChange={setStrategies}
                {...pickerText}
                moreLabel={t("filters.more")}
                lessLabel={t("filters.less")}
              />
            </FilterSection>
          )}
          <FilterSection
            label={t("sort.label")}
            summary={sortOptions.find((o) => o.value === sortChoice)?.label}
          >
            <SelectPicker
              inline
              label={t("sort.label")}
              value={sortChoice}
              options={sortOptions}
              onChange={pickSort}
              neutralValue="date-desc"
            />
          </FilterSection>
        </FilterControls>
        <span className="tv-num ml-auto shrink-0 text-xs text-slate-500" aria-live="polite">
          {fill(t("count.trades"), { n: filtered.length })}
        </span>
        {onAdd && (
          <Button variant="accent" size="sm" onClick={onAdd} className="shrink-0">
            <Plus className="h-3.5 w-3.5" aria-hidden />
            {t("common.addTrade")}
          </Button>
        )}
      </div>

      {deepFilter.trades && deepFilter.trades.length > 0 && (
        <div className="mb-2.5 flex shrink-0 items-center gap-2 rounded-xl border border-[var(--tv-border-accent)] bg-[var(--tv-plate-2)] px-3 py-2 text-xs md:mb-3">
          <span className="tv-num font-semibold text-[var(--tv-highlight)]">
            {fill(t("count.trades"), { n: deepFilter.trades.length })} · {t("journal.fromJarvis")}
          </span>
          <button
            type="button"
            onClick={() => setDeepFilter({})}
            className="ml-auto font-semibold text-slate-400 transition-colors hover:text-white"
          >
            {t("common.clear")}
          </button>
        </div>
      )}

      <ScrollArea onScroll={onGridScroll} className="px-0.5 pb-1">
        {trades.length === 0 ? (
          <EmptyState
            icon={<Images className="h-7 w-7" />}
            title={t("library.emptyTitle")}
            description={t("library.emptySubtitle")}
          />
        ) : filtered.length === 0 ? (
          <EmptyState
            title={favoritesOnly ? t("favorites.empty") : t("common.noTradesFound")}
            action={
              <Button size="sm" variant="ghost" onClick={resetFilters}>
                {t("common.all")}
              </Button>
            }
          />
        ) : (
          <>
            {/* Six colonnes en très large : 24 cartes par page = quatre rangées pleines (D-028). */}
            <div className="grid empty:hidden grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-6">
              {withShot.map((trade, i) => {
                const be = isBreakEven(trade);
                const r = measuredR(trade);
                const firstShot = trade.screenshots[0] ?? "";
                const notes = stripRichText(trade.notes).trim();
                const quality = Math.max(0, Math.min(5, Math.round(trade.setupQuality || 0)));
                const qualityLabel = `${t("library.quality")}: ${quality}/5`;
                return (
                  <Card
                    key={trade.id}
                    variant="plain"
                    hover
                    className="pm-item relative overflow-hidden"
                    style={{ "--d": `${Math.min(i, 8) * 0.035}s` } as CSSProperties}
                  >
                    <FavoriteButton
                      active={isTradeFavorite(trade.id)}
                      onToggle={() => toggleTradeFavorite(trade.id)}
                      className="absolute right-2 top-2 z-10 border border-white/10 bg-black/60 hover:bg-black/70"
                    />
                    <button
                      type="button"
                      onClick={() => openTrade(trade.id)}
                      aria-label={`${t("library.openTrade")} ${trade.symbol} · ${dayFmt.format(
                        new Date(`${trade.date}T12:00:00`),
                      )}`}
                      className="flex h-full w-full flex-col text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--tv-border-accent)]"
                    >
                      <div className="relative aspect-[16/10] w-full overflow-hidden bg-white/[0.025]">
                        <ScreenshotImage
                          path={firstShot}
                          url={screenshotUrls[firstShot] ?? ""}
                          alt={`${trade.symbol} · ${t("tradeDetail.chartScreenshots")}`}
                          boxClassName="absolute inset-0 h-full w-full"
                          className="h-full w-full object-cover"
                        />
                        {(trade.isExample || trade.source === "backtest") && (
                          <div className="absolute left-2 top-2 flex items-center gap-1.5">
                            {trade.isExample && (
                              <span className="rounded-md border border-white/15 bg-black/60 px-1.5 py-0.5 text-[10px] font-bold text-slate-200">
                                {t("journal.exampleBadge")}
                              </span>
                            )}
                            {trade.source === "backtest" && (
                              <span className="rounded-md border border-[var(--tv-border-accent)] bg-black/60 px-1.5 py-0.5 text-[10px] font-bold text-[var(--tv-highlight)]">
                                {t("journal.backtestBadge")}
                              </span>
                            )}
                          </div>
                        )}
                        {trade.screenshots.length > 1 && (
                          <span className="tv-figure tv-figure-secondary absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-lg border border-white/10 bg-black/60 px-1.5 py-0.5 text-[10px] text-slate-200">
                            <Images className="h-3 w-3" />
                            {trade.screenshots.length}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-1 flex-col gap-2 p-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2">
                            <SymbolLogo symbol={trade.symbol} size="sm" />
                            <span className="truncate text-sm font-bold text-white">
                              {trade.symbol}
                            </span>
                            <span
                              className={cn(
                                "shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-bold",
                                directionBadgeClass(trade.direction),
                              )}
                            >
                              {directionLabel(trade.direction)}
                            </span>
                          </div>
                          <div className="shrink-0 text-right">
                            <div
                              className={cn(
                                "tv-figure text-sm",
                                be
                                  ? "text-slate-300"
                                  : trade.pnl >= 0
                                    ? "text-[var(--tv-chart-green)]"
                                    : "text-[var(--tv-chart-red)]",
                              )}
                            >
                              {formatPnl(trade.pnl)}
                            </div>
                            {r !== null && (
                              <div className="tv-figure tv-figure-secondary text-[11px] text-slate-400">
                                {`${r > 0 ? "+" : ""}${r.toFixed(1)}R`}
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="flex min-w-0 items-center gap-2 text-xs text-slate-500">
                          <span className="tv-num shrink-0">
                            {dayFmt.format(new Date(`${trade.date}T12:00:00`))}
                          </span>
                          {trade.entryTime && (
                            <span className="tv-num shrink-0">{trade.entryTime}</span>
                          )}
                          {trade.strategy && (
                            <span className="truncate text-slate-400">{trade.strategy}</span>
                          )}
                        </div>

                        {notes && (
                          <p className="line-clamp-2 text-[11px] leading-relaxed text-slate-500">
                            {notes}
                          </p>
                        )}

                        {(quality > 0 || trade.mistakes.length > 0 || trade.reviewPending) && (
                          <div className="mt-auto flex h-4 items-center gap-3 text-[10px] text-slate-500">
                            {quality > 0 && (
                              <span
                                className="inline-flex items-center gap-0.5"
                                title={qualityLabel}
                                aria-label={qualityLabel}
                              >
                                {Array.from({ length: 5 }, (_, i) => (
                                  <span
                                    key={i}
                                    aria-hidden
                                    className={cn(
                                      "h-1.5 w-1.5 rounded-full",
                                      i < quality ? "bg-[var(--tv-highlight)]" : "bg-white/10",
                                    )}
                                  />
                                ))}
                              </span>
                            )}
                            {trade.mistakes.length > 0 && (
                              <span
                                className="inline-flex items-center gap-1"
                                title={`${t("tradeDetail.mistakes")}: ${trade.mistakes.length}`}
                              >
                                <AlertTriangle className="h-3 w-3" aria-hidden />
                                <span className="tv-num">{trade.mistakes.length}</span>
                              </span>
                            )}
                            {trade.reviewPending && (
                              <span
                                className="ml-auto inline-flex items-center gap-1 text-slate-400"
                                title={t("journal.reviewNow")}
                              >
                                <ClipboardCheck className="h-3 w-3" aria-hidden />
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </button>
                  </Card>
                );
              })}
            </div>
            {withoutShot.length > 0 && (
              <section className={cn("glass lib-list", withShot.length > 0 && "mt-4")}>
                <h2 className="lib-list-head">
                  <Images className="h-3.5 w-3.5" aria-hidden />
                  {t("library.noScreenshot")}
                  <span className="tv-num">{withoutShotTotal}</span>
                </h2>
                <ul>
                  {withoutShot.map((trade) => {
                    const r = measuredR(trade);
                    const be = isBreakEven(trade);
                    return (
                      <li key={trade.id}>
                        <button
                          type="button"
                          onClick={() => openTrade(trade.id)}
                          className="lib-row"
                          aria-label={`${t("library.openTrade")} ${trade.symbol} · ${dayFmt.format(
                            new Date(`${trade.date}T12:00:00`),
                          )}`}
                        >
                          <SymbolLogo symbol={trade.symbol} size="sm" />
                          <span className="lib-row-id">
                            <b>{trade.symbol}</b>
                            <span
                              className={cn(
                                "rounded-md px-1.5 py-0.5 text-[10px] font-bold",
                                directionBadgeClass(trade.direction),
                              )}
                            >
                              {directionLabel(trade.direction)}
                            </span>
                            {trade.isExample && (
                              <span className="lib-tag">{t("journal.exampleBadge")}</span>
                            )}
                            {trade.source === "backtest" && (
                              <span className="lib-tag">{t("journal.backtestBadge")}</span>
                            )}
                          </span>
                          <span className="lib-row-date tv-num">
                            {dayFmt.format(new Date(`${trade.date}T12:00:00`))}
                          </span>
                          <span className="lib-row-setup">{trade.strategy}</span>
                          <span className="lib-row-r tv-figure tv-figure-secondary">
                            {r === null ? "" : `${r > 0 ? "+" : ""}${r.toFixed(1)}R`}
                          </span>
                          <span
                            className={cn(
                              "lib-row-pnl tv-figure",
                              be
                                ? "text-slate-300"
                                : trade.pnl >= 0
                                  ? "text-[var(--tv-chart-green)]"
                                  : "text-[var(--tv-chart-red)]",
                            )}
                          >
                            {formatPnl(trade.pnl)}
                          </span>
                        </button>
                        <FavoriteButton
                          active={isTradeFavorite(trade.id)}
                          onToggle={() => toggleTradeFavorite(trade.id)}
                          className="lib-row-fav"
                        />
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}
            {loadMore}
          </>
        )}
      </ScrollArea>

      {viewing && (
        <TradeDetailModal
          trades={[viewing]}
          date={viewing.date}
          onClose={() => setViewingId(null)}
          onDelete={
            onDelete
              ? (id) => {
                  onDelete(id);
                  setViewingId(null);
                }
              : undefined
          }
          onEdit={
            onEditTrade
              ? (tr) => {
                  setViewingId(null);
                  onEditTrade(tr);
                }
              : undefined
          }
          onNavigate={(dir) => {
            const next = viewingIdx + dir;
            if (next < 0 || next >= filtered.length) return;
            if (next >= visibleCount) setVisibleCount((c) => c + PAGE_SIZE);
            setViewingId(filtered[next].id);
          }}
          hasPrev={viewingIdx > 0}
          hasNext={viewingIdx < filtered.length - 1}
          positionLabel={`${viewingIdx + 1}/${filtered.length}`}
        />
      )}
    </PageContainer>
  );
}
