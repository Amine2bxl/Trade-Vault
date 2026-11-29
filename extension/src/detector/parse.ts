import { futuresSpecFor } from "../../../src/domain/futuresContracts";

/**
 * LECTURE D'UN ÉVÉNEMENT D'ORDRE dans un texte quelconque — notification
 * (« Buy 1 NQ filled @ 12,000.25 »), ligne d'un tableau d'ordres
 * (« NQH3 Sell 2 Limit 12010 Working »), message de refus.
 *
 * Pur et sans DOM : le content script lui passe le texte des nœuds ajoutés à
 * la page. Générique par construction — aucun sélecteur d'aucun site — donc
 * PROBABILISTE : un texte qui ne dit pas clairement son statut, son sens et
 * son instrument n'est pas un événement. Mieux vaut manquer un ordre que d'en
 * inventer un.
 */

export type OrderStatus =
  | "placed"
  | "working"
  | "filled"
  | "partially_filled"
  | "rejected"
  | "cancelled"
  | "closed";
export type OrderKind = "market" | "limit" | "stop" | "stop_loss" | "take_profit";

export interface OrderEvent {
  status: OrderStatus;
  side: "buy" | "sell" | null;
  quantity: number | null;
  symbol: string | null;
  price: number | null;
  kind: OrderKind | null;
  /** P&L réalisé quand le texte l'annonce. */
  pnl: number | null;
  /** Instant ISO quand le texte porte une date et une heure complètes. */
  at: string | null;
  /** Texte source, tronqué : pour le journal de la fenêtre. */
  text: string;
  /** Identité de l'ordre chez la plateforme (« Order #12345 »), si dite. */
  orderId?: string | null;
  /** Identité du fill chez la plateforme, si dite. */
  fillId?: string | null;
  /** Ordre d'entrée que ce fill ferme, ou que ce stop protège, si dit. */
  linkedOrderId?: string | null;
  /** « to open » / « to close » quand la plateforme le dit. */
  intent?: "open" | "close" | null;
  /** Contrat exact (« NQH3 »), si lu. */
  contract?: string | null;
  /** Quantité DÉJÀ exécutée de l'ordre quand la plateforme la donne (cumul). */
  filledQuantity?: number | null;
  /** D'où vient l'événement : tableau structuré, texte, état de l'app. */
  source?: "native" | "dom" | "ocr";
}

/**
 * Un mot ENTIER, accents compris : `\b` de JavaScript ne connaît que l'ASCII
 * et ne voit pas la fin de « exécuté » ni le mot « à ».
 */
const word = (src: string) =>
  new RegExp(String.raw`(?<![\p{L}\p{N}_])(?:${src})(?![\p{L}\p{N}_])`, "iu");

// Statuts, du plus décisif au moins décisif : « rejected » l'emporte sur
// « placed » dans « Order placed then rejected ».
const STATUS_RULES: [OrderStatus, RegExp][] = [
  [
    "rejected",
    word("rejected|refused|denied|declined|rejet[ée]e?s?|refus[ée]e?s?|rechazad[ao]|abgelehnt"),
  ],
  ["cancelled", word("cancell?ed|annul[ée]e?s?|cancelad[ao]|storniert")],
  [
    "partially_filled",
    word(String.raw`partial(?:ly)?[\s-]*fill(?:ed)?|partiellement\s+ex[ée]cut[ée]e?`),
  ],
  [
    "filled",
    word(
      // « Position opened », « Entered long » : une entrée EXÉCUTÉE, dite autrement.
      String.raw`filled|executed|ex[ée]cut[ée]e?s?|ejecutad[ao]|ausgef[üu]hrt|fill|(?:position|trade)\s+(?:opened|entered)|entered\s+(?:long|short)|opened\s+(?:a\s+)?(?:long|short)|position\s+ouverte|trade\s+ouvert`,
    ),
  ],
  [
    "closed",
    word(String.raw`position\s+closed|closed|cl[ôo]tur[ée]e?|ferm[ée]e?|cerrad[ao]|geschlossen`),
  ],
  ["working", word(String.raw`working|pending|en\s+attente|pendiente|ausstehend|active\s+order`)],
  ["placed", word("placed|submitted|accepted|sent|plac[ée]e?|soumis|envoy[ée]e?|colocad[ao]")],
];

const BUY_RE = word("buy|bought|long|achat|achet[ée]e?|acheter|compra|kauf");
const SELL_RE = word("sell|sold|short|vente|vendu|vendre|venta|verkauf");

const KIND_RULES: [OrderKind, RegExp][] = [
  ["stop_loss", word(String.raw`stop[\s-]*loss|sl|stop\s+de\s+protection`)],
  ["take_profit", word(String.raw`take[\s-]*profit|tp|objectif|target`)],
  ["limit", word("limit|limite")],
  ["stop", word("stop")],
  ["market", word("market|march[ée]|mkt")],
];

