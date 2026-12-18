import { useEffect, useMemo, useState, useCallback, useRef, type CSSProperties } from "react";
import {
  Plus,
  Target,
  Trash2,
  Pencil,
  Eye,
  X,
  Save,
  ImagePlus,
  Loader2,
  ChevronDown,
  Camera,
  Download,
  ArrowLeft,
  ArrowRight,
  Search,
  Lightbulb,
  Flame,
} from "@/shared/ui/icons";
import { useAuth } from "@/app/contexts/AuthContext";
import { useAccounts } from "@/app/contexts/AccountContext";
import { MissedOpportunity } from "@/app/types";
import {
  loadMissedOpportunities,
  upsertMissedOpportunity,
  deleteMissedOpportunity,
  generateId,
  uploadMissedScreenshot,
  deleteScreenshot,
} from "@/app/store";
import { useScreenshotUrls } from "@/app/hooks/useScreenshotUrls";
import { ScreenshotImage } from "@/app/components/ScreenshotImage";
import { formatShortDate } from "@/domain/tradeCalcs";
import { compressImageToFile } from "@/app/utils/image";
import { cn } from "@/shared/ui/cn";
import { useT } from "@/app/i18n/LanguageContext";
import type { TKey } from "@/app/i18n/translations";
import { useToast } from "@/app/contexts/ToastContext";
import { useConfirm } from "@/app/contexts/ConfirmContext";
import Lightbox from "@/app/components/Lightbox";
import MissedSetupDetailModal from "./MissedSetupDetailModal";
import { FavoriteButton } from "@/app/features/favorites/FavoriteButton";
import { FavoriteFilterToggle } from "@/app/features/favorites/FavoriteFilterToggle";
import { useFavoriteIds } from "@/app/features/favorites/useFavoriteIds";
import { MISSED_FAVORITES_PREF } from "@/app/features/favorites/favoriteIds";
import { useRealtimeTable } from "@/app/hooks/useRealtimeTable";
import { usePreviewMode } from "@/app/features/billing/PremiumGate";
import { previewMissed } from "@/app/utils/previewTrades";
import {
  PageContainer,
  Button,
  EmptyState,
  Modal,
  Textarea,
  Input,
  DateField,
  Select,
  Kpi,
  KpiGrid,
  FormSection,
  FormLabel,
  Chip,
  CHIP_ROW,
  ChoiceGroup,
} from "@/shared/ui";
import { intlLocale } from "@/app/i18n/locale";
import { useDraftAutosave } from "@/app/hooks/useDraftAutosave";
import { useAvailableHeight } from "@/app/hooks/useAvailableHeight";
import { nsKey, readJSON, removeKey } from "@/app/utils/persistence";
import { usePageActions } from "@/app/contexts/PageActionsContext";
import { todayLocalDate } from "@/shared/calendar-date";
import { takeHandoff } from "@/app/utils/handoff";
import { missedR } from "./missedModel";
import { clearFocus, FOCUS_EVENT, readFocus } from "@/app/utils/navigate";
import {
  hypotheticalR,
  MISSED_CLASSES,
  MISSED_OUTCOMES,
  MISSED_REASONS,
  suggestedClass,
  type MissedClass,
} from "@/domain/missedSetup";
import { priceOrNull } from "@/domain/executionPlan";

/** 20 setups par page : le carnet se parcourt sans défilement sans fin. */
const MISSED_PAGE_SIZE = 20;

export const REASON_KEYS: Record<(typeof MISSED_REASONS)[number], TKey> = {
  hesitation: "missed.reason.hesitation",
  fear: "missed.reason.fear",
  not_recognized: "missed.reason.notRecognized",
  no_confirmation: "missed.reason.noConfirmation",
  outside_window: "missed.reason.outsideWindow",
  risk_constraint: "missed.reason.riskConstraint",
  daily_limit: "missed.reason.dailyLimit",
  deliberate: "missed.reason.deliberate",
};
export const CLASS_KEYS: Record<MissedClass, TKey> = {
  valid: "missed.class.valid",
  hesitation: "missed.class.hesitation",
  skipped: "missed.class.skipped",
  invalid: "missed.class.invalid",
};
export const OUTCOME_KEYS: Record<(typeof MISSED_OUTCOMES)[number], TKey> = {
  target: "missed.outcome.target",
  stop: "missed.outcome.stop",
  unknown: "missed.outcome.unknown",
};

/** Le R qui compte, ou pourquoi il ne compte pas (écarté, invalide, issue inconnue). */
function MissedRCell({ m }: { m: MissedOpportunity }) {
  const { t } = useT();
  const r = missedR(m);
  if (r !== null && r !== 0) {
    return (
      <span className="tv-missed-r">
        {r > 0 ? "+" : ""}
        {r.toFixed(1)}
        <span className="tv-missed-r-unit">R</span>
      </span>
    );
  }
  if (r === null && m.classification) {
    return (
      <span className="truncate text-xs text-slate-500">
        {m.classification === "skipped" || m.classification === "invalid"
          ? t(CLASS_KEYS[m.classification])
          : t("missed.outcome.unknown")}
      </span>
    );
  }
  return null;
}

function emptyMissed(): MissedOpportunity {
  return {
    id: generateId(),
    date: todayLocalDate(),
    symbol: "",
    reasonNotTaken: "",
    whatHappened: "",
    lessonLearned: "",
    nextTimePlan: "",
    estimatedR: 0,
    screenshots: [],
  };
}

