import { fill } from "@/shared/plural";
import { useState, useMemo, useEffect, useRef, type CSSProperties } from "react";
import { clearFocus, FOCUS_EVENT, readFocus } from "@/app/utils/navigate";
import {
  ArrowUpDown,
  Pencil,
  Trash2,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  Trash,
  Target,
  ClipboardCheck,
} from "@/shared/ui/icons";
import { Trade, isBreakEven } from "@/app/types";
import { measuredR } from "@/domain/trade";
import {
  computeStats,
  formatWinRate,
  formatPnl,
  formatShortDate,
  directionLabel,
  directionBadgeClass,
} from "@/domain/tradeCalcs";
import { exportTradesCSV } from "./exportCsv";
import { DownloadButton } from "@/shared/ui/DownloadButton";
import { cn } from "@/shared/ui/cn";
import { stripRichText } from "@/shared/richText";
import { useT } from "@/app/i18n/LanguageContext";
import { intlLocale } from "@/app/i18n/locale";
import { useTradeFilter } from "./useTradeFilter";
import { linkedFilterParts } from "./linkedFilter";
import { LinkedFilterBanner } from "./LinkedFilterBanner";
import TradeDetailModal from "./TradeDetailModal";
import { PnlFigure } from "@/app/trading/PnlFigure";
import { PnlCurve } from "@/app/trading/PnlCurve";
import { RBar } from "@/app/trading/RBar";
import { SymbolLogo } from "@/app/trading/SymbolLogo";
import {
  PageContainer,
  Button,
  EmptyState,
  PageControls,
  FilterControls,
  FilterSection,
  Kpi,
  KpiGrid,
  SelectPicker,
  JellyRadio,
  MultiPicker,
  RangePicker,
  rangeBounds,
  type RangeValue,
} from "@/shared/ui";
import "./journal.css";
import { usePageActions } from "@/app/contexts/PageActionsContext";
import { compareChronological } from "@/app/trading/tradeOrder";
import { currencySymbol } from "@/shared/currency";
import { FavoriteButton } from "@/app/features/favorites/FavoriteButton";
import { FavoriteFilterToggle } from "@/app/features/favorites/FavoriteFilterToggle";
import { useFavoriteIds } from "@/app/features/favorites/useFavoriteIds";
import { TRADE_FAVORITES_PREF } from "@/app/features/favorites/favoriteIds";
import { weekdayNames } from "@/shared/weekday";

interface JournalProps {
  trades: Trade[];
  onEdit: (trade: Trade) => void;
  /** Édition en place du R multiple ou du risque, sans ouvrir le formulaire. */
  onQuickEdit?: (id: string, patch: Partial<Pick<Trade, "riskAmount" | "rMultiple">>) => void;
  onDelete: (id: string) => void;
  onDeleteAll: () => void;
  onAdd: () => void;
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

interface StoredFilters {
  /** Setups retenus - vide : tous. (Anciennement une chaîne unique.) */
  strategies: string[];
  resultFilter: ResultFilter;
  sortKey: SortKey;
  sortDir: SortDir;
  /** Jours retenus (0 = dimanche, comme `getDay()`) - vide : tous. */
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
  // Le trade ouvert est tenu par son ID : une synchronisation ou un filtre qui
  // change la liste ne le remplace pas par son voisin.
  const [viewingId, setViewingId] = useState<string | null>(null);
  // Un trade ouvert par lien (`?trade=`) : depuis une capture, Jarvis, l'Inbox…
  const [focusId, setFocusId] = useState<string | null>(() => readFocus("trade"));
  useEffect(() => {
    const sync = () => setFocusId(readFocus("trade"));
    // Un nouveau filtre change la liste : le détail ouvert n'y correspond plus.
    const forget = () => {
      setViewingId(null);
      setFocusId(null);
      clearFocus("trade");
    };
    window.addEventListener(FOCUS_EVENT, sync);
    window.addEventListener("tv:filter", forget);
    return () => {
      window.removeEventListener(FOCUS_EVENT, sync);
      window.removeEventListener("tv:filter", forget);
    };
  }, []);
  const openId = focusId ?? viewingId;
  const closeDetail = () => {
    setViewingId(null);
    setFocusId(null);
    clearFocus("trade");
  };
  const [page, setPage] = useState(1);
  const listRef = useRef<HTMLDivElement>(null);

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
    // UTC, la veille à New York - la période perdait ou gagnait un jour.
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
  const viewing = openId ? (trades.find((tr) => tr.id === openId) ?? null) : null;
  // Un lien peut ouvrir un trade hors de la liste filtrée : pas de voisins.
  const viewingIdx = viewing ? filtered.findIndex((tr) => tr.id === viewing.id) : -1;
  useEffect(() => {
    if (page > pageCount) setPage(pageCount);
  }, [page, pageCount]);
  /** Change de page et remonte en haut de la liste. */
  const goToPage = (n: number) => {
    setPage(n);
    listRef.current?.scrollIntoView({ block: "start" });
  };

