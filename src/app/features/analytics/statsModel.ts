/**
 * LE MODÈLE DE LA PAGE STATISTIQUES — pur, sans React ni accès réseau.
 *
 * Chaque forme répond à une question du trader :
 *   • `edgeRows`   : d'où vient mon P&L ? (setup, marché, sens)
 *   • `resultDots` : à quoi ressemblent mes trades, un par un ?
 *   • `rhythmRow`, `monthBuckets`, `sessionGrid` : quand est-ce que je gagne ?
 *   • `signedScale`: une échelle commune pour des colonnes de part et d'autre
 *     du zéro.
 * Les mesures viennent de `computeStats` et `winRateOf` : rien n'est redéfini.
 */
import type { Trade } from "@/domain/trade";
import { isBreakEven } from "@/domain/trade";
import { computeStats } from "@/domain/tradeCalcs";
import {
  MIN_BUCKET_SAMPLE,
  getSessionForTrade,
  winRateOf,
  type BucketStat,
  type TradingSession,
} from "@/domain/quantStats";
import { easternClockOf } from "@/domain/easternClock";

export interface EdgeRow {
  key: string;
  count: number;
  pnl: number;
  expectancy: number;
  /** `null` sous l'échantillon minimum : un total est vrai à toute taille, un taux non. */
  winRate: number | null;
  profitFactor: number | null;
  avgR: number | null;
}

export type EdgeSort = "pnl" | "count" | "winRate" | "expectancy" | "profitFactor" | "avgR";

export function edgeRows(
  trades: readonly Trade[],
  keyOf: (trade: Trade) => string | null,
): EdgeRow[] {
  const groups = new Map<string, Trade[]>();
  for (const trade of trades) {
    const key = keyOf(trade) || "—";
    const list = groups.get(key);
    if (list) list.push(trade);
    else groups.set(key, [trade]);
  }
  const rows = [...groups].map(([key, list]) => {
    const one = computeStats(list);
    const enough = one.wins + one.losses >= MIN_BUCKET_SAMPLE;
    return {
      key,
      count: one.totalTrades,
      pnl: one.totalPnl,
      expectancy: one.totalPnl / one.totalTrades,
      winRate: enough ? one.winRate : null,
      profitFactor: enough ? one.profitFactor : null,
      avgR: one.rSampleSize >= MIN_BUCKET_SAMPLE ? one.avgRR : null,
    };
  });
  return sortEdgeRows(rows, "pnl");
}

/** Du plus grand au plus petit ; une mesure absente va toujours en bas. */
export function sortEdgeRows(rows: readonly EdgeRow[], by: EdgeSort): EdgeRow[] {
  return [...rows].sort((a, b) => {
    const x = a[by];
    const y = b[by];
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    return y - x || b.pnl - a.pnl || a.key.localeCompare(b.key);
  });
}

export interface DotColumn {
  /** Bornes de la colonne, en montant ; `from === to === 0` pour les neutres. */
  from: number;
  to: number;
  side: -1 | 0 | 1;
  count: number;
  /** La colonne du bord ramasse tout ce qui dépasse l'échelle. */
  open: boolean;
}

export interface ResultDots {
  columns: DotColumn[];
  /** Largeur d'une colonne, en montant. */
  step: number;
  /** Un point vaut ce nombre de trades (1 tant que la pile tient). */
  perDot: number;
  /** Hauteur de la plus haute pile, en points. */
  rows: number;
}

const NICE = [1, 2, 2.5, 5, 10];
/** Le premier pas rond (1, 2, 2,5, 5 × 10ⁿ) au moins égal à `raw`. */
export function niceStep(raw: number): number {
  if (!(raw > 0) || !Number.isFinite(raw)) return 1;
  const unit = 10 ** Math.floor(Math.log10(raw));
  return unit * (NICE.find((n) => n * unit >= raw * (1 - 1e-9)) ?? 10);
}

/** Le montant sous lequel tombent 97 % des résultats d'un côté. */
function reach(amounts: number[]): number {
  if (amounts.length === 0) return 0;
  const sorted = [...amounts].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.97))];
}

/**
 * CHAQUE TRADE EST UN POINT, rangé par montant : pertes à gauche du zéro,
 * gains à droite, neutres sur le zéro. L'échelle suit 97 % des trades ; un
 * résultat hors norme se range dans la colonne du bord au lieu d'écraser
 * toutes les autres. Aucun trade n'est perdu : la somme des colonnes est `n`.
 */