/** Mots en capitales qui ne sont pas des instruments. */
const NOT_SYMBOLS = new Set([
  "BUY",
  "SELL",
  "LONG",
  "SHORT",
  "LIMIT",
  "STOP",
  "MARKET",
  "MKT",
  "ORDER",
  "FILLED",
  "AT",
  "TP",
  "SL",
  "PNL",
  "USD",
  "EUR",
  "GBP",
  "QTY",
  "LOT",
  "LOTS",
  "OCO",
  "GTC",
  "DAY",
  "IOC",
  "FOK",
  "ID",
  "OK",
  "PM",
  "AM",
  "ET",
  "UTC",
  "EST",
  "EDT",
  "CET",
  "ACHAT",
  "VENTE",
  "THE",
]);
const FOREX_RE = /\b([A-Z]{3})\/?([A-Z]{3})\b/;
const CURRENCIES = new Set([
  "USD",
  "EUR",
  "GBP",
  "JPY",
  "CHF",
  "CAD",
  "AUD",
  "NZD",
  "XAU",
  "XAG",
  "BTC",
  "ETH",
]);

/**
 * Un nombre écrit à l'anglaise ou à la française : « 12,000.25 »,
 * « 12 000,25 », « 12.000,25 », « 1.08523 ». Un seul séparateur « , » suivi
 * d'exactement trois chiffres est un séparateur de milliers.
 */
export function parseNumber(raw: string): number | null {
  let s = raw.replace(/[\s\u00a0\u202f$\u20ac\u00a3]/g, "").replace(/[\u2212\u2013]/g, "-");
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  if (s.startsWith("+")) s = s.slice(1);
  if (s.startsWith("-")) {
    negative = !negative;
    s = s.slice(1);
  }
  if (!/^[0-9][0-9.,]*$/.test(s)) return null;
  const lastDot = s.lastIndexOf(".");
  const lastComma = s.lastIndexOf(",");
  if (lastDot >= 0 && lastComma >= 0) {
    const decimal = lastDot > lastComma ? "." : ",";
    const thousands = decimal === "." ? "," : ".";
    s = s.split(thousands).join("").replace(decimal, ".");
  } else if (lastComma >= 0) {
    const parts = s.split(",");
    s = parts.length === 2 && parts[1].length !== 3 ? `${parts[0]}.${parts[1]}` : parts.join("");
  } else if ((s.match(/\./g) ?? []).length > 1) {
    s = s.split(".").join("");
  }
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return negative ? -n : n;
}

const NUM = String.raw`[-+\u2212]?\(?\$?\s?[0-9][0-9.,\u00a0\u202f ]*[0-9]\)?|[-+\u2212]?\$?[0-9]`;

export function findSymbol(text: string): string | null {
  const fx = FOREX_RE.exec(text.toUpperCase());
  if (fx && CURRENCIES.has(fx[1]) && CURRENCIES.has(fx[2]) && fx[1] !== fx[2])
    return `${fx[1]}${fx[2]}`;
  // « CME_MINI:NQ1! », « NQH3 », « MNQ », « ES » : on préfère un contrat connu.
  const tokens = text.match(/[A-Z][A-Z0-9_]*(?::[A-Z][A-Z0-9]*)?!?/g) ?? [];
  let fallback: string | null = null;
  for (const raw of tokens) {
    const token = raw.includes(":") ? raw.slice(raw.indexOf(":") + 1) : raw;
    const clean = token.replace(/!$/, "");
    if (NOT_SYMBOLS.has(clean) || clean.length > 12) continue;
    const spec = futuresSpecFor(clean);
    if (spec) return spec.symbol;
    if (!fallback && /^[A-Z]{2,6}[0-9]{0,2}$/.test(clean)) fallback = clean;
  }
  return fallback;
}

function findQuantity(text: string, symbol: string | null, price: number | null): number | null {
  const patterns = [
    /\b(?:qty|quantity|quantit[ée]|size|taille|contracts?|contrats?|lots?)\s*[:=]?\s*([0-9]+(?:[.,][0-9]+)?)/i,
    /\b([0-9]+(?:[.,][0-9]+)?)\s*(?:x\s*)?(?:contracts?|contrats?|lots?|cts?)\b/i,
    /\b(?:buy|sell|long|short|achat|vente|bought|sold)\s+([0-9]+(?:[.,][0-9]+)?)\b/i,
  ];
  for (const re of patterns) {
    const m = re.exec(text);
    if (m) return parseNumber(m[1]);
  }
  if (symbol) {
    // « 2 NQ » ou « NQ x2 » — jamais le prix, jamais un nombre de prix.
    const before = new RegExp(String.raw`\b([0-9]+(?:[.,][0-9]+)?)\s+${symbol}`, "i").exec(text);
    const n = before ? parseNumber(before[1]) : null;
    if (n !== null && n !== price && n <= 500) return n;
    const after = new RegExp(String.raw`${symbol}\w*\s*x\s*([0-9]+)`, "i").exec(text);
    if (after) return parseNumber(after[1]);
  }
  return null;
}

