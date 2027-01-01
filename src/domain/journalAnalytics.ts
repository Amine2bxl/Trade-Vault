/**
 * LIQUID ANALYTICS — calculs purs du tableau de bord et de la page Analytics.
 *
 * Tout ce que les deux écrans affichent (P&L de la semaine, calendrier,
 * comportement, temps, habitudes, psychologie, risque) sort d'ici. Aucun
 * composant ne recalcule une statistique dans son coin : une seule définition
 * par question, donc un chiffre identique d'un écran à l'autre.
 */

import { isBreakEven, measuredR, type Trade, type TradeStats } from "./trade";
import { computeStats } from "./tradeCalcs";
import { easternEntryMinute } from "./quantStats";
import { compareChronological, verifiedPriorClosedTrade } from "./tradeOrder";

/* ── Périodes ─────────────────────────────────────────────────────────────── */

export type PeriodKey =
  | "day"
  | "week"
  | "month"
  | "year"
  | "all"
  | "7d"
  | "30d"
  | "90d"
  | "1y"
  | "custom";

export interface DateRange {
  from: string | null;
  to: string | null;
}

export interface CustomRange {
  from: string;
  to: string;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Date civile locale `AAAA-MM-JJ` (jamais UTC). */
export function localDateStr(d: Date = new Date()): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Midi local : aucun changement d'heure ne fait glisser la date. */
export function parseCivilDate(date: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  if (!y || !m || !d) return new Date(NaN);
  return new Date(y, m - 1, d, 12);
}

export function addDays(date: string, days: number): string {
  const d = parseCivilDate(date);
  if (Number.isNaN(d.getTime())) return date;
  d.setDate(d.getDate() + days);
  return localDateStr(d);
}

/** Lundi de la semaine d'une date civile. */
export function startOfWeek(date: string): string {
  const d = parseCivilDate(date);
  if (Number.isNaN(d.getTime())) return date;
  const offset = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - offset);
  return localDateStr(d);
}

export function endOfWeek(date: string): string {
  return addDays(startOfWeek(date), 6);
}

export function startOfMonth(date: string): string {
  return `${date.slice(0, 7)}-01`;
}

export function endOfMonth(date: string): string {
  const [y, m] = date.split("-").map(Number);
  if (!y || !m) return date;
  return localDateStr(new Date(y, m, 0, 12));
}

export function startOfYear(date: string): string {
  return `${date.slice(0, 4)}-01-01`;
}

export function endOfYear(date: string): string {
  return `${date.slice(0, 4)}-12-31`;
}

/** Bornes civiles d'une période. `null` = pas de borne (tout l'historique). */
export function rangeForPeriod(
  period: PeriodKey,
  custom?: Partial<CustomRange> | null,
  now: Date = new Date(),
): DateRange {
  const today = localDateStr(now);
  switch (period) {
    case "day":
      return { from: today, to: today };
    case "week":
      return { from: startOfWeek(today), to: endOfWeek(today) };
    case "month":
      return { from: startOfMonth(today), to: endOfMonth(today) };
    case "year":
      return { from: startOfYear(today), to: endOfYear(today) };
    case "7d":
      return { from: addDays(today, -6), to: today };
    case "30d":
      return { from: addDays(today, -29), to: today };
    case "90d":
      return { from: addDays(today, -89), to: today };
    case "1y": {
      const d = new Date(now.getFullYear() - 1, now.getMonth(), now.getDate(), 12);
      return { from: localDateStr(d), to: today };
    }
    case "custom": {
      const a = custom?.from ?? "";
      const b = custom?.to ?? "";
      const validA = /^\d{4}-\d{2}-\d{2}$/.test(a) ? a : null;
      const validB = /^\d{4}-\d{2}-\d{2}$/.test(b) ? b : null;
      if (!validA && !validB) return { from: null, to: null };
      if (validA && validB && validA > validB) return { from: validB, to: validA };
      return { from: validA, to: validB };
    }
    case "all":
    default:
      return { from: null, to: null };
  }
}

export function matchesRange(trade: Pick<Trade, "date">, range: DateRange): boolean {
  if (range.from && trade.date < range.from) return false;
  if (range.to && trade.date > range.to) return false;
  return true;
}

