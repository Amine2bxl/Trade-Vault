import { describe, expect, test } from "bun:test";
import {
  addRule,
  enforcedLimit,
  linkedRuleText,
  planAfterRulesEdit,
  planWithRules,
  rulesAfterPlanEdit,
} from "./planRules";
import type { TradingRule } from "./ruleCheck";

const rule = (p: Partial<TradingRule>): TradingRule => ({
  id: "r1",
  kind: "max_trades_day",
  value: "1",
  text: "Max 1 trades par jour",
  enabled: true,
  ...p,
});
const plan = (maxTradesPerDay = "", stopAfterLosses = "", maxRiskPerTradePct = "") => ({
  mission: "M",
  limits: { maxTradesPerDay, stopAfterLosses, noNews: true },
  risk: { maxRiskPerTradePct, minRR: "2" },
});
const id = () => "new";

describe("une limite, une valeur", () => {
  test("plan à 4 et règle à 1 : le plan montre la limite réellement appliquée", () => {
    const out = planWithRules(plan("4"), [rule({})]);
    expect(out.limits.maxTradesPerDay).toBe("1");
    expect(out.limits.noNews).toBe(true);
    expect(out.risk.minRR).toBe("2");
  });

  test("sans règle active, le plan reste tel quel (même objet)", () => {
    const p = plan("4");
    expect(planWithRules(p, [])).toBe(p);
    expect(planWithRules(p, [rule({ enabled: false })])).toBe(p);
    expect(planWithRules(p, [rule({ value: "abc" })])).toBe(p);
  });

  test("deux règles du même type : la plus stricte s'applique", () => {
    const rules = [rule({ value: "3" }), rule({ id: "r2", value: "2" })];
    expect(enforcedLimit(rules, "max_trades_day")).toBe(2);
  });

  test("la virgule décimale est lue", () => {
    expect(enforcedLimit([rule({ kind: "max_risk_pct", value: "0,5" })], "max_risk_pct")).toBe(0.5);
  });
});

describe("modifier le plan modifie la règle", () => {
  test("la valeur et le texte changent ensemble, l'identifiant reste", () => {
    const out = rulesAfterPlanEdit(plan("1"), plan("3"), [rule({})], true, id);
    expect(out).toEqual([rule({ value: "3", text: "Max 3 trades par jour" })]);
  });

  test("modifier autre chose ne touche pas aux règles, même en désaccord", () => {
    const rules = [rule({ text: "Un seul trade, promis" })];
    const shown = planWithRules(plan("4"), rules);
    expect(rulesAfterPlanEdit(shown, { ...shown, mission: "N" }, rules, true, id)).toBe(rules);
  });

  test("une limite écrite sans règle crée la règle qui la vérifie", () => {
    const out = rulesAfterPlanEdit(plan(), plan("", "2"), [], false, id);
    expect(out).toEqual([
      {
        id: "new",
        kind: "stop_after_losses",
        value: "2",
        text: "Stop after 2 losing trades",
        enabled: true,
      },
    ]);
  });

  test("vider la limite coupe la règle sans effacer le texte du trader", () => {
    const out = rulesAfterPlanEdit(plan("1"), plan(""), [rule({ text: "À moi" })], true, id);
    expect(out).toEqual([rule({ text: "À moi", enabled: false })]);
  });

  test("les doublons contradictoires se réduisent à une règle, les autres restent", () => {
    const custom = rule({ id: "c", kind: "custom", value: "", text: "Respirer" });
    const out = rulesAfterPlanEdit(
      plan("2"),
      plan("5"),
      [rule({ value: "2" }), custom, rule({ id: "r2", value: "3" })],
      true,
      id,
    );
    expect(out.map((r) => [r.id, r.value])).toEqual([
      ["r1", "5"],
      ["c", ""],
    ]);
  });

  test("une saisie illisible n'écrit rien", () => {
    const rules = [rule({})];
    expect(rulesAfterPlanEdit(plan("1"), plan("-"), rules, true, id)).toBe(rules);
  });
});

describe("modifier une règle modifie le plan", () => {
  test("ajouter une limite remplace la précédente et met le plan à jour", () => {
    const before = [rule({})];
    const after = addRule(before, rule({ id: "r2", value: "3" }));
    expect(after.map((r) => r.id)).toEqual(["r2"]);
    expect(planAfterRulesEdit(plan("1"), before, after).limits.maxTradesPerDay).toBe("3");
  });

  test("les règles libres s'accumulent", () => {
    const c = rule({ id: "c", kind: "custom", value: "" });
    expect(addRule([c], { ...c, id: "d" })).toHaveLength(2);
  });

  test("couper ou supprimer la règle vide la limite du plan", () => {
    const before = [rule({})];
    expect(planAfterRulesEdit(plan("1"), before, []).limits.maxTradesPerDay).toBe("");
    expect(
      planAfterRulesEdit(plan("1"), before, [rule({ enabled: false })]).limits.maxTradesPerDay,
    ).toBe("");
  });

  test("une limite du plan sans règle survit à une autre modification", () => {
    const custom = rule({ kind: "custom", value: "" });
    expect(planAfterRulesEdit(plan("4"), [], [custom]).limits.maxTradesPerDay).toBe("4");
  });
});

test("le texte d'une limite s'accorde", () => {
  expect(linkedRuleText("max_trades_day", "1", true)).toBe("Max 1 trade par jour");
  expect(linkedRuleText("stop_after_losses", "2", true)).toBe("Stop après 2 trades perdants");
  expect(linkedRuleText("max_risk_pct", "0.5", false)).toBe("Max 0.5% risk per trade");
});