export function resultDots(
  trades: readonly Pick<Trade, "pnl">[],
  { maxColumns = 56, maxRows = 24 }: { maxColumns?: number; maxRows?: number } = {},
): ResultDots {
  const values = trades.map((t) => t.pnl).filter(Number.isFinite);
  const losses = values.filter((v) => v < 0).map((v) => -v);
  const wins = values.filter((v) => v > 0);
  const step = niceStep((reach(losses) + reach(wins)) / Math.max(4, maxColumns - 3));
  const width = (list: number[]) =>
    list.length === 0 ? 0 : Math.max(1, Math.ceil(reach(list) / step));
  const side = (list: number[], sign: -1 | 1): DotColumn[] => {
    const n = width(list);
    const top = list.reduce((m, v) => Math.max(m, v), 0);
    const counts = new Array<number>(n).fill(0);
    /* Une borne exacte appartient à la colonne du dessous : 200 $ est dans
       « 150 à 200 », comme son étiquette le dit. */
    for (const v of list) counts[Math.min(n - 1, Math.max(0, Math.ceil(v / step - 1e-9) - 1))]++;
    return counts.map((count, i) => ({
      from: i * step * sign || 0,
      to: (i + 1) * step * sign,
      side: sign,
      count,
      open: i === n - 1 && top > n * step,
    }));
  };
  const flat = values.filter((v) => isBreakEven({ pnl: v })).length;
  const columns: DotColumn[] = [
    ...side(losses, -1).reverse(),
    ...(flat > 0 ? [{ from: 0, to: 0, side: 0 as const, count: flat, open: false }] : []),
    ...side(wins, 1),
  ];
  const tallest = Math.max(0, ...columns.map((c) => c.count));
  const perDot = Math.max(1, Math.ceil(tallest / maxRows));
  return { columns, step, perDot, rows: Math.ceil(tallest / perDot) };
}

/**
 * Part de la hauteur donnée à chaque côté du zéro. Une série sans perte
 * n'ouvre pas de place sous le zéro, et inversement.
 */
export function signedScale(values: readonly number[]): { up: number; down: number; top: number } {
  const hi = Math.max(0, ...values);
  const lo = Math.max(0, ...values.map((v) => -v));
  const top = hi + lo;
  return top === 0 ? { up: 1, down: 0, top: 1 } : { up: hi / top, down: lo / top, top };
}

/** Une colonne du rythme : une heure, un jour de la semaine ou un mois. */
export interface RhythmRow {
  key: string;
  label: string;
  pnl: number;
  trades: number;
  /** En pour cent, arrondi ; `null` sous l'échantillon minimum. */
  winRate: number | null;
}

export function rhythmRow(key: string, label: string, bucket: BucketStat): RhythmRow {
  const rate = winRateOf(bucket);
  return {
    key,
    label,
    pnl: Math.round(bucket.pnl * 100) / 100,
    trades: bucket.count,
    winRate: rate === null ? null : Math.round(rate * 100),
  };
}

/** Le P&L par mois civil, du plus ancien au plus récent (« AAAA-MM »). */
export function monthBuckets(
  trades: readonly Pick<Trade, "date" | "pnl">[],
): [string, BucketStat][] {
  const map = new Map<string, BucketStat>();
  for (const trade of trades) {
    const key = trade.date.slice(0, 7);
    const b = map.get(key) ?? { pnl: 0, count: 0, wins: 0, breakEven: 0 };
    b.pnl += trade.pnl;
    b.count++;
    if (isBreakEven(trade)) b.breakEven++;
    else if (trade.pnl > 0) b.wins++;
    map.set(key, b);
  }
  return [...map].sort(([a], [b]) => a.localeCompare(b));
}

export interface SessionGrid {
  /** Clé « session-jour », jour de 0 (dimanche) à 6. */
  cells: Record<string, { pnl: number; count: number }>;
  /** Le plus grand montant d'une case, en valeur absolue. */
  top: number;
  /** Trades par jour, pour ne montrer le week-end que s'il en porte. */
  byDay: Record<number, number>;
}

/** Session × jour, sur la seule horloge prouvée ; les autres trades sont exclus. */
export function sessionGrid(trades: readonly Trade[]): SessionGrid {
  const cells: SessionGrid["cells"] = {};
  const byDay: Record<number, number> = {};
  for (const trade of trades) {
    const session: TradingSession | null = getSessionForTrade(trade);
    if (!session) continue;
    // Même horloge que la session : le jour de New York quand l'instant est
    // prouvé (un trade de 20 h ET est déjà le lendemain à Paris).
    const day =
      easternClockOf(trade.entryAt)?.weekday ?? new Date(`${trade.date}T12:00:00`).getDay();
    byDay[day] = (byDay[day] ?? 0) + 1;
    const cell = (cells[`${session}-${day}`] ??= { pnl: 0, count: 0 });
    cell.pnl += trade.pnl;
    cell.count++;
  }
  const top = Math.max(0, ...Object.values(cells).map((c) => Math.abs(c.pnl)));
  return { cells, top, byDay };
}

/** Lundi à vendredi toujours ; samedi et dimanche dès qu'ils portent un trade. */
export function weekDaysWith(count: Record<number, number>): number[] {
  return [1, 2, 3, 4, 5, 6, 0].filter((d) => (d >= 1 && d <= 5) || (count[d] ?? 0) > 0);
}
