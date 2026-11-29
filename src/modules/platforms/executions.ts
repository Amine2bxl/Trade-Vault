import type { ExecutionLeg, PositionDirection } from "./types";

/**
 * DES EXÉCUTIONS AUX TRADES — UN TRADE PAR ORDRE D'ENTRÉE.
 *
 * Règle du produit : chaque ordre d'entrée est un trade indépendant, avec sa
 * quantité, ses prix moyens, ses sorties, son P&L, son risque, ses captures.
 *   - Les fills partiels d'un MÊME ordre forment UN trade (même `orderId`).
 *   - Un nouvel ordre d'entrée (même instrument, même sens) ouvre un AUTRE trade.
 *   - Une sortie se répartit d'abord sur le trade que la plateforme désigne
 *     (`closesOrderId`), sinon en FIFO sur les trades ouverts de l'instrument ;
 *     une sortie peut fermer plusieurs trades, un trade peut avoir plusieurs
 *     sorties. Le surplus d'une sortie ouvre un trade inverse (retournement),
 *     jamais mêlé au précédent.
 *   - Aucune quantité n'est allouée deux fois ; une exécution qui ne trouve
 *     rien à fermer n'est jamais jetée en silence (`unmatched`).
 *
 * PUR et DÉTERMINISTE : tout est recalculé depuis le journal complet des
 * exécutions, trié par (instant, ordre d'observation). Un fill arrivé en
 * retard ou deux fois donne donc le même résultat qu'une arrivée dans l'ordre.
 */

export const PROVENANCES = ["native", "dom", "ocr", "calculated", "unknown"] as const;
export type Provenance = (typeof PROVENANCES)[number];

/** Rang de confiance : la source la plus haute l'emporte, l'écart est dit. */
export const PROVENANCE_RANK: Record<Provenance, number> = {
  native: 4,
  dom: 3,
  ocr: 2,
  calculated: 1,
  unknown: 0,
};

export interface Execution {
  /** Identité STABLE du fill (celle de la plateforme, sinon une empreinte). */
  id: string;
  /** Ordre du fill : les fills d'un même ordre d'entrée forment un trade. */
  orderId: string;
  symbol: string;
  contract?: string | null;
  side: "buy" | "sell";
  quantity: number;
  price: number;
  /** Instant de l'exécution (horloge du rejeu si connue), ISO 8601. */
  at: string;
  /** Ordre d'observation : départage deux fills au même instant. */
  seq: number;
  /** La plateforme dit QUEL ordre d'entrée ce fill ferme. */
  closesOrderId?: string | null;
  /** La plateforme dit si le fill ouvre ou ferme (« Sell to close »). */
  intent?: "open" | "close" | null;
  source: Provenance;
}

/** Un stop ou un objectif lu sur la page. */
export interface LevelEvent {
  symbol: string;
  kind: "stop" | "target";
  price: number;
  at: string;
  seq: number;
  /** Ordre d'entrée auquel la plateforme rattache ce niveau. */
  linkedOrderId?: string | null;
  source: Provenance;
}

/** Un P&L réalisé annoncé par la plateforme (« Position closed, P&L −125 »). */
export interface PnlEvent {
  symbol: string;
  pnl: number;
  at: string;
  seq: number;
  /** Ordre de sortie concerné, quand la plateforme le dit. */
  orderId?: string | null;
  source: Provenance;
}

export interface TradeFill {
  id: string;
  /** Exécution d'origine (une sortie partagée entre trades garde la sienne). */
  execId: string;
  side: "buy" | "sell";
  quantity: number;
  price: number;
  at: string;
  source: Provenance;
}

export interface LogicalTrade {
  /** Identité du trade = celle de son ordre d'entrée (unique). */
  id: string;
  symbol: string;
  contract: string | null;
  direction: PositionDirection;
  entries: TradeFill[];
  /** Parts de sorties ALLOUÉES à ce trade. */
  exits: TradeFill[];
  /** Ordres de sortie qui ont touché ce trade. */
  exitOrderIds: string[];
  entryQuantity: number;
  openQuantity: number;
  status: "open" | "closed";
  openedAt: string;
  closedAt: string | null;
  initialStopLoss: number | null;
  currentStopLoss: number | null;
  initialTakeProfit: number | null;
  currentTakeProfit: number | null;
  levelSource: Provenance;
  /** P&L annoncé par la plateforme pour CE trade seulement. */
  announcedPnl: number | null;
  announcedPnlSource: Provenance;
}

export interface AllocationResult {
  trades: LogicalTrade[];
  /** Fills de sortie qui n'ont trouvé aucun trade ouvert : gardés, signalés. */
  unmatched: Execution[];
  /** Fills reçus plusieurs fois (même identité), comptés une fois. */
  duplicates: number;
  /** P&L annoncés qu'on ne peut rattacher à UN seul trade : non appliqués. */
  ambiguousPnl: number;
}

