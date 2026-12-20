import type { CalendarEvent } from "@/modules/economic-calendar";

// ============================================================
//  Poste macro — données dérivées du calendrier.
// ------------------------------------------------------------
//  Tout est calculé à partir des événements déjà chargés : aucune
//  source supplémentaire, aucun appel réseau. Le globe et le terminal
//  lisent les mêmes statistiques.
// ============================================================

export const CURRENCY_FLAG: Record<string, string> = {
  USD: "🇺🇸",
  EUR: "🇪🇺",
  GBP: "🇬🇧",
  JPY: "🇯🇵",
  CHF: "🇨🇭",
  CAD: "🇨🇦",
  AUD: "🇦🇺",
  NZD: "🇳🇿",
  CNY: "🇨🇳",
};

export function flagOf(currency: string): string {
  return CURRENCY_FLAG[currency] ?? "🌐";
}

/** Position de chaque place financière sur le globe (degrés). */
export interface RegionPoint {
  currency: string;
  /** La ville de la place, écrite autour de la Terre. */
  city: string;
  lat: number;
  lon: number;
}

/* Les trois places européennes sont presque au même point à l'échelle du
   globe : on les écarte un peu pour que chaque marqueur reste lisible. */
export const REGION_POINTS: RegionPoint[] = [
  // USD : New York, place de cotation des news américaines.
  { currency: "USD", city: "New York", lat: 40.71, lon: -74.01 },
  { currency: "EUR", city: "Paris", lat: 47.0, lon: 2.5 },
  { currency: "GBP", city: "London", lat: 52.2, lon: -2.5 },
  { currency: "CHF", city: "Zurich", lat: 44.4, lon: 8.6 },
  { currency: "JPY", city: "Tokyo", lat: 35.7, lon: 139.7 },
  { currency: "CAD", city: "Toronto", lat: 45.4, lon: -75.7 },
  { currency: "AUD", city: "Sydney", lat: -33.9, lon: 151.2 },
  { currency: "NZD", city: "Wellington", lat: -41.3, lon: 174.8 },
  { currency: "CNY", city: "Beijing", lat: 39.9, lon: 116.4 },
];

export function pointFor(currency: string): RegionPoint | null {
  return REGION_POINTS.find((p) => p.currency === currency) ?? null;
}

export const LIVE_WINDOW_MS = 15 * 60_000;

const IMPACT_WEIGHT: Record<string, number> = {
  high: 4,
  medium: 2,
  low: 1,
  holiday: 0,
};

export interface RegionStat extends RegionPoint {
  total: number;
  high: number;
  weight: number;
  live: boolean;
  next: CalendarEvent | null;
  nextInMs: number | null;
}

/** Activité de chaque région sur la semaine affichée. */
export function regionStats(events: CalendarEvent[], now: number): RegionStat[] {
  const map = new Map<string, RegionStat>();
  for (const p of REGION_POINTS) {
    map.set(p.currency, {
      ...p,
      total: 0,
      high: 0,
      weight: 0,
      live: false,
      next: null,
      nextInMs: null,
    });
  }
  for (const e of events) {
    const stat = map.get(e.currency);
    if (!stat) continue;
    stat.total += 1;
    stat.weight += IMPACT_WEIGHT[e.impact] ?? 1;
    if (e.impact === "high") stat.high += 1;
    const start = new Date(e.startsAt).getTime();
    if (Number.isNaN(start)) continue;
    if (now >= start && now < start + LIVE_WINDOW_MS) stat.live = true;
    if (start > now && (stat.nextInMs === null || start - now < stat.nextInMs)) {
      stat.next = e;
      stat.nextInMs = start - now;
    }
  }
  return [...map.values()];
}

/** Grandes sessions de marché, en heures UTC (indicatif). */
export interface SessionWindow {
  key: "sydney" | "tokyo" | "london" | "newyork";
  openUtc: number;
  closeUtc: number;
}

export const SESSIONS: SessionWindow[] = [
  { key: "sydney", openUtc: 21, closeUtc: 6 },
  { key: "tokyo", openUtc: 0, closeUtc: 9 },
  { key: "london", openUtc: 7, closeUtc: 16 },
  { key: "newyork", openUtc: 12, closeUtc: 21 },
];

export function isSessionOpen(session: SessionWindow, now: number): boolean {
  const d = new Date(now);
  const hour = d.getUTCHours() + d.getUTCMinutes() / 60;
  return session.openUtc < session.closeUtc
    ? hour >= session.openUtc && hour < session.closeUtc
    : hour >= session.openUtc || hour < session.closeUtc;
}

/** Flux horaire : poids des publications heure par heure. */
export interface FlowSlot {
  startMs: number;
  weight: number;
  count: number;
}

const HOUR_MS = 3_600_000;

export function eventFlow(events: CalendarEvent[], now: number, slots = 24): FlowSlot[] {
  const base = Math.floor(now / HOUR_MS) * HOUR_MS;
  const out: FlowSlot[] = Array.from({ length: slots }, (_, i) => ({
    startMs: base + i * HOUR_MS,
    weight: 0,
    count: 0,
  }));
  for (const e of events) {
    const start = new Date(e.startsAt).getTime();
    if (Number.isNaN(start)) continue;
    const idx = Math.floor((start - base) / HOUR_MS);
    if (idx < 0 || idx >= slots) continue;
    out[idx].weight += IMPACT_WEIGHT[e.impact] ?? 1;
    out[idx].count += 1;
  }
  return out;
}

export function upcomingEvents(events: CalendarEvent[], now: number, limit = 4): CalendarEvent[] {
  return events
    .filter((e) => new Date(e.startsAt).getTime() > now)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
    .slice(0, limit);
}

/** Suite des devises des prochaines publications, pour les arcs du globe. */
export function flowSequence(events: CalendarEvent[], now: number, limit = 5): string[] {
  const out: string[] = [];
  const sorted = events
    .filter((e) => new Date(e.startsAt).getTime() > now)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  for (const e of sorted) {
    if (out[out.length - 1] === e.currency) continue;
    out.push(e.currency);
    if (out.length >= limit) break;
  }
  return out;
}
