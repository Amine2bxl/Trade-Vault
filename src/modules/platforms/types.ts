/**
 * LE CONTRAT D'UNE PLATEFORME DE BACKTEST — partagé par l'extension Chrome
 * (`extension/`) et le serveur d'ingestion (`backend/platform-ingest.server`).
 *
 * L'extension ne transmet que des RELEVÉS de position (`PositionSnapshot`) :
 * ce que la plateforme affiche à un instant donné, jamais une valeur calculée
 * par nous à sa place. Le serveur valide chaque relevé (`validateSnapshot`),
 * le range dans `platform_positions` et, à la clôture, écrit UNE ligne de
 * journal (`positionToTradeRows`). La plateforme fait foi sur l'exécution.
 */

/** Plateformes nommées (adaptateur dédié). */
export const PLATFORMS = ["alltra_optimizer"] as const;
/**
 * Une plateforme est soit nommée (`PLATFORMS`), soit le NOM D'HÔTE du site de
 * backtest sur lequel le détecteur générique de l'extension a lu le trade
 * (« app.example.com »). Même règle que la contrainte `platform_known` de la
 * migration `backtest_any_site`.
 */
export type PlatformId = string;
export const HOST_RE =
  /^(?=.{1,64}$)(localhost|[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+)$/;

export function isPlatformId(v: unknown): v is PlatformId {
  return typeof v === "string" && ((PLATFORMS as readonly string[]).includes(v) || HOST_RE.test(v));
}

/** Libellé lisible d'une plateforme. */
export function platformLabel(p: string | null | undefined): string {
  if (p === "alltra_optimizer") return "Alltra Optimizer";
  if (p && /(^|\.)alltra\.app$/.test(p)) return "Alltra";
  if (p && /(^|\.)tradingview\.com$/.test(p)) return "TradingView";
  return p ?? "";
}

export type PositionStatus = "open" | "closed" | "deleted";

/** D'où vient une valeur (même liste que `executions.PROVENANCES`). */
export type FieldProvenance = "native" | "dom" | "ocr" | "calculated" | "unknown";
/** Les champs dont l'extension dit la provenance. */
export const PROVENANCE_FIELDS = [
  "symbol",
  "direction",
  "quantity",
  "entryPrice",
  "exitPrice",
  "entryTime",
  "exitTime",
  "netPnl",
  "fees",
  "stopLoss",
  "takeProfit",
  "timeframe",
  "replayTime",
] as const;
export type ProvenanceField = (typeof PROVENANCE_FIELDS)[number];

/** Deux sources en désaccord : la valeur gardée et l'autre, jamais tue. */
export interface Discrepancy {
  field: ProvenanceField;
  kept: number;
  keptSource: FieldProvenance;
  other: number;
  otherSource: FieldProvenance;
}
export type PositionDirection = "long" | "short";

/** Une exécution de la position (entrée, ajout, sortie partielle ou finale). */
export interface ExecutionLeg {
  /** Identifiant de l'exécution chez la plateforme, quand elle en donne un. */
  id?: string | null;
  side: "buy" | "sell";
  quantity: number;
  price: number;
  /** Instant UTC (ISO 8601) de la barre REJOUÉE — une date historique. */
  at: string;
}

export interface PositionSnapshot {
  platform: PlatformId;
  /** Identifiant STABLE de la position chez la plateforme. */
  externalId: string;
  /** Séance de backtest qui porte la position. */
  sessionId: string;
  /**
   * Compteur croissant posé par l'extension à chaque changement observé : le
   * serveur refuse un relevé plus ancien que celui qu'il a déjà (deux onglets,
   * rejeu d'une file après coupure).
   */
  revision: number;
  status: PositionStatus;
  /** Racine de l'instrument (« NQ », « MES »). */
  symbol: string;
  /** Contrat exact quand la plateforme l'affiche (« NQH3 »). */
  contract?: string | null;
  direction: PositionDirection;
  /** Unité de temps du graphique au moment du relevé (« 1m », « 5m »). */
  timeframe?: string | null;
  /** Fuseau IANA dans lequel la plateforme affiche ses heures. */
  sourceTimezone: string;
  /** Exécutions dans l'ordre. La position est PLATE → PLATE : une position
   *  qui repasse à zéro est terminée ; un retournement est découpé par
   *  l'adaptateur en une clôture et une nouvelle position. */
  legs: ExecutionLeg[];
  /** P&L réalisé net de frais, tel que la plateforme l'affiche. */
  netPnl?: number | null;
  /** P&L réalisé brut, tel que la plateforme l'affiche. */
  grossPnl?: number | null;
  /** Frais simulés (commissions), positifs. */
  fees?: number | null;
  initialStopLoss?: number | null;
  currentStopLoss?: number | null;
  initialTakeProfit?: number | null;
  currentTakeProfit?: number | null;
  /** Excursions en $ telles que la plateforme les donne. */
  mae?: number | null;
  mfe?: number | null;
  /** Valeur d'un point en $ pour UN contrat, si la plateforme la donne. */
  pointValue?: number | null;
  /** Horloge du REJEU au moment du relevé (instant historique). */
  replayAt?: string | null;
  /** Horloge MURALE du relevé. */
  observedAt: string;
  /**
   * `entry_order` : le relevé est UN trade = UN ordre d'entrée (ses fills,
   * puis les sorties qui lui sont allouées) — le modèle de l'extension.
   * Absent / `position` : une position complète (adaptateur historique).
   */
  model?: "position" | "entry_order" | null;
  /** Identité de l'ordre d'entrée chez la plateforme. */
  entryOrderId?: string | null;
  /** Provenance de chaque champ renseigné. */
  provenance?: Partial<Record<ProvenanceField, FieldProvenance>> | null;
  /** Désaccords entre sources (la plus fiable gardée). */
  discrepancies?: Discrepancy[] | null;
}

/** Ce que l'extension envoie au serveur, par lots. */
export interface IngestBatch {
  extensionVersion: string;
  positions: PositionSnapshot[];
}

/** Réponse du serveur, position par position. */
export type IngestStatus =
  | "synced"
  | "stale"
  | "rejected"
  | "plan_limit"
  | "trade_dismissed"
  | "error";

export interface IngestResult {
  externalId: string;
  revision: number;
  status: IngestStatus;
  tradeId?: string | null;
  error?: string;
}

/** Les limites du contrat — même valeurs côté extension et côté serveur. */
export const LIMITS = {
  maxPositionsPerBatch: 20,
  maxLegs: 50,
  /** Une capture JPEG compressée ; au-delà, l'extension la réduit encore. */
  maxScreenshotBytes: 1_500_000,
} as const;

/**
 * Contrôle du plan après un trade — MÊMES valeurs que la réflexion de l'app
 * (`app/store/tradeIntel` : `PlanRespected`, `REFLECTION_REASONS` ; vérifié
 * par `tests/platformIngest.test.ts`), table `trade_reflection`.
 */
export const PLAN_RESPECTED = ["yes", "partial", "no"] as const;
export const PLAN_REASONS = [
  "fomo",
  "revenge",
  "early_entry",
  "late_entry",
  "wrong_setup",
  "wrong_timing",
  "wrong_risk",
  "other",
] as const;
