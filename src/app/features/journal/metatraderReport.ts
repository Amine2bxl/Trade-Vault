/**
 * LIRE UN RAPPORT METATRADER - module PUR.
 *
 * MetaTrader n'exporte pas de CSV : l'historique s'enregistre en page HTML. Ce
 * module en tire un tableau que l'import du journal lit comme n'importe quel
 * fichier (clés, doublons et preuve d'import compris).
 *
 * Une ligne est reconnue à sa FORME, pas aux titres : ceux-ci suivent la langue
 * du terminal (« Positions », « Posiciones »), alors que « buy » et « sell »
 * restent en anglais. Vérifié sur des rapports MT5 anglais et espagnol et sur un
 * relevé MT4 détaillé.
 *
 *   MT5, position fermée : ouverture, n°, symbole, sens, volume, prix, S/L, T/P,
 *                          clôture, prix, commission, swap, profit
 *   MT4, ordre fermé     : n°, ouverture, sens, volume, symbole, prix, S/L, T/P,
 *                          clôture, prix, commission, taxes, swap, profit
 *
 * Ordres, transactions, dépôts et positions ouvertes n'ont pas cette forme : ils
 * sont ignorés. Le S/L du rapport est le DERNIER posé, pas le stop initial : on
 * n'en déduit aucun risque.
 */
import type { Trade } from "@/domain/trade";
import type { Field } from "./csvImport";

export interface MetaTraderReport {
  platform: "MetaTrader 5" | "MetaTrader 4";
  headers: string[];
  rows: string[][];
}

const HEADERS = [
  "Open time",
  "Close time",
  "Symbol",
  "Type",
  "Net P&L",
  "Commission",
  "Swap",
  "Ticket",
  "Volume",
  "Open price",
  "Close price",
];
const VOLUME = 8;
const OPEN_PRICE = 9;
const CLOSE_PRICE = 10;

/** Les colonnes sont connues : rien à deviner. L'ouverture porte date ET heure. */
export const METATRADER_MAPPING: Readonly<Partial<Record<Field, number>>> = {
  date: 0,
  entryTime: 0,
  exitTime: 1,
  symbol: 2,
  direction: 3,
  pnl: 4,
  fees: 5,
  tradeId: 7,
};

const DATE = /^\d{4}\.\d{2}\.\d{2} \d{2}:\d{2}(:\d{2})?$/;
const ID = /^\d+$/;
const SIDE = /^(buy|sell)$/i;

/** « 10 000.00 » : MetaTrader sépare les milliers par une espace. */
function amount(cell: string | undefined): number | null {
  const s = (cell ?? "").replace(/\s/g, "");
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null;
}

/**
 * Les cellules VISIBLES d'une ligne. MT5 glisse une cellule cachée (le
 * commentaire) au milieu de la ligne : la compter décalerait tous les montants.
 */
function visibleCells(row: string): string[] {
  const cells: string[] = [];
  for (const part of row.split(/<t[dh](?=[\s>])/i).slice(1)) {
    const end = part.indexOf(">");
    if (end < 0) continue;
    if (/class\s*=\s*["']?[^"'>]*\bhidden\b/i.test(part.slice(0, end))) continue;
    cells.push(
      part
        .slice(end + 1)
        .split(/<\/t[dhr]/i, 1)[0]
        .replace(/<[^>]*>/g, "")
        .replace(/&nbsp;|&#160;/gi, " ")
        .replace(/&amp;/gi, "&")
        .replace(/\s+/g, " ")
        .trim(),
    );
  }
  return cells;
}

interface ClosedTrade {
  platform: MetaTraderReport["platform"];
  id: string;
  open: string;
  close: string;
  symbol: string;
  side: string;
  volume: string;
  openPrice: string;
  closePrice: string;
  /** Commission, et taxes sous MT4. */
  costs: string[];
  swap: string;
  profit: string;
}

function closedTrade(c: string[]): ClosedTrade | null {
  if (c.length >= 13 && DATE.test(c[0]) && ID.test(c[1]) && SIDE.test(c[3]) && DATE.test(c[8]))
    return {
      platform: "MetaTrader 5",
      open: c[0],
      id: c[1],
      symbol: c[2],
      side: c[3],
      volume: c[4],
      openPrice: c[5],
      close: c[8],
      closePrice: c[9],
      costs: [c[10]],
      swap: c[11],
      profit: c[12],
    };
  if (c.length >= 14 && ID.test(c[0]) && DATE.test(c[1]) && SIDE.test(c[2]) && DATE.test(c[8]))
    return {
      platform: "MetaTrader 4",
      id: c[0],
      open: c[1],
      side: c[2],
      volume: c[3],
      symbol: c[4],
      openPrice: c[5],
      close: c[8],
      closePrice: c[9],
      costs: [c[10], c[11]],
      swap: c[12],
      profit: c[13],
    };
  return null;
}

export const isHtml = (text: string): boolean => /<(!doctype html|html|table)\b/i.test(text);

/** `null` : ce n'est pas un rapport MetaTrader, ou il ne contient aucun trade fermé. */
export function readMetaTraderReport(html: string): MetaTraderReport | null {
  let platform: MetaTraderReport["platform"] | null = null;
  const rows: string[][] = [];
  const seen = new Map<string, number>();
  for (const row of html.split(/<tr(?=[\s>])/i).slice(1)) {
    const t = closedTrade(visibleCells(row));
    // Un ordre a presque la même forme, mais son volume s'écrit « 0.50 / 0.50 »
    // et son état (« filled ») tient la place du prix de clôture.
    if (!t || amount(t.volume) === null || amount(t.closePrice) === null) continue;
    const costs = t.costs.map(amount);
    const swap = amount(t.swap);
    const profit = amount(t.profit);
    // MT4 garde la jambe vide d'une couverture (« close hedge by ») : volume 0,
    // résultat 0. Ce n'est pas un trade.
    if (amount(t.volume) === 0 && profit === 0) continue;
    platform ??= t.platform;
    // Le profit affiché est BRUT : commission, taxes et swap sont à part. Un
    // montant illisible laisse le P&L vide, et l'import refuse la ligne.
    const known = [...costs, swap, profit].every((n) => n !== null);
    const sum = (list: (number | null)[]) =>
      Math.round(list.reduce<number>((a, n) => a + (n ?? 0), 0) * 100) / 100 + 0;
    // Une position fermée en plusieurs fois garde son numéro : sans rang, la
    // deuxième clôture passerait pour une correction de la première.
    const rank = (seen.get(t.id) ?? 0) + 1;
    seen.set(t.id, rank);
    rows.push([
      t.open,
      t.close,
      t.symbol,
      t.side,
      known ? sum([...costs, swap, profit]).toFixed(2) : "",
      known ? sum(costs).toFixed(2) : "",
      known ? sum([swap]).toFixed(2) : "",
      rank === 1 ? t.id : `${t.id}-${rank}`,
      t.volume,
      t.openPrice,
      t.closePrice,
    ]);
  }
  return platform ? { platform, headers: [...HEADERS], rows } : null;
}

/** Volume et prix, que l'import générique ne lit pas mais que le rapport donne. */
export function withReportPrices(trades: Trade[], sourceRows: readonly string[][]): Trade[] {
  return trades.map((trade, i) => ({
    ...trade,
    quantity: amount(sourceRows[i]?.[VOLUME]),
    entryPrice: amount(sourceRows[i]?.[OPEN_PRICE]),
    exitPrice: amount(sourceRows[i]?.[CLOSE_PRICE]),
  }));
}
