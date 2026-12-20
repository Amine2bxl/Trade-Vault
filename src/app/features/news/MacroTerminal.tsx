import { Suspense, lazy, useMemo, useState } from "react";
import { Activity, Globe } from "@/shared/ui/icons";
import { cn } from "@/shared/ui/cn";
import { useT } from "@/app/i18n/LanguageContext";
import type { TKey } from "@/app/i18n/translations";
import type { CalendarEvent } from "@/modules/economic-calendar";
import {
  eventFlow,
  flagOf,
  flowSequence,
  isSessionOpen,
  regionStats,
  SESSIONS,
  upcomingEvents,
  type SessionWindow,
} from "./macroRegions";

interface MacroTerminalProps {
  events: CalendarEvent[];
  now: number;
  selected: Set<string>;
  onToggleCurrency: (currency: string) => void;
  locale: string;
  timeZone: string;
  countdown: (ms: number) => string;
}

const SESSION_KEYS: Record<SessionWindow["key"], TKey> = {
  sydney: "news.macroSessSydney",
  tokyo: "news.macroSessTokyo",
  london: "news.macroSessLondon",
  newyork: "news.macroSessNewyork",
};

/* Le poste macro : à gauche la carte du globe (où se publient les news de la
   semaine), à droite le terminal (sessions ouvertes, activité par région,
   flux horaire, prochaines publications). Un clic sur une région filtre le
   tableau du calendrier, dans les deux sens. */
/* Le globe en particules (WebGL) : son propre morceau, chargé après la page. */
const ParticleGlobe = lazy(() =>
  import("@/shared/ui/particle/ParticleGlobe").then((m) => ({ default: m.ParticleGlobe })),
);

