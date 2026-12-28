/**
 * COMBIEN CES TRADES ONT COÛTÉ — module PUR, exécuté dans le navigateur.
 *
 * Un export de broker ne dit ni l'intention ni l'émotion : on ne nomme donc
 * AUCUNE erreur psychologique. On repère des FAITS vérifiables dans le fichier
 * (une reprise dix minutes après une perte, un trade de plus que d'habitude) et
 * on additionne leur résultat, gains compris.
 *
 * Trois règles d'honnêteté :
 *   • un trade n'est compté qu'une fois dans le total, même s'il coche tout ;
 *   • sous `MIN_BUCKET_SAMPLE` cas, un repère est listé sans montant ;
 *   • un écart que le hasard explique est annoncé comme tel (`clear`).
 */
import type { Trade } from "./trade";
import { computeStats } from "./tradeCalcs";
import { MIN_BUCKET_SAMPLE } from "./quantStats";

/** En dessous, aucun montant : le fichier est trop court. */
export const MIN_FILE_TRADES = 20;
export const REENTRY_MINUTES = 15;
export const OVERSIZED_FACTOR = 2;
export const RISK_UP_FACTOR = 1.5;
const MIN_DAYS = 10;
/** Part minimale des trades qui doivent porter une donnée pour s'en servir. */
const MIN_COVERAGE = 0.8;

export type PatternId =
  | "quickReentry"
  | "afterTwoLosses"
  | "beyondUsualCount"
  | "riskUpAfterLoss"
  | "oversizedLoss";

export interface Pattern {
  id: PatternId;
  /** `missing` : le fichier ne contient pas de quoi le chercher. */
  status: "measured" | "tooFew" | "missing";
  missing?: "time" | "risk" | "history";
  n: number;
  /** Résultat net des trades repérés ; pour `oversizedLoss`, le seul excédent. */
  pnl: number;
  /** Le seuil propre au fichier (nombre par jour, perte ou risque habituel). */
  threshold: number | null;
  /** L'écart avec les autres trades dépasse-t-il le hasard ? `null` : la
   *  question n'a pas de sens (repère choisi d'après le résultat). */
  clear: boolean | null;
}

export interface MistakeCost {
  trades: number;
  days: number;
  netPnl: number;
  grossLoss: number;
  winRate: number | null;
  enough: boolean;
  patterns: Pattern[];
  /** Somme sans double compte ; négative = ces trades ont coûté. */
  total: number;
  flagged: number;
  /** Cumul réel, et cumul une fois ces trades retirés — même ordre. */
  curve: { actual: number; without: number }[];
}

