import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ShieldCheck } from "@/shared/ui/icons";
import { useT } from "@/app/i18n/LanguageContext";
import { cn } from "@/shared/ui/cn";
import { PageContainer, MultiPicker, SelectPicker } from "@/shared/ui";
import { usePageActions } from "@/app/contexts/PageActionsContext";
import { PageLoader } from "@/app/shell/PageTransition";
import { useEconomicCalendar } from "./useEconomicCalendar";
import type { CalendarEvent, EventImpact } from "@/modules/economic-calendar";
import type { TKey } from "@/app/i18n/translations";
import { startOfWeek, addDays, isoDate } from "./economicEvents";
import { useAuth } from "@/app/contexts/AuthContext";
import { loadUserPref, saveUserPref, USER_PREFS_EVENT } from "@/app/utils/userPrefs";
import { flagOf } from "./macroRegions";
import NewsGlobe from "./NewsGlobe";
import NewsFeed, { IMPACT_KEYS, type FeedDay } from "./NewsFeed";

const IMPACTS: EventImpact[] = ["high", "medium", "low"];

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

const LIVE_WINDOW_MS = 15 * 60_000;

function statusOf(event: CalendarEvent, now: number): "past" | "live" | "upcoming" {
  const start = new Date(event.startsAt).getTime();
  if (now >= start + LIVE_WINDOW_MS) return "past";
  if (now >= start) return "live";
  return "upcoming";
}

function useNow(fast: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), fast ? 5_000 : 60_000);
    return () => clearInterval(id);
  }, [fast]);
  return now;
}

/**
 * Le compte a rebours jusqu'au prochain evenement.
 *
 * `j` est l'abreviation FRANCAISE de « jour ». Elle etait ecrite en dur dans
 * une interface dont la langue par defaut est l'anglais : un anglophone
 * lisait « 1j 17h ». Les trois autres unites (h, m, s) sont identiques dans
 * les deux langues, ce qui explique que le defaut soit passe inapercu — seul
 * le premier palier, celui qui ne s'affiche qu'au-dela de 24 heures, trahit
 * la langue.
 *
 * Le suffixe vient donc du dictionnaire. Trouve en relisant une capture
 * destinee a la vitrine, exactement comme les libelles de filtres avant lui.
 */
function formatCountdown(ms: number, jour: string): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(total / 86_400);
  const hours = Math.floor((total % 86_400) / 3_600);
  const minutes = Math.floor((total % 3_600) / 60);
  const seconds = total % 60;
  if (days > 0) return `${days}${jour} ${hours}h`;
  if (hours > 0) return `${hours}h ${String(minutes).padStart(2, "0")}m`;
  if (minutes > 0) return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
  return `${seconds}s`;
}

function relativeFreshness(iso: string | null, t: (k: TKey) => string): string | null {
  if (!iso) return null;
  const delta = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(delta)) return null;
  const minutes = Math.floor(delta / 60_000);
  if (minutes < 1) return t("news.justNow");
  if (minutes < 60) return t("news.minutesAgo").replace("{value}", String(minutes));
  return t("news.hoursAgo").replace("{value}", String(Math.floor(minutes / 60)));
}

const IMPACT_ORDER: Record<EventImpact, number> = { high: 0, medium: 1, low: 2, holiday: 3 };

/** Le filtre de date : un jour, ou une semaine entière. */
type DatePreset = "today" | "tomorrow" | "week" | "nextweek";
const DATE_PRESETS: DatePreset[] = ["today", "tomorrow", "week", "nextweek"];
const DATE_KEYS: Record<DatePreset, TKey> = {
  today: "news.today",
  tomorrow: "news.tomorrow",
  week: "news.thisWeek",
  nextweek: "news.nextWeek",
};

/* LES FILTRES SONT DURABLES : ils vivent dans les préférences du COMPTE
   (`user_preferences`, synchronisées en direct), pas dans l'état de la page.
   Fermer le site, changer d'appareil ou se reconnecter les retrouve tels
   quels. La clé garde son nom (`dayPreset`) : l'ancien choix « tout » se
   relit comme « cette semaine ». */
