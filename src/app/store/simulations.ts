/**
 * Scénarios de simulation — accès aux données.
 *
 * Couche IO pure : elle lit et écrit, elle ne calcule rien. Tout ce qui touche
 * aux probabilités vit dans `modules/probability`, et cette frontière est ce
 * qui garantit qu'un scénario rejoué en base et un scénario calculé à l'écran
 * donnent le même chiffre.
 *
 * CE QU'ON ÉCRIT. L'entrée (règles, horizon, risque) et un RÉSUMÉ du résultat.
 * Jamais les trajectoires ni les distributions : elles se recalculent à
 * l'identique depuis `seed` + `engineVersion` en quelques millisecondes.
 */

import { supabase } from "@/integrations/supabase/client";
import type { AccountRules } from "@/modules/probability/rules";
import type { Horizon } from "@/modules/probability/scenario";

export interface SavedScenario {
  id: string;
  accountId: string | null;
  name: string;
  rules: AccountRules;
  horizon: Horizon;
  riskMultiplier: number;
  stopAfterLosses: number | null;
  runs: number;
  /** Reproductibilité : sans ces deux champs, un résultat sauvegardé n'est
   *  plus interprétable une fois la méthode changée. */
  seed: number | null;
  engineVersion: string | null;
  lastPassProbability: number | null;
  lastRiskOfRuin: number | null;
  lastSampleSize: number | null;
  lastRunAt: string | null;
  updatedAt: string;
}

interface Row {
  id: string;
  account_id: string | null;
  name: string | null;
  rules: unknown;
  horizon_unit: string;
  horizon_value: number;
  risk_multiplier: number | string;
  stop_after_losses: number | null;
  runs: number;
  seed: number | string | null;
  engine_version: string | null;
  last_pass_probability: number | string | null;
  last_risk_of_ruin: number | string | null;
  last_sample_size: number | null;
  last_run_at: string | null;
  updated_at: string;
}

/** `numeric` revient en texte depuis PostgREST ; le convertir ici évite que
 *  chaque appelant refasse la conversion — et l'oublie une fois sur deux. */
function num(v: number | string | null): number | null {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function rowToScenario(r: Row): SavedScenario {
  const rules = (r.rules && typeof r.rules === "object" ? r.rules : {}) as AccountRules;
  return {
    id: r.id,
    accountId: r.account_id,
    name: r.name ?? "",
    rules,
    horizon: {
      unit: r.horizon_unit === "trades" ? "trades" : "days",
      value: r.horizon_value,
    },
    riskMultiplier: num(r.risk_multiplier) ?? 1,
    stopAfterLosses: r.stop_after_losses,
    runs: r.runs,
    seed: num(r.seed),
    engineVersion: r.engine_version,
    lastPassProbability: num(r.last_pass_probability),
    lastRiskOfRuin: num(r.last_risk_of_ruin),
    lastSampleSize: r.last_sample_size,
    lastRunAt: r.last_run_at,
    updatedAt: r.updated_at,
  };
}

/** Les scénarios d'un compte, le plus récemment utilisé en premier. */
export async function loadScenarios(accountId: string | null): Promise<SavedScenario[]> {
  let query = supabase
    .from("simulation_scenarios")
    .select("*")
    .order("updated_at", { ascending: false });
  if (accountId) query = query.eq("account_id", accountId);

  const { data, error } = await query;
  // La table est arrivée après le code qui la lit : un déploiement où la
  // migration n'a pas encore tourné doit rendre une liste vide, pas casser la
  // page. C'est exactement le scénario qui avait fait disparaître les
  // sous-comptes lors du recalibrage.
  if (error) return [];
  return ((data as Row[] | null) ?? []).map(rowToScenario);
}
