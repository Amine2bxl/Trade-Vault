import { useState, useMemo, useEffect, useRef, type CSSProperties } from "react";
import { clearFocus, FOCUS_EVENT, readFocus } from "@/app/utils/navigate";
import {
  ArrowUpDown,
  Pencil,
  Trash2,
  Eye,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  Trash,
  Download,
  Target,
  ClipboardCheck,
  X,
} from "@/shared/ui/icons";
import { Trade, isBreakEven } from "@/app/types";
import { measuredR } from "@/domain/trade";
import {
  computeStats,
  formatPct,
  formatPnl,
  formatShortDate,
  directionLabel,
  directionBadgeClass,
} from "@/domain/tradeCalcs";
import { exportTradesCSV } from "./exportCsv";
import { cn } from "@/shared/ui/cn";
import { Halftone } from "@/shared/ui/Halftone";
import { stripRichText } from "@/shared/richText";
import { useT } from "@/app/i18n/LanguageContext";
import { intlLocale } from "@/app/i18n/locale";
import { useTradeFilter } from "./useTradeFilter";
import TradeDetailModal from "./TradeDetailModal";
import { SymbolLogo } from "@/app/trading/SymbolLogo";
import {
  PageContainer,
  Button,
  EmptyState,
  Badge,
  Card,
  PageControls,
  FilterControls,
  FilterSection,
  Kpi,
  KpiGrid,
  SelectPicker,
  MultiPicker,
  RangePicker,
  rangeBounds,
  type RangeValue,
} from "@/shared/ui";
import { usePageActions } from "@/app/contexts/PageActionsContext";
import { compareChronological } from "@/app/trading/tradeOrder";
import { currencySymbol } from "@/shared/currency";
import { FavoriteButton } from "@/app/features/favorites/FavoriteButton";
import { FavoriteFilterToggle } from "@/app/features/favorites/FavoriteFilterToggle";
import { useFavoriteIds } from "@/app/features/favorites/useFavoriteIds";
import { TRADE_FAVORITES_PREF } from "@/app/features/favorites/favoriteIds";

interface JournalProps {
  trades: Trade[];
  onEdit: (trade: Trade) => void;
  /** Édition en place du R multiple ou du risque, sans ouvrir le formulaire. */
  onQuickEdit?: (id: string, patch: Partial<Pick<Trade, "riskAmount" | "rMultiple">>) => void;
  onDelete: (id: string) => void;
  onDeleteAll: () => void;
  onAdd: () => void;
  onOpenMissed: () => void;
}
type PeriodPreset = "all" | "7d" | "30d" | "90d" | "1y";
const PERIOD_DAYS: Record<PeriodPreset, number | null> = {
  all: null,
  "7d": 7,
  "30d": 30,
  "90d": 90,
  "1y": 365,
};
/** Le tri, en une seule liste lisible (le tableau garde ses en-têtes cliquables). */
type SortChoice =
  | "date-desc"
  | "date-asc"
  | "pnl-desc"
  | "pnl-asc"
  | "rMultiple-desc"
  | "symbol-asc";

type SortKey = "date" | "symbol" | "pnl" | "strategy" | "rMultiple";
type SortDir = "asc" | "desc";
type ResultFilter = "all" | "win" | "loss" | "be";

const PAGE_SIZE = 25;
const FILTERS_STORAGE_KEY = "tv.journal.filters";

/* LES NOMS DE JOURS VIENNENT D'`Intl`, PAS D'UNE LISTE.
   Ils étaient écrits en français en dur — « Dim, Lun, Mar… » — dans une
   application traduite en douze langues. `Intl` les donne dans la langue de
   l'utilisateur, et l'index 0 y désigne bien le dimanche, comme
   `Date.getDay()`. La semaine de référence part du dimanche 2023-01-01. */
function dayNames(locale: string): string[] {
  const fmt = new Intl.DateTimeFormat(locale, { weekday: "short" });
  return Array.from({ length: 7 }, (_, i) => fmt.format(new Date(2023, 0, 1 + i)));
}

interface StoredFilters {
  /** Setups retenus — vide : tous. (Anciennement une chaîne unique.) */
  strategies: string[];
  resultFilter: ResultFilter;
  sortKey: SortKey;
  sortDir: SortDir;
  /** Jours retenus (0 = dimanche, comme `getDay()`) — vide : tous. */
  days: string[];
}

/** Lit les filtres enregistrés, y compris l'ancien format à valeur unique. */
function migrateStored(raw: Record<string, unknown>): Partial<StoredFilters> {
  const arr = (v: unknown, legacy: unknown): string[] =>
    Array.isArray(v)
      ? v.filter((x): x is string => typeof x === "string")
      : typeof legacy === "string" && legacy !== "all"
        ? [legacy]
        : [];
  return {
    strategies: arr(raw.strategies, raw.strategyFilter),
    days: arr(raw.days, raw.dayFilter),
    resultFilter: raw.resultFilter as ResultFilter | undefined,
    sortKey: raw.sortKey as SortKey | undefined,
    sortDir: raw.sortDir as SortDir | undefined,
  };
}