const EPS = 1e-9;
/** Fenêtre de rattachement d'un niveau ou d'un P&L lu à part. */
export const ATTACH_MS = 10_000;

const entrySide = (d: PositionDirection) => (d === "long" ? "buy" : "sell");
const ms = (iso: string) => Date.parse(iso);
const round = (n: number) => Math.round(n * 1e6) / 1e6;

/** FNV-1a 32 bits : empreinte courte et DÉTERMINISTE (pas de hasard). */
export function shortHash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

/** Un identifiant accepté par le contrat (`[A-Za-z0-9_.:-]`, 120 max). */
export function safeId(raw: string): string {
  const clean = raw.replace(/[^A-Za-z0-9_.:-]/g, "_");
  return clean.length <= 120 ? clean : `${clean.slice(0, 100)}.${shortHash(raw)}`;
}

const byTime = <T extends { at: string; seq: number }>(a: T, b: T) =>
  ms(a.at) - ms(b.at) || a.seq - b.seq;

export function allocate(
  executions: readonly Execution[],
  levels: readonly LevelEvent[] = [],
  pnls: readonly PnlEvent[] = [],
): AllocationResult {
  // ── Une exécution reçue deux fois ne compte qu'une fois ─────────────────
  const unique = new Map<string, Execution>();
  let duplicates = 0;
  for (const e of executions) {
    if (unique.has(e.id)) duplicates++;
    else unique.set(e.id, e);
  }
  const sorted = [...unique.values()].sort(byTime);

  const trades: LogicalTrade[] = [];
  const byOrder = new Map<string, LogicalTrade>();
  const open = new Map<string, LogicalTrade[]>();
  const unmatched: Execution[] = [];
  const usedIds = new Set<string>();
  const uniqueTradeId = (base: string) => {
    let id = safeId(base);
    for (let n = 2; usedIds.has(id); n++) id = safeId(`${base}:${n}`);
    usedIds.add(id);
    return id;
  };

  const openTrade = (e: Execution, quantity: number, fillId: string, orderKey: string) => {
    const t: LogicalTrade = {
      id: uniqueTradeId(orderKey),
      symbol: e.symbol,
      contract: e.contract ?? null,
      direction: e.side === "buy" ? "long" : "short",
      entries: [
        {
          id: fillId,
          execId: e.id,
          side: e.side,
          quantity,
          price: e.price,
          at: e.at,
          source: e.source,
        },
      ],
      exits: [],
      exitOrderIds: [],
      entryQuantity: quantity,
      openQuantity: quantity,
      status: "open",
      openedAt: e.at,
      closedAt: null,
      initialStopLoss: null,
      currentStopLoss: null,
      initialTakeProfit: null,
      currentTakeProfit: null,
      levelSource: "unknown",
      announcedPnl: null,
      announcedPnlSource: "unknown",
    };
    trades.push(t);
    byOrder.set(orderKey, t);
    open.set(e.symbol, [...(open.get(e.symbol) ?? []), t]);
  };

  for (const e of sorted) {
    const live = open.get(e.symbol) ?? [];

    // 1. Un fill de plus d'un ordre d'entrée DÉJÀ connu (ou de l'ordre qui a
    //    retourné la position) : même trade.
    const own = byOrder.get(e.orderId) ?? byOrder.get(`${e.orderId}:r`);
    if (own && own.symbol === e.symbol && entrySide(own.direction) === e.side) {
      own.entries.push({
        id: e.id,
        execId: e.id,
        side: e.side,
        quantity: e.quantity,
        price: e.price,
        at: e.at,
        source: e.source,
      });
      own.entryQuantity = round(own.entryQuantity + e.quantity);
      own.openQuantity = round(own.openQuantity + e.quantity);
      if (own.status === "closed") {
        own.status = "open";
        own.closedAt = null;
        open.set(e.symbol, [...live, own]);
      }
      continue;
    }

    // 2. Instrument à plat, ou même sens que les trades ouverts : nouvel ordre
    //    d'entrée — sauf un fill que la plateforme dit « de clôture ».
    const direction = live[0]?.direction;
    if (!direction || entrySide(direction) === e.side) {
      if (!direction && e.intent === "close") unmatched.push(e);
      else openTrade(e, e.quantity, e.id, e.orderId);
      continue;
    }

    // 3. Sortie : le trade désigné d'abord, puis FIFO.
    const targets = [...live];
    const linked = e.closesOrderId ? byOrder.get(e.closesOrderId) : undefined;
    if (linked && targets.includes(linked)) {
      targets.splice(targets.indexOf(linked), 1);
      targets.unshift(linked);
    }
    let rest = e.quantity;
    let part = 0;
    for (const t of targets) {
      if (rest <= EPS) break;
      const take = round(Math.min(rest, t.openQuantity));
      if (take <= EPS) continue;
      t.exits.push({
        id: safeId(`${e.id}.${part++}`),
        execId: e.id,
        side: e.side,
        quantity: take,
        price: e.price,
        at: e.at,
        source: e.source,
      });
      if (!t.exitOrderIds.includes(e.orderId)) t.exitOrderIds.push(e.orderId);
      t.openQuantity = round(t.openQuantity - take);
      rest = round(rest - take);
      if (t.openQuantity <= EPS) {
        t.openQuantity = 0;
        t.status = "closed";
        t.closedAt = e.at;
      }
    }
    open.set(
      e.symbol,
      live.filter((t) => t.status === "open"),
    );

    // 4. Surplus : retournement, un NOUVEAU trade dans l'autre sens.
    if (rest > EPS) {
      if (e.intent === "close") unmatched.push({ ...e, quantity: rest });
      else openTrade(e, rest, safeId(`${e.id}.r`), `${e.orderId}:r`);
    }
  }

  applyLevels(trades, levels);
  const ambiguousPnl = applyPnls(trades, pnls);
  return { trades, unmatched, duplicates, ambiguousPnl };
}

