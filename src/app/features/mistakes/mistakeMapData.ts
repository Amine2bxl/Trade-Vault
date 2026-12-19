import type { Trade } from "@/app/types";
import type { computeBehavioral } from "@/domain/behavioral";
import type { Severity } from "@/domain/behavioral";
import { MIN_BUCKET_SAMPLE, getSessionForTrade, type TradingSession } from "@/domain/quantStats";
import { clusterOf, type MistakeClusterId } from "@/app/trading/mistakeClusters";
import type { PlanRespected, ReflectionReason, TradeReflection } from "@/app/store/tradeIntel";

/**
 * LES DONNÉES DE LA MISTAKE MAP — calculées à partir des seuls moteurs
 * existants.
 *
 * Ce module ne crée aucune métrique : la fréquence, le P&L net observé, la
 * gravité, la tendance 30 jours et la série hebdomadaire viennent tous de
 * `computeBehavioral`, déjà calculé par la page Erreurs. On y ajoute seulement
 * le contexte par erreur (séance, jour) et le résumé des déclarations du
 * trader, tous deux lus dans les trades et leurs réflexions.
 *
 * ── HONNÊTETÉ ───────────────────────────────────────────────────────────────
 * • Le P&L est celui des trades étiquetés avec l'erreur : une OBSERVATION,
 *   jamais une cause ni un coût « évité ».
 * • Sous `MIN_BUCKET_SAMPLE` (le seuil déjà utilisé par Analytics, 5), rien
 *   n'est publié : le drapeau `enoughSample` le dit à l'interface.
 * • Les déclarations (réflexions) sont séparées des faits calculés. Un trade
 *   sans réflexion n'est jamais compté comme une déclaration vide.
 */

export type MistakeMapReport = ReturnType<typeof computeBehavioral>;

export interface MistakeMapContext {
  sessions: Record<TradingSession, number>;
  /** Index = jour de la semaine (0 = dimanche), comme `Date.getDay()`. */
  days: number[];
}

export interface MistakeMapItem {
  mistake: string;
  /** `null` pour une valeur stockée hors taxonomie produit. */
  family: MistakeClusterId | null;
  severity: Severity;
  /** Occurrences dans tout l'historique (source : `computeBehavioral`). */
  count: number;
  /** P&L net des trades portant cette erreur — observé, jamais causal. */
  totalPnl: number;
  avgPnl: number;
  recent: number | null;
  previous: number | null;
  deltaPct: number | null;
  /** 8 dernières semaines actives, axe commun à toute la page. */
  weekly: number[];
  context: MistakeMapContext;
  tradeIds: string[];
  /** Seuil d'échantillonnage atteint : autorise l'affichage des chiffres dérivés. */
  enoughSample: boolean;
}

export interface MistakeMapData {
  /** Les erreurs réellement présentes dans les trades, les plus fréquentes d'abord. */
  items: MistakeMapItem[];
  /** Seuil unique réutilisé partout dans la carte. */
  minSample: number;
}

export function buildMistakeMap(trades: Trade[], report: MistakeMapReport): MistakeMapData {
  const items: MistakeMapItem[] = report.rows.map((row) => {
    const tagged = trades.filter((tr) => (tr.mistakes ?? []).includes(row.mistake));
    const sessions: Record<TradingSession, number> = { london: 0, newyork: 0, asia: 0 };
    const days = [0, 0, 0, 0, 0, 0, 0];
    for (const tr of tagged) {
      const session = getSessionForTrade(tr);
      if (session) sessions[session] += 1;
      const dow = new Date(`${tr.date}T12:00:00`).getDay();
      if (dow >= 0 && dow < 7) days[dow] += 1;
    }
    return {
      mistake: row.mistake,
      family: clusterOf(row.mistake),
      severity: row.severity,
      count: row.count,
      totalPnl: row.totalPnl,
      avgPnl: row.avgPnl,
      recent: row.trend?.recent ?? null,
      previous: row.trend?.previous ?? null,
      deltaPct: row.trend?.deltaPct ?? null,
      weekly: [...row.weekly],
      context: { sessions, days },
      tradeIds: tagged.map((tr) => tr.id),
      // Le seuil est celui d'Analytics : sous MIN_BUCKET_SAMPLE, pas de chiffre.
      enoughSample: row.count >= MIN_BUCKET_SAMPLE,
    };
  });

  // Les plus fréquentes d'abord : c'est la question à laquelle la carte répond
  // en premier. À fréquence égale, la plus coûteuse (P&L le plus bas) passe devant.
  items.sort(
    (a, b) => b.count - a.count || a.totalPnl - b.totalPnl || a.mistake.localeCompare(b.mistake),
  );

  return { items, minSample: MIN_BUCKET_SAMPLE };
}

/* ───────────────────────────── Déclarations ───────────────────────────── */

const REASON_ORDER: readonly ReflectionReason[] = [
  "fomo",
  "revenge",
  "early_entry",
  "late_entry",
  "wrong_setup",
  "wrong_timing",
  "wrong_risk",
  "other",
];

export interface MistakeMapDeclarations {
  /** Trades portant l'erreur avec une réflexion enregistrée. */
  declared: number;
  /** Raisons déclarées, les plus fréquentes d'abord. */
  reasons: { reason: ReflectionReason; count: number }[];
  planRespected: Record<PlanRespected, number>;
  /** Seuil d'échantillonnage atteint pour publier une ventilation. */
  enoughSample: boolean;
}

export function summarizeReflections(
  tradeIds: string[],
  reflections: Record<string, TradeReflection>,
): MistakeMapDeclarations {
  const reasons: Record<ReflectionReason, number> = {
    fomo: 0,
    revenge: 0,
    early_entry: 0,
    late_entry: 0,
    wrong_setup: 0,
    wrong_timing: 0,
    wrong_risk: 0,
    other: 0,
  };
  const planRespected: Record<PlanRespected, number> = { yes: 0, partial: 0, no: 0 };
  let declared = 0;

  for (const id of tradeIds) {
    const reflection = reflections[id];
    if (!reflection) continue;
    declared += 1;
    if (reflection.reason) reasons[reflection.reason] += 1;
    if (reflection.planRespected) planRespected[reflection.planRespected] += 1;
  }

  return {
    declared,
    reasons: REASON_ORDER.map((reason) => ({ reason, count: reasons[reason] }))
      .filter((r) => r.count > 0)
      .sort((a, b) => b.count - a.count),
    planRespected,
    enoughSample: declared >= MIN_BUCKET_SAMPLE,
  };
}