function loadStoredFilters(): Partial<StoredFilters> {
  try {
    const raw = localStorage.getItem(FILTERS_STORAGE_KEY);
    return raw ? migrateStored(JSON.parse(raw)) : {};
  } catch {
    return {};
  }
}

export default function Journal({
  trades,
  onEdit,
  onQuickEdit,
  onDelete,
  onDeleteAll,
  onOpenMissed,
}: JournalProps) {
  const { t, lang } = useT();
  const stored = useMemo(loadStoredFilters, []);
  // Deep-link : le filtre unifié (`?f=`) s'applique AVANT les filtres locaux.
  const {
    filtered: deepLinked,
    filter: deepFilter,
    setFilter: setDeepFilter,
  } = useTradeFilter(trades);
  const [searchQuery, setSearchQuery] = useState("");
  const [period, setPeriod] = useState<RangeValue<PeriodPreset>>({ kind: "preset", preset: "all" });
  const [strategies, setStrategies] = useState<string[]>(stored.strategies ?? []);
  const [resultFilter, setResultFilter] = useState<ResultFilter>(stored.resultFilter ?? "all");
  const [sortKey, setSortKey] = useState<SortKey>(stored.sortKey ?? "date");
  const [sortDir, setSortDir] = useState<SortDir>(stored.sortDir ?? "desc");
  const [days, setDays] = useState<string[]>(stored.days ?? []);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const {
    ids: favoriteTradeIds,
    isFavorite: isTradeFavorite,
    toggleFavorite: toggleTradeFavorite,
  } = useFavoriteIds(TRADE_FAVORITES_PREF);
  const [viewingIdx, setViewingIdx] = useState<number | null>(null);
  // Un trade ouvert par lien (`?trade=`) : depuis une capture, Jarvis, l'Inbox…
  const [focusId, setFocusId] = useState<string | null>(() => readFocus("trade"));
  useEffect(() => {
    const sync = () => setFocusId(readFocus("trade"));
    // Un nouveau filtre change la liste : le détail ouvert n'y correspond plus.
    const closeDetail = () => {
      setViewingIdx(null);
      setFocusId(null);
      clearFocus("trade");
    };
    window.addEventListener(FOCUS_EVENT, sync);
    window.addEventListener("tv:filter", closeDetail);
    return () => {
      window.removeEventListener(FOCUS_EVENT, sync);
      window.removeEventListener("tv:filter", closeDetail);
    };
  }, []);
  const focused = focusId ? (trades.find((tr) => tr.id === focusId) ?? null) : null;
  const closeFocus = () => {
    setFocusId(null);
    clearFocus("trade");
  };
  const [page, setPage] = useState(1);
  const mobileListRef = useRef<HTMLDivElement>(null);
  const tableScrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      localStorage.setItem(
        FILTERS_STORAGE_KEY,
        JSON.stringify({
          strategies,
          resultFilter,
          sortKey,
          sortDir,
          days,
        } satisfies StoredFilters),
      );
    } catch {
      /* best-effort persistence */
    }
  }, [strategies, resultFilter, sortKey, sortDir, days]);

  useEffect(() => {
    setPage(1);
  }, [strategies, resultFilter, days, period, favoritesOnly, searchQuery, sortKey, sortDir]);

  const filtered = useMemo(() => {
    let list = [...deepLinked];

    if (favoritesOnly) list = list.filter((t) => favoriteTradeIds.has(t.id));

    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      list = list.filter(
        (t) =>
          t.symbol.toLowerCase().includes(q) ||
          t.strategy.toLowerCase().includes(q) ||
          stripRichText(t.notes).toLowerCase().includes(q),
      );
    }

    // Bornes CIVILES comparées en chaînes : `new Date("YYYY-MM-DD")` est minuit
    // UTC, la veille à New York — la période perdait ou gagnait un jour.
    const bounds = rangeBounds(period, PERIOD_DAYS);
    if (bounds) list = list.filter((t) => t.date >= bounds.from && t.date <= bounds.to);

    if (strategies.length > 0) list = list.filter((t) => strategies.includes(t.strategy));

    if (days.length > 0) {
      // Midi local : `new Date("YYYY-MM-DD")` est minuit UTC, donc la veille à New York.
      list = list.filter((t) => days.includes(String(new Date(`${t.date}T12:00:00`).getDay())));
    }

    if (resultFilter === "win") list = list.filter((t) => !isBreakEven(t) && t.pnl > 0);
    if (resultFilter === "loss") list = list.filter((t) => !isBreakEven(t) && t.pnl < 0);
    if (resultFilter === "be") list = list.filter((t) => isBreakEven(t));

    list.sort((a, b) => {
      let cmp = 0;
      // Date PUIS heure d'entrée : le plus récent en haut, jusque dans la journée.
      if (sortKey === "date") cmp = compareChronological(a, b);
      else if (sortKey === "symbol") cmp = a.symbol.localeCompare(b.symbol);
      else if (sortKey === "pnl") cmp = a.pnl - b.pnl;
      else if (sortKey === "strategy") cmp = a.strategy.localeCompare(b.strategy);
      else if (sortKey === "rMultiple") cmp = a.rMultiple - b.rMultiple;
      return sortDir === "desc" ? -cmp : cmp;
    });
    return list;
  }, [
    trades,
    deepLinked,
    favoritesOnly,
    favoriteTradeIds,
    searchQuery,
    period,
    strategies,
    resultFilter,
    sortKey,
    sortDir,
    days,
  ]);

  const counts = useMemo(() => {
    const base =
      strategies.length === 0 ? trades : trades.filter((t) => strategies.includes(t.strategy));
    return {
      all: base.length,
      win: base.filter((t) => !isBreakEven(t) && t.pnl > 0).length,
      loss: base.filter((t) => !isBreakEven(t) && t.pnl < 0).length,
      be: base.filter(isBreakEven).length,
    } as Record<ResultFilter, number>;
  }, [trades, strategies]);

  const summary = useMemo(() => computeStats(filtered), [filtered]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount);
  const pageStart = (safePage - 1) * PAGE_SIZE;
  const shown = useMemo(
    () => filtered.slice(pageStart, pageStart + PAGE_SIZE),
    [filtered, pageStart],
  );
  const viewing = viewingIdx !== null ? (filtered[viewingIdx] ?? null) : null;
  useEffect(() => {
    if (page > pageCount) setPage(pageCount);
  }, [page, pageCount]);
  useEffect(() => {
    mobileListRef.current?.scrollTo({ top: 0 });
    tableScrollRef.current?.scrollTo({ top: 0 });
  }, [safePage]);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortKey(key);
      setSortDir("desc");
    }
  };
  const SortIcon = ({ col }: { col: SortKey }) => {
    if (sortKey !== col) return <ArrowUpDown className="w-3 h-3 text-slate-700" />;
    return sortDir === "asc" ? (
      <ChevronUp className="w-3 h-3 text-white/70" />
    ) : (
      <ChevronDown className="w-3 h-3 text-white/70" />
    );
  };

  const jours = useMemo(() => dayNames(intlLocale(lang)), [lang]);

  /* Le compteur du bouton « Filtres » ne compte QUE ce qui est dans la
     feuille. La recherche et le segment Résultat restent visibles à l'écran :
     les compter donnerait un badge qui s'allume pour un filtre qu'on a sous
     les yeux. */
  const periodActive = period.kind === "custom" || period.preset !== "all";
  const sheetFilterCount =
    (periodActive ? 1 : 0) + (strategies.length > 0 ? 1 : 0) + (days.length > 0 ? 1 : 0);

  const resetFilters = () => {
    setPeriod({ kind: "preset", preset: "all" });
    setStrategies([]);
    setDays([]);
    setFavoritesOnly(false);
  };

  const activeFilterCount =
    sheetFilterCount +
    (resultFilter !== "all" ? 1 : 0) +
    (searchQuery.trim() ? 1 : 0) +
    (favoritesOnly ? 1 : 0);

  /* LES SETUPS PROPOSÉS — CEUX QU'IL A TRADÉS, LES PLUS FRÉQUENTS D'ABORD.
     La liste mêlait les presets du produit à ses setups : une quinzaine de
     choix dont la plupart ne filtraient RIEN (zéro trade), et c'est elle qui
     faisait défiler la feuille de filtres. Un filtre qui rend une liste vide
     n'est pas un choix. Un setup déjà sélectionné reste proposé même s'il
     n'a plus de trade, pour pouvoir le désélectionner. */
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
  /* Lundi d'abord : c'est l'ordre d'une semaine de trading. Le samedi et le
     dimanche n'apparaissent que si le journal en contient — sinon ce sont
     deux filtres qui ne peuvent rien rendre. */
  const dayOptions = useMemo(() => {
    const traded = new Set(trades.map((tr) => new Date(`${tr.date}T12:00:00`).getDay()));
    return [1, 2, 3, 4, 5, 6, 0]
      .filter((i) => (i >= 1 && i <= 5 ? true : traded.has(i) || days.includes(String(i))))
      .map((i) => ({ value: String(i), label: jours[i] }));
  }, [jours, trades, days]);
  const periodPresets: { value: PeriodPreset; label: string }[] = [
    { value: "all", label: t("common.all") },
    { value: "7d", label: t("common.7d") },
    { value: "30d", label: t("common.30d") },
    { value: "90d", label: t("common.90d") },
    { value: "1y", label: t("common.1y") },
  ];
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

  // La rangée d'onglets « List / Calendar / Missed » vivait ICI, en état
  // local : elle rendait `CalendarPage` et `MissedOpportunities` sans changer
  // l'URL, alors que ces deux écrans ONT une URL. Deux chemins pour un même
  // écran, dont un seul mesurable et partageable. Ils sont remplacés par
  // les vrais liens de la section Journal, rendus par le shell.

  // Trades importés par la synchro broker et pas encore relus : la file se
  // relit dans l'ordre de la séance, le plus ancien d'abord.
  const pendingReview = useMemo(
    () =>
      trades
        .filter((tr) => tr.reviewPending)
        .sort((a, b) => (`${a.date} ${a.entryTime}` < `${b.date} ${b.entryTime}` ? -1 : 1)),
    [trades],
  );

  const headerActions = useMemo(
    () => (
      <div className="flex items-center gap-2 shrink-0">
        <PageControls label={t("common.more")} closeOnAction>
          {pendingReview.length > 0 && (
            <Button
              variant="subtle"
              size="sm"
              onClick={() => onEdit(pendingReview[0])}
              title={t("journal.reviewPending").replace("{n}", String(pendingReview.length))}
              className="border-[var(--tv-border-accent)] text-[var(--tv-accent)]"
            >
              <ClipboardCheck className="h-3.5 w-3.5" />
              <span className="tv-figure">{pendingReview.length}</span>
              <span className="hidden md:inline">{t("journal.reviewNow")}</span>
            </Button>
          )}
          {/* Le raccourci « Brokers » est retiré tant que la page est masquée
              (voir `HIDDEN_PAGES`). */}
          <Button variant="subtle" size="sm" onClick={() => exportTradesCSV(trades)}>
            <Download className="w-3.5 h-3.5" />
            <span className="hidden md:inline">{t("common.exportCsv")}</span>
          </Button>
          <Button
            variant="subtle"
            size="sm"
            onClick={onDeleteAll}
            className="text-slate-400 hover:text-red-300 hover:border-red-500/25"
          >
            <Trash className="w-3.5 h-3.5" />
            <span className="hidden md:inline">{t("common.deleteAll")}</span>
          </Button>
          {/* Il vivait au milieu de la RANGÉE DE FILTRES, en vert plein : une
            navigation posée entre deux listes déroulantes. Sa place est ici,
            avec les autres actions de la page — en `subtle`, parce que la
            barre porte déjà un vert (« ajouter un trade ») et que deux verts
            se disputent. */}
          <Button variant="subtle" size="sm" onClick={onOpenMissed} title={t("missed.title")}>
            <Target className="h-3.5 w-3.5" />
            <span className="hidden md:inline">{t("missed.title")}</span>
          </Button>
        </PageControls>
      </div>
    ),
    [trades, pendingReview, onEdit, onDeleteAll, onOpenMissed, t],
  );
  usePageActions(headerActions);

  /* LA PAGE NE DÉFILE PAS, LE BLOC DES TRADES SI.
     La page prend la hauteur réellement disponible (mesurée, comme le
     calendrier) ; le tableau défile seul. La liste est PAGINÉE (25 trades
     par page) : pas de chargement automatique au défilement, donc pas de
     défilement sans fin. Les flèches changent de page et remontent en haut. */
  const pager =
    filtered.length > 0 ? (
      <nav className="tv-pager" aria-label={t("common.pagination")}>
        <span className="tv-pager-info tv-num">
          {pageStart + 1}–{Math.min(pageStart + PAGE_SIZE, filtered.length)} / {filtered.length}
        </span>
        <div className="tv-pager-actions">
          <button
            type="button"
            className="tv-pager-btn"
            disabled={safePage <= 1}
            onClick={() => setPage(safePage - 1)}
            aria-label={t("common.previous")}
            title={t("common.previous")}
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="tv-pager-page tv-num">
            {safePage} / {pageCount}
          </span>
          <button
            type="button"
            className="tv-pager-btn"
            disabled={safePage >= pageCount}
            onClick={() => setPage(safePage + 1)}
            aria-label={t("common.next")}
            title={t("common.next")}
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </nav>
    ) : null;

  return (
    <PageContainer>
      <div className="flex flex-col">
        {/* Quatre cases statiques : un libellé, un chiffre, aucune interaction.
          C'est `Kpi`, la case du produit — pas une tuile de carte réécrite
          ici. Elles suivent donc la compaction de toutes les autres. */}
        {filtered.length > 0 && (
          <KpiGrid cols={4} className="mb-2.5 shrink-0">
            <Kpi
              label={t("stats.totalPnl")}
              value={formatPnl(summary.totalPnl)}
              tone={summary.totalPnl >= 0 ? "pos" : "neg"}
            />
            <Kpi label={t("stats.winRate")} value={formatPct(summary.winRate)} />
            <Kpi
              label={t("dashboard.avgRR")}
              value={summary.avgRR === null ? "—" : `${summary.avgRR.toFixed(2)}R`}
            />
            <Kpi
              /* « P&L » + la mention « BEST » se lisaient « P&L BEST », qui
               n'est le nom de rien. La tuile a déjà un libellé pour ça. */
              label={t("dashboard.bestTrade")}
              value={formatPnl(summary.bestTrade?.pnl ?? 0)}
              tone="pos"
            />
          </KpiGrid>
        )}

        {/* Deep-link filter actif — un chip qui permet de revenir à la vue complète */}
        {deepFilter.trades && deepFilter.trades.length > 0 && (
          <div className="mb-2.5 md:mb-3 flex shrink-0 items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-xs">
            <span className="tv-num text-white font-semibold">
              {deepFilter.trades.length} {t("common.trades")} · {t("journal.fromJarvis")}
            </span>
            <button
              onClick={() => setDeepFilter({})}
              className="ml-auto flex items-center gap-1 font-semibold text-slate-400 hover:text-white transition-colors"
            >
              {t("common.clear")}
              <X className="h-3 w-3" />
            </button>
          </div>
        )}

        {/* Recherche directe ; tous les critères dans le même panneau sur PC et mobile. */}
        <div
          className="dash-arrive mb-2.5 flex shrink-0 items-center gap-2 md:mb-3"
          style={{ "--d": "0.05s" } as CSSProperties}
        >
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t("journal.searchPlaceholder")}
            enterKeyHint="search"
            className="h-9 min-w-0 flex-1 rounded-[10px] border border-[var(--tv-border)] bg-white/[0.03] px-3 text-[13px] text-slate-200 outline-none transition-colors placeholder:text-slate-600 focus:border-[var(--tv-border-accent)] md:h-8 md:max-w-sm"
          />
          <FavoriteFilterToggle
            active={favoritesOnly}
            onToggle={() => setFavoritesOnly((v) => !v)}
          />
          <FilterControls
            label={t("common.filters")}
            count={activeFilterCount}
            summary={[
              favoritesOnly ? t("favorites.only") : "",
              period.kind === "custom"
                ? `${period.from} – ${period.to}`
                : period.preset !== "all"
                  ? periodPresets.find((p) => p.value === period.preset)?.label
                  : "",
              resultFilter !== "all" ? t(`common.${resultFilter}`) : "",
              ...strategies,
              ...days.map((d) => jours[Number(d)]),
            ]
              .filter(Boolean)
              .join(" · ")}
            onReset={() => {
              resetFilters();
              setResultFilter("all");
              setSearchQuery("");
            }}
            resetLabel={t("common.reset")}
            doneLabel={t("common.done")}
            liveLabel={t("filters.live")}
          >
            <FilterSection
              label={t("common.period")}
              summary={
                period.kind === "custom"
                  ? `${period.from} – ${period.to}`
                  : periodPresets.find((p) => p.value === period.preset)?.label
              }
              defaultOpen
            >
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
            <FilterSection
              label={t("journal.filterResult")}
              summary={resultFilter === "all" ? t("common.all") : t(`common.${resultFilter}`)}
            >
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
              <FilterSection
                label={t("trade.strategy")}
                summary={strategies.length ? strategies.join(", ") : t("common.all")}
              >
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
              label={t("journal.filterDay")}
              summary={days.length ? days.map((d) => jours[Number(d)]).join(", ") : t("common.all")}
            >
              <MultiPicker
                inline
                label={t("journal.filterDay")}
                values={days}
                options={dayOptions}
                onChange={setDays}
                {...pickerText}
              />
            </FilterSection>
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
        </div>

        {/* ── Mobile: Card List ── */}
        <div
          ref={mobileListRef}
          className="journal-scroll min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain md:hidden"
        >
          {trades.length === 0 ? (
            <EmptyState
              icon={<Target className="w-7 h-7" />}
              title={t("empty.title")}
              description={t("empty.subtitle")}
            />
          ) : filtered.length === 0 ? (
            <EmptyState
              title={favoritesOnly ? t("favorites.empty") : t("common.noTradesFound")}
              action={
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setResultFilter("all");
                    resetFilters();
                  }}
                >
                  {t("common.all")}
                </Button>
              }
            />
          ) : (
            shown.map((trade, i) => {
              const be = isBreakEven(trade);
              return (
                <div
                  key={trade.id}
                  className="glass trade-card pm-item flex items-center overflow-hidden rounded-xl"
                  style={{ "--d": `${0.1 + Math.min(i, 10) * 0.035}s` } as CSSProperties}
                >
                  {/* Une ligne par trade : le logo dit l'instrument, la
                      couleur du montant dit l'issue. Supprimer vit dans le
                      détail (un geste rare n'occupe pas chaque carte). */}
                  <button
                    type="button"
                    className="grid min-h-14 min-w-0 flex-1 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 py-2 pl-3 text-left transition-opacity active:opacity-70"
                    onClick={() => setViewingIdx(pageStart + i)}
                  >
                    <SymbolLogo symbol={trade.symbol} size="md" />
                    <span className="min-w-0">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate text-sm font-semibold text-white">
                          {trade.symbol}
                        </span>
                        <span
                          className={cn(
                            "shrink-0 rounded px-1.5 py-0.5 text-xs font-semibold leading-none",
                            directionBadgeClass(trade.direction),
                          )}
                        >
                          {directionLabel(trade.direction)}
                        </span>
                        {trade.isExample && (
                          <span className="tv-label shrink-0 text-amber-400">
                            {t("journal.exampleBadge")}
                          </span>
                        )}
                        {trade.source === "backtest" && (
                          <span className="tv-label shrink-0 text-[var(--tv-highlight)]">
                            {t("journal.backtestBadge")}
                          </span>
                        )}
                      </span>
                      <span className="tv-prose block truncate text-slate-500">
                        <span className="tv-num">{formatShortDate(trade.date)}</span>
                        {trade.strategy ? ` · ${trade.strategy}` : ""}
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span
                        className={cn(
                          "tv-figure block text-sm leading-tight",
                          be
                            ? "text-slate-300"
                            : trade.pnl >= 0
                              ? "text-emerald-400"
                              : "text-red-400",
                        )}
                      >
                        {formatPnl(trade.pnl)}
                      </span>
                      {(() => {
                        // R MESURÉ seulement : « 0.0R » pour un risque inconnu
                        // se lisait comme un trade neutre.
                        const r = measuredR(trade);
                        return (
                          <span
                            className={cn(
                              "tv-figure tv-figure-secondary block text-xs",
                              be || r === null
                                ? "text-slate-400"
                                : r >= 0
                                  ? "text-emerald-400/60"
                                  : "text-red-400/60",
                            )}
                          >
                            {r === null ? "—" : `${r.toFixed(1)}R`}
                          </span>
                        );
                      })()}
                    </span>
                  </button>
                  <FavoriteButton
                    active={isTradeFavorite(trade.id)}
                    onToggle={() => toggleTradeFavorite(trade.id)}
                    className="h-11 w-11"
                  />
                  <button
                    onClick={() => onEdit(trade)}
                    aria-label={t("common.edit")}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors active:bg-white/10 active:text-white"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })
          )}
        </div>
        <div className="md:hidden">{pager}</div>

        {/* ── Desktop: Table ── */}
        <Card
          className="dash-arrive relative isolate hidden min-h-0 flex-1 flex-col overflow-hidden md:flex"
          style={{ "--d": "0.08s" } as CSSProperties}
        >
          {/* Texture de fond du journal : une trame de points argentés,
              STATIQUE et presque invisible. Elle ne bouge pas, ne réagit pas
              au pointeur et se dessine en une seule image (animate=false) :
              juste de la matière derrière les lignes, jamais quelque chose à
              regarder. Le fond reprend la plaque de la carte (`--tv-plate-1`)
              pour se fondre dedans. */}
          <Halftone
            className="pointer-events-none absolute inset-0 -z-10 opacity-[0.15]"
            colors={["#0a0c10", "#12161b", "#1e242c", "#333b45"]}
            background="#08080a"
            animate={false}
            interactive={false}
            spacing={6}
            dotSize={0.8}
            minDot={0.2}
            frequency={1.1}
            flow={1}
            bandWidth={1.2}
            contrast={0.8}
            glow={0.1}
            fade={1}
            fadeFrom="edges"
            seed={4}
          />
          <div
            ref={tableScrollRef}
            className="journal-scroll min-h-0 flex-1 overflow-auto overscroll-contain"
          >
            <table className="w-full min-w-[880px]">
              <thead className="sticky top-0 z-10 bg-[var(--tv-plate-1)]">
                <tr className="border-b border-white/[0.06]">
                  {(["date", "symbol", "strategy", "pnl", "rMultiple"] as SortKey[]).map((key) => (
                    <th
                      key={key}
                      onClick={() => handleSort(key)}
                      className="tv-label px-4 py-2 text-left text-slate-500 cursor-pointer hover:text-slate-300 transition-colors select-none"
                    >
                      <span className="flex items-center gap-1.5">
                        {key === "pnl"
                          ? t("journal.colPnl")
                          : key === "rMultiple"
                            ? t("journal.colRR")
                            : key === "date"
                              ? t("journal.colDate")
                              : key === "symbol"
                                ? t("journal.colSymbol")
                                : t("journal.colStrategy")}
                        <SortIcon col={key} />
                      </span>
                    </th>
                  ))}
                  <th className="tv-label px-4 py-2 text-left text-slate-500">
                    {t("common.side")}
                  </th>
                  <th className="tv-label px-4 py-2 text-left text-slate-500">
                    {t("common.risk")}
                  </th>
                  <th className="tv-label px-4 py-2 text-right text-slate-500">
                    {t("common.actions")}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.04]">
                {trades.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-5 py-10 text-center">
                      <div className="text-sm font-semibold text-white mb-1">
                        {t("empty.title")}
                      </div>
                      <p className="tv-prose text-slate-500 mb-3">{t("empty.subtitle")}</p>
                    </td>
                  </tr>
                ) : filtered.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-5 py-10 text-center text-slate-600 text-sm">
                      {favoritesOnly ? t("favorites.empty") : t("common.noTradesFound")}
                    </td>
                  </tr>
                ) : (
                  shown.map((trade, i) => {
                    const be = isBreakEven(trade);
                    return (
                      <tr
                        key={trade.id}
                        className="group cursor-pointer transition-colors hover:bg-white/[0.03]"
                        onClick={() => setViewingIdx(pageStart + i)}
                      >
                        <td className="tv-num px-4 py-1.5 text-sm text-slate-300">
                          {formatShortDate(trade.date)}
                        </td>
                        <td className="px-4 py-1.5">
                          <span className="inline-flex items-center gap-2 align-middle">
                            <SymbolLogo symbol={trade.symbol} size="xs" />
                            <span className="text-sm font-bold text-white">{trade.symbol}</span>
                          </span>
                          {trade.isExample && (
                            <span className="ml-2 text-[11px] font-bold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-400 border border-amber-500/25 align-middle">
                              {t("journal.exampleBadge")}
                            </span>
                          )}
                          {trade.source === "backtest" && (
                            <Badge variant="accent" className="ml-2 align-middle">
                              {t("journal.backtestBadge")}
                            </Badge>
                          )}
                        </td>
                        <td className="px-4 py-1.5 text-sm text-slate-400">{trade.strategy}</td>
                        <td className="px-4 py-1.5">
                          <span
                            className={cn(
                              "tv-figure text-sm",
                              be
                                ? "text-slate-300"
                                : trade.pnl >= 0
                                  ? "text-emerald-400"
                                  : "text-red-400",
                            )}
                          >
                            {formatPnl(trade.pnl)}
                          </span>
                        </td>
                        <td className="px-4 py-1.5" onClick={(e) => e.stopPropagation()}>
                          {measuredR(trade) === null ? (
                            // Sans R mesuré (risque inconnu, import broker ou à
                            // relire), rien à éditer ici : le formulaire du
                            // trade garde le P&L observé et en déduit le R.
                            <span className="tv-figure text-sm text-slate-500">—</span>
                          ) : (
                            <QuickEditCell
                              value={trade.rMultiple}
                              suffix="R"
                              decimals={2}
                              disabled={be || !onQuickEdit}
                              onCommit={(v) => onQuickEdit?.(trade.id, { rMultiple: v })}
                              title={t("journal.quickEditR")}
                              className={cn(
                                "tv-figure text-sm",
                                be
                                  ? "text-slate-300"
                                  : trade.rMultiple >= 0
                                    ? "text-emerald-400"
                                    : "text-red-400",
                              )}
                            />
                          )}
                        </td>
                        <td className="px-4 py-1.5">
                          <span
                            className={cn(
                              "text-[10px] font-bold px-2 py-1 rounded-lg",
                              directionBadgeClass(trade.direction),
                            )}
                          >
                            {directionLabel(trade.direction)}
                          </span>
                        </td>
                        <td className="px-4 py-1.5" onClick={(e) => e.stopPropagation()}>
                          <QuickEditCell
                            value={trade.riskAmount}
                            prefix={currencySymbol()}
                            decimals={0}
                            min={0}
                            disabled={!onQuickEdit}
                            onCommit={(v) => onQuickEdit?.(trade.id, { riskAmount: v })}
                            title={t("journal.quickEditRisk")}
                            className="tv-figure text-sm text-slate-300"
                          />
                        </td>
                        <td className="px-4 py-1.5">
                          <div
                            className="flex items-center justify-end gap-1 opacity-60 transition-opacity group-hover:opacity-100 focus-within:opacity-100 [&:has([data-active])]:opacity-100"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <FavoriteButton
                              active={isTradeFavorite(trade.id)}
                              onToggle={() => toggleTradeFavorite(trade.id)}
                            />
                            <button
                              onClick={() => setViewingIdx(pageStart + i)}
                              aria-label={t("missed.preview")}
                              title={t("missed.preview")}
                              className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-amber-500/10 hover:text-amber-400"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => onEdit(trade)}
                              aria-label={t("common.edit")}
                              title={t("common.edit")}
                              className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-white/10 hover:text-white"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => onDelete(trade.id)}
                              aria-label={t("common.delete")}
                              title={t("common.delete")}
                              className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-red-500/10 hover:text-red-400"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          {pager}
        </Card>
      </div>

      {focused && (
        <TradeDetailModal
          trades={[focused]}
          date={focused.date}
          onClose={closeFocus}
          onDelete={(id) => {
            onDelete(id);
            closeFocus();
          }}
        />
      )}

      {viewing && viewingIdx !== null && (
        <TradeDetailModal
          trades={[viewing]}
          date={viewing.date}
          onClose={() => setViewingIdx(null)}
          onDelete={(id) => {
            onDelete(id);
            setViewingIdx(null);
          }}
          onNavigate={(dir) => {
            const next = viewingIdx + dir;
            if (next < 0 || next >= filtered.length) return;
            setViewingIdx(next);
            setPage(Math.floor(next / PAGE_SIZE) + 1);
          }}
          hasPrev={viewingIdx > 0}
          hasNext={viewingIdx < filtered.length - 1}
          positionLabel={`${viewingIdx + 1}/${filtered.length}`}
        />
      )}
    </PageContainer>
  );
}

/**
 * Cellule éditable en place — un clic, on tape, Entrée valide.
 *
 * POURQUOI PAS LA MODALE. Corriger un R mal saisi ou un risque arrondi est le
 * geste de correction le plus fréquent du journal. L'ouvrir dans le formulaire
 * complet coûte cinq clics et fait perdre le contexte de la ligne. Ici, la
 * valeur est modifiée là où elle est lue.
 *
 * `Échap` annule, la perte de focus valide (personne ne s'attend à perdre sa
 * saisie en cliquant ailleurs), et une valeur inchangée ou illisible n'écrit
 * rien — une écriture inutile ferait clignoter toutes les statistiques.
 */
function QuickEditCell({
  value,
  onCommit,
  className,
  title,
  prefix = "",
  suffix = "",
  decimals = 2,
  min,
  disabled = false,
}: {
  value: number;
  onCommit: (next: number) => void;
  className?: string;
  title?: string;
  prefix?: string;
  suffix?: string;
  decimals?: number;
  min?: number;
  disabled?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");

  const commit = () => {
    setEditing(false);
    const next = parseFloat(draft.replace(",", "."));
    if (!Number.isFinite(next)) return;
    if (min !== undefined && next < min) return;
    if (Math.abs(next - value) < 1e-9) return;
    onCommit(next);
  };

  if (disabled) {
    return (
      <span className={`tv-num ${className ?? ""}`}>
        {prefix}
        {value.toFixed(decimals)}
        {suffix}
      </span>
    );
  }

  if (editing) {
    return (
      <input
        autoFocus
        type="number"
        step="any"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
          if (e.key === "Escape") setEditing(false);
        }}
        className={cn(
          "w-20 bg-white/[0.06] border border-white/25 rounded-md px-1.5 py-0.5",
          "tv-figure text-sm text-white focus:outline-none",
        )}
      />
    );
  }

  return (
    <button
      type="button"
      title={title}
      onClick={() => {
        setDraft(String(value));
        setEditing(true);
      }}
      /* `h-8` : la cellule éditable était haute de 20px — la hauteur de son
         texte. Ce n'est pas une cible tactile, et il y en a une par ligne,
         donc deux cents sur un journal ordinaire. Le texte garde sa taille,
         c'est la zone qui s'ouvre, et le `-mx-1 -my-1` empêche la colonne de
         s'élargir pour autant. */
      className={cn(
        "tv-num",
        className,
        "-mx-1 -my-1 inline-flex h-8 items-center rounded-md px-1 text-left transition-colors",
        "hover:bg-white/[0.08] hover:ring-1 hover:ring-white/20",
        "focus:outline-none focus:ring-1 focus:ring-white/20",
      )}
    >
      {prefix}
      {value.toFixed(decimals)}
      {suffix}
    </button>
  );
}