export function filterByRange<T extends Pick<Trade, "date">>(
  trades: readonly T[],
  range: DateRange,
): T[] {
  if (!range.from && !range.to) return [...trades];
  return trades.filter((t) => matchesRange(t, range));
}

/* ── Agrégats journaliers ─────────────────────────────────────────────────── */

export interface DayAgg {
  date: string;
  pnl: number;
  count: number;
  wins: number;
  losses: number;
  breakEven: number;
  decided: number;
  winRate: number | null;
  rSum: number;
  rCount: number;
}

export function aggregateDays(trades: readonly Trade[]): Record<string, DayAgg> {
  const out: Record<string, DayAgg> = {};
  for (const t of trades) {
    if (!t.date || !Number.isFinite(t.pnl)) continue;
    const day = (out[t.date] ??= {
      date: t.date,
      pnl: 0,
      count: 0,
      wins: 0,
      losses: 0,
      breakEven: 0,
      decided: 0,
      winRate: null,
      rSum: 0,
      rCount: 0,
    });
    day.pnl += t.pnl;
    day.count += 1;
    const r = measuredR(t);
    if (r !== null) {
      day.rSum += r;
      day.rCount += 1;
    }
    if (isBreakEven(t)) day.breakEven += 1;
    else {
      day.decided += 1;
      if (t.pnl > 0) day.wins += 1;
      else day.losses += 1;
    }
  }
  for (const day of Object.values(out)) {
    day.winRate = day.decided > 0 ? day.wins / day.decided : null;
    day.pnl = Math.round(day.pnl * 100) / 100;
    day.rSum = Math.round(day.rSum * 1000) / 1000;
  }
  return out;
}

/** Les sept jours (lundi → dimanche) de la semaine qui contient `now`. */
export interface WeekDayCell {
  date: string;
  /** 0 = lundi … 6 = dimanche. */
  dayIndex: number;
  pnl: number;
  count: number;
  wins: number;
  losses: number;
  decided: number;
  winRate: number | null;
  isToday: boolean;
  isFuture: boolean;
}

export interface ThisWeekSummary {
  start: string;
  end: string;
  days: WeekDayCell[];
  totalPnl: number;
  count: number;
  wins: number;
  losses: number;
  decided: number;
  winRate: number | null;
  bestDay: WeekDayCell | null;
  worstDay: WeekDayCell | null;
}

export function computeThisWeek(trades: readonly Trade[], now: Date = new Date()): ThisWeekSummary {
  const today = localDateStr(now);
  const start = startOfWeek(today);
  const end = addDays(start, 6);
  const days = aggregateDays(filterByRange(trades, { from: start, to: end }));
  const cells: WeekDayCell[] = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(start, i);
    const agg = days[date];
    return {
      date,
      dayIndex: i,
      pnl: agg?.pnl ?? 0,
      count: agg?.count ?? 0,
      wins: agg?.wins ?? 0,
      losses: agg?.losses ?? 0,
      decided: agg?.decided ?? 0,
      winRate: agg?.winRate ?? null,
      isToday: date === today,
      isFuture: date > today,
    };
  });
  const traded = cells.filter((c) => c.count > 0);
  const totalPnl = traded.reduce((s, c) => s + c.pnl, 0);
  const count = traded.reduce((s, c) => s + c.count, 0);
  const wins = traded.reduce((s, c) => s + c.wins, 0);
  const losses = traded.reduce((s, c) => s + c.losses, 0);
  const decided = wins + losses;
  const bestDay = traded.length ? traded.reduce((a, b) => (b.pnl > a.pnl ? b : a)) : null;
  const worstDay = traded.length ? traded.reduce((a, b) => (b.pnl < a.pnl ? b : a)) : null;
  return {
    start,
    end,
    days: cells,
    totalPnl: Math.round(totalPnl * 100) / 100,
    count,
    wins,
    losses,
    decided,
    winRate: decided > 0 ? wins / decided : null,
    bestDay,
    worstDay,
  };
}

/* ── Courbe de drawdown ───────────────────────────────────────────────────── */

export interface DrawdownPoint {
  date: string;
  equity: number;
  peak: number;
  /** Négatif ou nul : écart au plus haut. */
  drawdown: number;
  drawdownPct: number | null;
}

