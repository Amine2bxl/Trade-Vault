/**
 * LIRE LE FICHIER DU VISITEUR - module PUR, sans réseau.
 *
 * Réutilise le lecteur CSV de l'application (mêmes synonymes de colonnes, mêmes
 * montants refusés plutôt que devinés) et y ajoute l'ordre des dates.
 */
import {
  detectFormat,
  guessMapping,
  mapRowsToTrades,
  type Field,
} from "../../features/journal/csvImport";
import {
  clockColumn,
  dateCells,
  detectDateOrder,
  withReadableDates,
  type DateOrder,
  type DetectedOrder,
} from "../../features/journal/csvDates";
import {
  decodeImportBuffer,
  isTradingViewOrders,
  parseCsvWithRescue,
} from "../../features/journal/importRescue";
import {
  METATRADER_MAPPING,
  isHtml,
  readMetaTraderReport,
} from "../../features/journal/metatraderReport";
import type { Trade } from "@/domain/trade";

export type Currency = "USD" | "EUR" | "GBP" | null;
export type Mapping = Partial<Record<Field, number>>;

export interface FileTable {
  headers: string[];
  rows: string[][];
  format: string | null;
  mapping: Mapping;
  currency: Currency;
}

export function readTable(
  buffer: ArrayBuffer,
  lang: "en" | "fr",
): FileTable | "unreadable" | "noHeaders" | "orders" | "notReport" {
  let text: string;
  try {
    text = decodeImportBuffer(buffer, lang).text;
  } catch {
    return "unreadable";
  }
  const report = readMetaTraderReport(text);
  if (report)
    return {
      headers: report.headers,
      rows: report.rows,
      format: report.platform,
      mapping: { ...METATRADER_MAPPING },
      currency: null,
    };
  if (isHtml(text)) return "notReport";
  const { headers, rows } = parseCsvWithRescue(text, lang);
  if (headers.length === 0 || rows.length === 0) return "noHeaders";
  if (isTradingViewOrders(headers)) return "orders";
  const mapping = completeDates(guessMapping(headers), headers);
  return {
    headers,
    rows,
    format: detectFormat(headers),
    mapping,
    currency: currencyOf(rows, headers, mapping),
  };
}

/**
 * Beaucoup d'exports n'ont pas de colonne « Date » : l'horodatage d'entrée la
 * contient (NinjaTrader), ou l'inverse (TopStep), ou l'heure est dans une
 * colonne « Time ». Une même colonne sert alors aux deux champs.
 */
function completeDates(guessed: Mapping, headers: string[]): Mapping {
  const mapping = { ...guessed };
  mapping.date ??= mapping.entryTime ?? mapping.exitTime;
  mapping.entryTime ??= clockColumn(headers) ?? mapping.date;
  return mapping;
}

/** La devise n'est dite que si le fichier l'écrit ; sinon, aucune. */
function currencyOf(rows: string[][], headers: string[], mapping: Mapping): Currency {
  if (mapping.pnl === undefined) return null;
  const i = mapping.pnl;
  const cells = [headers[i], ...rows.slice(0, 50).map((r) => r[i] ?? "")].join(" ");
  const found = [
    ["USD", /\$|\bUSD\b/i],
    ["EUR", /€|\bEUR\b/i],
    ["GBP", /£|\bGBP\b/i],
  ].filter(([, re]) => (re as RegExp).test(cells));
  return found.length === 1 ? (found[0][0] as Currency) : null;
}

export function orderOf(table: FileTable, mapping: Mapping): DetectedOrder {
  return detectDateOrder(dateCells(table.rows, mapping));
}

export function readTrades(
  table: FileTable,
  mapping: Mapping,
  order: DateOrder,
): { trades: Trade[]; ignored: number } {
  const { valid, invalid } = mapRowsToTrades(
    withReadableDates(table.rows, mapping, order),
    mapping,
  );
  return { trades: valid, ignored: invalid };
}

/** Un export inventé et reproductible, pour essayer l'outil sans fichier. */
export function exampleCsv(): string {
  let seed = 20261228;
  const next = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const clock = (m: number) =>
    `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  const firstDay = Date.parse("2026-09-07T00:00:00Z"); // un lundi
  const lines = ["Symbol,Side,Entry Time,Exit Time,Net P&L"];
  for (let d = 0; d < 45; d++) {
    const date = new Date(firstDay + (Math.floor(d / 5) * 7 + (d % 5)) * 86_400_000);
    const day = date.toISOString().slice(0, 10);
    let at = 570 + Math.floor(next() * 25);
    let losses = 0;
    for (let k = 0; k < 6; k++) {
      const chasing = losses > 0 && k > 0;
      const win = next() < (chasing ? 0.34 : 0.52);
      const size = win ? 110 + next() * 170 : -(80 + next() * 70) * (next() < 0.09 ? 3.4 : 1);
      const end = at + 4 + Math.floor(next() * 28);
      lines.push(
        `${next() < 0.75 ? "NQ" : "ES"},${next() < 0.55 ? "Long" : "Short"},${day} ${clock(at)},${day} ${clock(end)},$${size.toFixed(2)}`.replace(
          "$-",
          "-$",
        ),
      );
      losses = win ? 0 : losses + 1;
      if (next() < (win ? 0.55 : 0.25)) break;
      at = end + (win ? 12 + Math.floor(next() * 40) : 2 + Math.floor(next() * 20));
    }
  }
  return lines.join("\n");
}
