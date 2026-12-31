/**
 * Import CSV - module PUR.
 *
 * POURQUOI CE MODULE. Toute la lecture d'un fichier broker (découpage,
 * normalisation des montants, des dates, des sens, devinette des colonnes,
 * détection des doublons) vivait à l'intérieur du composant React de la
 * modale. Elle n'était donc **pas testable** : le seul moyen de vérifier
 * qu'un montant `(1.234,56)` est bien lu comme `-1234.56` était d'ouvrir
 * l'application et d'essayer.
 *
 * L'import est le premier geste d'un nouvel inscrit et le seul qui écrit en
 * masse dans son journal. Une erreur de lecture ici fausse durablement toutes
 * ses statistiques. Ce code mérite des tests ; il est donc sorti ici, sans
 * changement de comportement, et la modale ne garde que l'affichage.
 */

import type { Trade } from "@/app/types";
// `@/domain` et non `../store` : la façade du store importe le client
// Supabase, ce qui rendrait ce module impossible à tester hors navigateur -
// exactement le problème qu'il vient résoudre.
import { generateId } from "@/domain";
import { easternClockOf } from "@/domain/easternClock";

// ── Découpage ───────────────────────────────────────────────────────────────

function detectDelimiter(firstLine: string): string {
  const counts: [string, number][] = [",", ";", "\t"].map((d) => [
    d,
    firstLine.split(d).length - 1,
  ]);
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0][1] > 0 ? counts[0][0] : ",";
}

/**
 * Lit un CSV en respectant les guillemets (un champ « notes » peut contenir
 * le séparateur ou un retour à la ligne) et le BOM des exports Windows.
 */
export function parseCsv(text: string): { headers: string[]; rows: string[][] } {
  const clean = text.replace(/^\uFEFF/, "");
  const delim = detectDelimiter(clean.split(/\r?\n/, 1)[0] ?? "");
  const rows: string[][] = [];
  let cur: string[] = [],
    field = "",
    inQuotes = false;
  for (let i = 0; i < clean.length; i++) {
    const c = clean[i];
    if (inQuotes) {
      if (c === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === delim) {
      cur.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && clean[i + 1] === "\n") i++;
      cur.push(field);
      field = "";
      if (cur.some((f) => f.trim() !== "")) rows.push(cur);
      cur = [];
    } else field += c;
  }
  if (field !== "" || cur.length > 0) {
    cur.push(field);
    if (cur.some((f) => f.trim() !== "")) rows.push(cur);
  }
  if (rows.length === 0) return { headers: [], rows: [] };
  return { headers: rows[0].map((h) => h.trim()), rows: rows.slice(1) };
}

// ── Normalisation des valeurs ───────────────────────────────────────────────

/**
 * Montant broker → nombre. Gère `(123)` comptable = négatif, les symboles de
 * devise, le format européen `1.234,56` et l'anglo-saxon `1,234.56`.
 */
export function parseMoney(raw: string): number | null {
  let s = raw.trim();
  if (!s) return null;
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  s = s.replace(/[$€£\s]/g, "");
  // A lone three-digit group is ambiguous without a source locale:
  // "1,234" may mean 1.234 or 1234, as can "1.234". Never guess.
  if (/^[+-]?\d{1,3}[,.]\d{3}$/.test(s)) return null;
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s))
    s = s.replace(/\./g, "").replace(",", "."); // 1.234,56
  else if (/^-?\d+,\d+$/.test(s))
    s = s.replace(",", "."); // 12,5
  else if (/^[+-]?\d{1,3}(,\d{3})+(?:\.\d+)?$/.test(s))
    s = s.replace(/,/g, ""); // 1,234.56
  // Ungrouped amounts, e.g. 1234.56, need no transformation. Any other
  // comma placement is ambiguous or malformed, and must never be repaired.
  else if (s.includes(",")) return null;
  // parseFloat accepts "123garbage" as 123, silently corrupting P&L.
  // Validate the entire normalized cell and forbid non-finite numbers.
  if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(s)) return null;
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return negative ? -Math.abs(n) : n;
}