  /* LE FIL : trié par date, le journal se lit jour par jour. Un autre tri
     mélange les jours - la liste redevient alors une seule plaque, et chaque
     ligne porte sa date. Le total d'un jour compte TOUS ses trades retenus,
     même ceux de la page suivante. */
  const byDay = sortKey === "date";
  const dayTotals = useMemo(() => {
    const map = new Map<string, { pnl: number; n: number }>();
    for (const tr of filtered) {
      const d = map.get(tr.date) ?? { pnl: 0, n: 0 };
      d.pnl += tr.pnl;
      d.n += 1;
      map.set(tr.date, d);
    }
    return map;
  }, [filtered]);
  const groups = useMemo(() => {
    const out: { date: string; rows: { trade: Trade; index: number }[] }[] = [];
    shown.forEach((trade, i) => {
      const last = out[out.length - 1];
      const row = { trade, index: pageStart + i };
      if (last && (!byDay || last.date === trade.date)) last.rows.push(row);
      else out.push({ date: trade.date, rows: [row] });
    });
    return out;
  }, [shown, pageStart, byDay]);
  const maxR = useMemo(
    () => Math.max(1, ...filtered.map((tr) => Math.abs(measuredR(tr) ?? 0))),
    [filtered],
  );
  const curve = useMemo(
    () => [...filtered].sort(compareChronological).map((tr) => tr.pnl),
    [filtered],
  );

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

  const jours = useMemo(() => weekdayNames(intlLocale(lang)), [lang]);
  const linkedParts = useMemo(
    () => linkedFilterParts(deepFilter, t, jours),
    [deepFilter, t, jours],
  );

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
    setDeepFilter({});
  };

  const activeFilterCount =
    sheetFilterCount +
    (resultFilter !== "all" ? 1 : 0) +
    (searchQuery.trim() ? 1 : 0) +
    (favoritesOnly ? 1 : 0) +
    (linkedParts.length > 0 ? 1 : 0);