export interface DrawdownSeries {
  points: DrawdownPoint[];
  maxDrawdown: number;
  maxDrawdownPct: number | null;
  deepestDate: string | null;
  currentDrawdown: number;
  currentDrawdownPct: number | null;
}

export function computeDrawdown(
  curve: readonly { date: string; equity: number }[],
  startingBalance = 0,
): DrawdownSeries {
  let peak = 0;
  let maxDrawdown = 0;
  let maxDrawdownPct: number | null = null;
  let deepestDate: string | null = null;
  const points: DrawdownPoint[] = [];
  for (const p of curve) {
    if (p.equity > peak) peak = p.equity;
    const dd = p.equity - peak;
    const base = startingBalance > 0 ? startingBalance + peak : 0;
    const ddPct = base > 0 ? dd / base : null;
    if (-dd > maxDrawdown) {
      maxDrawdown = -dd;
      deepestDate = p.date;
      maxDrawdownPct = ddPct !== null ? Math.abs(ddPct) : null;
    }
    points.push({
      date: p.date,
      equity: p.equity,
      peak,
      drawdown: Math.round(dd * 100) / 100,
      drawdownPct: ddPct,
    });
  }
  const last = points.at(-1);
  const currentDrawdown = last ? last.drawdown : 0;
  const currentDrawdownPct = last ? last.drawdownPct : null;
  return {
    points,
    maxDrawdown: Math.round(maxDrawdown * 100) / 100,
    maxDrawdownPct,
    deepestDate,
    currentDrawdown,
    currentDrawdownPct,
  };
}

/* ── Buckets (stratégie, symbole, confluence, grade, direction) ───────────── */

export interface BucketRow {
  key: string;
  pnl: number;
  count: number;
  wins: number;
  losses: number;
  breakEven: number;
  decided: number;
  winRate: number | null;
  avgPnl: number;
  avgR: number | null;
  rCount: number;
  profitFactor: number | null;
}

export function bucketTrades(
  trades: readonly Trade[],
  keyOf: (t: Trade) => string | null,
): BucketRow[] {
  const map = new Map<
    string,
    {
      pnl: number;
      count: number;
      wins: number;
      losses: number;
      breakEven: number;
      decided: number;
      grossWin: number;
      grossLoss: number;
      rSum: number;
      rCount: number;
    }
  >();
  for (const t of trades) {
    const raw = keyOf(t);
    const key = (raw ?? "").trim();
    if (!key || !Number.isFinite(t.pnl)) continue;
    const b = map.get(key) ?? {
      pnl: 0,
      count: 0,
      wins: 0,
      losses: 0,
      breakEven: 0,
      decided: 0,
      grossWin: 0,
      grossLoss: 0,
      rSum: 0,
      rCount: 0,
    };
    b.pnl += t.pnl;
    b.count += 1;
    if (isBreakEven(t)) b.breakEven += 1;
    else {
      b.decided += 1;
      if (t.pnl > 0) {
        b.wins += 1;
        b.grossWin += t.pnl;
      } else {
        b.losses += 1;
        b.grossLoss += Math.abs(t.pnl);
      }
    }
    const r = measuredR(t);
    if (r !== null) {
      b.rSum += r;
      b.rCount += 1;
    }
    map.set(key, b);
  }
  return [...map.entries()]
    .map(([key, b]) => ({
      key,
      pnl: Math.round(b.pnl * 100) / 100,
      count: b.count,
      wins: b.wins,
      losses: b.losses,
      breakEven: b.breakEven,
      decided: b.decided,
      winRate: b.decided > 0 ? b.wins / b.decided : null,
      avgPnl: b.count > 0 ? b.pnl / b.count : 0,
      avgR: b.rCount > 0 ? b.rSum / b.rCount : null,
      rCount: b.rCount,
      profitFactor: b.grossLoss > 0 ? b.grossWin / b.grossLoss : null,
    }))
    .sort((a, b) => b.pnl - a.pnl || b.count - a.count || a.key.localeCompare(b.key));
}

export const GRADE_LABEL: Record<number, string> = {
  5: "A+",
  4: "A",
  3: "B",
  2: "C",
  1: "D",
};

export function byStrategy(trades: readonly Trade[]): BucketRow[] {
  return bucketTrades(trades, (t) => t.strategy?.trim() || "Untagged");
}

