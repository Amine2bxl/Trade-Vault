import type { RuleKind, TradingRule } from "./ruleCheck";

/**
 * LES LIMITES COMMUNES AU PLAN ET AUX RÈGLES — une seule valeur par limite.
 *
 * Trois limites s'écrivent à deux endroits du profil : les champs chiffrés du
 * plan (`trading_plan`) et les règles vérifiées à chaque trade
 * (`trading_rules`). Rien ne les reliait : le plan pouvait afficher « 4 trades
 * par jour » pendant que l'alerte disait « ta limite est 1 ».
 *
 * LA RÈGLE FAIT FOI, parce que c'est elle qui déclenche l'alerte. Le plan la
 * montre ; modifier le champ du plan modifie la règle, et l'inverse. Rien n'est
 * réécrit en base tant que le trader ne touche pas à la limite.
 *
 * Module PUR, partagé par l'application et les outils de Jarvis.
 */

export type LinkedKind = Extract<RuleKind, "max_trades_day" | "stop_after_losses" | "max_risk_pct">;

type Section = "limits" | "risk";

const LINKED: readonly { kind: LinkedKind; section: Section; field: string }[] = [
  { kind: "max_trades_day", section: "limits", field: "maxTradesPerDay" },
  { kind: "stop_after_losses", section: "limits", field: "stopAfterLosses" },
  { kind: "max_risk_pct", section: "risk", field: "maxRiskPerTradePct" },
];

export function isLinkedKind(kind: RuleKind): kind is LinkedKind {
  return LINKED.some((l) => l.kind === kind);
}

/** Un nombre strictement positif, virgule décimale acceptée ; sinon `null`. */
function positive(v: unknown): number | null {
  const n =
    typeof v === "number"
      ? v
      : typeof v === "string"
        ? Number.parseFloat(v.trim().replace(",", "."))
        : Number.NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Le texte d'une limite, quand le trader ne l'a pas écrit lui-même. */
export function linkedRuleText(kind: LinkedKind, value: string, fr: boolean): string {
  const n = positive(value);
  const s = n !== null && n > 1 ? "s" : "";
  switch (kind) {
    case "max_trades_day":
      return fr ? `Max ${value} trade${s} par jour` : `Max ${value} trade${s} per day`;
    case "stop_after_losses":
      return fr
        ? `Stop après ${value} trade${s} perdant${s}`
        : `Stop after ${value} losing trade${s}`;
    case "max_risk_pct":
      return fr ? `Risque max ${value}% par trade` : `Max ${value}% risk per trade`;
  }
}

/**
 * La limite réellement appliquée, ou `null` sans règle active. Avec deux règles
 * du même type, la plus stricte se déclenche la première : c'est elle.
 */
export function enforcedLimit(rules: readonly TradingRule[], kind: LinkedKind): number | null {
  let strictest: number | null = null;
  for (const r of rules) {
    if (!r || !r.enabled || r.kind !== kind) continue;
    const n = positive(r.value);
    if (n !== null && (strictest === null || n < strictest)) strictest = n;
  }
  return strictest;
}

type PlanLike = Partial<Record<Section, unknown>>;

function readField(plan: PlanLike, section: Section, field: string): string {
  const v = (plan[section] as Record<string, unknown> | undefined)?.[field];
  return typeof v === "number" ? String(v) : typeof v === "string" ? v.trim() : "";
}

function withField<P extends PlanLike>(plan: P, section: Section, field: string, value: string): P {
  return {
    ...plan,
    [section]: { ...(plan[section] as Record<string, unknown> | undefined), [field]: value },
  };
}

/** Le plan tel qu'il s'applique : chaque limite commune vient de sa règle active. */
export function planWithRules<P extends PlanLike>(plan: P, rules: readonly TradingRule[]): P {
  let out = plan;
  for (const { kind, section, field } of LINKED) {
    const limit = enforcedLimit(rules, kind);
    if (limit !== null && positive(readField(out, section, field)) !== limit) {
      out = withField(out, section, field, String(limit));
    }
  }
  return out;
}

/**
 * Les règles après une modification du plan. `before` est le plan tel qu'il
 * était appliqué : seules les limites réellement changées touchent aux règles.
 *
 * Une limite vidée désactive sa règle sans l'effacer : le texte du trader reste.
 * Rend le tableau reçu quand rien ne change.
 */
export function rulesAfterPlanEdit<P extends PlanLike>(
  before: P,
  after: P,
  rules: readonly TradingRule[],
  fr: boolean,
  newId: () => string,
): readonly TradingRule[] {
  let out = rules;
  for (const { kind, section, field } of LINKED) {
    const raw = readField(after, section, field);
    const value = positive(raw);
    if (value === positive(readField(before, section, field))) continue;
    // Saisie illisible : on attend une valeur, on ne touche à rien.
    if (value === null && raw !== "") continue;

    const same = out.filter((r) => r.kind === kind);
    if (value === null) {
      if (same.some((r) => r.enabled)) {
        out = out.map((r) => (r.kind === kind ? { ...r, enabled: false } : r));
      }
      continue;
    }
    const text = linkedRuleText(kind, String(value), fr);
    const keep = same.find((r) => r.enabled) ?? same[0];
    if (!keep) {
      out = [...out, { id: newId(), kind, value: String(value), text, enabled: true }];
      continue;
    }
    // Deux règles du même type se contredisent : il n'en reste qu'une.
    out = out
      .filter((r) => r.kind !== kind || r === keep)
      .map((r) => (r === keep ? { ...r, value: String(value), text, enabled: true } : r));
  }
  return out;
}

/** Le plan après une modification des règles : une règle coupée ou supprimée vide son champ. */
export function planAfterRulesEdit<P extends PlanLike>(
  plan: P,
  before: readonly TradingRule[],
  after: readonly TradingRule[],
): P {
  let out = planWithRules(plan, after);
  for (const { kind, section, field } of LINKED) {
    const lifted = enforcedLimit(before, kind) !== null && enforcedLimit(after, kind) === null;
    if (lifted && readField(out, section, field) !== "") {
      out = withField(out, section, field, "");
    }
  }
  return out;
}

/** Ajoute une règle ; une limite commune remplace la précédente du même type. */
export function addRule(rules: readonly TradingRule[], rule: TradingRule): TradingRule[] {
  return isLinkedKind(rule.kind)
    ? [...rules.filter((r) => r.kind !== rule.kind), rule]
    : [...rules, rule];
}
