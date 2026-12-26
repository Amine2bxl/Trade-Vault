/**
 * LE BUDGET DE L'APPAREIL — une seule réponse pour toutes les scènes vivantes
 * (poussière d'ambiance, Jarvis, globe, courbe en particules).
 *
 * Chaque module décidait seul de sa densité (16 000 points sur un téléphone,
 * 32 000 ailleurs, DPR 2 partout). Un ordinateur à deux cœurs ou un téléphone
 * en économie de données payait la même facture qu'un poste de bureau. On lit
 * ici ce que le navigateur dit de la machine — cœurs, mémoire, économie de
 * données, écran étroit — et on rend un multiplicateur de densité et un
 * plafond de DPR. Lu une fois, mis en cache : aucun coût par image.
 */

export interface DeviceBudget {
  /** Multiplicateur de densité des particules (0.4 → 1). */
  density: number;
  /** Plafond du rapport de pixels pour les toiles WebGL et 2D. */
  dprCap: number;
  /** Appareil modeste : scènes simplifiées, pas d'effet de curseur. */
  low: boolean;
}

let cached: DeviceBudget | null = null;

export function deviceBudget(): DeviceBudget {
  if (cached) return cached;
  if (typeof window === "undefined") return { density: 1, dprCap: 2, low: false };
  const nav = navigator as Navigator & {
    deviceMemory?: number;
    connection?: { saveData?: boolean };
  };
  const cores = nav.hardwareConcurrency || 4;
  const memory = nav.deviceMemory ?? 8;
  const saveData = nav.connection?.saveData === true;
  const narrow = window.matchMedia("(max-width: 767px)").matches;

  let density = 1;
  if (cores <= 4) density *= 0.7;
  if (memory <= 4) density *= 0.75;
  if (narrow) density *= 0.7;
  if (saveData) density *= 0.6;
  density = Math.max(0.4, Math.min(1, density));
  const low = density < 0.6 || saveData;
  cached = { density, dprCap: low ? 1.25 : narrow ? 1.5 : 2, low };
  return cached;
}