export function bySymbol(trades: readonly Trade[]): BucketRow[] {
  return bucketTrades(trades, (t) => t.symbol?.trim().toUpperCase() || null);
}

export function byDirection(trades: readonly Trade[]): BucketRow[] {
  return bucketTrades(trades, (t) => t.direction);
}

export function byGrade(trades: readonly Trade[]): BucketRow[] {
  const order: Record<string, number> = { "A+": 0, A: 1, B: 2, C: 3, D: 4 };
  return bucketTrades(trades, (t) => {
    if (t.reviewPending) return null;
    return GRADE_LABEL[Math.round(t.setupQuality)] ?? null;
  }).sort((a, b) => (order[a.key] ?? 9) - (order[b.key] ?? 9));
}

export function byConfluence(trades: readonly Trade[]): BucketRow[] {
  const map = new Map<string, Trade[]>();
  for (const t of trades) {
    const seen = new Set<string>();
    for (const raw of t.confluences ?? []) {
      const c = raw.trim();
      if (!c || seen.has(c)) continue;
      seen.add(c);
      const list = map.get(c) ?? [];
      list.push(t);
      map.set(c, list);
    }
  }
  return [...map.entries()]
    .map(([key, list]) => bucketTrades(list, () => key)[0])
    .filter((r): r is BucketRow => Boolean(r))
    .sort((a, b) => b.pnl - a.pnl || b.count - a.count);
}

/** Combos symbole × stratégie : ce qui paie réellement, pas juste un tag isolé. */
export function byCombo(trades: readonly Trade[]): BucketRow[] {
  return bucketTrades(trades, (t) => {
    const symbol = t.symbol?.trim().toUpperCase() ?? "";
    const strategy = t.strategy?.trim() ?? "";
    if (symbol && strategy) return `${symbol} · ${strategy}`;
    return strategy || symbol || null;
  });
}

/* ── Temps : sessions, demi-heures, heure × jour, durée de détention ──────── */

export type SessionKey = "asia" | "london" | "ny_am" | "ny_pm";

export interface SessionRow {
  key: SessionKey;
  window: string;
  pnl: number;
  count: number;
  wins: number;
  losses: number;
  decided: number;
  winRate: number | null;
}

export interface HalfHourRow {
  /** Minute de la journée (0–1439), multiple de 30. */
  minute: number;
  pnl: number;
  count: number;
  wins: number;
  losses: number;
  decided: number;
  winRate: number | null;
}

export interface HourCell {
  pnl: number;
  count: number;
}

export interface TimeStats {
  sessions: SessionRow[];
  sessionByKey: Record<SessionKey, SessionRow>;
  halfHours: HalfHourRow[];
  bestHalfHour: HalfHourRow | null;
  worstHalfHour: HalfHourRow | null;
  /** Clé `${jour}-${heure}` — jour 0 = lundi … 4 = vendredi. */
  hourWeekday: Record<string, HourCell>;
  hourWeekdayMaxAbs: number;
  hourTotals: { hour: number; pnl: number; count: number }[];
  weekdayIndex: Record<string, number>;
  entryCoverage: number;
  total: number;
}

export const SESSION_WINDOWS: Record<SessionKey, string> = {
  asia: "18:00 – 02:00",
  london: "02:00 – 08:00",
  ny_am: "08:00 – 12:00",
  ny_pm: "12:00 – 18:00",
};

export function sessionKeyForMinute(minute: number): SessionKey {
  if (minute >= 1080 || minute < 120) return "asia";
  if (minute < 480) return "london";
  if (minute < 720) return "ny_am";
  return "ny_pm";
}

export function weekdayIndexMon0(date: string): number {
  const d = parseCivilDate(date);
  if (Number.isNaN(d.getTime())) return -1;
  return (d.getDay() + 6) % 7;
}

export function formatHalfHour(minute: number): string {
  const startH = Math.floor(minute / 60);
  const startM = minute % 60;
  const endTotal = minute + 30;
  const endH = Math.floor(endTotal / 60) % 24;
  const endM = endTotal % 60;
  return `${pad(startH)}:${pad(startM)} – ${pad(endH)}:${pad(endM)}`;
}

