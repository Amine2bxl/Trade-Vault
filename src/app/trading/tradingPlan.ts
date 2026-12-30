import { planWithRules, rulesAfterPlanEdit } from "@/domain/planRules";
import type { TradingRule } from "@/domain/ruleCheck";
import { loadProfileRow, updateProfile, type ProfileRow } from "../store/profileRow";

// Written trading plan - the trader's own constitution: mission, markets,
// risk management, setups, limits, routine. Stored as one jsonb blob on the
// profile (profiles.trading_plan), autosaved from features/trading-plan/TradingPlan.tsx.

export interface PlanSetup {
  id: string;
  name: string;
  /** Entry conditions / confluences, in the trader's words. */
  rules: string;
  /** Invalidation - when NOT to take it. */
  invalidation: string;
}

export interface TradingPlanData {
  /** Why I trade - the mission statement shown back on tilt days. */
  mission: string;
  /** Instruments traded (chips). */
  markets: string[];
  /** Trading window, e.g. "09:30-11:30 NY". */
  sessions: string;
  risk: {
    maxRiskPerTradePct: string;
    maxDailyLossPct: string;
    maxWeeklyLossPct: string;
    minRR: string;
  };
  setups: PlanSetup[];
  limits: {
    maxTradesPerDay: string;
    stopAfterLosses: string;
    noNews: boolean;
    noRevenge: boolean;
  };
  routine: {
    preMarket: string;
    postMarket: string;
    weekly: string;
  };
}

export const EMPTY_PLAN: TradingPlanData = {
  mission: "",
  markets: [],
  sessions: "",
  risk: { maxRiskPerTradePct: "", maxDailyLossPct: "", maxWeeklyLossPct: "", minRR: "" },
  setups: [],
  limits: { maxTradesPerDay: "", stopAfterLosses: "", noNews: false, noRevenge: false },
  routine: { preMarket: "", postMarket: "", weekly: "" },
};

/** Merge stored (possibly partial / older-shaped) json into the full shape. */
function normalize(raw: unknown): TradingPlanData {
  if (!raw || typeof raw !== "object") return structuredClone(EMPTY_PLAN);
  const r = raw as Partial<TradingPlanData>;
  return {
    mission: typeof r.mission === "string" ? r.mission : "",
    markets: Array.isArray(r.markets) ? r.markets.filter((m) => typeof m === "string") : [],
    sessions: typeof r.sessions === "string" ? r.sessions : "",
    risk: { ...EMPTY_PLAN.risk, ...(r.risk ?? {}) },
    setups: Array.isArray(r.setups)
      ? r.setups.map((s) => ({
          id: s?.id ?? crypto.randomUUID(),
          name: s?.name ?? "",
          rules: s?.rules ?? "",
          invalidation: s?.invalidation ?? "",
        }))
      : [],
    limits: { ...EMPTY_PLAN.limits, ...(r.limits ?? {}) },
    routine: { ...EMPTY_PLAN.routine, ...(r.routine ?? {}) },
  };
}

/** Le plan tel qu'il s'applique : les limites communes viennent des règles. */
function planOf(row: ProfileRow | null): TradingPlanData {
  return planWithRules(normalize(row?.trading_plan), rulesOf(row));
}

function rulesOf(row: ProfileRow | null): TradingRule[] {
  const raw = row?.trading_rules;
  return Array.isArray(raw) ? (raw as TradingRule[]) : [];
}

export async function loadTradingPlan(userId: string): Promise<TradingPlanData> {
  return planOf(await loadProfileRow(userId));
}

/**
 * Enregistre le plan ET les règles qu'il modifie, dans la même écriture : une
 * limite du jour ne peut plus valoir 4 dans le plan et 1 dans l'alerte.
 */
export async function saveTradingPlan(
  userId: string,
  plan: TradingPlanData,
  fr = false,
): Promise<void> {
  const row = await loadProfileRow(userId);
  const rules = rulesOf(row);
  const nextRules = rulesAfterPlanEdit(planOf(row), plan, rules, fr, () => crypto.randomUUID());
  if (nextRules === rules) {
    await updateProfile(userId, { trading_plan: plan });
    return;
  }
  await updateProfile(userId, { trading_plan: plan, trading_rules: nextRules });
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("tv-rules-updated", { detail: nextRules }));
  }
}

/** 0..1 - how much of the plan is filled in (drives the completion ring). */
export function planCompletion(p: TradingPlanData): number {
  const checks = [
    p.mission.trim().length > 0,
    p.markets.length > 0,
    p.sessions.trim().length > 0,
    p.risk.maxRiskPerTradePct.trim().length > 0,
    p.risk.maxDailyLossPct.trim().length > 0,
    p.risk.minRR.trim().length > 0,
    // Un emplacement vide ne fait pas un plan : un setup compte quand il a un nom.
    p.setups.some((s) => s.name.trim().length > 0),
    p.limits.maxTradesPerDay.trim().length > 0,
    p.routine.preMarket.trim().length > 0,
    p.routine.postMarket.trim().length > 0,
  ];
  return checks.filter(Boolean).length / checks.length;
}

