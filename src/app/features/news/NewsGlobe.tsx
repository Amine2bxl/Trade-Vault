import { Suspense, useMemo, useState } from "react";
import { lazyPage } from "@/shared/lazy-page";
import { useT } from "@/app/i18n/LanguageContext";
import type { CalendarEvent } from "@/modules/economic-calendar";
import { flagOf, flowSequence, pointFor, regionStats } from "./macroRegions";

/* Le globe en particules (WebGL) : son propre morceau, chargé après la page. */
const ParticleGlobe = lazyPage(() =>
  import("@/shared/ui/particle/ParticleGlobe").then((m) => ({ default: m.ParticleGlobe })),
);

/** L'argent de TradeVault : aucun vert hors d'un montant de P&L. */
const GLOBE_ACCENT = "#dfe3e7";

/**
 * Où chaque ville s'écrit autour de la Terre. Positions en pourcentage de la
 * scène, sur le pourtour : elles ne recouvrent jamais le disque central et
 * restent lisibles quand la Terre zoome sur une zone.
 */
const CITY_SLOT: Record<string, { x: number; y: number }> = {
  USD: { x: 84, y: 30 },
  CAD: { x: 76, y: 68 },
  EUR: { x: 8, y: 32 },
  GBP: { x: 4, y: 47 },
  CHF: { x: 11, y: 62 },
  JPY: { x: 80, y: 14 },
  AUD: { x: 83, y: 80 },
  NZD: { x: 68, y: 88 },
  CNY: { x: 11, y: 17 },
};

interface NewsGlobeProps {
  /** Les publications du fil, déjà filtrées : le globe montre la même chose. */
  events: CalendarEvent[];
  now: number;
  /** La publication que le globe vise (survolée, choisie, en direct ou prochaine). */
  focus: CalendarEvent | null;
  /** Ce que dit la légende au-dessus du titre : « Prochain · 2j 2h », « En direct »… */
  focusLabel: string | null;
}

/**
 * LA TERRE, LIBRE - sans carte, sans liseré, sans cadre.
 *
 * Elle flotte sur le fond de la page, se tourne à la main et revient seule
 * sur la région de la publication visée : une news USD l'envoie sur New York.
 * Chaque région pèse ce que pèsent ses publications filtrées, et un arc relie
 * les devises des prochaines publications, dans leur ordre.
 *
 * Autour, le nom de chaque ville active : au survol (ou au focus clavier), la
 * Terre s'y pose et une fiche dit les publications de la semaine, la
 * prochaine avec son heure. Un clic la garde ; un second clic la relâche.
 */
export default function NewsGlobe({ events, now, focus, focusLabel }: NewsGlobeProps) {
  const { t, lang } = useT();
  const [hoverCity, setHoverCity] = useState<string | null>(null);
  const [pinnedCity, setPinnedCity] = useState<string | null>(null);

  const stats = useMemo(() => regionStats(events, now), [events, now]);
  const sequence = useMemo(() => flowSequence(events, now, 5), [events, now]);
  const maxRegion = Math.max(1, ...stats.map((s) => s.weight));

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

  const shownCity = hoverCity ?? pinnedCity;
  const shown = shownCity ? stats.find((s) => s.currency === shownCity) : undefined;

  const point = focus ? pointFor(focus.currency) : null;
  const activePoint = shown ?? point;
  const globeFocus = useMemo(
    () =>
      activePoint
        ? {
            id: activePoint.currency,
            lat: activePoint.lat,
            lon: activePoint.lon,
            span: shown ? 14 : 22,
            zoom: shown ? 1.5 : 1.3,
          }
        : null,
    [activePoint, shown],
  );

  const whenFmt = useMemo(
    () =>
      new Intl.DateTimeFormat(lang, {
        weekday: "short",
        hour: "2-digit",
        minute: "2-digit",
      }),
    [lang],
  );

  const visibleCities = stats.filter((s) => s.total > 0);

  return (
    <figure className="nw-globe">
      <div className="nw-globe-stage">
        <Suspense fallback={null}>
          <ParticleGlobe
            cities={cities}
            links={links}
            focus={globeFocus}
            accent={GLOBE_ACCENT}
            draggable
            ariaLabel={t("news.macroGlobe")}
            className="nw-globe-canvas"
          />
        </Suspense>

        {/* ── LES VILLES AUTOUR DE LA TERRE ── le nom toujours là, les
            publications au survol. */}
        <div className="nw-cities" role="list" aria-label={t("news.macroGlobe")}>
          {visibleCities.map((s) => {
            const slot = CITY_SLOT[s.currency] ?? { x: 50, y: 50 };
            const active =
              shownCity === s.currency ||
              (!shownCity && focus?.currency === s.currency) ||
              pinnedCity === s.currency;
            return (
              <div
                key={s.currency}
                role="listitem"
                className="nw-city-slot"
                data-side={slot.x > 50 ? "right" : "left"}
                data-low={slot.y > 62 ? "true" : undefined}
                style={{ left: `${slot.x}%`, top: `${slot.y}%` }}
                onPointerEnter={(e) => {
                  if (e.pointerType === "mouse") setHoverCity(s.currency);
                }}
                onPointerLeave={(e) => {
                  if (e.pointerType === "mouse") setHoverCity(null);
                }}
              >
                <button
                  type="button"
                  className={`nw-city${active ? " is-on" : ""}`}
                  aria-pressed={pinnedCity === s.currency}
                  aria-label={`${s.city} ${s.currency}`}
                  onFocus={() => setHoverCity(s.currency)}
                  onBlur={() => setHoverCity(null)}
                  onClick={() => setPinnedCity((p) => (p === s.currency ? null : s.currency))}
                >
                  <span aria-hidden>{flagOf(s.currency)}</span>
                  <span className="nw-city-name">{s.city}</span>
                  {s.live && <span className="nw-city-dot" aria-hidden />}
                </button>

                {shownCity === s.currency && (
                  <div className="nw-city-pop glass-strong" role="status">
                    <div className="nw-city-pop-head">
                      <span className="nw-city-pop-city">{s.city}</span>
                      <span className="nw-city-pop-cur">{s.currency}</span>
                      {s.live && <span className="nw-live">{t("news.live")}</span>}
                    </div>
                    <div className="nw-city-pop-row tv-num">
                      {s.total === 1
                        ? t("news.eventsOne")
                        : t("news.eventsCount").replace("{n}", String(s.total))}
                    </div>
                    {s.next && (
                      <div className="nw-city-pop-next">
                        <span className="nw-city-pop-k">{t("news.nextRelease")}</span>
                        <span className="nw-city-pop-title">{s.next.title}</span>
                        <span className="nw-city-pop-when tv-num">
                          {whenFmt.format(new Date(s.next.startsAt))}
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
      {/* La légende change avec la cible : relue en douceur, pas criée. Sa
          place est réservée, la Terre ne saute pas quand elle arrive. */}
      <figcaption className="nw-globe-cap" aria-live="polite">
        {focus && (
          <>
            {focusLabel && <span className="nw-globe-cap-k">{focusLabel}</span>}
            <span className="nw-globe-cap-t">
              <span aria-hidden>{flagOf(focus.currency)}</span> {focus.currency}
              <span className="nw-globe-cap-sep" aria-hidden>
                ·
              </span>
              {focus.title}
            </span>
          </>
        )}
      </figcaption>
    </figure>
  );
}