const round = (n: number) => Math.round(n * 100) / 100;
const minutes = (clock: string | undefined): number | null => {
  const m = clock?.match(/^(\d{2}):(\d{2})/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};
const quantile = (values: number[], q: number): number => {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.max(0, Math.ceil(q * s.length) - 1)] ?? 0;
};
const median = (values: number[]): number => {
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length === 0 ? 0 : s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

/** Deux moyennes séparées de plus de deux erreurs types. */
function differs(a: number[], b: number[]): boolean {
  if (a.length < MIN_BUCKET_SAMPLE || b.length < MIN_BUCKET_SAMPLE) return false;
  const stat = (v: number[]) => {
    const mean = v.reduce((x, y) => x + y, 0) / v.length;
    const variance = v.reduce((x, y) => x + (y - mean) ** 2, 0) / (v.length - 1);
    return { mean, error: variance / v.length };
  };
  const [x, y] = [stat(a), stat(b)];
  const error = Math.sqrt(x.error + y.error);
  return error > 0 && Math.abs(x.mean - y.mean) / error >= 2;
}

/** Ordre chronologique ; à égalité, l'ordre du fichier (retourné s'il va du
 *  plus récent au plus ancien, ce que font beaucoup d'exports). */
function chronological(trades: readonly Trade[]): Trade[] {
  const key = (t: Trade) => `${t.date} ${t.entryTime || ""}`;
  const list = [...trades];
  if (list.length > 1 && key(list[0]) > key(list[list.length - 1])) list.reverse();
  return list
    .map((t, i) => ({ t, i, k: key(t) }))
    .sort((a, b) => (a.k < b.k ? -1 : a.k > b.k ? 1 : a.i - b.i))
    .map((x) => x.t);
}

export function mistakeCost(input: readonly Trade[]): MistakeCost {
  const trades = chronological(input.filter((t) => Number.isFinite(t.pnl)));
  const stats = computeStats(trades);
  const byDay = new Map<string, number[]>();
  trades.forEach((t, i) => {
    const day = byDay.get(t.date);
    if (day) day.push(i);
    else byDay.set(t.date, [i]);
  });

  const clocks = trades.map((t) => minutes(t.entryTime));
  const known = clocks.filter((c) => c !== null);
  const hasTime =
    known.length >= trades.length * MIN_COVERAGE && new Set(known).size > 1 && trades.length > 0;
  const risks = trades.map((t) => t.riskAmount).filter((r) => r > 0);
  const hasRisk = risks.length >= trades.length * MIN_COVERAGE && trades.length > 0;

  const usualCount = Math.max(
    2,
    quantile(
      [...byDay.values()].map((d) => d.length),
      0.75,
    ),
  );
  const usualRisk = median(risks);
  const losses = trades.filter((t) => t.pnl < 0).map((t) => -t.pnl);
  const usualLoss = median(losses);

  const hits: Record<Exclude<PatternId, "oversizedLoss">, Set<number>> = {
    quickReentry: new Set(),
    afterTwoLosses: new Set(),
    beyondUsualCount: new Set(),
    riskUpAfterLoss: new Set(),
  };
  if (hasTime)
    for (const day of byDay.values()) {
      let stopped = false;
      day.forEach((i, rank) => {
        const entry = clocks[i];
        if (rank >= usualCount) hits.beyondUsualCount.add(i);
        if (stopped) hits.afterTwoLosses.add(i);
        const previous = rank > 0 ? day[rank - 1] : null;
        if (previous !== null && entry !== null && trades[previous].pnl < 0) {
          // La sortie si le fichier la donne, sinon l'entrée : l'écart est alors
          // surestimé, on repère donc moins de reprises, jamais davantage.
          const exit = minutes(trades[previous].exitTime) ?? clocks[previous];
          const gap = exit === null ? -1 : entry - exit;
          if (gap >= 0 && gap <= REENTRY_MINUTES && entry !== clocks[previous])
            hits.quickReentry.add(i);
          if (gap >= 0 && hasRisk && trades[i].riskAmount >= usualRisk * RISK_UP_FACTOR)
            hits.riskUpAfterLoss.add(i);
        }
        if (previous !== null && trades[previous].pnl < 0 && trades[i].pnl < 0) stopped = true;
      });
    }

  const pattern = (
    id: keyof typeof hits,
    threshold: number | null,
    missing: Pattern["missing"] | null,
  ): Pattern => {
    if (missing) return { id, status: "missing", missing, n: 0, pnl: 0, threshold, clear: null };
    const set = hits[id];
    const inside = trades.filter((_, i) => set.has(i)).map((t) => t.pnl);
    const outside = trades.filter((_, i) => !set.has(i)).map((t) => t.pnl);
    const measured = inside.length >= MIN_BUCKET_SAMPLE;
    return {
      id,
      status: measured ? "measured" : "tooFew",
      n: inside.length,
      pnl: measured ? round(inside.reduce((a, b) => a + b, 0)) : 0,
      threshold,
      clear: measured ? differs(inside, outside) : null,
    };
  };

  const time = hasTime ? null : ("time" as const);
  const excess = trades.map((t) =>
    losses.length >= MIN_BUCKET_SAMPLE && -t.pnl > usualLoss * OVERSIZED_FACTOR
      ? -t.pnl - usualLoss * OVERSIZED_FACTOR
      : 0,
  );
  const oversized = excess.filter((e) => e > 0);
  const patterns: Pattern[] = [
    pattern("quickReentry", REENTRY_MINUTES, time),
    pattern("afterTwoLosses", null, time),
    pattern("beyondUsualCount", usualCount, time ?? (byDay.size < MIN_DAYS ? "history" : null)),
    pattern("riskUpAfterLoss", round(usualRisk), time ?? (hasRisk ? null : "risk")),
    {
      id: "oversizedLoss",
      status: oversized.length >= MIN_BUCKET_SAMPLE ? "measured" : "tooFew",
      n: oversized.length,
      pnl: oversized.length >= MIN_BUCKET_SAMPLE ? -round(oversized.reduce((a, b) => a + b, 0)) : 0,
      threshold: round(usualLoss * OVERSIZED_FACTOR),
      clear: null,
    },
  ];

  const enough = trades.length >= MIN_FILE_TRADES;
  const counted = new Set(
    patterns.flatMap((p) =>
      p.status === "measured" && p.id !== "oversizedLoss" ? [...hits[p.id]] : [],
    ),
  );
  const capped = patterns.at(-1)?.status === "measured";
  let actual = 0;
  let without = 0;
  let flagged = 0;
  const curve = trades.map((t, i) => {
    const part = counted.has(i) ? t.pnl : capped ? -excess[i] : 0;
    if (counted.has(i) || (capped && excess[i] > 0)) flagged++;
    actual += t.pnl;
    without += t.pnl - part;
    return { actual: round(actual), without: round(without) };
  });

  return {
    trades: trades.length,
    days: byDay.size,
    netPnl: round(actual),
    grossLoss: round(losses.reduce((a, b) => a + b, 0)),
    winRate: stats.wins + stats.losses > 0 ? stats.wins / (stats.wins + stats.losses) : null,
    enough,
    patterns,
    total: enough ? round(actual - without) : 0,
    flagged: enough ? flagged : 0,
    curve,
  };
}
