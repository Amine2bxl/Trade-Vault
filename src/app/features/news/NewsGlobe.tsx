import { Suspense, lazy, useMemo } from "react";
import { useT } from "@/app/i18n/LanguageContext";
import type { CalendarEvent } from "@/modules/economic-calendar";
import { flagOf, flowSequence, pointFor, regionStats } from "./macroRegions";

/* Le globe en particules (WebGL) : son propre morceau, chargé après la page. */
const ParticleGlobe = lazy(() =>
  import("@/shared/ui/particle/ParticleGlobe").then((m) => ({ default: m.ParticleGlobe })),
);

/** L'argent de LUNEA : aucun vert hors d'un montant de P&L. */
const GLOBE_ACCENT = "#dfe3e7";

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
 * LA TERRE, LIBRE — sans carte, sans liseré, sans cadre.
 *
 * Elle flotte sur le fond de la page, se tourne à la main et revient seule
 * sur la région de la publication visée : une news USD l'envoie sur New York.
 * Chaque région pèse ce que pèsent ses publications filtrées, et un arc relie
 * les devises des prochaines publications, dans leur ordre.
 */
export default function NewsGlobe({ events, now, focus, focusLabel }: NewsGlobeProps) {
  const { t } = useT();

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

  const point = focus ? pointFor(focus.currency) : null;
  const globeFocus = useMemo(
    () =>
      point ? { id: point.currency, lat: point.lat, lon: point.lon, span: 22, zoom: 1.3 } : null,
    [point],
  );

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