export function computeTimeStats(trades: readonly Trade[], locale = "en-US"): TimeStats {
  void locale;
  const sessionAcc: Record<SessionKey, SessionRow> = {
    asia: {
      key: "asia",
      window: SESSION_WINDOWS.asia,
      pnl: 0,
      count: 0,
      wins: 0,
      losses: 0,
      decided: 0,
      winRate: null,
    },
    london: {
      key: "london",
      window: SESSION_WINDOWS.london,
      pnl: 0,
      count: 0,
      wins: 0,
      losses: 0,
      decided: 0,
      winRate: null,
    },
    ny_am: {
      key: "ny_am",
      window: SESSION_WINDOWS.ny_am,
      pnl: 0,
      count: 0,
      wins: 0,
      losses: 0,
      decided: 0,
      winRate: null,
    },
    ny_pm: {
      key: "ny_pm",
      window: SESSION_WINDOWS.ny_pm,
      pnl: 0,
      count: 0,
      wins: 0,
      losses: 0,
      decided: 0,
      winRate: null,
    },
  };
  const halfMap = new Map<number, HalfHourRow>();
  const hourWeekday: Record<string, HourCell> = {};
  const hourTotalsMap = new Map<number, { pnl: number; count: number }>();
  let entryCoverage = 0;
  let maxAbs = 0;

  for (const t of trades) {
    const minute = easternEntryMinute(t);
    if (minute === null || !Number.isFinite(t.pnl)) continue;
    entryCoverage += 1;
    const key = sessionKeyForMinute(minute);
    const s = sessionAcc[key];
    s.pnl += t.pnl;
    s.count += 1;
    if (!isBreakEven(t)) {
      s.decided += 1;
      if (t.pnl > 0) s.wins += 1;
      else s.losses += 1;
    }

    const halfMinute = Math.floor(minute / 30) * 30;
    const half = halfMap.get(halfMinute) ?? {
      minute: halfMinute,
      pnl: 0,
      count: 0,
      wins: 0,
      losses: 0,
      decided: 0,
      winRate: null,
    };
    half.pnl += t.pnl;
    half.count += 1;
    if (!isBreakEven(t)) {
      half.decided += 1;
      if (t.pnl > 0) half.wins += 1;
      else half.losses += 1;
    }
    halfMap.set(halfMinute, half);

    const hour = Math.floor(minute / 60);
    const ht = hourTotalsMap.get(hour) ?? { pnl: 0, count: 0 };
    ht.pnl += t.pnl;
    ht.count += 1;
    hourTotalsMap.set(hour, ht);

    const wd = weekdayIndexMon0(t.date);
    if (wd >= 0 && wd <= 4) {
      const cellKey = `${wd}-${hour}`;
      const cell = hourWeekday[cellKey] ?? { pnl: 0, count: 0 };
      cell.pnl += t.pnl;
      cell.count += 1;
      hourWeekday[cellKey] = cell;
      maxAbs = Math.max(maxAbs, Math.abs(cell.pnl));
    }
  }

  const sessions = Object.values(sessionAcc).map((s) => ({
    ...s,
    pnl: Math.round(s.pnl * 100) / 100,
    winRate: s.decided > 0 ? s.wins / s.decided : null,
  }));
  const ranked = [...sessions].sort((a, b) => b.pnl - a.pnl || b.count - a.count);
  const halfHours = [...halfMap.values()]
    .map((h) => ({
      ...h,
      pnl: Math.round(h.pnl * 100) / 100,
      winRate: h.decided > 0 ? h.wins / h.decided : null,
    }))
    .sort((a, b) => a.minute - b.minute);
  const activeHalf = halfHours.filter((h) => h.count > 0);
  const bestHalfHour = activeHalf.length
    ? activeHalf.reduce((a, b) => (b.pnl > a.pnl ? b : a))
    : null;
  const worstHalfHour = activeHalf.length
    ? activeHalf.reduce((a, b) => (b.pnl < a.pnl ? b : a))
    : null;
  const hourTotals = [...hourTotalsMap.entries()]
    .map(([hour, v]) => ({ hour, pnl: Math.round(v.pnl * 100) / 100, count: v.count }))
    .sort((a, b) => a.hour - b.hour);

  return {
    sessions: ranked,
    sessionByKey: {
      asia: sessions.find((s) => s.key === "asia")!,
      london: sessions.find((s) => s.key === "london")!,
      ny_am: sessions.find((s) => s.key === "ny_am")!,
      ny_pm: sessions.find((s) => s.key === "ny_pm")!,
    },
    halfHours,
    bestHalfHour,
    worstHalfHour,
    hourWeekday,
    hourWeekdayMaxAbs: Math.round(maxAbs * 100) / 100,
    hourTotals,
    weekdayIndex: {},
    entryCoverage,
    total: trades.length,
  };
}

