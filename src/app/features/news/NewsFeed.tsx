import type { CSSProperties } from "react";
import { useT } from "@/app/i18n/LanguageContext";
import { cn } from "@/shared/ui/cn";
import type { CalendarEvent, EventImpact } from "@/modules/economic-calendar";
import { flagOf } from "./macroRegions";

/* Les libellés d'impact passent par `t`, comme tout le reste. */
export const IMPACT_KEYS = {
  high: "news.impactHigh",
  medium: "news.impactMedium",
  low: "news.impactLow",
  holiday: "news.impactHoliday",
} as const;

export interface FeedDay {
  iso: string;
  date: Date;
  events: CalendarEvent[];
}

export type EventStatus = "past" | "live" | "upcoming";

interface NewsFeedProps {
  days: FeedDay[];
  todayIso: string;
  statusOf: (event: CalendarEvent) => EventStatus;
  nextId: string | null;
  /** La publication que le globe vise en ce moment. */
  activeId: string | null;
  /** Celle que le trader a choisie d'un clic (le globe y reste). */
  pinnedId: string | null;
  onHover: (id: string | null) => void;
  onPick: (id: string) => void;
  dayLabel: (date: Date) => string;
  timeLabel: (event: CalendarEvent) => string;
  countdown: (event: CalendarEvent) => string;
}

/** L'impact en trois barres (rouge, orange, jaune), un point pour un férié.
 *  Le libellé reste lisible par les lecteurs d'écran. */
export function ImpactBars({ impact, label }: { impact: EventImpact; label: string }) {
  const lit = impact === "high" ? 3 : impact === "medium" ? 2 : impact === "low" ? 1 : 0;
  return (
    <span className="nw-impact" title={label}>
      <span className="sr-only">{label}</span>
      {impact === "holiday" ? (
        <i className="nw-impact-dot" aria-hidden />
      ) : (
        [0, 1, 2].map((k) => (
          <i key={k} aria-hidden className="nw-impact-bar" data-on={k < lit ? impact : undefined} />
        ))
      )}
    </span>
  );
}

/**
 * LE FIL — une publication par ligne, groupées par jour.
 *
 * L'heure, le titre, la devise et l'impact se lisent d'un coup d'œil ; les
 * valeurs (réel, prévu, précédent) suivent en petit dès qu'elles existent.
 * Survoler une ligne envoie le globe sur sa région ; un clic l'y garde.
 */
export default function NewsFeed({
  days,
  todayIso,
  statusOf,
  nextId,
  activeId,
  pinnedId,
  onHover,
  onPick,
  dayLabel,
  timeLabel,
  countdown,
}: NewsFeedProps) {
  const { t } = useT();

  return (
    <div className="nw-feed" onMouseLeave={() => onHover(null)}>
      {days.map(({ iso, date, events }, di) => (
        <section
          key={iso}
          className="nw-day pm-item"
          aria-labelledby={`nw-day-${iso}`}
          style={{ "--d": `${0.06 + Math.min(di, 6) * 0.04}s` } as CSSProperties}
        >
          <h2 id={`nw-day-${iso}`} className="nw-day-head">
            <span className="inline-block first-letter:uppercase">{dayLabel(date)}</span>
            {iso === todayIso && <span className="nw-day-tag">{t("news.today")}</span>}
            <span className="nw-day-n tv-num">
              {events.length === 1
                ? t("news.eventsOne")
                : t("news.eventsCount").replace("{n}", String(events.length))}
            </span>
          </h2>
          <ul className="nw-list">
            {events.map((e) => {
              const status = statusOf(e);
              const isNext = nextId === e.id;
              const values = (
                [
                  ["news.actual", e.actual, true],
                  ["news.forecast", e.forecast, false],
                  ["news.previous", e.previous, false],
                ] as const
              ).filter(([, v]) => v);
              return (
                <li key={e.id}>
                  <button
                    type="button"
                    className={cn(
                      "nw-item",
                      status === "past" && "is-past",
                      status === "live" && "is-live",
                      isNext && "is-next",
                      activeId === e.id && "is-active",
                    )}
                    aria-pressed={pinnedId === e.id}
                    onMouseEnter={() => onHover(e.id)}
                    onFocus={() => onHover(e.id)}
                    onBlur={() => onHover(null)}
                    onClick={() => onPick(e.id)}
                  >
                    <span className="nw-time tv-num">{timeLabel(e)}</span>
                    <span className="nw-main">
                      <span className="nw-title">{e.title}</span>
                      <span className="nw-meta">
                        <span className="nw-cur">
                          <span aria-hidden>{flagOf(e.currency)}</span> {e.currency}
                        </span>
                        {values.map(([key, v, strong]) => (
                          <span key={key} className="nw-val">
                            {t(key)} <b className={cn("tv-figure", strong && "is-actual")}>{v}</b>
                          </span>
                        ))}
                      </span>
                    </span>
                    <span className="nw-side">
                      {status === "live" ? (
                        <span className="nw-live">{t("news.live")}</span>
                      ) : isNext ? (
                        <span className="nw-countdown tv-figure">{countdown(e)}</span>
                      ) : null}
                      <ImpactBars
                        impact={e.impact}
                        label={t(IMPACT_KEYS[e.impact as keyof typeof IMPACT_KEYS])}
                      />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
