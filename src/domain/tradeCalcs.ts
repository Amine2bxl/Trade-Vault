import { formatMoney } from "@/shared/currency";
import { AI_LIMITS } from "@/domain/ai-limits";
import { Trade, TradeStats, isBreakEven, measuredR } from "./trade";
import { compareRealizedChronological, hasVerifiedRealizedOrder } from "./tradeOrder";

export function computeStats(trades: Trade[]): TradeStats {
  const empty: TradeStats = {
    totalPnl: 0,
    winRate: 0,
    totalTrades: 0,
    wins: 0,
    losses: 0,
    breakEven: 0,
    avgWin: 0,
    avgLoss: 0,
    grossProfit: 0,
    grossLoss: 0,
    payoffRatio: null,
    profitFactor: null,
    maxDrawdown: 0,
    maxDrawdownOrderVerified: false,
    currentStreak: 0,
    currentStreakType: "none",
    bestTrade: null,
    worstTrade: null,
    avgRR: null,
    avgWinR: null,
    avgLossR: null,
    rSampleSize: 0,
    rCoveragePct: 0,
    dailyPnl: {},
    pnlByStrategy: {},
    pnlByDayOfWeek: {},
    equityCurve: [],
    mistakeStats: {},
  };

  if (trades.length === 0) return empty;

  const sorted = [...trades].sort(
    (a, b) => compareRealizedChronological(a, b) || a.id.localeCompare(b.id),
  );
  const totalPnl = trades.reduce((s, t) => s + t.pnl, 0);
  const beTrades = trades.filter(isBreakEven);
  const decisive = trades.filter((t) => !isBreakEven(t));
  const wins = decisive.filter((t) => t.pnl > 0);
  const losses = decisive.filter((t) => t.pnl < 0);
  // win rate excludes BE trades (industry standard)
  const decided = wins.length + losses.length;
  const winRate = decided > 0 ? wins.length / decided : 0;
  const avgWin = wins.length > 0 ? wins.reduce((s, t) => s + t.pnl, 0) / wins.length : 0;
  const avgLoss = losses.length > 0 ? losses.reduce((s, t) => s + t.pnl, 0) / losses.length : 0;
  const grossProfit = wins.reduce((s, t) => s + t.pnl, 0);
  const grossLoss = Math.abs(losses.reduce((s, t) => s + t.pnl, 0));
  const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : null;
  const payoffRatio = wins.length > 0 && avgLoss < 0 ? avgWin / Math.abs(avgLoss) : null;

  let peak = 0,
    maxDrawdown = 0,
    equity = 0;
  for (const t of sorted) {
    equity += t.pnl;
    if (equity > peak) peak = equity;
    const dd = peak - equity;
    if (dd > maxDrawdown) maxDrawdown = dd;
  }

  // Trades can close in a different order than they opened. The numerical
  // equity series is an estimate unless every close is time-ordered and
  // non-overlapping in minute-resolution; overnight exits require full dates.
  const maxDrawdownOrderVerified = hasVerifiedRealizedOrder(trades);

  const reversed = [...sorted].reverse();
  let currentStreak = 0;
  let currentStreakType: "win" | "loss" | "be" | "none" = "none";
  for (const t of reversed) {
    const type: "win" | "loss" | "be" = isBreakEven(t) ? "be" : t.pnl > 0 ? "win" : "loss";
    if (currentStreakType === "none") {
      currentStreakType = type;
      currentStreak = 1;
    } else if (type === currentStreakType) {
      currentStreak++;
    } else break;
  }

  const bestTrade = trades.reduce((b, t) => (t.pnl > b.pnl ? t : b), trades[0]);
  const worstTrade = trades.reduce((b, t) => (t.pnl < b.pnl ? t : b), trades[0]);

  // Le R réalisé = P&L net / risque initial, et seulement quand ce risque est
  // une donnée exploitable (`measuredR`, définition unique du produit). Un
  // risque à zéro importé signifie « inconnu », pas « trade à 0R ».
  const rValues = trades.map(measuredR).filter((r): r is number => r !== null);
  const rSampleSize = rValues.length;
  const rCoveragePct = Math.round((rSampleSize / trades.length) * 100);
  const avgRR = rSampleSize > 0 ? rValues.reduce((s, r) => s + r, 0) / rSampleSize : null;
  const rWinners = rValues.filter((r) => r > 0);
  const rLosers = rValues.filter((r) => r < 0);
  const avgWinR = rWinners.length
    ? rWinners.reduce((sum, r) => sum + r, 0) / rWinners.length
    : null;
  const avgLossR = rLosers.length ? rLosers.reduce((sum, r) => sum + r, 0) / rLosers.length : null;

  const dailyPnl: Record<string, number> = {};
  for (const t of trades) {
    dailyPnl[t.date] = (dailyPnl[t.date] || 0) + t.pnl;
  }

  const pnlByStrategy: Record<
    string,
    { pnl: number; count: number; wins: number; breakEven: number }
  > = {};
  for (const t of trades) {
    if (!pnlByStrategy[t.strategy])
      pnlByStrategy[t.strategy] = { pnl: 0, count: 0, wins: 0, breakEven: 0 };
    pnlByStrategy[t.strategy].pnl += t.pnl;
    pnlByStrategy[t.strategy].count++;
    if (isBreakEven(t)) pnlByStrategy[t.strategy].breakEven++;
    else if (t.pnl > 0) pnlByStrategy[t.strategy].wins++;
  }

  const pnlByDayOfWeek: Record<
    number,
    { pnl: number; count: number; wins: number; breakEven: number }
  > = {};
  for (const t of trades) {
    const dow = new Date(t.date + "T12:00:00").getDay();
    if (!pnlByDayOfWeek[dow]) pnlByDayOfWeek[dow] = { pnl: 0, count: 0, wins: 0, breakEven: 0 };
    pnlByDayOfWeek[dow].pnl += t.pnl;
    pnlByDayOfWeek[dow].count++;
    if (isBreakEven(t)) pnlByDayOfWeek[dow].breakEven++;
    else if (t.pnl > 0) pnlByDayOfWeek[dow].wins++;
  }

  const equityCurve: { date: string; equity: number }[] = [];
  let eq = 0;
  for (const date of Object.keys(dailyPnl).sort()) {
    eq += dailyPnl[date];
    equityCurve.push({ date, equity: Math.round(eq * 100) / 100 });
  }

  const mistakeStats: Record<string, { count: number; totalPnl: number }> = {};
  for (const t of trades) {
    for (const m of t.mistakes) {
      if (!mistakeStats[m]) mistakeStats[m] = { count: 0, totalPnl: 0 };
      mistakeStats[m].count++;
      mistakeStats[m].totalPnl += t.pnl;
    }
  }

  return {
    totalPnl,
    winRate,
    totalTrades: trades.length,
    wins: wins.length,
    losses: losses.length,
    breakEven: beTrades.length,
    avgWin,
    avgLoss,
    grossProfit,
    grossLoss,
    payoffRatio,
    profitFactor,
    maxDrawdown,
    maxDrawdownOrderVerified,
    currentStreak,
    currentStreakType,
    bestTrade,
    worstTrade,
    avgRR,
    avgWinR,
    avgLossR,
    rSampleSize,
    rCoveragePct,
    dailyPnl,
    pnlByStrategy,
    pnlByDayOfWeek,
    equityCurve,
    mistakeStats,
  };
}