/**
 * L'état de chaque PARTIE du plan - `[rempli, total]` par section.
 *
 * `planCompletion` répond « où en est le plan ? » d'un seul chiffre : c'est ce
 * qu'il faut pour la jauge d'en-tête, et c'est trop peu pour la navigation.
 * Depuis que les parties sont des onglets, le trader doit voir CE QUI RESTE À
 * REMPLIR avant de cliquer - sinon il ouvre les six pour trouver les deux
 * vides. Les mêmes contrôles que ci-dessus, rangés par partie : les deux
 * lectures ne peuvent donc pas se contredire.
 */
export type PlanSectionId = "mission" | "risk" | "setups" | "limits" | "routine";

export function planSectionCompletion(p: TradingPlanData): Record<PlanSectionId, [number, number]> {
  const done = (...checks: boolean[]): [number, number] => [
    checks.filter(Boolean).length,
    checks.length,
  ];
  return {
    mission: done(p.mission.trim().length > 0, p.markets.length > 0, p.sessions.trim().length > 0),
    risk: done(
      p.risk.maxRiskPerTradePct.trim().length > 0,
      p.risk.maxDailyLossPct.trim().length > 0,
      p.risk.minRR.trim().length > 0,
    ),
    setups: done(p.setups.some((s) => s.name.trim().length > 0)),
    limits: done(p.limits.maxTradesPerDay.trim().length > 0),
    routine: done(p.routine.preMarket.trim().length > 0, p.routine.postMarket.trim().length > 0),
  };
}

/** Les textes du plan de départ - fournis par la page dans la langue du trader. */
export interface StarterPlanTexts {
  mission: string;
  session: string;
  preMarket: string;
  postMarket: string;
  weekly: string;
}

/**
 * LE PLAN DE DÉPART (2026-12-21) - « le travail déjà pré-mâché ».
 *
 * La page Plan ne doit pas demander au trader d'écrire sa constitution depuis
 * une page blanche : il doit trouver un plan déjà écrit, à appliquer, puis à
 * ajuster. Cette fonction ne remplit QUE ce qui est encore vide - jamais une
 * réponse déjà écrite par le trader - avec des valeurs prudentes (1 % par
 * trade, 3 % par jour, 6 % par semaine, R:R 2, 3 trades au plus, arrêt après
 * 2 pertes, pas de trade sur news rouge ni de revanche). Les marchés viennent
 * de ses trades réels quand il en a. Les deux règles non chiffrées (news,
 * revanche) passent à vrai : c'est l'état recommandé, libre à lui de les
 * couper ensuite. Sans setup écrit, un emplacement vide est créé pour qu'il
 * n'ait plus qu'à le nommer et l'encoder.
 */
export function applyStarterPlan(
  p: TradingPlanData,
  texts: StarterPlanTexts,
  markets: string[] = [],
): TradingPlanData {
  const empty = (v: string) => v.trim().length === 0;
  return {
    mission: empty(p.mission) ? texts.mission : p.mission,
    markets: p.markets.length > 0 ? p.markets : markets,
    sessions: empty(p.sessions) ? texts.session : p.sessions,
    risk: {
      maxRiskPerTradePct: empty(p.risk.maxRiskPerTradePct) ? "1" : p.risk.maxRiskPerTradePct,
      maxDailyLossPct: empty(p.risk.maxDailyLossPct) ? "3" : p.risk.maxDailyLossPct,
      maxWeeklyLossPct: empty(p.risk.maxWeeklyLossPct) ? "6" : p.risk.maxWeeklyLossPct,
      minRR: empty(p.risk.minRR) ? "2" : p.risk.minRR,
    },
    setups:
      p.setups.length > 0
        ? p.setups
        : [{ id: crypto.randomUUID(), name: "", rules: "", invalidation: "" }],
    limits: {
      maxTradesPerDay: empty(p.limits.maxTradesPerDay) ? "3" : p.limits.maxTradesPerDay,
      stopAfterLosses: empty(p.limits.stopAfterLosses) ? "2" : p.limits.stopAfterLosses,
      noNews: true,
      noRevenge: true,
    },
    routine: {
      preMarket: empty(p.routine.preMarket) ? texts.preMarket : p.routine.preMarket,
      postMarket: empty(p.routine.postMarket) ? texts.postMarket : p.routine.postMarket,
      weekly: empty(p.routine.weekly) ? texts.weekly : p.routine.weekly,
    },
  };
}