/** Reject invalid civil dates, not only malformed-looking strings. */
function validCivilDate(y: number, m: number, d: number): boolean {
  if (y < 100 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  return (
    new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10) ===
    `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`
  );
}

/**
 * Parse local broker timestamps as civil date + wall-clock time only.
 * Never guess a UTC instant without a verified source IANA zone (lot 1).
 */
export function parseDateTime(
  raw: string,
): { date: string; time: string; instant?: string } | null {
  const s = raw.trim();
  if (!s) return null;
  // ISO and MetaTrader yyyy.mm.dd, with optional seconds and fraction, and an
  // optional UTC offset. WITH an offset (« Z », « +02:00 »), the cell names an
  // INSTANT : it is kept (`instant`) and the journal clock is derived in New
  // York time, the journal's convention. WITHOUT one, the clock is taken as
  // written and no instant is guessed.
  let m = s.match(
    /^(\d{4})[-./](\d{2})[-./](\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,6})?)?)?(Z|[+-]\d{2}:?\d{2})?$/i,
  );
  if (m) {
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (!validCivilDate(y, mo, d)) return null;
    if (m[4] && (Number(m[4]) > 23 || Number(m[5]) > 59 || (m[6] && Number(m[6]) > 59)))
      return null;
    if (m[7]) {
      // Un décalage sans heure ne désigne aucun instant.
      if (!m[4]) return null;
      const offset =
        m[7].toUpperCase() === "Z" ? "Z" : m[7].replace(/^([+-]\d{2})(\d{2})$/, "$1:$2");
      const iso = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6] ?? "00"}${offset}`;
      const ny = easternClockOf(iso);
      if (!ny) return null;
      const hh = String(Math.floor(ny.minute / 60)).padStart(2, "0");
      const mm = String(ny.minute % 60).padStart(2, "0");
      return {
        date: ny.date,
        time: `${hh}:${mm}`,
        instant: new Date(Date.parse(iso)).toISOString(),
      };
    }
    return { date: `${m[1]}-${m[2]}-${m[3]}`, time: m[4] ? `${m[4]}:${m[5]}` : "" };
  }
  // American MM/DD/YYYY [hh:mm[:ss] AM/PM].
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?)?$/i);
  if (!m) return null;
  const [mo, d, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (!validCivilDate(y, mo, d)) return null;
  if (m[5] && Number(m[5]) > 59) return null;
  if (m[6] && Number(m[6]) > 59) return null;
  let hour = Number(m[4] ?? "0");
  const meridian = m[7]?.toUpperCase();
  if (m[4] && (meridian ? hour < 1 || hour > 12 : hour > 23)) return null;
  if (meridian === "PM" && hour < 12) hour += 12;
  if (meridian === "AM" && hour === 12) hour = 0;
  return {
    date: `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`,
    time: m[4] ? `${String(hour).padStart(2, "0")}:${m[5]}` : "",
  };
}

export function parseDirection(raw: string): "long" | "short" | null {
  const s = raw.trim().toLowerCase();
  if (["long", "buy", "bot", "b", "l"].includes(s)) return "long";
  if (["short", "sell", "sld", "s", "sellshort"].includes(s)) return "short";
  return null;
}

// ── Correspondance des colonnes ─────────────────────────────────────────────

export type Field =
  | "date"
  | "symbol"
  | "direction"
  | "pnl"
  | "risk"
  | "rMultiple"
  | "entryTime"
  | "exitTime"
  | "strategy"
  | "fees"
  | "slippage"
  | "tradeId"
  | "notes";

export const FIELDS: Field[] = [
  "date",
  "symbol",
  "pnl",
  "direction",
  "entryTime",
  "exitTime",
  "risk",
  "rMultiple",
  "strategy",
  "fees",
  "slippage",
  "tradeId",
  "notes",
];

/** Sans date, symbole et P&L, une ligne n'est pas un trade. */
export const REQUIRED: Field[] = ["date", "symbol", "pnl"];
/** Un journal conservé en base exige un sens prouvé, jamais supposé long. */
export const JOURNAL_REQUIRED: Field[] = [...REQUIRED, "direction"];

/**
 * CE QUE MONTE-CARLO EXIGE - beaucoup moins.
 *
 * Il ne journalise rien : il REJOUE des gains et des pertes, tirés au sort avec
 * remise. Le symbole ne lui sert à rien, et la date pas davantage - l'ordre des
 * trades est justement ce que la simulation détruit.
 *
 * Exiger les trois champs du journal rejetait donc l'export le plus simple qui
 * soit, « une date et un résultat », sans qu'aucune de ces deux colonnes
 * manquantes ne serve à quoi que ce soit dans le calcul. Mesuré : sur cinq
 * exports de courtiers réalistes, quatre rendaient zéro trade.
 *
 * L'assouplissement s'arrête ici. `REQUIRED` ne bouge pas : un trade sans
 * instrument serait inexploitable dans le journal, et
 * `tests/csvBrokerFormats.test.ts` vérifie que l'import du journal continue de
 * refuser ce que Monte-Carlo accepte.
 */
export const MC_REQUIRED: Field[] = ["pnl"];

/**
 * Synonymes d'en-tête par champ.
 *
 * L'objectif est qu'un trader n'ait RIEN à mapper à la main dans le cas
 * courant : chaque colonne devinée est une friction de moins sur le premier
 * geste du produit, celui où l'on perd le plus d'inscrits.
 *
 * La liste couvre les exports TradeVault, NinjaTrader, TradingView et
 * TopStep(X), les noms génériques anglais, et les en-têtes français - un
 * export de broker européen arrive avec « Symbole » et « Résultat », que la
 * version précédente ne reconnaissait pas du tout.
 */
const GUESSES: Record<Field, string[]> = {
  /* Mesuré sur cinq exports réels : « Heure » (MT5 français), « Timestamp »
     (Tradovate) et « Trade Date » n'étaient reconnus par AUCUNE entrée. Sans
     colonne date, `mapRowsToTrades` rejette chaque ligne - soixante lignes
     lues, zéro trade, et un message qui ne dit pas quelle colonne manque.
     « time » et « heure » sont volontairement dans la liste : sur un fichier
     qui porte À LA FOIS « Date » et « Heure », `guessMapping` les fait passer
     après toute vraie colonne de date (`CLOCK_ONLY`) ; ils ne servent que
     lorsqu'ils sont la SEULE colonne temporelle. */
  date: [
    "date",
    "enteredat",
    "date/time",
    "datetime",
    "opened",
    "jour",
    "dateouverture",
    "tradedate",
    "timestamp",
    "opentime",
    "closetime",
    "closed",
    "filltime",
    "executiontime",
    "heure",
    "time",
  ],
  symbol: [
    "symbol",
    "symbole",
    "instrument",
    "contractname",
    "contract",
    "ticker",
    "market",
    "marche",
    "actif",
    "paire",
  ],
  direction: ["direction", "side", "market pos", "marketpos", "position", "sens", "type"],
  pnl: [
    "p&l",
    /* « P/L » - l'une des orthographes les plus répandues chez les brokers -
       n'était reconnue par AUCUNE entrée. `normalizeHeader` retire la barre
       oblique, donc l'en-tête arrive ici sous la forme « pl » : il fallait
       cette clé-là, et « p&l » (qui garde son esperluette) ne la couvrait pas.
       Trouvé en important un export réel dans le Monte-Carlo : soixante lignes
       lues, zéro trade reconnu. */
    "pl",
    "p/l",
    "profitloss",
    "profit/loss",
    "netpl",
    "pnl",
    "profit",
    "net profit",
    "netprofit",
    "realized",
    "gain",
    "resultat",
    "gain/perte",
    "profit net",
    "benefice",
    /* « Net Result (USD) » : les plateformes propriétaires libellent volontiers
       leur colonne de résultat sans jamais écrire « P&L ». */
    "netresult",
    "result",
    "gainloss",
    "realizedpl",
    "realizedpnl",
  ],
  risk: ["risk", "risque", "montant risque", "risk amount"],
  rMultiple: ["r multiple", "rmultiple", "r-multiple", "r:r", "multiple r", "ratio r"],
  entryTime: [
    "entry time",
    "entrytime",
    "enteredat",
    "open time",
    "opened",
    "heure entree",
    "heure d'entrée",
  ],
  exitTime: [
    "exit time",
    "exittime",
    "exitedat",
    "close time",
    "closed",
    "heure sortie",
    "heure de sortie",
  ],
  strategy: ["strategy", "strategie", "setup", "signal", "systeme"],
  /* Les FRAIS ne sont pas du slippage : « Commission » était rangée dans la
     colonne slippage. Ils vont désormais dans `fees`, déclarés tels quels - le
     P&L du fichier reste celui du fichier (net ou brut : le fichier ne le dit
     pas, et le produit ne le devine pas). */
  fees: ["fees", "fee", "commission", "commissions", "frais", "comm"],
  slippage: ["slippage", "glissement"],
  /* L'identifiant de ligne du broker : avec lui, un export corrigé met la
     ligne en CONFLIT au lieu de créer un second trade (domain/importKey). Pas
     de « id » nu : il se glisserait dans « Side » ou « Paid ». */
  tradeId: [
    "trade id",
    "tradeid",
    "trade #",
    "trade number",
    "order id",
    "orderid",
    "ticket",
    "position id",
    "positionid",
    "deal id",
    "dealid",
    "execution id",
    "fill id",
  ],
  notes: ["notes", "note", "comment", "commentaire", "description", "remarque"],
};

/** En-têtes qui peuvent ne porter qu'une heure. */
const CLOCK_ONLY = new Set(["heure", "time"]);

/** Enlève accents, ponctuation et espaces : « Date d'entrée » et
 *  « date_entree » deviennent la même chaîne, donc comparables. */
function normalizeHeader(header: string): string {
  return header
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9&:]/g, "");
}

/**
 * Force de la correspondance entre un en-tête et un synonyme.
 *
 * POURQUOI UN SCORE, ET NON LA PREMIÈRE SOUS-CHAÎNE TROUVÉE. L'ancienne
 * version prenait la première colonne dont le nom CONTENAIT le mot-clé, dans
 * l'ordre des champs. Sur un fichier portant « Exit Time » avant « Date », le
 * champ `date` - dont la liste contenait « time » - s'accaparait « Exit Time »,
 * et la date se retrouvait mappée sur une heure de sortie. L'import passait
 * sans erreur et produisait un journal faux.
 *
 * Une correspondance exacte l'emporte donc toujours sur un simple préfixe, et
 * un préfixe sur une inclusion. Un mot-clé long qui correspond vaut mieux
 * qu'un mot-clé court : « entrytime » est plus informatif que « time ».
 */
function matchScore(header: string, keyword: string): number {
  const kw = normalizeHeader(keyword);
  if (!kw || !header) return 0;
  if (header === kw) return 1000 + kw.length;
  if (header.startsWith(kw)) return 500 + kw.length;
  if (header.includes(kw)) return 100 + kw.length;
  return 0;
}

/**
 * Devine la correspondance colonnes → champs.
 *
 * Toutes les paires (champ, colonne) sont évaluées, puis attribuées de la
 * meilleure à la moins bonne. Un champ et une colonne ne servent qu'une fois :
 * la colonne qui correspond le mieux gagne, où qu'elle soit dans le fichier -
 * l'ordre des colonnes ne décide plus du résultat.
 */
export function guessMapping(headers: string[]): Partial<Record<Field, number>> {
  const normalized = headers.map(normalizeHeader);
  const candidates: { field: Field; index: number; score: number }[] = [];

  for (const field of FIELDS) {
    for (let i = 0; i < normalized.length; i++) {
      let best = 0;
      for (const kw of GUESSES[field]) {
        const score = matchScore(normalized[i], kw);
        if (score > best) best = score;
      }
      // « Heure » (cinq lettres) battait « Date » (quatre) : chaque ligne du
      // fichier perdait alors sa date et l'import était vide.
      if (field === "date" && CLOCK_ONLY.has(normalized[i])) best = 1;
      if (best > 0) candidates.push({ field, index: i, score: best });
    }
  }

  // À score égal, l'ordre de `FIELDS` tranche : les champs obligatoires y
  // figurent en tête, donc ce sont eux qui obtiennent la colonne ambiguë.
  const rank = new Map(FIELDS.map((f, i) => [f, i]));
  candidates.sort((a, b) => b.score - a.score || rank.get(a.field)! - rank.get(b.field)!);

  const mapping: Partial<Record<Field, number>> = {};
  const usedColumns = new Set<number>();
  for (const c of candidates) {
    if (mapping[c.field] !== undefined || usedColumns.has(c.index)) continue;
    mapping[c.field] = c.index;
    usedColumns.add(c.index);
  }
  return mapping;
}

/** Nom du broker reconnu, pour rassurer l'utilisateur sur ce qu'il importe. */
export function detectFormat(headers: string[]): string | null {
  const h = headers.map((x) => x.toLowerCase()).join("|");
  if (h.includes("market pos") || (h.includes("instrument") && h.includes("cum.")))
    return "NinjaTrader";
  if (h.includes("contractname") || (h.includes("enteredat") && h.includes("exitedat")))
    return "TopStep";
  if (h.includes("signal") && h.includes("contracts")) return "TradingView";
  if (h.includes("setup quality") && h.includes("confluences")) return "TradeVault";
  return null;
}

// ── Lignes → trades ─────────────────────────────────────────────────────────

/**
 * Convertit les lignes en trades selon la correspondance de colonnes.
 * Les lignes inexploitables sont comptées, jamais devinées : mieux vaut un
 * trade manquant qu'un trade faux dans les statistiques.
 */
export function mapRowsToTrades(
  rows: string[][],
  mapping: Partial<Record<Field, number>>,
  /**
   * Les champs sans lesquels une ligne est rejetée. Par défaut ceux du
   * journal ; Monte-Carlo passe `MC_REQUIRED`, qui n'exige que le P&L.
   *
   * UN SEUL LECTEUR, DEUX EXIGENCES. Écrire une seconde façon de lire un CSV
   * aurait donné deux comportements pour un même fichier - deux jeux de
   * synonymes à maintenir, dont un qui prendrait du retard.
   */
  opts?: { required?: Field[] },
): {
  valid: Trade[];
  invalid: number;
  /** Identifiant de ligne (`tradeId`), aligné sur `valid`. */
  sourceIds: (string | null)[];
  /** Ligne brute d'origine, alignée sur `valid` (preuve d'import). */
  sourceRows: string[][];
  /** Lignes refusées, avec la raison (preuve d'import). */
  rejected: { row: string[]; reason: "missing_required" | "missing_direction" }[];
} {
  const required = opts?.required ?? REQUIRED;
  const get = (row: string[], f: Field) => {
    const idx = mapping[f];
    return idx !== undefined ? (row[idx] ?? "").trim() : "";
  };
  const valid: Trade[] = [];
  const sourceIds: (string | null)[] = [];
  const sourceRows: string[][] = [];
  const rejected: { row: string[]; reason: "missing_required" | "missing_direction" }[] = [];
  let invalid = 0;
  for (const row of rows) {
    const dt = parseDateTime(get(row, "date"));
    const symbol = get(row, "symbol").toUpperCase().slice(0, 20);
    const pnl = parseMoney(get(row, "pnl"));
    /* Un champ non exigé qui manque laisse une valeur VIDE, jamais une valeur
       inventée : une date de repli ferait croire à un trade daté. */
    const manque =
      (required.includes("date") && !dt) ||
      (required.includes("symbol") && !symbol) ||
      (required.includes("pnl") && pnl === null);
    if (manque || pnl === null) {
      invalid++;
      rejected.push({ row, reason: "missing_required" });
      continue;
    }
    const entryDt = parseDateTime(get(row, "entryTime"));
    const exitDt = parseDateTime(get(row, "exitTime"));
    const risk = parseMoney(get(row, "risk"));
    const rRaw = parseMoney(get(row, "rMultiple"));
    const slippage = parseMoney(get(row, "slippage"));
    const fees = parseMoney(get(row, "fees"));
    const direction = parseDirection(get(row, "direction"));
    if (required.includes("direction") && direction === null) {
      invalid++;
      rejected.push({ row, reason: "missing_direction" });
      continue;
    }
    const riskAmount = risk !== null && risk > 0 ? risk : 0;
    // L'instant d'entrée n'est connu que si le fichier l'écrit avec son
    // décalage UTC ; la date du journal suit alors l'heure de New York.
    const entryAt = entryDt?.instant ?? (entryDt ? null : (dt?.instant ?? null));
    const exitAt = exitDt?.instant ?? null;
    sourceIds.push(get(row, "tradeId") || null);
    sourceRows.push(row);
    valid.push({
      id: generateId(),
      date: (entryDt?.instant ? entryDt.date : null) ?? dt?.date ?? "",
      symbol,
      // Un long par défaut ne sert qu'aux simulations P&L qui ne sauvegardent
      // aucun trade ; JOURNAL_REQUIRED exige une direction explicite.
      direction: direction ?? "long",
      pnl: Math.round(pnl * 100) / 100,
      riskAmount,
      rMultiple:
        rRaw !== null ? rRaw : riskAmount > 0 ? Math.round((pnl / riskAmount) * 100) / 100 : 0,
      strategy: get(row, "strategy").slice(0, 50) || "Other",
      mistakes: [],
      setupQuality: 3,
      notes: get(row, "notes").slice(0, 10000),
      screenshots: [],
      entryTime: entryDt?.time || (dt?.time ?? "") || "",
      exitTime: exitDt?.time || "",
      confluences: [],
      confidence: 50,
      // Les valeurs par défaut de qualité/confiance ne sont PAS des réponses
      // du trader. Le trade exige une révision avant d'alimenter ces analyses.
      reviewPending: true,
      mae: null,
      mfe: null,
      slippage: slippage !== null ? slippage : null,
      fees: fees !== null ? Math.abs(fees) : null,
      source: "csv",
      riskSource: riskAmount > 0 ? "csv" : null,
      entryAt,
      exitAt: exitAt && entryAt && Date.parse(exitAt) < Date.parse(entryAt) ? null : exitAt,
      sourceTimezone: entryAt ? "America/New_York" : null,
    });
  }
  return { valid, invalid, sourceIds, sourceRows, rejected };
}

// La détection de doublons vit dans `domain/importKey` (lot 1) : clés
// d'occurrence par compte, multi-ensemble contre l'historique sans clé.

// ── Garde-fous sur le fichier ───────────────────────────────────────────────

/** Au-delà, le navigateur peinerait et ce n'est plus un export de journal. */
export const MAX_CSV_BYTES = 10 * 1024 * 1024;

export type FileRejection = "tooLarge" | "notCsv" | "empty" | "noHeaders";

/**
 * Vérifie un fichier AVANT lecture. Rend `null` s'il est acceptable.
 *
 * Sans ce contrôle, choisir un PDF ou un fichier vide ne produisait
 * strictement rien à l'écran : l'utilisateur croyait l'application figée.
 *
 * `reports` : l'appelant sait lire une page HTML (rapport MetaTrader).
 */
export function rejectFile(
  file: { name: string; size: number; type: string },
  opts?: { reports?: boolean },
): FileRejection | null {
  if (file.size === 0) return "empty";
  if (file.size > MAX_CSV_BYTES) return "tooLarge";
  const name = file.name.toLowerCase();
  const looksCsv =
    name.endsWith(".csv") ||
    name.endsWith(".txt") ||
    file.type === "text/csv" ||
    file.type === "text/plain";
  const looksReport = opts?.reports === true && /\.html?$/.test(name);
  return looksCsv || looksReport ? null : "notCsv";
}
