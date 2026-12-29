/** Le trade et ses statistiques — SOURCE UNIQUE du type (`app/types.ts` le ré-exporte). */

export type TradeDirection = "long" | "short" | "be";

export interface Trade {
  id: string;
  date: string;
  symbol: string;
  direction: TradeDirection;
  pnl: number;
  riskAmount: number;
  rMultiple: number;
  strategy: string;
  mistakes: string[];
  setupQuality: number;
  notes: string;
  screenshots: string[];
  /** Fichiers joints (PDF, CSV, texte…) — D-051. Absent sur les anciens trades. */
  attachments?: TradeAttachment[];
  entryTime: string;
  exitTime: string;
  confluences: string[];
  confidence: number;
  /** Maximum Adverse Excursion in $ — worst unrealized drawdown during the trade (optional) */
  mae?: number | null;
  /** Maximum Favorable Excursion in $ — best unrealized profit during the trade (optional) */
  mfe?: number | null;
  /** Slippage in $ (optional, mostly populated by broker imports) */
  slippage?: number | null;
  /** Demo trade inserted by onboarding — badged "Example" until the user edits it */
  isExample?: boolean;
  /**
   * Le compte de trading auquel ce trade appartient.
   *
   * PORTÉ PAR LE TRADE, et non déduit du compte actif au moment de l'écriture.
   * `tradeToRow` lisait `getActiveAccountId()` à chaque enregistrement, y
   * compris lors d'une MODIFICATION : corriger une note sur un trade du compte
   * A pendant que le compte B était sélectionné déplaçait silencieusement ce
   * trade vers B — il disparaissait de son compte d'origine sans que rien ne le
   * signale. Absent (import, création) : le compte actif s'applique, ce qui est
   * le comportement voulu à la CRÉATION.
   */
  accountId?: string | null;

  // ── Données d'exécution (import broker) ──────────────────────────────────
  // Optionnelles : une saisie manuelle n'en porte aucune, et aucune statistique
  // ne les exige. Elles existent pour que le trade importé arrive COMPLET dans
  // le formulaire (« 2 contrats, 18 012,25 → 18 031,50 ») et pour que le trader
  // puisse vérifier ce que le broker a réellement exécuté.

  /** Nombre de contrats (ou de lots) — la taille maximale de la position. */
  quantity?: number | null;
  /** Prix moyen d'entrée (prix de MARCHÉ : jamais recalibré). */
  entryPrice?: number | null;
  /** Prix moyen de sortie (prix de MARCHÉ : jamais recalibré). */
  exitPrice?: number | null;
  /** Commissions et frais en monnaie du compte, déjà déduits de `pnl`. */
  fees?: number | null;
  /** Broker d'origine (`tradovate`…) — absent pour une saisie manuelle. */
  broker?: string | null;
  /** Identifiant STABLE du trade chez le broker : la clé de déduplication. */
  externalId?: string | null;
  /** Nom du compte chez le broker (ex. « APEX-1234-07 »). */
  brokerAccount?: string | null;
  /**
   * Importé automatiquement et pas encore relu. Le formulaire du trade s'ouvre
   * de lui-même sur un trade dans cet état ; l'enregistrer le marque relu.
   */
  reviewPending?: boolean;
  /** Trade dont celui-ci est la COPIE (transfert entre comptes). */
  copiedFrom?: string | null;

  // ── Provenance (lot 1) ───────────────────────────────────────────────────
  // Absentes (`undefined`/`null`) = INCONNUES : l'historique antérieur au lot 1
  // n'a jamais été rétro-rempli avec des valeurs devinées.

  /** D'où vient le trade. */
  source?: TradeSource | null;
  /**
   * D'où vient son risque initial. `broker_default` = risque forfaitaire
   * déclaré à la connexion broker, faute de stop retrouvé : PAS une mesure.
   */
  riskSource?: RiskSource | null;
  /** Fuseau IANA dans lequel `date`, `entryTime`, `exitTime` ont été écrits. */
  sourceTimezone?: string | null;
  /** Instant UTC (ISO 8601) de l'entrée, seulement quand il est PROUVÉ. */
  entryAt?: string | null;
  /** Instant UTC (ISO 8601) de la sortie, seulement quand il est PROUVÉ. */
  exitAt?: string | null;
  /** Clé d'idempotence d'un import (`domain/importKey`), unique par compte. */
  importKey?: string | null;

  // ── Plateforme de backtest (`modules/platforms`) ─────────────────────────
  // Un backtest n'est PAS un trade broker : `broker` reste vide, `source` vaut
  // `backtest` et `platform` nomme l'outil de rejeu. Les niveaux sont des PRIX
  // de marché ; l'initial ne bouge plus, le courant suit le dernier relevé.

  /** Outil de backtest d'origine (`alltra_optimizer`). */
  platform?: string | null;
  /** Stop posé à l'ouverture : c'est lui qui mesure le risque initial. */
  initialStopLoss?: number | null;
  /** Stop au dernier relevé (déplacé, remonté au point mort…). */
  currentStopLoss?: number | null;
  initialTakeProfit?: number | null;
  currentTakeProfit?: number | null;
}

/** Un fichier joint à un trade : le chemin Storage et sa fiche lisible. */
export interface TradeAttachment {
  path: string;
  name: string;
  size: number;
  type: string;
}