const FILTERS_PREF_KEY = "news.filters.v1";
interface SavedFilters {
  impacts: EventImpact[];
  currencies: string[];
  dayPreset: DatePreset;
}
function readSaved(raw: unknown): SavedFilters | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Partial<SavedFilters>;
  return {
    impacts: Array.isArray(r.impacts)
      ? r.impacts.filter((i): i is EventImpact => i in IMPACT_ORDER)
      : [],
    currencies: Array.isArray(r.currencies)
      ? r.currencies.filter((c): c is string => typeof c === "string")
      : [],
    dayPreset: DATE_PRESETS.includes(r.dayPreset as DatePreset)
      ? (r.dayPreset as DatePreset)
      : "week",
  };
}

/**
 * LE CALENDRIER ÉCONOMIQUE — la Terre à gauche, le fil à droite.
 *
 * Trois filtres, pas un de plus : l'importance, les devises, la date. Le
 * globe et le fil lisent les mêmes publications filtrées ; survoler une ligne
 * envoie la Terre sur sa région, un clic l'y garde. Sans geste, elle suit la
 * publication en direct, sinon la prochaine.
 */
export default function EconomicNews() {
  const { t, lang } = useT();
  const { user } = useAuth();
  const locale = LOCALE_MAP[lang] || "en-US";
  const timeZone = useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone, []);

  const [currencyFilter, setCurrencyFilter] = useState<Set<string>>(new Set());
  const [impactFilter, setImpactFilter] = useState<Set<EventImpact>>(new Set());
  // Par défaut la SEMAINE : « aujourd'hui » seul paraît vide les jours calmes
  // (et le week-end), ce qui se lisait comme une panne.
  const [datePreset, setDatePreset] = useState<DatePreset>("week");
  // Tant que les filtres enregistrés ne sont pas relus, le fil n'est pas
  // montré : il apparaîtrait d'abord non filtré, puis sauterait.
  const [prefsReady, setPrefsReady] = useState(!user?.id);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [pinnedId, setPinnedId] = useState<string | null>(null);

  /* Relecture des filtres enregistrés — au montage, puis quand ils changent
     sur un autre appareil. */
  useEffect(() => {
    if (!user?.id) {
      setPrefsReady(true);
      return;
    }
    let alive = true;
    const apply = () =>
      loadUserPref<unknown>(user.id, FILTERS_PREF_KEY)
        .then((raw) => {
          if (!alive) return;
          const saved = readSaved(raw);
          if (saved) {
            setImpactFilter(new Set(saved.impacts));
            setCurrencyFilter(new Set(saved.currencies));
            setDatePreset(saved.dayPreset);
          }
        })
        .catch(() => {})
        .finally(() => alive && setPrefsReady(true));
    void apply();
    const onRemote = (e: Event) => {
      if ((e as CustomEvent<{ userId?: string }>).detail?.userId === user.id) void apply();
    };
    window.addEventListener(USER_PREFS_EVENT, onRemote);
    return () => {
      alive = false;
      window.removeEventListener(USER_PREFS_EVENT, onRemote);
    };
  }, [user?.id]);

  /* Chaque choix est enregistré (le module regroupe les écritures). */
  const persist = (next: Partial<SavedFilters>) => {
    if (!user?.id) return;
    saveUserPref(user.id, FILTERS_PREF_KEY, {
      impacts: Array.from(next.impacts ?? impactFilter),
      currencies: Array.from(next.currencies ?? currencyFilter),
      dayPreset: next.dayPreset ?? datePreset,
    } satisfies SavedFilters);
  };
  const changeImpacts = (v: EventImpact[]) => {
    setImpactFilter(new Set(v));
    persist({ impacts: v });
  };
  const changeCurrencies = (v: string[]) => {
    setCurrencyFilter(new Set(v));
    persist({ currencies: v });
  };
  const changeDate = (v: DatePreset) => {
    setDatePreset(v);
    setPinnedId(null);
    persist({ dayPreset: v });
  };
  const resetFilters = () => {
    setImpactFilter(new Set());
    setCurrencyFilter(new Set());
    setDatePreset("week");
    persist({ impacts: [], currencies: [], dayPreset: "week" });
  };

  /* La semaine à charger suit le filtre de date : « demain » un samedi
     tombe déjà dans la semaine suivante. */
  const todayIso = isoDate(new Date());
  const tomorrowIso = isoDate(addDays(new Date(), 1));
  const weekStart = useMemo(() => {
    const base = new Date();
    if (datePreset === "nextweek") return addDays(startOfWeek(base), 7);
    if (datePreset === "tomorrow") return startOfWeek(addDays(base, 1));
    return startOfWeek(base);
    // `todayIso` : la semaine se recalcule au changement de jour.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datePreset, todayIso]);

  const { events, loading, isFallback, lastSuccessAt, stale } = useEconomicCalendar(weekStart);

  const hasImminent = useMemo(() => {
    const now = Date.now();
    return events.some((e) => {
      const delta = new Date(e.startsAt).getTime() - now;
      return delta > -LIVE_WINDOW_MS && delta < 3_600_000;
    });
  }, [events]);
  const now = useNow(hasImminent);

  const availableCurrencies = useMemo(
    () => [...new Set([...events.map((e) => e.currency), ...currencyFilter])].sort(),
    [events, currencyFilter],
  );

  const localDayIso = useMemo(() => {
    const fmt = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    return (event: CalendarEvent) => fmt.format(new Date(event.startsAt));
  }, [timeZone]);

  const dayFilter =
    datePreset === "today" ? todayIso : datePreset === "tomorrow" ? tomorrowIso : null;

  /* L'ordre d'un calendrier : l'HEURE d'abord, puis l'impact pour départager
     deux publications simultanées. */
  const filtered = useMemo(() => {
    return events
      .filter((e) => {
        if (currencyFilter.size > 0 && !currencyFilter.has(e.currency)) return false;
        if (impactFilter.size > 0 && !impactFilter.has(e.impact)) return false;
        if (dayFilter && localDayIso(e) !== dayFilter) return false;
        return true;
      })
      .sort((a, b) => {
        const tDiff = a.startsAt.localeCompare(b.startsAt);
        if (tDiff !== 0) return tDiff;
        return (IMPACT_ORDER[a.impact] ?? 3) - (IMPACT_ORDER[b.impact] ?? 3);
      });
  }, [events, currencyFilter, impactFilter, dayFilter, localDayIso]);

  const days = useMemo<FeedDay[]>(() => {
    return Array.from({ length: 7 }, (_, i) => {
      const date = addDays(weekStart, i);
      const iso = isoDate(date);
      return { iso, date, events: filtered.filter((e) => localDayIso(e) === iso) };
    }).filter((d) => d.events.length > 0);
  }, [weekStart, filtered, localDayIso]);

  const impactCounts = useMemo(() => {
    const counts: Record<EventImpact, number> = { high: 0, medium: 0, low: 0, holiday: 0 };
    for (const e of events) counts[e.impact]++;
    return counts;
  }, [events]);

  const nextEvent = useMemo(
    () =>
      filtered.find((e) => new Date(e.startsAt).getTime() > now && e.impact !== "holiday") ?? null,
    [filtered, now],
  );
  const liveEvent = useMemo(
    () =>
      filtered
        .filter((e) => statusOf(e, now) === "live")
        .sort((a, b) => (IMPACT_ORDER[a.impact] ?? 3) - (IMPACT_ORDER[b.impact] ?? 3))[0] ?? null,
    [filtered, now],
  );

  /* La cible du globe : la ligne survolée, sinon la ligne choisie, sinon la
     publication en direct, sinon la prochaine. */
  const byId = useMemo(() => new Map(filtered.map((e) => [e.id, e])), [filtered]);
  const focusEvent =
    (hoverId ? byId.get(hoverId) : undefined) ??
    (pinnedId ? byId.get(pinnedId) : undefined) ??
    liveEvent ??
    nextEvent;

  const dayFmt = useMemo(
    () => new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "short" }),
    [locale],
  );
  const timeFmt = useMemo(
    () => new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", timeZone }),
    [locale, timeZone],
  );
  const countdownOf = (e: CalendarEvent) =>
    formatCountdown(new Date(e.startsAt).getTime() - now, t("news.dayShort"));

  const focusLabel = !focusEvent
    ? null
    : statusOf(focusEvent, now) === "live"
      ? t("news.live")
      : focusEvent.id === nextEvent?.id
        ? `${t("news.nextShort")} · ${countdownOf(focusEvent)}`
        : focusEvent.allDay
          ? t("news.allDay")
          : `${dayFmt.format(new Date(focusEvent.startsAt))} · ${timeFmt.format(new Date(focusEvent.startsAt))}`;

  const freshness = relativeFreshness(lastSuccessAt, t);
  const verified = !isFallback && !stale;

  /* L'en-tête dit d'un mot si l'horaire est confirmé ou seulement indicatif ;
     le détail vit au survol du badge. */
  const headerActions = useMemo(
    () => (
      <span
        className={cn("nw-source", verified ? "nw-source-ok" : "nw-source-warn")}
        title={
          verified
            ? undefined
            : isFallback
              ? `${t("news.fallbackWarning")} ${t("news.notice")}`
              : t("news.staleWarning").replace("{value}", freshness ?? "—")
        }
      >
        {verified ? (
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden />
        ) : (
          <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
        )}
        {verified ? t("news.sourceVerified") : t("news.sourceIndicative")}
      </span>
    ),
    [verified, isFallback, freshness, t],
  );
  usePageActions(headerActions);

  const ready = !loading && prefsReady;

  return (
    <PageContainer>
      <div className="nw-layout">
        <div className="nw-globe-col">
          <NewsGlobe
            events={filtered}
            now={now}
            focus={ready ? focusEvent : null}
            focusLabel={focusLabel}
          />
        </div>

        <div className="nw-feed-col">
          {/* ── TROIS FILTRES, UNE BARRE ── l'importance, les devises, la date. */}
          <div className="nw-filters" role="group" aria-label={t("common.filters")}>
            <MultiPicker
              label={t("news.importance")}
              values={Array.from(impactFilter)}
              onChange={(v) => changeImpacts(v as EventImpact[])}
              options={IMPACTS.map((i) => ({
                value: i,
                label: t(IMPACT_KEYS[i]),
                count: impactCounts[i],
              }))}
              allLabel={t("common.all")}
              clearLabel={t("common.clear")}
              doneLabel={t("common.done")}
              countLabel={t("picker.nSelected")}
            />
            <MultiPicker
              label={t("news.currencies")}
              values={Array.from(currencyFilter)}
              onChange={changeCurrencies}
              options={availableCurrencies.map((c) => ({ value: c, label: `${flagOf(c)} ${c}` }))}
              allLabel={t("common.all")}
              clearLabel={t("common.clear")}
              doneLabel={t("common.done")}
              countLabel={t("picker.nSelected")}
              searchLabel={t("picker.search")}
              moreLabel={t("filters.more")}
              lessLabel={t("filters.less")}
            />
            <SelectPicker
              label={t("news.date")}
              value={datePreset}
              neutralValue="week"
              onChange={changeDate}
              options={DATE_PRESETS.map((d) => ({ value: d, label: t(DATE_KEYS[d]) }))}
            />
            {ready && (
              <span className="nw-total tv-num">
                {filtered.length === 1
                  ? t("news.eventsOne")
                  : t("news.eventsCount").replace("{n}", String(filtered.length))}
              </span>
            )}
          </div>

          {/* LE FIL SEUL DÉFILE : la page reste posée, la Terre et les filtres
              ne bougent pas. */}
          <div className="nw-feed-scroll">
            {!ready ? (
              <div className="nw-wait">
                <PageLoader />
              </div>
            ) : days.length === 0 ? (
              <div className="nw-empty">
                <p>{t("news.noEvents")}</p>
                {(impactFilter.size > 0 || currencyFilter.size > 0 || datePreset !== "week") && (
                  <button type="button" className="nw-reset" onClick={resetFilters}>
                    {t("common.reset")}
                  </button>
                )}
              </div>
            ) : (
              <NewsFeed
                days={days}
                todayIso={todayIso}
                statusOf={(e) => statusOf(e, now)}
                nextId={nextEvent?.id ?? null}
                activeId={focusEvent?.id ?? null}
                pinnedId={pinnedId}
                onHover={setHoverId}
                onPick={(id) => setPinnedId((p) => (p === id ? null : id))}
                dayLabel={(d) => dayFmt.format(d)}
                timeLabel={(e) =>
                  e.allDay ? t("news.allDay") : timeFmt.format(new Date(e.startsAt))
                }
                countdown={countdownOf}
              />
            )}

            <p className="nw-foot">
              <span>{t("news.timezone").replace("{zone}", timeZone)}</span>
              <span aria-hidden>·</span>
              <span>
                {freshness
                  ? t("news.updated").replace("{value}", freshness)
                  : t("news.updatedNever")}
              </span>
            </p>
          </div>
        </div>
      </div>
    </PageContainer>
  );
}
