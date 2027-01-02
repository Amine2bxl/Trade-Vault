import { expect, test } from "bun:test";
import type { Trade } from "../src/app/types";
import { tradeCard } from "../src/app/features/journal/tradeShareCard";
import { en, type TKey } from "../src/app/i18n/translations";

const t = (k: TKey) => en[k];
const base = {
  id: "1",
  date: "2026-12-03",
  symbol: "XAUUSD",
  direction: "long",
  pnl: 4321.5,
  riskAmount: 2000,
  strategy: "Secret setup",
  notes: "private note",
  mistakes: ["FOMO entry"],
} as unknown as Trade;
const card = (over: Partial<Trade>, amount = false) =>
  tradeCard({ ...base, ...over } as Trade, { amount, lang: "en", t });

test("par défaut, aucun montant : le résultat est en R", () => {
  const c = card({});
  expect(c).toEqual({
    title: "XAUUSD · Long",
    headline: "+2.16R",
    tone: "win",
    line: "December 3, 2026",
  });
  expect(JSON.stringify(c)).not.toMatch(/4,?321|2,?000/);
});

test("sans risque connu, aucun R inventé", () => {
  expect(card({ riskAmount: 0 }).headline).toBe("Win");
  expect(card({ riskAmount: 0, pnl: -50 })).toMatchObject({ headline: "Loss", tone: "loss" });
});

test("montant affiché seulement sur demande, avec le R en second", () => {
  const c = card({ pnl: -500 }, true);
  expect(c.headline).toContain("500");
  expect(c.line).toBe("December 3, 2026 · −0.25R");
});

test("notes, stratégie et erreurs ne sortent jamais", () => {
  for (const amount of [false, true])
    expect(JSON.stringify(card({}, amount))).not.toMatch(/Secret|private|FOMO/);
});