/* ── Durée de détention ───────────────────────────────────────────────────── */

export interface HoldBucket {
  key: string;
  label: string;
  pnl: number;
  count: number;
  wins: number;
  decided: number;
  avgPnl: number;
  winRate: number | null;
}

export interface HoldStats {
  buckets: HoldBucket[];
  avgMinutes: number | null;
  avgWinMinutes: number | null;
  avgLossMinutes: number | null;
  coverage: number;
  total: number;
  medianMinutes: number | null;
}

export function holdMinutes(t: Pick<Trade, "entryTime" | "exitTime">): number | null {
  const parse = (s: string) => {
    const m = /^([01]?\d|2[0-3]):([0-5]\d)/.exec((s ?? "").trim());
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  };
  const a = parse(t.entryTime);
  const b = parse(t.exitTime);
  if (a === null || b === null) return null;
  let diff = b - a;
  if (diff < 0) diff += 24 * 60;
  return diff;
}

const HOLD_RANGES: { key: string; label: string; test: (m: number) => boolean }[] = [
  { key: "under1", label: "< 1m", test: (m) => m < 1 },
  { key: "1to5", label: "1–5m", test: (m) => m >= 1 && m <= 5 },
  { key: "5to15", label: "5–15m", test: (m) => m > 5 && m <= 15 },
  { key: "15to60", label: "15–60m", test: (m) => m > 15 && m <= 60 },
  { key: "1to4h", label: "1–4h", test: (m) => m > 60 && m <= 240 },
  { key: "4hplus", label: "4h+", test: (m) => m > 240 },
];

export function computeHoldStats(trades: readonly Trade[]): HoldStats {
  const buckets: HoldBucket[] = HOLD_RANGES.map((r) => ({
    key: r.key,
    label: r.label,
    pnl: 0,
    count: 0,
    wins: 0,
    decided: 0,
    avgPnl: 0,
    winRate: null,
  }));
  const all: number[] = [];
  const winDurations: number[] = [];
  const lossDurations: number[] = [];
  for (const t of trades) {
    const mins = holdMinutes(t);
    if (mins === null) continue;
    all.push(mins);
    const bucketIdx = HOLD_RANGES.findIndex((r) => r.test(mins));
    const bucket = buckets[bucketIdx === -1 ? buckets.length - 1 : bucketIdx];
    bucket.pnl += t.pnl;
    bucket.count += 1;
    if (!isBreakEven(t)) {
      bucket.decided += 1;
      if (t.pnl > 0) {
        bucket.wins += 1;
        winDurations.push(mins);
      } else {
        lossDurations.push(mins);
      }
    }
  }
  const mean = (arr: number[]) => (arr.length ? arr.reduce((s, v) => s + v, 0) / arr.length : null);
  const sorted = [...all].sort((a, b) => a - b);
  const medianMinutes = sorted.length
    ? sorted.length % 2
      ? sorted[(sorted.length - 1) / 2]
      : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2
    : null;
  return {
    buckets: buckets.map((b) => ({
      ...b,
      pnl: Math.round(b.pnl * 100) / 100,
      avgPnl: b.count > 0 ? b.pnl / b.count : 0,
      winRate: b.decided > 0 ? b.wins / b.decided : null,
    })),
    avgMinutes: mean(all),
    avgWinMinutes: mean(winDurations),
    avgLossMinutes: mean(lossDurations),
    coverage: all.length,
    total: trades.length,
    medianMinutes,
  };
}

export function formatDurationMinutes(mins: number | null): string {
  if (mins === null || !Number.isFinite(mins)) return "—";
  if (mins < 1) return "<1m";
  if (mins < 60) return `${Math.round(mins)}m`;
  const h = Math.floor(mins / 60);
  const m = Math.round(mins % 60);
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

export * from "./journalAnalyticsBehavior";
export * from "./journalAnalyticsRisk";