export default function MacroTerminal({
  events,
  now,
  selected,
  onToggleCurrency,
  locale,
  timeZone,
  countdown,
}: MacroTerminalProps) {
  const { t } = useT();

  const stats = useMemo(() => regionStats(events, now), [events, now]);
  const flow = useMemo(() => eventFlow(events, now), [events, now]);
  const next = useMemo(() => upcomingEvents(events, now, 4), [events, now]);
  const sequence = useMemo(() => flowSequence(events, now, 5), [events, now]);
  const timeFmt = useMemo(
    () => new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", timeZone }),
    [locale, timeZone],
  );

  const maxFlow = Math.max(1, ...flow.map((s) => s.weight));
  const maxRegion = Math.max(1, ...stats.map((s) => s.weight));
  const highCount = useMemo(() => {
    return events.filter((e) => e.impact === "high" && new Date(e.startsAt).getTime() > now).length;
  }, [events, now]);

  /* La région que le globe suit : le dernier choix du trader, sinon la news
     en cours la plus forte, sinon la prochaine publication. Une news USD
     envoie donc le globe sur New York, sans geste à faire. */
  const [pin, setPin] = useState<string | null>(null);
  const liveTop = useMemo(() => {
    const live = stats.filter((s) => s.live).sort((a, b) => b.weight - a.weight)[0];
    return live?.currency ?? null;
  }, [stats]);
  const focusCurrency =
    pin ?? liveTop ?? next[0]?.currency ?? (selected.size === 1 ? [...selected][0] : null);
  /* Le globe lit les MÊMES données que le terminal : une place par région
     (sa taille = l'activité de la semaine), un arc entre deux publications
     qui se suivent, et la région suivie au premier plan. */
  const cities = useMemo(
    () =>
      stats.map((s) => ({
        id: s.currency,
        lat: s.lat,
        lon: s.lon,
        weight: 0.25 + 0.75 * (s.weight / maxRegion),
      })),
    [stats, maxRegion],
  );
  const links = useMemo(
    () =>
      sequence.slice(1).map((to, i) => ({
        from: sequence[i],
        to,
        value: 1 - i / Math.max(1, sequence.length),
      })),
    [sequence],
  );
  const focusPoint = stats.find((s) => s.currency === focusCurrency);
  const globeFocus = useMemo(
    () =>
      focusPoint
        ? {
            id: focusPoint.currency,
            lat: focusPoint.lat,
            lon: focusPoint.lon,
            span: 22,
            zoom: 1.35,
          }
        : null,
    [focusPoint],
  );
  const pick = (currency: string) => {
    setPin(currency);
    onToggleCurrency(currency);
  };

  return (
    <section className="macro-console" aria-label={t("news.macroTitle")}>
      <div className="macro-panel macro-globe-panel">
        <Suspense fallback={null}>
          <ParticleGlobe
            cities={cities}
            links={links}
            focus={globeFocus}
            ariaLabel={t("news.macroGlobe")}
            className="relative h-full w-full"
          />
        </Suspense>
      </div>

      <div className="macro-panel macro-term">
        <div className="macro-term-head">
          <span className="macro-term-title">
            <Globe className="h-3.5 w-3.5" aria-hidden />
            {t("news.macroTitle")}
          </span>
          <div className="macro-sessions">
            {SESSIONS.map((session) => {
              const open = isSessionOpen(session, now);
              return (
                <span
                  key={session.key}
                  className={cn("macro-session", open && "macro-session-on")}
                  title={open ? t("news.macroOpen") : t("news.macroClosed")}
                >
                  <i aria-hidden />
                  {t(SESSION_KEYS[session.key])}
                </span>
              );
            })}
          </div>
        </div>

        <div className="macro-term-body">
          <div className="macro-regions">
            {stats.map((stat) => {
              const isSelected = selected.has(stat.currency);
              const countLabel =
                stat.total === 1
                  ? t("news.eventsOne")
                  : t("news.eventsCount").replace("{n}", String(stat.total));
              return (
                <button
                  key={stat.currency}
                  type="button"
                  onClick={() => pick(stat.currency)}
                  aria-pressed={isSelected}
                  aria-label={`${stat.currency} · ${countLabel}${
                    stat.live ? ` · ${t("news.live")}` : ""
                  }`}
                  title={
                    stat.nextInMs !== null
                      ? `${countLabel} · ${t("news.nextShort")} ${countdown(stat.nextInMs)}`
                      : countLabel
                  }
                  className={cn(
                    "macro-region",
                    isSelected && "macro-region-on",
                    stat.live && "macro-region-live",
                  )}
                >
                  <span className="macro-region-code">
                    <span aria-hidden>{flagOf(stat.currency)}</span>
                    {stat.currency}
                  </span>
                  <span className="macro-region-count tv-num">{stat.total}</span>
                  <span className="macro-region-meter" aria-hidden>
                    <i style={{ width: `${(stat.weight / maxRegion) * 100}%` }} />
                  </span>
                </button>
              );
            })}
          </div>

          <div className="macro-flow">
            <div className="macro-flow-label">
              <span>{t("news.macroFlow")}</span>
              <span className="tv-num flex items-center gap-1">
                <Activity className="h-3 w-3" aria-hidden />
                {t("news.macroHigh")} {highCount}
              </span>
            </div>
            <div className="macro-flow-bars" aria-hidden="true">
              {flow.map((slot) => (
                <span key={slot.startMs} className="macro-flow-slot">
                  <i
                    style={{
                      height:
                        slot.weight > 0 ? `${Math.max(14, (slot.weight / maxFlow) * 100)}%` : "8%",
                    }}
                    data-empty={slot.weight === 0 ? "" : undefined}
                  />
                </span>
              ))}
            </div>
            {next.length === 0 ? (
              <p className="macro-feed-empty">{t("news.noEvents")}</p>
            ) : (
              <ul className="macro-feed">
                {next.map((event) => (
                  <li key={event.id} className="macro-feed-row">
                    <span className="macro-feed-time tv-num">
                      {timeFmt.format(new Date(event.startsAt))}
                    </span>
                    <span className={cn("macro-feed-impact", `is-${event.impact}`)} aria-hidden />
                    <span className="macro-feed-cur">
                      {flagOf(event.currency)} {event.currency}
                    </span>
                    <span className="macro-feed-title" title={event.title}>
                      {event.title}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