/** Relit une valeur jsonb quelconque en liste propre de pièces jointes. */
export function normalizeAttachments(value: unknown): TradeAttachment[] {
  if (!Array.isArray(value)) return [];
  const out: TradeAttachment[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;
    if (typeof o.path !== "string" || !o.path) continue;
    out.push({
      path: o.path,
      name: typeof o.name === "string" && o.name ? o.name : o.path.split("/").pop() || "file",
      size: typeof o.size === "number" && Number.isFinite(o.size) ? o.size : 0,
      type: typeof o.type === "string" ? o.type : "",
    });
  }
  return out;
}

export type TradeSource = "manual" | "csv" | "broker" | "copy" | "backtest";
/** `platform_stop` : stop initial relevé sur la plateforme de backtest. */
export type RiskSource = "user" | "csv" | "broker_stop" | "broker_default" | "platform_stop";

export interface TradeStats {
  totalPnl: number;
  winRate: number;
  totalTrades: number;
  wins: number;
  losses: number;
  breakEven: number;
  avgWin: number;
  avgLoss: number;
  /** Somme des gagnants et des perdants décisifs, en valeur absolue. */
  grossProfit: number;
  grossLoss: number;
  /** Gagnant moyen / perdant moyen ; null tant qu'il manque l'un des deux. */
  payoffRatio: number | null;
  /** Gains bruts / pertes brutes ; null si aucune perte observée. */
  profitFactor: number | null;
  maxDrawdown: number;
  /** False if the input cannot establish reliable intraday ordering. */
  maxDrawdownOrderVerified: boolean;
  currentStreak: number;
  currentStreakType: "win" | "loss" | "be" | "none";
  bestTrade: Trade | null;
  worstTrade: Trade | null;
  /** R réalisé moyen sur les trades au R mesurable (`measuredR`) ; null sans échantillon. */
  avgRR: number | null;
  /** Gain réalisé moyen en R, sur les gagnants à risque initial connu. */
  avgWinR: number | null;
  /** Perte réalisée moyenne signée en R, sur les perdants à risque connu. */
  avgLossR: number | null;
  /** Nombre de trades permettant de calculer un R observé. */
  rSampleSize: number;
  /** Part des trades avec un R effectivement mesurable (0..100). */
  rCoveragePct: number;
  dailyPnl: Record<string, number>;
  pnlByStrategy: Record<string, { pnl: number; count: number; wins: number; breakEven: number }>;
  pnlByDayOfWeek: Record<number, { pnl: number; count: number; wins: number; breakEven: number }>;
  equityCurve: { date: string; equity: number }[];
  mistakeStats: Record<string, { count: number; totalPnl: number }>;
}

/** Break-even is an outcome, not a trade direction. A broker can label a
 * position BE while commissions leave a genuinely negative net result. */
export function isBreakEven(t: Pick<Trade, "pnl">): boolean {
  return t.pnl === 0;
}

/** Les champs dont dépend la preuve d'un risque initial. */
export type RiskEvidence = Pick<Trade, "pnl" | "riskAmount" | "broker" | "reviewPending"> &
  Partial<Pick<Trade, "riskSource">>;

/**
 * LE RISQUE INITIAL EST-IL UNE DONNÉE EXPLOITABLE ? — définition UNIQUE du
 * produit, partagée par le client, le serveur et Jarvis.
 *
 * Sept écrans recalculaient chacun leur propre règle : Analytics et le
 * Dashboard comptaient un import broker non relu, le Calendrier l'écartait,
 * les motifs nocturnes et le total R du Dashboard prenaient un risque inconnu
 * pour 0R. Le même trader lisait donc deux R moyens différents selon l'écran.
 *
 * Un risque est exploitable s'il est strictement positif, fini, et qu'il a été
 * saisi, relu ou OBSERVÉ :
 * - `reviewPending` : import pas encore relu, le risque n'est pas confirmé ;
 * - trade broker : seul un stop observé chez le broker (`broker_stop`) ou un
 *   risque ressaisi par le trader à la relecture (`user`) compte. Le « risque
 *   par défaut » de la connexion (`broker_default`) est un forfait, et un
 *   trade broker antérieur au lot 1 (provenance non enregistrée) reste
 *   INCONNU plutôt que d'additionner des stops observés et des forfaits.
 */
export function hasMeasuredRisk(
  t: Pick<RiskEvidence, "riskAmount" | "broker" | "reviewPending" | "riskSource">,
) {
  if (t.reviewPending || !Number.isFinite(t.riskAmount) || !(t.riskAmount > 0)) return false;
  if (!t.broker) return t.riskSource !== "broker_default";
  return t.riskSource === "broker_stop" || t.riskSource === "user";
}

/**
 * Le R RÉALISÉ d'un trade — P&L net / risque initial — ou `null` s'il n'est
 * pas mesurable. `null` n'est jamais 0R : un trade sans risque connu n'a pas
 * de multiple, il n'a pas un multiple nul.
 */
export function measuredR(t: RiskEvidence): number | null {
  if (!hasMeasuredRisk(t) || !Number.isFinite(t.pnl)) return null;
  return t.pnl / t.riskAmount;
}

/**
 * Somme des R d'un ensemble, uniquement si CHAQUE trade a un R mesurable.
 * Un total partiel mélangerait l'échantillon mesuré et le reste en silence :
 * « +3R sur le mois » alors que la moitié des trades n'a pas de R.
 */
export function totalMeasuredR(trades: readonly RiskEvidence[]): number | null {
  if (trades.length === 0) return null;
  let sum = 0;
  for (const t of trades) {
    const r = measuredR(t);
    if (r === null) return null;
    sum += r;
  }
  return sum;
}
