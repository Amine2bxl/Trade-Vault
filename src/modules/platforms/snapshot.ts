import {
  isPlatformId,
  LIMITS,
  PROVENANCE_FIELDS,
  type Discrepancy,
  type ExecutionLeg,
  type FieldProvenance,
  type PositionDirection,
  type PositionSnapshot,
  type PositionStatus,
  type ProvenanceField,
} from "./types";

/** Tolérance de quantité : 0,1 micro-lot n'existe pas, un résidu flottant oui. */
const QTY_EPS = 1e-9;

export interface PositionFigures {
  /** Taille encore ouverte après la dernière exécution. */
  openQuantity: number;
  /** Plus grande taille atteinte — la « taille » du trade au journal. */
  maxQuantity: number;
  entryQuantity: number;
  exitQuantity: number;
  avgEntryPrice: number;
  avgExitPrice: number | null;
  /** Première exécution d'entrée : c'est elle que le stop initial protège. */
  firstEntry: ExecutionLeg;
  /** P&L brut des exécutions sorties, en POINTS × contrats (sans valeur du point). */
  grossPoints: number;
  /** La position est passée sous zéro : un retournement non découpé. */
  crossesZero: boolean;
  /** La position est revenue à plat AVANT sa dernière exécution. */
  reopensAfterFlat: boolean;
}

/**
 * Les grandeurs d'une position, DÉDUITES de ses exécutions — jamais lues dans
 * un champ que l'adaptateur aurait pu calculer à sa façon.
 */
export function positionFigures(
  direction: PositionDirection,
  legs: readonly ExecutionLeg[],
): PositionFigures {
  const entrySide = direction === "long" ? "buy" : "sell";
  let open = 0;
  let max = 0;
  let entryQty = 0;
  let entryNotional = 0;
  let exitQty = 0;
  let exitNotional = 0;
  let crossesZero = false;
  let reopensAfterFlat = false;
  legs.forEach((leg, i) => {
    if (leg.side === entrySide) {
      if (i > 0 && open <= QTY_EPS) reopensAfterFlat = true;
      open += leg.quantity;
      entryQty += leg.quantity;
      entryNotional += leg.quantity * leg.price;
    } else {
      open -= leg.quantity;
      exitQty += leg.quantity;
      exitNotional += leg.quantity * leg.price;
    }
    if (open < -QTY_EPS) crossesZero = true;
    if (open > max) max = open;
  });
  const avgEntry = entryQty > 0 ? entryNotional / entryQty : 0;
  const avgExit = exitQty > 0 ? exitNotional / exitQty : null;
  const sign = direction === "long" ? 1 : -1;
  return {
    openQuantity: Math.abs(open) < QTY_EPS ? 0 : open,
    maxQuantity: max,
    entryQuantity: entryQty,
    exitQuantity: exitQty,
    avgEntryPrice: avgEntry,
    avgExitPrice: avgExit,
    firstEntry: legs[0],
    grossPoints: avgExit === null ? 0 : sign * (avgExit - avgEntry) * exitQty,
    crossesZero,
    reopensAfterFlat,
  };
}

export type SnapshotResult = { ok: true; value: PositionSnapshot } | { ok: false; error: string };

const ID_RE = /^[A-Za-z0-9_.:-]{1,120}$/;
const SYMBOL_RE = /^[A-Z0-9]{1,12}$/;
const CONTRACT_RE = /^[A-Z0-9 ]{1,20}$/;
const MIN_INSTANT = Date.UTC(2000, 0, 1);
const MAX_INSTANT = Date.UTC(2100, 0, 1);

function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Un instant ISO 8601 avec fuseau explicite, dans une plage plausible. */
function instant(v: unknown): string | null {
  if (typeof v !== "string" || v.length > 40) return null;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2})$/.test(v))
    return null;
  const ms = Date.parse(v);
  if (!Number.isFinite(ms) || ms < MIN_INSTANT || ms > MAX_INSTANT) return null;
  return new Date(ms).toISOString();
}

const num = (v: unknown, min: number, max: number): number | null =>
  typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? v : null;

/** Champ facultatif : absent = `null` (inconnu) ; présent mais invalide = refus. */
function optional<T>(v: unknown, parse: (v: unknown) => T | null): T | null | undefined {
  if (v === undefined || v === null) return null;
  const parsed = parse(v);
  return parsed === null ? undefined : parsed;
}

