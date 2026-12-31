import type { MonthlyReportData, WeekLine } from "@/domain/monthlyReport";
import type { Trade } from "@/app/types";

/** Calculs propres à la page Rapports - purs, sans React ni lecture réseau. */

export type RailState = "archived" | "live" | "missing" | "empty";

export interface RailMonth {
  /** `YYYY-MM` */
  month: string;
  state: RailState;
  /** Résultat du rapport ; `null` tant qu'aucun rapport n'existe. */
  pnl: number | null;
  trades: number;
}

export interface DayCell {
  /** `YYYY-MM-DD` */
  date: string;
  pnl: number;
  trades: number;
}

export interface WeekCell extends WeekLine {
  days: DayCell[];
}

type ReportRef = { month: string; live: boolean; pnl: number; trades: number };

const cents = (n: number) => Math.round(n * 100) / 100;

/** Les années à proposer, de la plus ancienne à la plus récente. */
export function railYears(months: readonly string[]): number[] {
  return [...new Set(months.map((m) => Number(m.slice(0, 4))))].sort((a, b) => a - b);
}

/** Les douze mois d'une année : rapport prêt, en cours, à générer, ou rien. */
export function railMonths(
  year: number,
  reports: readonly ReportRef[],
  missing: readonly string[],
  tradesByMonth: ReadonlyMap<string, number>,
): RailMonth[] {
  return Array.from({ length: 12 }, (_, i) => {
    const month = `${year}-${String(i + 1).padStart(2, "0")}`;
    const report = reports.find((r) => r.month === month);
    if (report)
      return {
        month,
        state: report.live ? "live" : "archived",
        pnl: report.pnl,
        trades: report.trades,
      };
    const trades = tradesByMonth.get(month) ?? 0;
    return { month, state: missing.includes(month) ? "missing" : "empty", pnl: null, trades };
  });
}

/**
 * Le mois jour par jour, découpé comme dans le rapport archivé : jours 1-7,
 * 8-14, 15-21, 22-28, puis le reste.
 */
export function monthWeeks(month: string, trades: readonly Trade[]): WeekCell[] {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const byDay = new Map<string, { pnl: number; trades: number }>();
  for (const t of trades) {
    if (t.date.slice(0, 7) !== month) continue;
    const day = byDay.get(t.date) ?? { pnl: 0, trades: 0 };
    byDay.set(t.date, { pnl: day.pnl + t.pnl, trades: day.trades + 1 });
  }
  const weeks: WeekCell[] = [];
  for (let d = 1; d <= last; d++) {
    const index = Math.min(4, Math.floor((d - 1) / 7));
    const week = (weeks[index] ??= { week: index + 1, pnl: 0, trades: 0, days: [] });
    const date = `${month}-${String(d).padStart(2, "0")}`;
    const day = byDay.get(date) ?? { pnl: 0, trades: 0 };
    week.days.push({ date, pnl: cents(day.pnl), trades: day.trades });
    week.pnl = cents(week.pnl + day.pnl);
    week.trades += day.trades;
  }
  return weeks;
}

/**
 * L'échelle des colonnes : la place du zéro (en % depuis le haut) et la hauteur
 * d'un dollar. Une seule échelle pour les gains et les pertes ; le zéro se
 * déplace pour ne pas réserver de place vide au côté le plus court.
 */
export function dayScale(weeks: readonly WeekCell[]): { zero: number; perCent: number } {
  const values = weeks.flatMap((w) => w.days.map((d) => d.pnl));
  const top = Math.max(0, ...values);
  const span = top - Math.min(0, ...values);
  return span === 0 ? { zero: 50, perCent: 0 } : { zero: (top / span) * 100, perCent: 100 / span };
}

/**
 * Les trades affichés sont-ils ceux du rapport ? Un rapport archivé porte sur
 * tous les comptes, et un trade a pu changer depuis : dans ces deux cas, la
 * courbe, les jours et les sessions décriraient autre chose que le total.
 */
export function matchesReport(
  weeks: readonly WeekCell[],
  report: Pick<MonthlyReportData, "totalPnl" | "trades">,
): boolean {
  const pnl = weeks.reduce((sum, w) => sum + w.pnl, 0);
  const trades = weeks.reduce((sum, w) => sum + w.trades, 0);
  return trades === report.trades && Math.abs(pnl - report.totalPnl) < 0.015;
}