/** Le trade était-il ouvert à cet instant (bracket lu juste avant compris) ? */
function liveAt(t: LogicalTrade, at: number): boolean {
  const from = ms(t.openedAt) - ATTACH_MS;
  const to = t.closedAt === null ? Infinity : ms(t.closedAt);
  return at >= from && at <= to;
}

function applyLevels(trades: LogicalTrade[], levels: readonly LevelEvent[]) {
  for (const lv of [...levels].sort(byTime)) {
    const at = ms(lv.at);
    const candidates = trades.filter((t) => t.symbol === lv.symbol && liveAt(t, at));
    let targets = candidates;
    const linked = lv.linkedOrderId
      ? candidates.filter((t) => t.id === safeId(lv.linkedOrderId as string))
      : [];
    if (linked.length > 0) targets = linked;
    else {
      // Bracket posé avec une entrée : le trade ouvert le plus près de l'instant.
      const near = candidates
        .map((t) => ({ t, d: Math.abs(ms(t.openedAt) - at) }))
        .filter((x) => x.d <= ATTACH_MS)
        .sort((a, b) => a.d - b.d);
      if (near.length > 0 && candidates.length > 1) targets = [near[0].t];
    }
    for (const t of targets) {
      if (lv.kind === "stop") {
        t.initialStopLoss ??= lv.price;
        t.currentStopLoss = lv.price;
      } else {
        t.initialTakeProfit ??= lv.price;
        t.currentTakeProfit = lv.price;
      }
      if (PROVENANCE_RANK[lv.source] > PROVENANCE_RANK[t.levelSource]) t.levelSource = lv.source;
    }
  }
}

/**
 * Un P&L annoncé ne s'applique qu'à UN trade : celui que l'ordre de sortie
 * désigne, ou le SEUL trade clos dans la fenêtre. Sinon (une sortie qui ferme
 * deux trades), il reste non appliqué — le P&L de chaque trade sera calculé.
 */
function applyPnls(trades: LogicalTrade[], pnls: readonly PnlEvent[]): number {
  let ambiguous = 0;
  for (const p of [...pnls].sort(byTime)) {
    const at = ms(p.at);
    const closed = trades.filter(
      (t) =>
        t.symbol === p.symbol &&
        t.closedAt !== null &&
        Math.abs(ms(t.closedAt) - at) <= ATTACH_MS &&
        (!p.orderId || t.exitOrderIds.includes(p.orderId)),
    );
    if (closed.length === 1 && closed[0].announcedPnl === null) {
      closed[0].announcedPnl = p.pnl;
      closed[0].announcedPnlSource = p.source;
    } else if (closed.length > 1) ambiguous++;
  }
  return ambiguous;
}

/** Les exécutions d'un trade, dans l'ordre, au format du contrat. */
export function tradeLegs(t: LogicalTrade): ExecutionLeg[] {
  const legs = [...t.entries, ...t.exits].map((f, i) => ({ f, i }));
  // À instant égal, l'entrée précède la sortie (un trade ne sort pas avant d'entrer).
  legs.sort(
    (a, b) =>
      ms(a.f.at) - ms(b.f.at) ||
      Number(a.f.side !== entrySide(t.direction)) - Number(b.f.side !== entrySide(t.direction)) ||
      a.i - b.i,
  );
  return legs.map(({ f }) => ({
    id: safeId(f.id),
    side: f.side,
    quantity: f.quantity,
    price: f.price,
    at: new Date(ms(f.at)).toISOString(),
  }));
}