const price = (v: unknown) => num(v, 1e-9, 1e7);
const money = (v: unknown) => num(v, -1e9, 1e9);

/**
 * VALIDE un relevé reçu d'un client — frontière de confiance du serveur, et
 * premier filtre de l'extension (un relevé invalide n'entre pas dans sa file).
 *
 * Refuse plutôt que corrige : une quantité négative, un retournement non
 * découpé, une position close sans heure de clôture ne deviennent jamais un
 * trade « à peu près juste ».
 */
export function validateSnapshot(input: unknown): SnapshotResult {
  const fail = (error: string): SnapshotResult => ({ ok: false, error });
  if (!input || typeof input !== "object" || Array.isArray(input)) return fail("not_an_object");
  const x = input as Record<string, unknown>;

  if (!isPlatformId(x.platform)) return fail("platform");
  if (typeof x.externalId !== "string" || !ID_RE.test(x.externalId)) return fail("externalId");
  if (typeof x.sessionId !== "string" || !ID_RE.test(x.sessionId)) return fail("sessionId");
  const revision = num(x.revision, 0, Number.MAX_SAFE_INTEGER);
  if (revision === null || !Number.isInteger(revision)) return fail("revision");
  const status = x.status as PositionStatus;
  if (status !== "open" && status !== "closed" && status !== "deleted") return fail("status");
  const symbol = typeof x.symbol === "string" ? x.symbol.trim().toUpperCase() : "";
  if (!SYMBOL_RE.test(symbol)) return fail("symbol");
  const contract = optional(x.contract, (v) =>
    typeof v === "string" && CONTRACT_RE.test(v.trim().toUpperCase())
      ? v.trim().toUpperCase()
      : null,
  );
  if (contract === undefined) return fail("contract");
  const direction = x.direction as PositionDirection;
  if (direction !== "long" && direction !== "short") return fail("direction");
  const timeframe = optional(x.timeframe, (v) =>
    typeof v === "string" && /^[A-Za-z0-9]{1,8}$/.test(v) ? v : null,
  );
  if (timeframe === undefined) return fail("timeframe");
  if (typeof x.sourceTimezone !== "string" || x.sourceTimezone.length > 64) {
    return fail("sourceTimezone");
  }
  if (!isValidTimeZone(x.sourceTimezone)) return fail("sourceTimezone");

  if (!Array.isArray(x.legs) || x.legs.length === 0 || x.legs.length > LIMITS.maxLegs) {
    return fail("legs");
  }
  const legs: ExecutionLeg[] = [];
  for (const raw of x.legs) {
    if (!raw || typeof raw !== "object") return fail("leg");
    const l = raw as Record<string, unknown>;
    const side = l.side;
    const quantity = num(l.quantity, 1e-9, 10_000);
    const legPrice = price(l.price);
    const at = instant(l.at);
    const id = optional(l.id, (v) => (typeof v === "string" && ID_RE.test(v) ? v : null));
    if ((side !== "buy" && side !== "sell") || quantity === null || legPrice === null) {
      return fail("leg");
    }
    if (at === null || id === undefined) return fail("leg");
    const previous = legs[legs.length - 1];
    if (previous && Date.parse(at) < Date.parse(previous.at)) return fail("legs_order");
    legs.push({ id, side, quantity, price: legPrice, at });
  }
  const entrySide = direction === "long" ? "buy" : "sell";
  if (legs[0].side !== entrySide) return fail("first_leg_side");
  const figures = positionFigures(direction, legs);
  if (figures.crossesZero) return fail("crosses_zero");
  if (figures.reopensAfterFlat) return fail("reopens_after_flat");
  if (status === "open" && figures.openQuantity <= 0) return fail("open_without_quantity");
  if (status === "closed" && figures.openQuantity !== 0) return fail("closed_with_quantity");

  const netPnl = optional(x.netPnl, money);
  const grossPnl = optional(x.grossPnl, money);
  const fees = optional(x.fees, (v) => num(v, 0, 1e7));
  const mae = optional(x.mae, money);
  const mfe = optional(x.mfe, money);
  const pointValue = optional(x.pointValue, (v) => num(v, 1e-6, 1e6));
  const levels = {
    initialStopLoss: optional(x.initialStopLoss, price),
    currentStopLoss: optional(x.currentStopLoss, price),
    initialTakeProfit: optional(x.initialTakeProfit, price),
    currentTakeProfit: optional(x.currentTakeProfit, price),
  };
  for (const [k, v] of Object.entries({
    netPnl,
    grossPnl,
    fees,
    mae,
    mfe,
    pointValue,
    ...levels,
  })) {
    if (v === undefined) return fail(k);
  }
  const replayAt = optional(x.replayAt, instant);
  if (replayAt === undefined) return fail("replayAt");
  const observedAt = instant(x.observedAt);
  if (observedAt === null) return fail("observedAt");
  const model = optional(x.model, (v) => (v === "position" || v === "entry_order" ? v : null));
  if (model === undefined) return fail("model");
  const entryOrderId = optional(x.entryOrderId, (v) =>
    typeof v === "string" && ID_RE.test(v) ? v : null,
  );
  if (entryOrderId === undefined) return fail("entryOrderId");
  const provenance = optional(x.provenance, provenanceMap);
  if (provenance === undefined) return fail("provenance");
  const discrepancies = optional(x.discrepancies, discrepancyList);
  if (discrepancies === undefined) return fail("discrepancies");

  return {
    ok: true,
    value: {
      platform: x.platform,
      externalId: x.externalId,
      sessionId: x.sessionId,
      revision,
      status,
      symbol,
      contract,
      direction,
      timeframe,
      sourceTimezone: x.sourceTimezone,
      legs,
      netPnl: netPnl as number | null,
      grossPnl: grossPnl as number | null,
      fees: fees as number | null,
      initialStopLoss: levels.initialStopLoss as number | null,
      currentStopLoss: levels.currentStopLoss as number | null,
      initialTakeProfit: levels.initialTakeProfit as number | null,
      currentTakeProfit: levels.currentTakeProfit as number | null,
      mae: mae as number | null,
      mfe: mfe as number | null,
      pointValue: pointValue as number | null,
      replayAt,
      observedAt,
      model,
      entryOrderId,
      provenance,
      discrepancies,
    },
  };
}