  /* LES SETUPS PROPOSÉS - CEUX QU'IL A TRADÉS, LES PLUS FRÉQUENTS D'ABORD.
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
     dimanche n'apparaissent que si le journal en contient - sinon ce sont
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
        <DownloadButton
          labels={{
            download: t("common.exportCsv"),
            downloading: t("common.downloading"),
            downloaded: t("common.downloaded"),
            progress: t("common.downloadProgress"),
          }}
          onDownload={async (report) => {
            // L'export local est quasi instantané : la progression suit les
            // étapes réelles (préparation, écriture du fichier, fin).
            report(0.15);
            await new Promise((r) => setTimeout(r, 140));
            exportTradesCSV(trades);
            report(0.7);
            await new Promise((r) => setTimeout(r, 180));
            report(1);
          }}
        />
        <PageControls label={t("common.more")} closeOnAction>
          {pendingReview.length > 0 && (
            <Button
              variant="subtle"
              size="sm"
              onClick={() => onEdit(pendingReview[0])}
              title={fill(t("journal.reviewPending"), { n: pendingReview.length })}
              className="border-[var(--tv-border-accent)] text-[var(--tv-accent)]"
            >
              <ClipboardCheck className="h-3.5 w-3.5" />
              <span className="tv-figure">{pendingReview.length}</span>
              <span className="sr-only md:not-sr-only md:whitespace-nowrap">
                {t("journal.reviewNow")}
              </span>
            </Button>
          )}
          {/* Le raccourci « Brokers » est retiré tant que la page est masquée
              (voir `HIDDEN_PAGES`). */}
          <Button
            variant="subtle"
            size="sm"
            onClick={onDeleteAll}
            className="text-slate-400 hover:text-red-300 hover:border-red-500/25"
          >
            <Trash className="w-3.5 h-3.5" />
            <span className="sr-only md:not-sr-only md:whitespace-nowrap">
              {t("common.deleteAll")}
            </span>
          </Button>
        </PageControls>
      </div>
    ),
    [trades, pendingReview, onEdit, onDeleteAll, t],
  );
  usePageActions(headerActions);

  /* 25 trades par page : jamais de défilement sans fin. */
  const pager =
    filtered.length > 0 ? (
      <nav className="tv-pager" aria-label={t("common.pagination")}>
        <span className="tv-pager-info tv-num">
          {pageStart + 1}-{Math.min(pageStart + PAGE_SIZE, filtered.length)} / {filtered.length}
        </span>
        <div className="tv-pager-actions">
          <button
            type="button"
            className="tv-pager-btn"
            disabled={safePage <= 1}
            onClick={() => goToPage(safePage - 1)}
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
            onClick={() => goToPage(safePage + 1)}
            aria-label={t("common.next")}
            title={t("common.next")}
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </nav>
    ) : null;

  const dayLabel = useMemo(() => {
    const weekday = new Intl.DateTimeFormat(intlLocale(lang), { weekday: "short" });
    const month = new Intl.DateTimeFormat(intlLocale(lang), { month: "short" });
    // Deux morceaux : sur téléphone, seul le mois tient sous le quantième.
    return (d: Date) => (
      <>
        {month.format(d)}
        <span className="jr-day-week"> · {weekday.format(d)}</span>
      </>
    );
  }, [lang]);
  const sortButton = (key: SortKey, label: string, className?: string) => (
    <button
      type="button"
      className={cn("jr-sort", className)}
      data-on={sortKey === key}
      aria-pressed={sortKey === key}
      onClick={() => handleSort(key)}
    >
      {label.charAt(0).toUpperCase() + label.slice(1)}
      <SortIcon col={key} />
    </button>
  );

  const renderRow = (trade: Trade, index: number) => {
    const be = isBreakEven(trade);
    const r = measuredR(trade);
    const tone = be ? "text-slate-300" : trade.pnl >= 0 ? "text-emerald-400" : "text-red-400";
    return (
      <div key={trade.id} className="jr-row group">
        <button
          type="button"
          className="jr-open py-2"
          onClick={() => setViewingId(trade.id)}
          aria-label={`${trade.symbol} ${directionLabel(trade.direction)} · ${formatShortDate(trade.date, lang)} · ${formatPnl(trade.pnl)}`}
        >
          <SymbolLogo symbol={trade.symbol} size="sm" />
          <span className="min-w-0">
            <span className="flex items-center gap-1.5">
              <span className="truncate text-sm font-semibold text-white">{trade.symbol}</span>
              <span
                className={cn(
                  "shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold leading-none",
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
            <span className="block truncate text-xs text-slate-500 md:hidden">
              {!byDay && `${formatShortDate(trade.date, lang)} · `}
              {trade.strategy}
            </span>
          </span>
        </button>
        <span className="jr-wide min-w-0 text-[13px] text-slate-400">
          <span className="truncate">{trade.strategy}</span>
        </span>
        <span className="jr-wide items-center gap-3">
          <span className="tv-num w-20 shrink-0 text-xs text-slate-500">
            {byDay ? trade.entryTime?.slice(0, 5) : formatShortDate(trade.date, lang)}
          </span>
          <RBar r={be ? null : r} max={maxR} className="flex-1 max-lg:hidden" />
        </span>
        <span className="jr-wide jr-over">
          {r === null ? (
            // Sans R mesuré (risque inconnu, import broker ou à relire), rien
            // à éditer ici : le formulaire garde le P&L observé et en déduit le R.
            <span className="tv-figure text-sm text-slate-500">-</span>
          ) : (
            <QuickEditCell
              value={trade.rMultiple}
              suffix="R"
              decimals={2}
              disabled={be || !onQuickEdit}
              onCommit={(v) => onQuickEdit?.(trade.id, { rMultiple: v })}
              title={t("journal.quickEditR")}
              className="tv-figure text-[13px] text-slate-300"
            />
          )}
        </span>
        <span className="jr-wide jr-over">
          <QuickEditCell
            value={trade.riskAmount}
            prefix={currencySymbol()}
            decimals={0}
            min={0}
            unknown={!(trade.riskAmount > 0)}
            disabled={!onQuickEdit}
            onCommit={(v) => onQuickEdit?.(trade.id, { riskAmount: v })}
            title={t("journal.quickEditRisk")}
            className="tv-figure text-[13px] text-slate-400"
          />
        </span>
        <span className="text-right">
          <span className={cn("tv-figure block text-sm font-semibold", tone)}>
            {formatPnl(trade.pnl)}
          </span>
          {/* R MESURÉ seulement : « 0.0R » pour un risque inconnu se lisait
              comme un trade neutre. */}
          {r !== null && (
            <span className="tv-figure block text-xs text-slate-500 md:hidden">
              {`${r.toFixed(1)}R`}
            </span>
          )}
        </span>
        <span className="jr-over flex items-center justify-end gap-0.5 transition-opacity md:opacity-50 md:focus-within:opacity-100 md:group-hover:opacity-100 md:[&:has([data-active])]:opacity-100">
          <FavoriteButton
            active={isTradeFavorite(trade.id)}
            onToggle={() => toggleTradeFavorite(trade.id)}
            className="max-md:h-11 max-md:w-9"
          />
          <button
            type="button"
            onClick={() => onEdit(trade)}
            aria-label={t("common.edit")}
            title={t("common.edit")}
            className="grid h-7 w-7 place-items-center rounded-lg text-slate-500 transition-colors hover:bg-white/10 hover:text-white max-md:h-11 max-md:w-9"
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
          {/* Supprimer vit dans le détail sur téléphone : un geste rare
              n'occupe pas chaque ligne. */}
          <button
            type="button"
            onClick={() => onDelete(trade.id)}
            aria-label={t("common.delete")}
            title={t("common.delete")}
            className="grid h-7 w-7 place-items-center rounded-lg text-slate-500 transition-colors hover:bg-red-500/10 hover:text-red-400 max-md:hidden"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </span>
      </div>
    );
  };

  return (
    <PageContainer>
      <div className="flex flex-col">
        <LinkedFilterBanner
          parts={linkedParts}
          count={deepLinked.length}
          onClear={() => setDeepFilter({})}
        />

        {/* LE RÉSULTAT DE LA SÉLECTION, et le chemin qui y mène. */}
        {filtered.length > 0 && (
          <section className="glass jr-hero dash-arrive">
            <div className="min-w-0">
              <PnlFigure label={t("stats.totalPnl")} value={summary.totalPnl} />
              <KpiGrid cols={4} className="-mx-2.5 mt-4">
                <Kpi label={t("stats.trades")} value={String(summary.totalTrades)} />
                <Kpi label={t("stats.winRate")} value={formatWinRate(summary)} />
                <Kpi
                  label={t("dashboard.avgRR")}
                  value={summary.avgRR === null ? "-" : `${summary.avgRR.toFixed(2)}R`}
                />
                <Kpi
                  label={t("dashboard.bestTrade")}
                  value={formatPnl(summary.bestTrade?.pnl ?? 0)}
                />
              </KpiGrid>
            </div>
            <PnlCurve
              steps={curve}
              label={`${t("stats.totalPnl")} ${formatPnl(summary.totalPnl)}`}
              className="jr-hero-curve"
            />
          </section>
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
              ...linkedParts.map((part) => part.value),
              favoritesOnly ? t("favorites.only") : "",
              period.kind === "custom"
                ? `${period.from} - ${period.to}`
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
                  ? `${period.from} - ${period.to}`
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
              <div className="max-w-full overflow-x-auto">
                <JellyRadio
                  ariaLabel={t("journal.filterResult")}
                  value={resultFilter}
                  onChange={(v) => setResultFilter(v as ResultFilter)}
                  items={(["all", "win", "loss", "be"] as const).map((v) => ({
                    value: v,
                    label: (
                      <span className="flex items-center gap-1.5">
                        {t(`common.${v}`)}
                        <span className="tabular-nums text-[10px] font-bold opacity-60">
                          {counts[v]}
                        </span>
                      </span>
                    ),
                  }))}
                  chipColor="rgba(255,255,255,0.04)"
                  activeColor="#e6fbff"
                  textColor="#94a3b8"
                  activeTextColor="#07131f"
                  size="sm"
                  gap={6}
                  radius={12}
                  swell={0.18}
                  barge={4}
                />
              </div>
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

        <div ref={listRef} className="scroll-mt-4">
          {filtered.length === 0 ? (
            trades.length === 0 ? (
              <EmptyState
                icon={<Target className="w-7 h-7" />}
                title={t("empty.title")}
                description={t("empty.subtitle")}
                action={
                  <div className="flex flex-wrap justify-center gap-2">
                    <Button
                      size="sm"
                      onClick={() => window.dispatchEvent(new Event("tv:new-trade"))}
                    >
                      {t("common.addTrade")}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => window.dispatchEvent(new Event("tv:open-import"))}
                    >
                      {t("firstRun.import")}
                    </Button>
                  </div>
                }
              />
            ) : (
              <EmptyState
                title={favoritesOnly ? t("favorites.empty") : t("common.noTradesFound")}
                action={
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setResultFilter("all");
                      setSearchQuery("");
                      resetFilters();
                    }}
                  >
                    {t("common.all")}
                  </Button>
                }
              />
            )
          ) : (
            <div className="glass jr-sheet">
              <div className="jr-head" data-days={byDay}>
                {sortButton("symbol", t("journal.colSymbol"))}
                {sortButton("strategy", t("journal.colStrategy"))}
                {sortButton("date", t("journal.colDate"))}
                {sortButton("rMultiple", "R")}
                <span className="jr-sort">{t("common.risk")}</span>
                {sortButton("pnl", t("journal.colPnl"), "justify-end")}
                <span />
              </div>
              {groups.map((group, g) => {
                const total = dayTotals.get(group.date);
                const day = new Date(`${group.date}T12:00:00`);
                return (
                  <section
                    key={group.date}
                    className="jr-day pm-item"
                    data-days={byDay}
                    style={{ "--d": `${0.08 + Math.min(g, 8) * 0.04}s` } as CSSProperties}
                  >
                    {byDay && total && (
                      <header className="jr-day-head">
                        <span className="tv-figure jr-day-num">{day.getDate()}</span>
                        <span className="jr-day-name">{dayLabel(day)}</span>
                        {/* Un seul trade : son P&L est déjà sur la ligne. */}
                        <span
                          hidden={group.rows.length < 2 || undefined}
                          className={cn(
                            "tv-figure jr-day-total",
                            total.pnl > 0
                              ? "text-emerald-400"
                              : total.pnl < 0
                                ? "text-red-400"
                                : "text-slate-300",
                          )}
                        >
                          {formatPnl(total.pnl)}
                        </span>
                      </header>
                    )}
                    <div className="jr-plate">
                      {group.rows.map(({ trade, index }) => renderRow(trade, index))}
                    </div>
                  </section>
                );
              })}
              {pager}
            </div>
          )}
        </div>
      </div>

      {viewing && (
        <TradeDetailModal
          trades={[viewing]}
          date={viewing.date}
          onClose={closeDetail}
          onDelete={(id) => {
            onDelete(id);
            closeDetail();
          }}
          onEdit={(tr) => {
            closeDetail();
            onEdit(tr);
          }}
          onNavigate={
            viewingIdx < 0
              ? undefined
              : (dir) => {
                  const next = viewingIdx + dir;
                  if (next < 0 || next >= filtered.length) return;
                  setFocusId(null);
                  clearFocus("trade");
                  setViewingId(filtered[next].id);
                  setPage(Math.floor(next / PAGE_SIZE) + 1);
                }
          }
          hasPrev={viewingIdx > 0}
          hasNext={viewingIdx >= 0 && viewingIdx < filtered.length - 1}
          positionLabel={viewingIdx < 0 ? undefined : `${viewingIdx + 1}/${filtered.length}`}
        />
      )}
    </PageContainer>
  );
}

/**
 * Cellule éditable en place - un clic, on tape, Entrée valide.
 *
 * POURQUOI PAS LA MODALE. Corriger un R mal saisi ou un risque arrondi est le
 * geste de correction le plus fréquent du journal. L'ouvrir dans le formulaire
 * complet coûte cinq clics et fait perdre le contexte de la ligne. Ici, la
 * valeur est modifiée là où elle est lue.
 *
 * `Échap` annule, la perte de focus valide (personne ne s'attend à perdre sa
 * saisie en cliquant ailleurs), et une valeur inchangée ou illisible n'écrit
 * rien - une écriture inutile ferait clignoter toutes les statistiques.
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
  unknown = false,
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
  /** Valeur jamais saisie : « - », pas « $0 » qui se lirait comme un vrai zéro. */
  unknown?: boolean;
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

  const shown = unknown ? "-" : `${prefix}${value.toFixed(decimals)}${suffix}`;

  if (disabled) {
    return <span className={`tv-num ${className ?? ""}`}>{shown}</span>;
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
        setDraft(unknown ? "" : String(value));
        setEditing(true);
      }}
      /* `h-8` : la cellule éditable était haute de 20px - la hauteur de son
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
      {shown}
    </button>
  );
}