export default function MissedOpportunities({ demo = false }: { demo?: boolean }) {
  const { user } = useAuth();
  const { activeId } = useAccounts();
  const { t, lang } = useT();
  const { toast } = useToast();
  const confirm = useConfirm();
  const [items, setItems] = useState<MissedOpportunity[]>([]);
  const [editing, setEditing] = useState<MissedOpportunity | null>(null);
  const [viewing, setViewing] = useState<MissedOpportunity | null>(null);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  // Recherche, raison et mois : la page se parcourt comme un carnet — on
  // filtre sans quitter l'écran, et le compteur dit toujours ce qui reste.
  const [query, setQuery] = useState("");
  const [reasonFilter, setReasonFilter] = useState<"all" | (typeof MISSED_REASONS)[number]>("all");
  const [monthFilter, setMonthFilter] = useState<string>("all");
  const [page, setPage] = useState(1);
  const listRef = useRef<HTMLDivElement>(null);
  const { boxRef, height } = useAvailableHeight();
  const {
    ids: favoriteMissedIds,
    isFavorite: isMissedFavorite,
    toggleFavorite: toggleMissedFavorite,
  } = useFavoriteIds(MISSED_FAVORITES_PREF);
  const [loading, setLoading] = useState(true);
  // Un setup ouvert par lien (`?missed=`) : depuis l'Inbox, Jarvis…
  const [focusId, setFocusId] = useState<string | null>(() => readFocus("missed"));
  useEffect(() => {
    const sync = () => setFocusId(readFocus("missed"));
    window.addEventListener(FOCUS_EVENT, sync);
    return () => window.removeEventListener(FOCUS_EVENT, sync);
  }, []);
  const [openIds, setOpenIds] = useState<Set<string>>(new Set());

  const toggleOpen = useCallback((id: string) => {
    setOpenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const exportCsv = useCallback(() => {
    if (items.length === 0) return;
    const headers = [
      "Date",
      "Symbol",
      "Estimated R",
      "Reason Not Taken",
      "What Happened",
      "Lesson Learned",
      "Next Time Plan",
      "Screenshots",
    ];
    const escape = (v: string | number) => {
      const s = String(v ?? "");
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const rows = items.map((m) =>
      [
        m.date,
        m.symbol,
        m.estimatedR,
        m.reasonNotTaken,
        m.whatHappened,
        m.lessonLearned,
        m.nextTimePlan,
        (m.screenshots ?? []).length,
      ]
        .map(escape)
        .join(","),
    );
    const csv = [headers.join(","), ...rows].join("\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `missed-setups-${todayLocalDate()}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }, [items]);

  // Derrière le mur d'aperçu : jeu d'exemple, aucune requête. Un état vide ne
  // vend pas une page dont l'intérêt est précisément d'être remplie.
  const preview = usePreviewMode() || demo;

  const reload = useCallback(() => {
    if (!user) return;
    loadMissedOpportunities(user.id)
      .then(setItems)
      .catch((e) => console.error(e))
      .finally(() => setLoading(false));
  }, [user?.id]);

  useEffect(() => {
    if (preview) {
      setItems(previewMissed(lang === "fr"));
      setLoading(false);
      return;
    }
    if (!user) return;
    let active = true;
    loadMissedOpportunities(user.id)
      .then((d) => {
        if (active) setItems(d);
      })
      .catch((e) => console.error(e))
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user?.id, activeId, preview, lang]);

  // Live entre appareils : un setup manqué ajouté sur le téléphone apparaît
  // ici sans rafraîchir.
  useRealtimeTable("missed_opportunities", user?.id, reload);

  // Arrivée depuis le bilan de séance : le formulaire s'ouvre déjà rempli
  // (date, symbole, R estimé par le plan, raison, leçon). Consommé une fois.
  useEffect(() => {
    if (preview) return;
    const prefill = takeHandoff("missed");
    if (prefill) setEditing({ ...emptyMissed(), ...prefill });
  }, [preview]);

  const handleSave = useCallback(
    async (m: MissedOpportunity) => {
      if (!user) return false;
      try {
        const clean: MissedOpportunity = { ...m, screenshots: m.screenshots ?? [] };
        await upsertMissedOpportunity(user.id, clean);
        setItems((prev) => {
          const exists = prev.find((x) => x.id === clean.id);
          return exists ? prev.map((x) => (x.id === clean.id ? clean : x)) : [clean, ...prev];
        });
        setEditing(null);
        return true;
      } catch (e) {
        console.error(e);
        toast(t("missed.saveFailed"), "error");
        return false;
      }
    },
    [user, t, toast],
  );

  const handleDelete = useCallback(
    async (id: string) => {
      if (!user) return;
      if (!(await confirm(t("missed.confirmDelete"), { danger: true }))) return;
      const target = items.find((x) => x.id === id);
      // Best-effort cleanup of orphaned screenshots in storage
      if (target?.screenshots?.length) {
        await Promise.all(target.screenshots.map((p) => deleteScreenshot(p).catch(() => {})));
      }
      await deleteMissedOpportunity(user.id, id);
      setItems((prev) => prev.filter((x) => x.id !== id));
    },
    [user, t, items, confirm],
  );

  // The whole point of the page in three numbers: how much edge was skipped.
  // Derived from the loaded rows — no extra query, no extra state.
  // Seuls comptent les setups valides (ou manqués par hésitation) à issue
  // connue : tout mouvement raté n'est pas de l'argent perdu (`missedR`).
  const summary = useMemo(() => {
    const counted = items.map(missedR).filter((r): r is number => r !== null);
    const totalR = counted.reduce((sum, r) => sum + r, 0);
    return {
      totalR,
      count: items.length,
      counted: counted.length,
      avgR: counted.length ? totalR / counted.length : 0,
    };
  }, [items]);

  const headerActions = useMemo(
    () => (
      <div className="flex items-center gap-2 shrink-0">
        {items.length > 0 && (
          <Button variant="subtle" size="sm" onClick={exportCsv} title={t("missed.exportCsv")}>
            <Download className="w-4 h-4" />
            <span className="hidden sm:inline">{t("missed.exportCsv")}</span>
          </Button>
        )}
        {/* `accent` et non le vert plein : cette page a sa propre action, elle
            n'a pas à emprunter le bloc vert du tableau de bord. Même forme et
            même poids que « exporter » juste à côté, la teinte de l'accent en
            plus — elle se fond dans la famille sans se perdre. */}
        <Button variant="accent" size="sm" onClick={() => setEditing(emptyMissed())}>
          <Plus className="w-4 h-4" />
          <span className="hidden sm:inline">{t("missed.log")}</span>
          <span className="sm:hidden">{t("missed.logShort")}</span>
        </Button>
      </div>
    ),

    [items.length, exportCsv, t],
  );
  usePageActions(headerActions);

  /* Les filtres de la page : recherche libre (symbole, récit, leçon), raison
     du non-passage, mois, favoris. Tout se combine ; aucun n'écrit en base. */
  const visibleItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((m) => {
      if (favoritesOnly && !favoriteMissedIds.has(m.id)) return false;
      if (reasonFilter !== "all" && m.reasonCode !== reasonFilter) return false;
      if (monthFilter !== "all" && (m.date || "").slice(0, 7) !== monthFilter) return false;
      if (!q) return true;
      const haystack = [
        m.symbol,
        m.reasonNotTaken,
        m.whatHappened,
        m.lessonLearned,
        m.nextTimePlan,
        m.reasonCode ? t(REASON_KEYS[m.reasonCode]) : "",
      ];
      return haystack.some((v) => (v || "").toLowerCase().includes(q));
    });
  }, [items, favoritesOnly, favoriteMissedIds, reasonFilter, monthFilter, query, t]);

  const filtering =
    query.trim() !== "" || reasonFilter !== "all" || monthFilter !== "all" || favoritesOnly;
  const clearFilters = () => {
    setQuery("");
    setReasonFilter("all");
    setMonthFilter("all");
    setFavoritesOnly(false);
  };

  /* LE FLUX, GROUPÉ PAR MOIS — comme les opérations d'un relevé Revolut. Les
     lignes arrivent triées de la base, mais une date modifiée à l'édition
     casserait l'ordre : on retrie une copie, sans toucher à l'état. La liste
     est PAGINÉE : 20 setups par page, pas de défilement sans fin. */
  const sortedVisible = useMemo(
    () => [...visibleItems].sort((a, b) => b.date.localeCompare(a.date)),
    [visibleItems],
  );
  const pageCount = Math.max(1, Math.ceil(sortedVisible.length / MISSED_PAGE_SIZE));
  const safePage = Math.min(page, pageCount);
  const pageStart = sortedVisible.length ? (safePage - 1) * MISSED_PAGE_SIZE : 0;
  const pageItems = useMemo(
    () => sortedVisible.slice(pageStart, pageStart + MISSED_PAGE_SIZE),
    [sortedVisible, pageStart],
  );
  useEffect(() => {
    setPage(1);
  }, [query, reasonFilter, monthFilter, favoritesOnly]);
  useEffect(() => {
    if (page > pageCount) setPage(pageCount);
  }, [page, pageCount]);
  useEffect(() => {
    listRef.current?.scrollTo({ top: 0 });
  }, [safePage]);
  const groups = useMemo(() => {
    const fmt = new Intl.DateTimeFormat(intlLocale(lang), { month: "long", year: "numeric" });
    const out: { key: string; label: string; totalR: number; items: MissedOpportunity[] }[] = [];
    for (const m of pageItems) {
      const key = (m.date || "").slice(0, 7);
      let g = out[out.length - 1];
      if (!g || g.key !== key) {
        const [y, mo] = key.split("-").map(Number);
        g = {
          key,
          label: y && mo ? fmt.format(new Date(y, mo - 1, 1)) : "—",
          totalR: 0,
          items: [],
        };
        out.push(g);
      }
      g.items.push(m);
      g.totalR += missedR(m) ?? 0;
    }
    return out;
  }, [pageItems, lang]);

  /* Tous les mois présents dans le carnet, du plus récent au plus ancien —
     le sélecteur de mois doit aussi atteindre les setups au-delà des six
     derniers mois affichés dans l'histogramme. */
  const monthOptions = useMemo(() => {
    const fmt = new Intl.DateTimeFormat(intlLocale(lang), { month: "long", year: "numeric" });
    const keys = [
      ...new Set(items.map((m) => (m.date || "").slice(0, 7)).filter((k) => k.length === 7)),
    ].sort((a, b) => b.localeCompare(a));
    return keys.map((key) => {
      const [y, mo] = key.split("-").map(Number);
      return { key, label: y && mo ? fmt.format(new Date(y, mo - 1, 1)) : key };
    });
  }, [items, lang]);

  /* La fuite principale : la raison qui a laissé le plus de R sur la table.
     C'est la seule phrase que la page doit retenir — elle transforme un
     constat (« j'ai manqué +13 R ») en levier (« surtout par hésitation »). */
  const topLeak = useMemo(() => {
    const map = new Map<string, { key: string; label: string; r: number; n: number }>();
    let total = 0;
    for (const m of items) {
      const r = missedR(m);
      if (r === null || r <= 0) continue;
      const key = m.reasonCode ?? "other";
      const label = m.reasonCode ? t(REASON_KEYS[m.reasonCode]) : t("missed.reason.other");
      const cur = map.get(key) ?? { key, label, r: 0, n: 0 };
      cur.r += r;
      cur.n += 1;
      map.set(key, cur);
      total += r;
    }
    const top = [...map.values()].sort((a, b) => b.r - a.r)[0] ?? null;
    return { top, share: top && total > 0 ? top.r / total : 0 };
  }, [items, t]);

  /* Les six derniers mois calendaires, mois courant compris : le R laissé sur
     la table, mois par mois. Calculé ici, depuis les lignes chargées — aucune
     requête. La date métier vient de `todayLocalDate()`, jamais de l'UTC. */
  const months = useMemo(() => {
    const [ty, tm] = todayLocalDate().split("-").map(Number);
    const fmt = new Intl.DateTimeFormat(intlLocale(lang), { month: "short" });
    const out: { key: string; label: string; r: number; n: number }[] = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(ty, tm - 1 - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      out.push({ key, label: fmt.format(d), r: 0, n: 0 });
    }
    for (const m of items) {
      const slot = out.find((x) => x.key === (m.date || "").slice(0, 7));
      const r = missedR(m);
      if (slot && r !== null) {
        slot.r += r;
        slot.n += 1;
      }
    }
    return out;
  }, [items, lang]);
  const maxMonthR = Math.max(0, ...months.map((x) => x.r));

  return (
    <PageContainer>
      {loading ? (
        <div className="tv-missed-list">
          {[0, 1, 2].map((i) => (
            <div key={i} className="tv-missed-row h-16 animate-pulse" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Target className="w-7 h-7" />}
          title={t("missed.empty.title")}
          description={t("missed.empty.sub")}
          action={
            <Button size="sm" onClick={() => setEditing(emptyMissed())}>
              <Plus className="w-4 h-4" /> {t("missed.log")}
            </Button>
          }
        />
      ) : (
        <div
          ref={boxRef}
          style={height ? { height } : undefined}
          className="tv-missed-workspace grid items-start gap-5 lg:grid-cols-[300px_minmax(0,1fr)] lg:items-stretch lg:gap-6"
        >
          {/* ── LA SYNTHÈSE : le coût de l'hésitation, en chiffre héros ──────
              « +13.7 R laissés sur la table » est ce qui fait de cette page un
              argument et non un carnet. Dessous, le même chiffre mois par mois,
              puis les deux cases qui le contextualisent (n et moyenne). */}
          <aside className="tv-missed-aside animate-fade-in-up min-h-0 space-y-3 lg:overflow-y-auto">
            <section className="tv-missed-hero">
              <p className="tv-set-hero-eyebrow">{t("missed.totalMissed")}</p>
              <div className="tv-missed-hero-figure">
                {summary.totalR > 0 ? "+" : ""}
                {summary.totalR.toFixed(1)}
                <span>R</span>
              </div>
              <p className="text-xs text-slate-500">
                {t("missed.countedOf")
                  .replace("{n}", String(summary.counted))
                  .replace("{total}", String(summary.count))}
              </p>
              <div className="tv-missed-bars" role="group" aria-label={t("missed.byMonth")}>
                {months.map((mo, i) => {
                  const selected = monthFilter === mo.key;
                  return (
                    <button
                      key={mo.key}
                      type="button"
                      className="tv-missed-bar-col"
                      data-active={selected}
                      aria-pressed={selected}
                      disabled={mo.n === 0}
                      title={`${mo.label} · +${mo.r.toFixed(1)}R · ${mo.n}`}
                      onClick={() => setMonthFilter((cur) => (cur === mo.key ? "all" : mo.key))}
                    >
                      <span className="tv-missed-bar-value">
                        {mo.r > 0 ? `+${mo.r.toFixed(1)}` : ""}
                      </span>
                      <span className="tv-missed-bar-track">
                        <span
                          className="tv-missed-bar"
                          data-on={selected || (monthFilter === "all" && i === months.length - 1)}
                          style={{
                            height:
                              maxMonthR > 0 && mo.r > 0
                                ? `${Math.max(6, (mo.r / maxMonthR) * 100)}%`
                                : "0%",
                          }}
                        />
                      </span>
                      <span className="tv-missed-bar-label">{mo.label}</span>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* La fuite principale : la raison qui a laissé le plus de R sur
                la table, avec sa part du total. Un chiffre, un coupable. */}
            {topLeak.top && (
              <section className="tv-missed-leak">
                <div className="flex items-center gap-2">
                  <span className="grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-[rgb(var(--tv-accent-rgb)/0.14)] text-[var(--tv-highlight)]">
                    <Flame className="h-3.5 w-3.5" aria-hidden />
                  </span>
                  <span className="tv-label text-slate-400">{t("missed.topLeak")}</span>
                </div>
                <div className="mt-2.5 flex items-baseline justify-between gap-3">
                  <span className="truncate text-sm font-semibold text-slate-100">
                    {topLeak.top.label}
                  </span>
                  <span className="tv-figure shrink-0 text-emerald-400">
                    +{topLeak.top.r.toFixed(1)}R
                  </span>
                </div>
                <span className="tv-missed-leak-bar" aria-hidden>
                  <span style={{ width: `${Math.round(topLeak.share * 100)}%` }} />
                </span>
                <div className="mt-1.5 flex items-end justify-between gap-3">
                  <p className="text-[11px] leading-relaxed text-slate-500">
                    {t("missed.topLeakSub")
                      .replace("{pct}", String(Math.round(topLeak.share * 100)))
                      .replace("{n}", String(topLeak.top.n))}
                  </p>
                  {topLeak.top.key !== "other" && (
                    <button
                      type="button"
                      onClick={() => {
                        setQuery("");
                        setMonthFilter("all");
                        setFavoritesOnly(false);
                        setReasonFilter(
                          topLeak.top!.key as "all" | (typeof MISSED_REASONS)[number],
                        );
                      }}
                      className="tv-missed-leak-cta"
                    >
                      {t("missed.seeLeak")}
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                    </button>
                  )}
                </div>
              </section>
            )}

            <KpiGrid cols={2}>
              <MissedTile label={t("missed.logged")} value={String(summary.count)} />
              <MissedTile label={t("missed.avgMissed")} value={`${summary.avgR.toFixed(1)}R`} />
            </KpiGrid>
          </aside>

          {/* ── LE FLUX : un mois, une liste groupée ─────────────────────────
              Même anatomie que les réglages : plaque à grand rayon, rangées
              séparées par un filet rentré, rien d'imbriqué. */}
          <div className="tv-missed-board animate-fade-in-up stagger-2 flex min-h-0 min-w-0 flex-col">
            <div className="tv-missed-board-head">
              <div className="tv-missed-tools">
                <div className="relative min-w-[180px] flex-1">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500"
                    aria-hidden
                  />
                  <Input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={t("missed.searchPh")}
                    aria-label={t("missed.searchPh")}
                    className="pl-9"
                  />
                </div>
                <Select
                  value={reasonFilter}
                  onChange={(e) =>
                    setReasonFilter(e.target.value as "all" | (typeof MISSED_REASONS)[number])
                  }
                  aria-label={t("missed.filterReason")}
                  className="tv-missed-select"
                >
                  <option value="all">{t("missed.allReasons")}</option>
                  {MISSED_REASONS.map((r) => (
                    <option key={r} value={r}>
                      {t(REASON_KEYS[r])}
                    </option>
                  ))}
                </Select>
                <Select
                  value={monthFilter}
                  onChange={(e) => setMonthFilter(e.target.value)}
                  aria-label={t("missed.filterMonth")}
                  className="tv-missed-select"
                >
                  <option value="all">{t("missed.allMonths")}</option>
                  {monthOptions.map((o) => (
                    <option key={o.key} value={o.key}>
                      {o.label}
                    </option>
                  ))}
                </Select>
                <FavoriteFilterToggle
                  active={favoritesOnly}
                  onToggle={() => setFavoritesOnly((v) => !v)}
                />
                {filtering && (
                  <button type="button" onClick={clearFilters} className="tv-missed-clear">
                    <X className="h-3.5 w-3.5" aria-hidden />
                    {t("missed.clearFilters")}
                  </button>
                )}
              </div>
              <p className="tv-missed-count" aria-live="polite">
                {filtering
                  ? t("missed.resultsFiltered")
                      .replace("{n}", String(visibleItems.length))
                      .replace("{total}", String(items.length))
                  : t("missed.resultsAll").replace("{n}", String(items.length))}
              </p>
            </div>
            <div ref={listRef} className="tv-missed-scroll min-h-0 flex-1 overflow-y-auto">
              {groups.length === 0 && (
                <div className="tv-missed-empty flex flex-col items-center gap-3 px-4 py-10 text-center">
                  <p className="text-xs text-slate-500">
                    {favoritesOnly &&
                    query.trim() === "" &&
                    reasonFilter === "all" &&
                    monthFilter === "all"
                      ? t("favorites.empty")
                      : t("missed.noMatch")}
                  </p>
                  <Button variant="subtle" size="sm" onClick={clearFilters}>
                    {t("missed.clearFilters")}
                  </Button>
                </div>
              )}
              {groups.map((g) => (
                <section key={g.key} className="space-y-2.5">
                  <div className="tv-missed-month">
                    <span className="truncate">{g.label}</span>
                    <span className="tv-figure shrink-0">
                      {g.items.length} · +{g.totalR.toFixed(1)}R
                    </span>
                  </div>
                  <div className="tv-missed-list">
                    {g.items.map((m, i) => {
                      const open = openIds.has(m.id);
                      return (
                        <div
                          key={m.id}
                          className="tv-missed-row pm-item"
                          style={{ "--d": `${0.06 + Math.min(i, 10) * 0.035}s` } as CSSProperties}
                          data-open={open}
                        >
                          <div
                            role="button"
                            tabIndex={0}
                            onClick={() => toggleOpen(m.id)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                toggleOpen(m.id);
                              }
                            }}
                            className="tv-missed-head"
                            aria-expanded={open}
                          >
                            {/* Le disque de l'instrument, à la place du logo
                              d'un marchand dans un relevé. */}
                            <span className="tv-missed-disc" aria-hidden>
                              {(m.symbol || "?").slice(0, 2)}
                            </span>
                            <div className="flex items-center gap-2 min-w-0 flex-1">
                              {/* Le couple symbole + date (+ la raison, en clair)
                                est la zone ÉLASTIQUE : c'est elle qui absorbe
                                la variation de longueur et tronque — jamais les
                                colonnes de droite. */}
                              <div className="flex min-w-0 flex-1 flex-col">
                                <span className="tv-figure tv-missed-sym truncate">
                                  {m.symbol || "—"}
                                </span>
                                <span className="tv-missed-sub truncate">
                                  {formatShortDate(m.date)}
                                  {m.reasonCode
                                    ? ` · ${t(REASON_KEYS[m.reasonCode])}`
                                    : m.reasonNotTaken
                                      ? ` · ${m.reasonNotTaken}`
                                      : ""}
                                </span>
                                {m.lessonLearned && (
                                  <span className="tv-missed-preview">
                                    <Lightbulb className="h-3 w-3 shrink-0" aria-hidden />
                                    <span className="min-w-0 truncate">{m.lessonLearned}</span>
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* ══ DEUX COLONNES, CHACUNE SUR SON AXE ═══════════
                              Chaque valeur occupe une case de largeur FIXE et
                              s'y aligne à droite : son bord droit tombe au même
                              pixel sur toutes les lignes, et la case reste
                              réservée même quand la valeur est absente. */}
                            <div className="flex shrink-0 items-center gap-2">
                              <span className="flex w-[64px] justify-end sm:w-[80px]">
                                <MissedRCell m={m} />
                              </span>
                              <span className="flex w-[36px] justify-end">
                                {m.screenshots && m.screenshots.length > 0 && (
                                  <span className="tv-figure inline-flex items-center gap-1 text-[11px] text-slate-500">
                                    {m.screenshots.length}
                                    <Camera className="h-3 w-3" />
                                  </span>
                                )}
                              </span>
                            </div>
                            <div
                              className="tv-missed-actions hidden shrink-0 items-center gap-0.5 sm:flex"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <FavoriteButton
                                active={isMissedFavorite(m.id)}
                                onToggle={() => toggleMissedFavorite(m.id)}
                              />
                              <button
                                onClick={() => setViewing(m)}
                                aria-label={t("missed.preview")}
                                title={t("missed.preview")}
                                className="tv-missed-act"
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => setEditing(m)}
                                aria-label={t("common.edit")}
                                title={t("common.edit")}
                                className="tv-missed-act"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => handleDelete(m.id)}
                                aria-label={t("common.delete")}
                                title={t("common.delete")}
                                className="tv-missed-act"
                                data-danger
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <ChevronDown
                              className={cn(
                                "h-4 w-4 shrink-0 text-slate-500 transition-transform",
                                open && "rotate-180",
                              )}
                              aria-hidden
                            />
                          </div>
                          {open && (
                            <div className="tv-missed-detail animate-fade-in">
                              <div className="grid grid-cols-1 gap-x-6 gap-y-3.5 md:grid-cols-2">
                                <Field
                                  label={t("missed.card.why")}
                                  value={m.reasonNotTaken}
                                  tone="red"
                                />
                                <Field
                                  label={t("missed.card.what")}
                                  value={m.whatHappened}
                                  tone="amber"
                                />
                                <Field
                                  label={t("missed.card.lesson")}
                                  value={m.lessonLearned}
                                  tone="blue"
                                />
                                <Field
                                  label={t("missed.card.next")}
                                  value={m.nextTimePlan}
                                  tone="emerald"
                                />
                              </div>
                              {m.screenshots && m.screenshots.length > 0 && (
                                <div className="mt-4">
                                  <ScreenshotsView paths={m.screenshots} />
                                </div>
                              )}
                              {/* Sur téléphone, les actions vivent ici, à pleine
                                taille tactile : la ligne garde sa place pour
                                l'instrument et le R. */}
                              <div className="mt-4 flex flex-wrap gap-2 sm:hidden">
                                <FavoriteButton
                                  active={isMissedFavorite(m.id)}
                                  onToggle={() => toggleMissedFavorite(m.id)}
                                  size="md"
                                  withLabel
                                  className="border border-white/[0.06] bg-white/[0.04]"
                                />
                                <Button variant="subtle" size="sm" onClick={() => setViewing(m)}>
                                  <Eye className="h-3.5 w-3.5" />
                                  {t("missed.preview")}
                                </Button>
                                <Button variant="subtle" size="sm" onClick={() => setEditing(m)}>
                                  <Pencil className="h-3.5 w-3.5" />
                                  {t("common.edit")}
                                </Button>
                                <Button
                                  variant="danger"
                                  size="sm"
                                  onClick={() => handleDelete(m.id)}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                  {t("common.delete")}
                                </Button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
            {visibleItems.length > 0 && (
              <nav className="tv-pager" aria-label={t("common.pagination")}>
                <span className="tv-pager-info tv-num">
                  {pageStart + 1}–{Math.min(pageStart + MISSED_PAGE_SIZE, sortedVisible.length)} /{" "}
                  {sortedVisible.length}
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
                    <ArrowLeft className="h-4 w-4" />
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
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </div>
              </nav>
            )}
          </div>
        </div>
      )}

      {viewing && <MissedSetupDetailModal missed={viewing} onClose={() => setViewing(null)} />}
      {!viewing && focusId && items.some((x) => x.id === focusId) && (
        <MissedSetupDetailModal
          missed={items.find((x) => x.id === focusId)!}
          onClose={() => {
            setFocusId(null);
            clearFocus("missed");
          }}
        />
      )}

      {editing && (
        <MissedEditor
          value={editing}
          onClose={() => {
            setEditing(null);
          }}
          onSave={handleSave}
        />
      )}
    </PageContainer>
  );
}

/** Three flat tiles above the list — same visual weight as the Journal summary
 *  so both "list" pages of the product read the same way.
 *
 *  Elles redessinaient la case à la main : même plaque, même liseré, même
 *  rembourrage que `.tv-kpi`, écrits une deuxième fois. C'est `Kpi` — donc les
 *  deux pages de liste ne se ressemblent plus par coïncidence, elles portent
 *  la même primitive. */
function MissedTile({ label, value }: { label: string; value: string }) {
  return <Kpi label={label} value={value} />;
}

function Field({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone: "red" | "amber" | "blue" | "emerald";
}) {
  // La couleur de la catégorie tient dans une pastille, pas dans un cadre :
  // la fiche dépliée reste à plat, sans boîte dans la boîte.
  const dots: Record<string, string> = {
    red: "var(--tv-chart-red)",
    amber: "var(--tv-warning)",
    blue: "var(--tv-highlight)",
    emerald: "var(--tv-chart-green)",
  };
  return (
    <div className="tv-missed-field" data-tone={tone}>
      <div className="tv-label mb-1 flex items-center gap-1.5 text-slate-400">
        <span className="tv-trade-req" style={{ background: dots[tone] }} aria-hidden />
        {label}
      </div>
      <div className="whitespace-pre-wrap text-[13px] leading-relaxed text-slate-200">
        {value || <span className="text-slate-600">—</span>}
      </div>
    </div>
  );
}

export function ScreenshotsView({
  paths,
  onRemove,
  onReorder,
  size = "sm",
}: {
  paths: string[];
  onRemove?: (p: string) => void;
  /** Fourni = les captures deviennent réordonnables (glisser-déposer + flèches). */
  onReorder?: (from: number, to: number) => void;
  size?: "sm" | "lg";
}) {
  const { t } = useT();
  // Batched + cached signed-URL resolution shared with the trade modals.
  const urls = useScreenshotUrls(paths);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const dragIndex = useRef<number | null>(null);

  return (
    <>
      <div
        className={cn(
          "grid gap-2",
          size === "lg" ? "grid-cols-2 sm:grid-cols-3 gap-3" : "grid-cols-3",
        )}
      >
        {paths.map((p, i) => (
          <div
            key={p}
            draggable={!!onReorder}
            onDragStart={() => {
              dragIndex.current = i;
            }}
            onDragOver={(e) => {
              if (onReorder) e.preventDefault();
            }}
            onDrop={(e) => {
              if (!onReorder) return;
              e.preventDefault();
              if (dragIndex.current !== null) onReorder(dragIndex.current, i);
              dragIndex.current = null;
            }}
            onDragEnd={() => {
              dragIndex.current = null;
            }}
            className={cn(
              "relative group aspect-video overflow-hidden bg-white/[0.04] border border-white/[0.08] hover:border-cyan-500/30 transition",
              onReorder && "cursor-grab active:cursor-grabbing",
              size === "lg" ? "rounded-2xl shadow-lg shadow-black/20" : "rounded-xl",
            )}
          >
            <button
              type="button"
              onClick={() => setLightboxIndex(i)}
              className="block w-full h-full"
            >
              <ScreenshotImage
                path={p}
                url={urls[p] ?? ""}
                alt=""
                boxClassName="w-full h-full"
                className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
              />
              <div className="absolute inset-0 bg-black/0 group-hover:bg-black/30 transition-colors flex items-center justify-center">
                <span
                  className={cn(
                    "opacity-0 group-hover:opacity-100 transition-opacity text-white font-semibold bg-black/60 rounded-md",
                    size === "lg" ? "text-xs px-2.5 py-1" : "text-[10px] px-1.5 py-0.5",
                  )}
                >
                  {t("common.view")}
                </span>
              </div>
              {size === "lg" && (
                <span className="tv-num absolute bottom-1.5 right-1.5 text-[10px] font-bold text-white/80 bg-black/60 px-1.5 py-0.5 rounded-md">
                  {i + 1}/{paths.length}
                </span>
              )}
            </button>
            {onReorder && paths.length > 1 && (
              <div className="absolute inset-x-0 bottom-0 flex justify-between bg-black/60 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                <button
                  type="button"
                  disabled={i === 0}
                  onClick={() => onReorder(i, i - 1)}
                  aria-label={t("trade.moveScreenshotLeft")}
                  className="flex-1 py-1 grid place-items-center text-white disabled:opacity-25"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={i === paths.length - 1}
                  onClick={() => onReorder(i, i + 1)}
                  aria-label={t("trade.moveScreenshotRight")}
                  className="flex-1 py-1 grid place-items-center text-white disabled:opacity-25"
                >
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
            {onRemove && (
              <button
                type="button"
                onClick={() => onRemove(p)}
                className="absolute top-1.5 right-1.5 w-7 h-7 rounded-full bg-black/70 hover:bg-red-500/80 text-white flex items-center justify-center backdrop-blur"
                aria-label={t("common.remove")}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        ))}
      </div>
      {lightboxIndex !== null && (
        <Lightbox
          paths={paths}
          index={lightboxIndex}
          onClose={() => setLightboxIndex(null)}
          onIndexChange={setLightboxIndex}
        />
      )}
    </>
  );
}

export function MissedEditor({
  value,
  onClose,
  onSave,
}: {
  value: MissedOpportunity;
  onClose: () => void;
  onSave: (m: MissedOpportunity) => void | Promise<boolean | void>;
}) {
  const { user } = useAuth();
  const { t, lang } = useT();
  const { toast } = useToast();
  // Même filet que la popup de trade : ce qui est écrit ici survit à un clic
  // à côté, à une coupure ou à un onglet fermé.
  const draftKey = nsKey(user?.id, `draft.missed.${value.id}`);
  const [m, setM] = useState<MissedOpportunity>(() => {
    const pending = readJSON<Partial<MissedOpportunity> | null>(draftKey, null);
    return pending ? { ...value, ...pending, screenshots: value.screenshots ?? [] } : value;
  });
  const savedRef = useRef(false);
  const initial = useRef<string | null>(null);
  const body = useMemo(() => {
    const { screenshots: _omit, ...rest } = m;
    void _omit;
    return JSON.stringify(rest);
  }, [m]);
  if (initial.current === null) initial.current = body;
  const dirty = body !== initial.current;

  useDraftAutosave(draftKey, m, {
    dirty,
    omit: ["screenshots"],
    guard: () => !savedRef.current,
  });

  const reorderShots = useCallback((from: number, to: number) => {
    setM((prev) => {
      const shots = [...(prev.screenshots ?? [])];
      if (to < 0 || to >= shots.length || from === to) return prev;
      const [moved] = shots.splice(from, 1);
      shots.splice(to, 0, moved);
      return { ...prev, screenshots: shots };
    });
  }, []);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const set = <K extends keyof MissedOpportunity>(k: K, v: MissedOpportunity[K]) =>
    setM((p) => ({ ...p, [k]: v }));

  const handleFiles = useCallback(
    async (files: FileList | File[] | null) => {
      if (!files || !user) return;
      const current = m.screenshots ?? [];
      const slots = 3 - current.length;
      if (slots <= 0) {
        toast(t("missed.maxImages"), "info");
        return;
      }
      const picks = Array.from(files)
        .filter((f) => f.type.startsWith("image/"))
        .slice(0, slots);
      if (picks.length === 0) return;
      setUploading(true);
      try {
        const uploaded: string[] = [];
        for (const f of picks) {
          // Compress client-side first: high-DPI PNGs routinely exceed the 8 MB
          // storage limit and would fail. JPEG output stays well under it.
          const compressed = await compressImageToFile(f);
          const path = await uploadMissedScreenshot(user.id, compressed);
          uploaded.push(path);
        }
        setM((prev) => ({ ...prev, screenshots: [...(prev.screenshots ?? []), ...uploaded] }));
      } catch (e) {
        console.error(e);
        toast(t("missed.uploadFailed"), "error");
      } finally {
        setUploading(false);
        if (fileRef.current) fileRef.current.value = "";
      }
    },
    [user, m.screenshots, t, toast],
  );

  const removeShot = useCallback((path: string) => {
    setM((prev) => ({ ...prev, screenshots: (prev.screenshots ?? []).filter((p) => p !== path) }));
    deleteScreenshot(path).catch(() => {});
  }, []);

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const files = Array.from(items)
        .filter((it) => it.type.startsWith("image/"))
        .map((it) => it.getAsFile())
        .filter((f): f is File => !!f);
      if (files.length === 0) return;
      e.preventDefault();
      handleFiles(files);
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [handleFiles]);

  /* Les mêmes repères que la saisie d'un trade : sections numérotées qui se
     cochent, pastilles de couleur reprises de la fiche (rouge « pourquoi »,
     ambre « ce qui s'est passé », menthe « leçon », vert « la prochaine
     fois »), chiffres dans la police du calendrier. */
  // Le R se CALCULE dès que les niveaux et l'issue sont connus ; sinon le
  // trader peut le déclarer. Ce qui part en base est le R qui compte.
  const levels = {
    direction: m.direction ?? null,
    entry: m.entryPrice ?? null,
    stop: m.stopPrice ?? null,
    target: m.targetPrice ?? null,
  };
  const computedR = hypotheticalR(levels, m.outcome ?? null);
  const counts = m.classification !== "skipped" && m.classification !== "invalid";
  const r = counts ? (computedR ?? (Number(m.estimatedR) || 0)) : 0;
  const tone = r > 0 ? "up" : r < 0 ? "down" : "flat";
  const setupDone = m.symbol.trim() !== "" && !!m.date;
  const storyDone = !!m.reasonCode || m.reasonNotTaken.trim() !== "";
  // La classe suit la raison tant que le trader ne l'a pas choisie lui-même.
  const [classTouched, setClassTouched] = useState(() => !!value.classification);
  const priceInput = (key: "entryPrice" | "stopPrice" | "targetPrice", label: TKey) => (
    <label className="block min-w-0">
      <FormLabel>{t(label)}</FormLabel>
      <Input
        type="number"
        step="any"
        min="0"
        inputMode="decimal"
        value={m[key] ?? ""}
        onChange={(e) => set(key, priceOrNull(e.target.value))}
        placeholder="—"
        className="tv-figure"
      />
    </label>
  );
  const lessonDone = m.lessonLearned.trim() !== "" && m.nextTimePlan.trim() !== "";
  const shots = m.screenshots ?? [];

  return (
    <Modal
      open
      onClose={onClose}
      // Une saisie en cours ne se referme pas sur un clic à côté.
      closeOnBackdrop={!dirty}
      className="tv-trade-modal tv-compact-form relative flex max-h-[min(92dvh,760px)] flex-col overflow-hidden md:max-w-2xl"
      labelledBy="missed-editor-title"
    >
      <div className="tv-trade-stripe" data-tone={tone} aria-hidden />
      <header className="flex shrink-0 items-center gap-2.5 border-b border-[var(--tv-border)] px-4 py-2.5 sm:px-5">
        <span className="tv-trade-pill tv-missed-pill">
          <Target className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="missed-editor-title" className="tv-title leading-tight">
            {t("missed.modalTitle")}
          </h2>
          <p className="tv-row-label truncate">
            {m.symbol ? `${m.symbol} · ` : ""}
            {t("missed.editorHint")}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t("common.close")}
          className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-slate-400 transition-colors hover:bg-white/5 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </header>
      <div className="tv-trade-form min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 py-3 sm:px-5">
        {/* 1 — LE SETUP */}
        <FormSection n={1} title={t("missed.secSetup")} done={setupDone}>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            <div className="col-span-2 min-w-0 sm:col-span-1">
              <FormLabel ok={!!m.date}>{t("missed.field.date")}</FormLabel>
              <DateField
                value={m.date}
                onChange={(v) => set("date", v)}
                locale={intlLocale(lang)}
                todayLabel={t("common.today")}
                aria-label={t("missed.field.date")}
              />
            </div>
            <label className="block min-w-0">
              <FormLabel ok={m.symbol.trim() !== ""}>{t("missed.field.symbol")}</FormLabel>
              <Input
                value={m.symbol}
                onChange={(e) => set("symbol", e.target.value.toUpperCase())}
                placeholder="ES"
                className="tv-figure"
              />
            </label>
            <div className="min-w-0">
              <FormLabel>{t("missed.field.direction")}</FormLabel>
              <ChoiceGroup<"long" | "short">
                label={t("missed.field.direction")}
                value={m.direction ?? null}
                options={[
                  { value: "long", label: t("common.long") },
                  { value: "short", label: t("common.short") },
                ]}
                onChange={(v) => set("direction", m.direction === v ? null : v)}
              />
            </div>
          </div>
          <div className="mt-2.5 grid grid-cols-3 gap-2.5">
            {priceInput("entryPrice", "missed.field.entry")}
            {priceInput("stopPrice", "missed.field.stop")}
            {priceInput("targetPrice", "missed.field.target")}
          </div>
        </FormSection>

        {/* POURQUOI PAS PRIS — en un geste, puis ce que ça vaut */}
        <FormSection n={2} title={t("missed.secWhy")} done={storyDone}>
          <div className={CHIP_ROW}>
            {MISSED_REASONS.map((reason) => (
              <Chip
                key={reason}
                selected={m.reasonCode === reason}
                onClick={() =>
                  setM((p) => {
                    const next = p.reasonCode === reason ? null : reason;
                    return {
                      ...p,
                      reasonCode: next,
                      classification:
                        classTouched || !next ? p.classification : suggestedClass(next),
                    };
                  })
                }
              >
                {t(REASON_KEYS[reason])}
              </Chip>
            ))}
          </div>
          <div className="mt-2.5 grid gap-2.5 sm:grid-cols-2">
            <div className="min-w-0">
              <FormLabel>{t("missed.field.class")}</FormLabel>
              <ChoiceGroup<MissedClass>
                label={t("missed.field.class")}
                value={m.classification ?? null}
                options={MISSED_CLASSES.map((c) => ({ value: c, label: t(CLASS_KEYS[c]) }))}
                onChange={(c) => {
                  setClassTouched(true);
                  set("classification", c);
                }}
              />
            </div>
            <div className="min-w-0">
              <FormLabel>{t("missed.field.outcome")}</FormLabel>
              <ChoiceGroup<(typeof MISSED_OUTCOMES)[number]>
                label={t("missed.field.outcome")}
                value={m.outcome ?? null}
                options={MISSED_OUTCOMES.map((o) => ({ value: o, label: t(OUTCOME_KEYS[o]) }))}
                onChange={(o) => set("outcome", o)}
              />
            </div>
          </div>
          <div className="tv-trade-strip mt-2.5 flex-wrap gap-x-3 text-[12px] text-slate-400">
            {!counts ? (
              <span>{t("missed.notCounted")}</span>
            ) : computedR !== null ? (
              <span>
                {t("missed.computedR")}{" "}
                <span className="tv-figure text-slate-100">
                  {computedR > 0 ? "+" : ""}
                  {computedR.toFixed(2)}R
                </span>
              </span>
            ) : (
              <label className="flex min-w-0 flex-1 items-center gap-2">
                <span className="shrink-0">{t("missed.field.estR")}</span>
                <Input
                  type="number"
                  step="0.1"
                  inputMode="decimal"
                  value={String(m.estimatedR)}
                  onChange={(e) => set("estimatedR", Number(e.target.value) || 0)}
                  className="tv-figure tv-trade-pnl-input max-w-[8rem]"
                  data-tone={tone}
                />
              </label>
            )}
          </div>
        </FormSection>

        {/* 3 — CE QUI S'EST PASSÉ */}
        <FormSection
          n={3}
          title={t("missed.secStory")}
          done={m.reasonNotTaken.trim() !== "" || m.whatHappened.trim() !== ""}
        >
          <div className="grid gap-2.5 sm:grid-cols-2">
            <label className="block min-w-0">
              <FormLabel dot="var(--tv-chart-red)">{t("missed.field.why")}</FormLabel>
              <Textarea
                value={m.reasonNotTaken}
                onChange={(e) => set("reasonNotTaken", e.target.value)}
                placeholder={t("missed.field.whyPh")}
                rows={2}
              />
            </label>
            <label className="block min-w-0">
              <FormLabel dot="var(--tv-warning)">{t("missed.field.what")}</FormLabel>
              <Textarea
                value={m.whatHappened}
                onChange={(e) => set("whatHappened", e.target.value)}
                placeholder={t("missed.field.whatPh")}
                rows={2}
              />
            </label>
          </div>
        </FormSection>

        {/* 4 — LA LEÇON */}
        <FormSection n={4} title={t("missed.secLesson")} done={lessonDone}>
          <div className="grid gap-2.5 sm:grid-cols-2">
            <label className="block min-w-0">
              <FormLabel dot="var(--tv-highlight)">{t("missed.field.lesson")}</FormLabel>
              <Textarea
                value={m.lessonLearned}
                onChange={(e) => set("lessonLearned", e.target.value)}
                placeholder={t("missed.field.lessonPh")}
                rows={2}
              />
            </label>
            <label className="block min-w-0">
              <FormLabel dot="var(--tv-chart-green)">{t("missed.field.next")}</FormLabel>
              <Textarea
                value={m.nextTimePlan}
                onChange={(e) => set("nextTimePlan", e.target.value)}
                placeholder={t("missed.field.nextPh")}
                rows={2}
              />
            </label>
          </div>
        </FormSection>

        {/* 5 — CAPTURES */}
        <FormSection n={5} title={t("missed.field.screenshots")} done={shots.length > 0}>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <span className="tv-figure text-[11px] text-slate-500">{shots.length}/3</span>
            <span className="text-[11px] text-slate-500">
              {t("missed.field.screenshotsHint")}
              <span className="hidden sm:inline"> · {t("common.pasteHint")}</span>
            </span>
          </div>
          {shots.length > 0 && (
            <ScreenshotsView paths={shots} onRemove={removeShot} onReorder={reorderShots} />
          )}
          {shots.length < 3 && (
            <>
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                multiple
                className="hidden"
                onChange={(e) => handleFiles(e.target.files)}
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={uploading}
                className="tv-trade-drop h-11 w-full flex-row gap-2 text-[12px] disabled:opacity-50"
              >
                {uploading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> {t("missed.uploading")}
                  </>
                ) : (
                  <>
                    <ImagePlus className="h-4 w-4" /> {t("missed.addImage")}
                  </>
                )}
              </button>
            </>
          )}
        </FormSection>
      </div>
      <footer className="flex shrink-0 items-center gap-2 border-t border-[var(--tv-border)] bg-[var(--tv-plate-1)] px-4 py-2.5 sm:px-5">
        <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden text-[12px] text-slate-500">
          {m.symbol ? (
            <>
              <span className="tv-figure shrink-0 text-white">{m.symbol}</span>
              <span
                className="tv-figure tv-trade-recap-pnl shrink-0 text-[0.875rem]"
                data-tone={tone}
              >
                {r > 0 ? "+" : ""}
                {r.toFixed(1)}R
              </span>
            </>
          ) : (
            <span className="truncate">{t("missed.fillRequired")}</span>
          )}
        </div>
        <Button variant="ghost" onClick={onClose} className="shrink-0">
          {t("common.cancel")}
        </Button>
        <Button
          variant="entry"
          onClick={() => {
            // Enregistré : le brouillon a fait son office.
            savedRef.current = true;
            removeKey(draftKey);
            // Ce qui part en base est le R qui COMPTE : 0 pour un setup écarté
            // ou invalide, le R calculé quand les niveaux et l'issue le permettent.
            const saved = { ...m, estimatedR: r };
            void Promise.resolve(onSave(saved));
          }}
          disabled={uploading || !setupDone}
          className="shrink-0"
        >
          <Save className="h-4 w-4" /> {t("common.save")}
        </Button>
      </footer>
    </Modal>
  );
}