function findPrice(text: string): number | null {
  const m = new RegExp(
    String.raw`(?:@|(?<![\p{L}\p{N}])(?:at|à|a|price|prix|precio|avg|fill\s+price)(?![\p{L}\p{N}]))\s*[:=]?\s*(${NUM})`,
    "iu",
  ).exec(text);
  // Ligne de tableau sans « @ » : le prix suit le type d'ordre (« Limit 12010 »,
  // « Stop Loss 11990 », « TP: 12040 »).
  const row =
    m ??
    new RegExp(
      String.raw`\b(?:limit|limite|stop(?:[\s-]*loss)?|take[\s-]*profit|tp|sl|market)\s*[:=]?\s*(${NUM})`,
      "i",
    ).exec(text);
  if (!row) return null;
  const n = parseNumber(row[1]);
  return n !== null && n > 0 ? n : null;
}

function findPnl(text: string): number | null {
  const m = new RegExp(
    // « stop loss » et « take profit » sont des ORDRES, pas un résultat.
    String.raw`(?:p\s*&\s*l|p/l|pnl|(?<!take[\s-]*)profit|(?<!stop[\s-]*)loss|gain|perte|r[ée]sultat|realized|r[ée]alis[ée])\s*[:=]?\s*(${NUM})`,
    "i",
  ).exec(text);
  if (!m) return null;
  let n = parseNumber(m[1]);
  if (n === null) return null;
  // « Loss 125 » sans signe : une perte.
  if (n > 0 && /(?<!stop[\s-]*)\b(loss|perte)\b/i.test(text) && !/\bprofit\b/i.test(text)) n = -n;
  return n;
}

function findInstant(text: string): string | null {
  const m =
    /\b(\d{4})[-/](\d{2})[-/](\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?(Z|[+-]\d{2}:?\d{2})?\b/.exec(
      text,
    );
  if (!m || !m[7]) return null; // sans fuseau explicite : laissé à l'horloge du site
  const iso = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6] ?? "00"}${m[7].length === 5 ? `${m[7].slice(0, 3)}:${m[7].slice(3)}` : m[7]}`;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

/** Un identifiant porte au moins un chiffre : « placed » n'en est pas un. */
const ORDER_ID_RE =
  /(?:\border|ordre|orden|auftrag)\s*(?:id|#|no\.?|n°|nr\.?)?\s*[:#]?\s*([A-Za-z]{0,6}\d[A-Za-z0-9_-]{0,40})/i;
const FILL_ID_RE =
  /\b(?:fill|execution|exec|trade)\s*(?:id|#)\s*[:#]?\s*([A-Za-z]{0,6}\d[A-Za-z0-9_-]{0,40})/i;
const CLOSE_INTENT_RE = word(
  String.raw`to\s+close|close\s+position|closing|flatten|exit|fermeture|cl[ôo]ture\s+de\s+position`,
);
const OPEN_INTENT_RE = word(String.raw`to\s+open|opening|open\s+(?:long|short)|ouverture`);

/** Un texte → un événement d'ordre, ou `null` s'il ne dit rien d'assez clair. */
export function parseOrderText(input: string): OrderEvent | null {
  const text = input.replace(/\s+/g, " ").trim().slice(0, 300);
  if (text.length < 4) return null;
  const status = STATUS_RULES.find(([, re]) => re.test(text))?.[0];
  if (!status) return null;
  const buy = BUY_RE.test(text);
  const sell = SELL_RE.test(text);
  const side = buy && !sell ? "buy" : sell && !buy ? "sell" : null;
  const symbol = findSymbol(text);
  const pnl = findPnl(text);
  const price = findPrice(text);
  // Un statut sans sens ni instrument n'est pas un ordre (« Changes saved »),
  // sauf une clôture qui annonce son P&L.
  if (!side && !symbol && !(status === "closed" && pnl !== null)) return null;
  return {
    status,
    side,
    quantity: findQuantity(text, symbol, price),
    symbol,
    price,
    kind: KIND_RULES.find(([, re]) => re.test(text))?.[0] ?? null,
    pnl,
    at: findInstant(text),
    text,
    orderId: ORDER_ID_RE.exec(text)?.[1] ?? null,
    fillId: FILL_ID_RE.exec(text)?.[1] ?? null,
    intent: CLOSE_INTENT_RE.test(text) ? "close" : OPEN_INTENT_RE.test(text) ? "open" : null,
    source: "dom",
  };
}