/**
 * Applique la relation canonique du produit : **`pnl = riskAmount × rMultiple`**.
 *
 * Cette définition vivait en ligne dans le formulaire de trade ; elle est ici
 * pour que l'édition rapide du journal la partage au lieu d'en écrire une
 * seconde. Deux formules pour un même lien finiraient par diverger, et le P&L
 * cesserait de concorder avec le R affiché juste à côté.
 *
 * Un break-even reste à zéro : son P&L ne se déduit pas d'un risque.
 */
export function withPnlFromRiskAndR(trade: Trade, patch: Partial<Trade>): Trade {
  const next = { ...trade, ...patch };
  if (next.direction === "be" && !trade.broker && !trade.reviewPending) {
    return { ...next, pnl: 0, rMultiple: 0 };
  }
  // LE P&L OBSERVÉ FAIT FOI. Trois cas où le P&L n'est pas « risque × R » :
  // un trade broker (P&L net encaissé), un import pas encore relu (colonne du
  // fichier), et un trade dont le risque était inconnu (R stocké à 0, simple
  // valeur de compatibilité). Saisir le risque de l'un d'eux recalculait
  // `0 × R` ou `risque × ancien R` et ÉCRASAIT le P&L réel en base. Ici, une
  // édition du risque seul garde le P&L et en DÉDUIT le R.
  const riskOnly = patch.riskAmount !== undefined && patch.rMultiple === undefined;
  const observedPnl = !!trade.broker || !!trade.reviewPending || !(trade.riskAmount > 0);
  if (riskOnly && observedPnl) {
    const rMultiple =
      next.riskAmount > 0 ? Math.round((next.pnl / next.riskAmount) * 10000) / 10000 : 0;
    return { ...next, rMultiple };
  }
  // Sans risque, aucun P&L ne se déduit d'un R : on n'efface pas celui qui existe.
  if (!(next.riskAmount > 0)) return { ...next, pnl: trade.pnl };
  return { ...next, pnl: Math.round(next.riskAmount * next.rMultiple * 100) / 100 };
}