const PROVENANCE_VALUES: readonly string[] = ["native", "dom", "ocr", "calculated", "unknown"];

function provenanceMap(v: unknown): Partial<Record<ProvenanceField, FieldProvenance>> | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const out: Partial<Record<ProvenanceField, FieldProvenance>> = {};
  for (const [k, p] of Object.entries(v)) {
    if (!(PROVENANCE_FIELDS as readonly string[]).includes(k)) return null;
    if (typeof p !== "string" || !PROVENANCE_VALUES.includes(p)) return null;
    out[k as ProvenanceField] = p as FieldProvenance;
  }
  return out;
}

function discrepancyList(v: unknown): Discrepancy[] | null {
  if (!Array.isArray(v) || v.length > 10) return null;
  const out: Discrepancy[] = [];
  for (const d of v) {
    if (!d || typeof d !== "object") return null;
    const x = d as Record<string, unknown>;
    const kept = money(x.kept);
    const other = money(x.other);
    if (
      !(PROVENANCE_FIELDS as readonly string[]).includes(x.field as string) ||
      kept === null ||
      other === null ||
      !PROVENANCE_VALUES.includes(x.keptSource as string) ||
      !PROVENANCE_VALUES.includes(x.otherSource as string)
    ) {
      return null;
    }
    out.push({
      field: x.field as ProvenanceField,
      kept,
      keptSource: x.keptSource as FieldProvenance,
      other,
      otherSource: x.otherSource as FieldProvenance,
    });
  }
  return out;
}

/** Instant de clôture : la dernière exécution d'une position close. */
export function closedAtOf(s: Pick<PositionSnapshot, "status" | "legs">): string | null {
  return s.status === "closed" ? s.legs[s.legs.length - 1].at : null;
}

/** La clé de journal d'une position : unique par utilisateur (`trades.external_id`). */
export function tradeExternalId(
  s: Pick<PositionSnapshot, "platform" | "sessionId" | "externalId">,
) {
  return `${s.platform}:${s.sessionId}:${s.externalId}`;
}
