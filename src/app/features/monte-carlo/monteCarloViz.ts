import type { StrategyProjection } from "@/modules/probability/strategy";
import { niceEquityScale } from "@/app/trading/chartTheme";

/**
 * Ce que le laboratoire Monte Carlo dessine, sans React : l'échelle de
 * l'éventail, la tranche posée à son bord et la répartition des séries. Les
 * probabilités viennent du moteur (`modules/probability/strategy`) ; ici on
 * compte, on ne simule pas.
 */

export type ProjectionView = "capital" | "drawdown" | "objective";

/** `gain` et `loss` sont doublés d'un aplat ou d'une hachure à l'écran. */
export type SliceTone = "gain" | "neutral" | "loss";
export interface SliceBin {
  /** Bornes en montant, `from` < `to`. */
  from: number;
  to: number;
  gain: number;
  neutral: number;
  loss: number;
}
export interface Slice {
  bins: SliceBin[];
  /** Le plus grand effectif d'une classe : l'échelle des barres. */
  peak: number;
  /** Part des trajectoires qui répondent à la question de la vue : au-dessus du
   *  capital, repli au-delà de la perte admise, ou objectif déjà atteint. */
  share: number;
}

/**
 * L'axe des montants, à paliers ronds. `top` et `bottom` sont les valeurs en
 * haut et en bas du cadre : un repli se lit vers le bas, donc zéro est en haut.
 * Le cadre suit P5-P95 ; les trajectoires extrêmes sont rognées, pas les calculs.
 */
export function fanScale(
  values: number[],
  view: ProjectionView,
): { top: number; bottom: number; ticks: number[] } {
  const { domain, ticks } = niceEquityScale(view === "drawdown" ? [0, ...values] : values);
  if (view !== "drawdown") return { top: domain[1], bottom: domain[0], ticks };
  return { top: 0, bottom: domain[1], ticks: ticks.filter((v) => v >= 0) };
}

/** La répartition des 10 000 trajectoires à une étape de l'éventail. */
export function sliceAt(
  result: StrategyProjection,
  view: ProjectionView,
  index: number,
  range: { top: number; bottom: number },
  count: number,
): Slice {
  const { config: c, points, runs, objectiveStops: stops, outcomes } = result;
  const lo = Math.min(range.top, range.bottom),
    width = Math.abs(range.top - range.bottom) / count;
  const bins: SliceBin[] = Array.from({ length: count }, (_, i) => ({
    from: lo + width * i,
    to: lo + width * (i + 1),
    gain: 0,
    neutral: 0,
    loss: 0,
  }));
  const step = points[index],
    matrix = view === "drawdown" ? result.drawdownPaths : result.paths;
  let hits = 0;
  for (let run = 0; run < runs; run++) {
    const stopped = view === "objective" && stops[run] <= step;
    const value = stopped ? result.objectiveBalances[run] : matrix[run * points.length + index];
    let tone: SliceTone = "neutral";
    if (view === "objective") {
      if (stopped && outcomes[run] === 1) tone = "gain";
      else if (stopped && outcomes[run] === 2) tone = "loss";
    } else if (view === "drawdown") {
      if (value >= c.lossLimit) tone = "loss";
    } else if (value !== c.balance) tone = value > c.balance ? "gain" : "loss";
    if (tone === (view === "drawdown" ? "loss" : "gain")) hits++;
    // Hors cadre, la trajectoire est rognée comme sa ligne : la ranger dans la
    // classe du bord dessinerait un pic qui n'existe pas.
    const at = (value - lo) / width;
    if (at < 0 || at > count) continue;
    bins[Math.min(count - 1, Math.floor(at))][tone]++;
  }
  return {
    bins,
    peak: Math.max(1, ...bins.map((b) => b.gain + b.neutral + b.loss)),
    share: hits / runs,
  };
}

/** Combien de trajectoires ont connu chaque plus longue série de pertes. La
 *  dernière classe regroupe la queue pour garder des barres lisibles. */
export function streakBins(
  streaks: number[],
  maxBars = 24,
): { streak: number; label: string; probability: number }[] {
  if (!streaks.length) return [];
  let longest = 0,
    shortest = Infinity;
  for (const s of streaks) {
    longest = Math.max(longest, s);
    shortest = Math.min(shortest, s);
  }
  const last = Math.min(longest, shortest + maxBars - 1);
  const counts = new Array<number>(last - shortest + 1).fill(0);
  for (const s of streaks) counts[Math.min(s, last) - shortest]++;
  return counts.map((n, i) => ({
    streak: shortest + i,
    label: shortest + i === last && last < longest ? `${last}+` : String(shortest + i),
    probability: (n / streaks.length) * 100,
  }));
}
