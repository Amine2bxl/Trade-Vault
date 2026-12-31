/**
 * L'HORLOGE DU REJEU — le texte que le site affiche pour l'instant rejoué
 * (« 2023-03-14 09:31:05 », « Mar 14, 2023 09:31 »), lu dans le fuseau que le
 * trader a déclaré pour ce site. C'est elle qui donne au trade sa vraie date
 * de marché : sans elle, un backtest de mars 2023 serait daté d'aujourd'hui.
 */

// Clés sans accents ; « juin » / « juil » se distinguent sur quatre lettres.
const MONTHS: Record<string, number> = {
  jan: 1,
  feb: 2,
  fev: 2,
  mar: 3,
  apr: 4,
  avr: 4,
  may: 5,
  mai: 5,
  jun: 6,
  juin: 6,
  jul: 7,
  juil: 7,
  aug: 8,
  aou: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

function monthOf(name: string): number | undefined {
  const k = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  return MONTHS[k.slice(0, 4)] ?? MONTHS[k.slice(0, 3)];
}

/** Décalage (ms) du fuseau à un instant donné. */
function offsetMs(utcMs: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(utcMs));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour"),
    get("minute"),
    get("second"),
  );
  return asUtc - utcMs;
}

/** Une heure murale dans un fuseau → instant UTC (deux passes : DST). */
export function zonedToUtc(
  y: number,
  mo: number,
  d: number,
  h: number,
  mi: number,
  s: number,
  timeZone: string,
): string | null {
  const wall = Date.UTC(y, mo - 1, d, h, mi, s);
  if (!Number.isFinite(wall)) return null;
  try {
    let utc = wall - offsetMs(wall, timeZone);
    utc = wall - offsetMs(utc, timeZone);
    return new Date(utc).toISOString();
  } catch {
    return null;
  }
}

/** Le texte d'une horloge → instant ISO, ou `null` s'il n'est pas lisible sans deviner. */
export function parseClock(text: string, timeZone: string): string | null {
  const t = text.replace(/\s+/g, " ").trim();
  const time = /(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?/i.exec(t);
  if (!time) return null;
  let h = Number(time[1]);
  if (time[4]) h = (h % 12) + (time[4].toLowerCase() === "pm" ? 12 : 0);
  const mi = Number(time[2]);
  const s = Number(time[3] ?? 0);
  let y: number | null = null;
  let mo: number | null = null;
  let d: number | null = null;
  const iso = /(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(t);
  const named = /(?:(\d{1,2})\s+)?([A-Za-zÀ-ÿ]{3,9})\.?\s+(?:(\d{1,2}),?\s+)?(\d{4})/.exec(t);
  const dmy = /(\d{1,2})[/.](\d{1,2})[/.](\d{4})/.exec(t);
  if (iso) {
    [y, mo, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  } else if (named && monthOf(named[2]) && (named[1] || named[3])) {
    mo = monthOf(named[2]) as number;
    d = Number(named[1] ?? named[3]);
    y = Number(named[4]);
  } else if (dmy) {
    const a = Number(dmy[1]);
    const b = Number(dmy[2]);
    // Ambigu (« 03/04 ») : on ne devine pas le jour et le mois.
    if (a > 12 && b <= 12) [d, mo] = [a, b];
    else if (b > 12 && a <= 12) [mo, d] = [a, b];
    else return null;
    y = Number(dmy[3]);
  }
  if (!y || !mo || !d || mo > 12 || d > 31 || h > 23 || mi > 59) return null;
  return zonedToUtc(y, mo, d, h, mi, s, timeZone);
}
