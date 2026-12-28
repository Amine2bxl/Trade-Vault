import { describe, expect, it } from "bun:test";
import { PlanLimitError, planLimitFromDbError } from "./planLimits";
import { LIMITS, TIER_BY_ID } from "@/domain/plans";

describe("quotas du catalogue", () => {
  it("monte à chaque palier, sans jamais redescendre", () => {
    expect(LIMITS.free.accounts).toBeLessThan(LIMITS.pro.accounts);
    expect(LIMITS.pro.accounts).toBeLessThan(LIMITS.elite.accounts);
    expect(LIMITS.free.jarvisPerDay).toBeLessThan(LIMITS.pro.jarvisPerDay);
    expect(LIMITS.pro.jarvisPerDay).toBeLessThan(LIMITS.elite.jarvisPerDay);
  });

  it("dit « aucune limite » avec Infinity, pas avec un grand nombre", () => {
    // Un 9999 magique finit toujours par être atteint par quelqu'un.
    expect(LIMITS.elite.jarvisPerDay).toBe(Infinity);
    expect(LIMITS.elite.accounts).toBe(Infinity);
  });

  it("l'offre gratuite : trades et imports sans plafond, un seul compte", () => {
    expect(LIMITS.free.accounts).toBe(1);
    expect(Object.keys(LIMITS.free).sort()).toEqual(["accounts", "jarvisPerDay"]);
    const free = TIER_BY_ID.free.features.map((f) => f.en);
    expect(free).toContain("Unlimited trades and imports");
    // Ce qui est gratuit ne se vend pas dans l'offre payante.
    const paid = TIER_BY_ID.elite.features.map((f) => f.en).join(" ");
    expect(paid).not.toContain("Unlimited trades");
  });
});

describe("refus de la base", () => {
  it("devient une limite d'offre typée, jamais une erreur SQL", () => {
    const kind = (message: string) => planLimitFromDbError({ message })?.kind;
    expect(kind("PLAN_LIMIT_ACCOUNTS: account limit reached")).toBe("accounts");
    expect(kind("PLAN_LIMIT_PRO: this feature requires the Pro plan.")).toBe("pro");
    expect(planLimitFromDbError("PLAN_LIMIT_PRO") instanceof PlanLimitError).toBe(true);
    expect(planLimitFromDbError(new Error("network"))).toBeNull();
  });
});
