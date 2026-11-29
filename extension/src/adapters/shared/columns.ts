import { parseClock } from "../../detector/clock";
import {
  findSymbol,
  parseNumber,
  type OrderEvent,
  type OrderKind,
  type OrderStatus,
} from "../../detector/parse";

/**
 * LECTURE D'UNE LIGNE DE TABLEAU PAR COLONNES NOMMÉES — pur, sans DOM.
 *
 * Les plateformes de trading affichent leurs ordres et exécutions dans des
 * tableaux (historique, positions, ordres). Lire chaque cellule par le NOM de
 * sa colonne (« Status », « Order ID », « Avg Fill Price »…) est bien plus sûr
 * que lire la ligne comme une phrase : la quantité exécutée, le prix moyen,
 * l'identifiant de l'ordre sont là où la plateforme les met.
 */

export type Column =
  | "symbol"
  | "side"
  | "type"
  | "quantity"
  | "filled"
  | "price"
  | "limitPrice"
  | "stopPrice"
  | "status"
  | "time"
  | "orderId"
  | "fillId"
  | "parentId"
  | "pnl"
  | "commission";

const SYNONYMS: [Column, RegExp][] = [
  ["fillId", /^(fill id|execution id|exec id|exec\. id|trade id|fill #)$/],
  ["parentId", /^(parent id|parent|parent order|linked order|oco id)$/],
  ["orderId", /^(order id|id|order #|order no\.?|order number|ordre|n° ordre|order)$/],
  ["symbol", /^(symbol|instrument|contract|ticker|market|symbole|instrument name|product)$/],
  ["side", /^(side|action|direction|b\/s|buy\/sell|sens)$/],
  ["type", /^(type|order type|kind|type d'ordre)$/],
  [
    "filled",
    /^(filled|filled qty|filled quantity|exec qty|executed|executed qty|qty filled|exécuté|quantité exécutée)$/,
  ],
  ["quantity", /^(qty|quantity|size|contracts|lots|quantité|qty\.|amount|volume)$/],
  [
    "price",
    /^(price|avg price|avg\.? fill price|avg fill|fill price|average price|average fill price|execution price|exec price|prix|prix moyen|prix d'exécution)$/,
  ],
  ["limitPrice", /^(limit price|limit|prix limite)$/],
  ["stopPrice", /^(stop price|stop|prix stop)$/],
  ["status", /^(status|state|statut|état)$/],
  [
    "time",
    /^(time|date|date\/time|placing time|filled time|fill time|execution time|closing time|created|updated|heure|date et heure)$/,
  ],
  ["pnl", /^(p&l|pnl|p\/l|profit|realized p&l|net p&l|realized pnl|résultat|gain\/perte)$/],
  ["commission", /^(commission|commissions|fee|fees|frais)$/],
];

const clean = (h: string) => h.toLowerCase().replace(/\s+/g, " ").replace(/[:*]$/, "").trim();

/** Les colonnes reconnues d'un en-tête : nom → index. */
export function mapColumns(headers: readonly string[]): Partial<Record<Column, number>> {
  const map: Partial<Record<Column, number>> = {};
  headers.forEach((raw, i) => {
    const h = clean(raw);
    const hit = SYNONYMS.find(([col, re]) => map[col] === undefined && re.test(h));
    if (hit) map[hit[0]] = i;
  });
  return map;
}

/** Un tableau d'ordres ou d'exécutions : un sens, un instrument, un prix ou un statut. */
export function isOrderTable(map: Partial<Record<Column, number>>): boolean {
  return (
    map.side !== undefined &&
    map.symbol !== undefined &&
    (map.price !== undefined || map.status !== undefined || map.filled !== undefined)
  );
}

function statusOf(text: string, isFillTable: boolean): OrderStatus | null {
  const t = text.toLowerCase();
  if (/reject|refus|denied/.test(t)) return "rejected";
  if (/cancel|annul|expired/.test(t)) return "cancelled";
  if (/partial|partiel/.test(t)) return "partially_filled";
  if (/fill|execut|exécut|done|complete/.test(t)) return "filled";
  if (/work|pending|accepted|placed|new|open|active|attente|submitted/.test(t)) return "working";
  if (!t && isFillTable) return "filled";
  return null;
}

function sideOf(text: string): "buy" | "sell" | null {
  const t = text.toLowerCase();
  if (/\b(buy|long|achat|b)\b/.test(t)) return "buy";
  if (/\b(sell|short|vente|s)\b/.test(t)) return "sell";
  return null;
}

function kindOf(text: string): OrderKind | null {
  const t = text.toLowerCase();
  if (/stop[\s-]*loss|\bsl\b/.test(t)) return "stop_loss";
  if (/take[\s-]*profit|\btp\b/.test(t)) return "take_profit";
  if (/stop/.test(t)) return "stop";
  if (/limit/.test(t)) return "limit";
  if (/market|mkt/.test(t)) return "market";
  return null;
}

const DATED_CONTRACT = /^[A-Z]{1,4}[FGHJKMNQUVXZ][0-9]{1,4}$/;

/**
 * Une ligne → un événement d'ordre, ou `null` si la ligne ne dit pas
 * clairement ce qu'elle est (mieux vaut manquer un ordre que l'inventer).
 */
export function rowToEvent(
  headers: readonly string[],
  cells: readonly string[],
  timeZone: string,
): OrderEvent | null {
  const map = mapColumns(headers);
  if (!isOrderTable(map)) return null;
  const cell = (c: Column) => (map[c] === undefined ? "" : (cells[map[c] as number] ?? "").trim());
  const num = (c: Column) => (cell(c) ? parseNumber(cell(c)) : null);
  const isFillTable =
    map.fillId !== undefined || (map.status === undefined && map.price !== undefined);
  const status = statusOf(cell("status"), isFillTable);
  const side = sideOf(cell("side"));
  const rawSymbol = cell("symbol");
  const symbol = findSymbol(rawSymbol.toUpperCase());
  if (!status || !side || !symbol) return null;
  const token = rawSymbol.toUpperCase().split(":").pop()?.replace(/!$/, "") ?? "";
  const kind = kindOf(cell("type"));
  const filled = num("filled");
  const quantity = num("quantity");
  const isFill = status === "filled" || status === "partially_filled";
  // Un ordre de protection en attente : son prix est le stop / la limite.
  const price = isFill
    ? (num("price") ?? (kind === "limit" ? num("limitPrice") : null))
    : (num("stopPrice") ?? num("limitPrice") ?? num("price"));
  const time = cell("time");
  return {
    status,
    side,
    // Quantité de CE fill quand la plateforme n'en donne que le cumul : le
    // suivi la déduit de `filledQuantity` et de l'identité de l'ordre.
    quantity: isFill ? (filled ?? quantity) : quantity,
    symbol,
    price: price !== null && price > 0 ? price : null,
    kind,
    pnl: num("pnl"),
    at: time ? parseClock(time, timeZone) : null,
    text: cells.join(" · ").slice(0, 300),
    orderId: cell("orderId") || null,
    fillId: cell("fillId") || null,
    linkedOrderId: cell("parentId") || null,
    intent: null,
    contract: DATED_CONTRACT.test(token) ? token : null,
    filledQuantity: isFill && map.filled !== undefined ? filled : null,
    source: "dom",
  };
}