/** P&L signé dans la devise du trader : « +$1,234.50 », « -€80.00 », « +¥1,235 ». */
export function formatPnl(value: number): string {
  return formatMoney(value, { signed: true });
}

export function formatPct(value: number): string {
  return (value * 100).toFixed(1) + "%";
}

/**
 * Le taux de réussite À L'ÉCRAN : « - » tant qu'aucun trade n'est gagnant ou
 * perdant. Sans trade décidé, `winRate` vaut 0 par convention de calcul ;
 * afficher « 0.0% » dirait au trader qu'il a tout perdu.
 */
export function formatWinRate(s: { winRate: number; wins: number; losses: number }): string {
  return s.wins + s.losses > 0 ? formatPct(s.winRate) : "-";
}

// Shared shape sent to the AI coach (Insights page + floating AI Assistant) -
// caps volume and trims fields so both callers stay in sync with the backend schema.
/**
 * La copie d'un trade envoyée à l'IA, bornée aux limites du schéma serveur
 * (`AI_LIMITS`). Sans ces bornes, UNE note de plus de 1 500 caractères
 * faisait rejeter tout le contexte : Jarvis répondait alors sans journal.
 * Le trade complet reste intact en base et dans le journal.
 */
export function toInsightTradesPayload(trades: Trade[]) {
  const cut = (v: string | undefined | null, max: number) => (v ?? "").slice(0, max);
  const tags = (list: string[] | undefined, max: number) =>
    (list ?? []).slice(0, max).map((x) => cut(x, AI_LIMITS.tradeTag));
  return trades.slice(0, 200).map((t) => ({
    date: t.date,
    symbol: cut(t.symbol, AI_LIMITS.tradeSymbol),
    direction: cut(t.direction, AI_LIMITS.tradeDirection),
    pnl: t.pnl,
    // Le modèle reçoit la même vérité que les écrans : `null` quand le R n'est
    // pas mesurable, jamais le 0 de compatibilité stocké en base.
    rMultiple: (() => {
      const r = measuredR(t);
      return r === null ? null : Math.round(r * 100) / 100;
    })(),
    strategy: cut(t.strategy, AI_LIMITS.tradeStrategy),
    mistakes: tags(t.mistakes, AI_LIMITS.tradeMistakes),
    // Un import non relu porte une qualité par défaut, pas une note du trader.
    setupQuality: t.reviewPending ? null : t.setupQuality,
    confluences: tags(t.confluences, AI_LIMITS.tradeConfluences),
    ...(t.notes ? { notes: t.notes.slice(0, AI_LIMITS.tradeNote) } : {}),
  }));
}

const shortDates = new Map<string, Intl.DateTimeFormat>();

/**
 * « 20 oct. », « Oct 20 » ; l'année n'apparaît que si ce n'est pas la nôtre. Le
 * mois est écrit en lettres : « 05/10/26 » se lit 5 octobre à Paris et 10 mai à
 * New York, et presque tous les comptes sont en anglais.
 */
export function formatShortDate(dateStr: string, lang: string, now: Date = new Date()): string {
  const d = new Date(dateStr + "T12:00:00");
  if (Number.isNaN(d.getTime())) return dateStr;
  const withYear = d.getFullYear() !== now.getFullYear();
  const key = `${lang}|${withYear}`;
  let fmt = shortDates.get(key);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat(lang, {
      day: "numeric",
      month: "short",
      ...(withYear ? { year: "numeric" as const } : {}),
    });
    shortDates.set(key, fmt);
  }
  return fmt.format(d);
}

export function getDuration(entryTime: string, exitTime: string): string {
  if (!entryTime || !exitTime) return "-";
  const [eh, em] = entryTime.split(":").map(Number);
  const [xh, xm] = exitTime.split(":").map(Number);
  let diffMin = xh * 60 + xm - (eh * 60 + em);
  if (diffMin < 0) diffMin += 24 * 60;
  const h = Math.floor(diffMin / 60);
  const m = diffMin % 60;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

// Small helpers for BE display
export function directionLabel(d: "long" | "short" | "be"): string {
  if (d === "be") return "BE";
  if (d === "long") return "L";
  return "S";
}

export function directionBadgeClass(d: "long" | "short" | "be"): string {
  // Le sens n'est pas un résultat : vert et rouge restent au P&L, sinon un
  // short gagnant se lit comme une perte.
  if (d === "long") return "bg-white/10 text-white";
  if (d === "short") return "bg-transparent text-slate-300 ring-1 ring-inset ring-white/20";
  return "bg-slate-500/15 text-slate-300";
}
