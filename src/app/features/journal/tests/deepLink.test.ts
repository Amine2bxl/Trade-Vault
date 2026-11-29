import { describe, it, expect } from "bun:test";
import { filterParam, readFilterParam, insightDeepLink, readTradeLink } from "../deepLink";
import { encodeFilter } from "@/app/trading/tradeFilter";

describe("deepLink — filtre en query param", () => {
  it("round-trip filtre → param → filtre", () => {
    const f = { period: "30d" as const, result: "loss" as const, trades: ["t1", "t2"] };
    const param = filterParam(f);
    expect(param.startsWith("f=")).toBe(true);
    expect(readFilterParam("?" + param)).toEqual(f);
  });

  it("lit un param absent → filtre vide", () => {
    expect(readFilterParam("")).toEqual({});
    expect(readFilterParam("?upgrade=1")).toEqual({});
  });

  it("deep-link d'un insight vers une page filtrée", () => {
    const url = insightDeepLink(["#182", "#185"], "journal");
    expect(url.startsWith("/journal?f=")).toBe(true);
    // décode le param pour vérifier le contenu
    const f = url.split("?f=")[1];
    expect(decodeURIComponent(f)).toBe(encodeFilter({ trades: ["#182", "#185"] }));
  });

  it("sans trades → chemin nu", () => {
    expect(insightDeepLink([], "analytics")).toBe("/analytics");
  });
});

describe("deepLink — un trade précis (lien de l'extension)", () => {
  it("lit le trade et le compte", () => {
    expect(readTradeLink("?account=acc-bt&trade=tr-1")).toEqual({
      trade: "tr-1",
      account: "acc-bt",
    });
    expect(readTradeLink("?trade=tr-1")).toEqual({ trade: "tr-1", account: null });
  });
  it("rien sans identifiant, ou démesuré", () => {
    expect(readTradeLink("?account=acc-bt")).toBeNull();
    expect(readTradeLink("?trade=")).toBeNull();
    expect(readTradeLink(`?trade=${"x".repeat(65)}`)).toBeNull();
    expect(readTradeLink(`?trade=t&account=${"y".repeat(65)}`)?.account).toBeNull();
  });
});
