/**
 * L'OBJECTIF DU MOIS — en argent, à partir d'un pourcentage.
 *
 * Le profil enregistre un pourcentage ENTIER (« 5 » pour 5 %). Le tableau de
 * bord le multipliait tel quel par le capital : l'objectif de 5 % sur
 * 27 220 $ s'affichait 136 100 $ au lieu de 1 361 $, et la jauge restait à
 * zéro. La conversion vit ici, une seule fois, et se teste.
 */
import type { Trade } from "./trade";
import { computeStats } from "./tradeCalcs";

export interface MonthlyObjective {
  monthPnl: number;
  monthTrades: number;
  monthDrawdown: number;
  /** Montant à atteindre ; `null` sans objectif ou sans capital connu. */
  targetAmount: number | null;
  /** Part de l'objectif atteinte (1 = atteint), jamais négative. */
  share: number;
}

/** @param targetPercent pourcentage entier : 5 veut dire 5 %. @param month « YYYY-MM ». */
export function monthlyObjective(
  trades: Trade[],
  startingBalance: number,
  targetPercent: number | null,
  month: string,
): MonthlyObjective {
  const monthStart = `${month}-01`;
  const current = trades.filter((t) => t.date >= monthStart);
  const monthPnl = current.reduce((s, t) => s + t.pnl, 0);
  // Le capital à l'ouverture du mois : solde de départ + P&L déjà réalisé.
  const opening =
    startingBalance + trades.reduce((s, t) => (t.date < monthStart ? s + t.pnl : s), 0);
  const targetAmount =
    targetPercent !== null && targetPercent > 0 && opening > 0
      ? (targetPercent / 100) * opening
      : null;
  return {
    monthPnl,
    monthTrades: current.length,
    monthDrawdown: computeStats(current).maxDrawdown,
    targetAmount,
    share: targetAmount ? Math.max(0, monthPnl / targetAmount) : 0,
  };
}
