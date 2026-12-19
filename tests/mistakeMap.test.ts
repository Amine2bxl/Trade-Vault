import { describe, expect, test } from "bun:test";
import type { Trade } from "../src/app/types";
import { LANGUAGES } from "../src/app/types";
import { computeBehavioral } from "../src/domain/behavioral";
import { MIN_BUCKET_SAMPLE } from "../src/domain/quantStats";
import {
  buildMistakeMap,
  summarizeReflections,
  type MistakeMapReport,
} from "../src/app/features/mistakes/mistakeMapData";
import {
  MAP_STRINGS_A,
  en,
  fillMapText,
  type MapStrings,
} from "../src/app/features/mistakes/mistakeMapStrings";
import { MAP_STRINGS_B } from "../src/app/features/mistakes/mistakeMapStringsMore";
import type { TradeReflection } from "../src/app/store/tradeIntel";
import { CAUSAL_PHRASES } from "../src/modules/patterns/language";
import type { Lang } from "../src/app/i18n/translations";

/**
 * LA MISTAKE MAP — seuils et honnêteté.
 *
 * Les métriques viennent de `computeBehavioral` ; ce module vérifie que la
 * carte ne publie pas de chiffre dérivé sous `MIN_BUCKET_SAMPLE`, que le
 * contexte reste exact, et que les déclarations sont comptées à part des faits.
 */

let seq = 0;
function trade(
  date: string,
  mistakes: string[],
  opts: { pnl?: number; entryTime?: string } = {},
): Trade {
  seq++;
  return {
    id: `mm${seq}`,
    date,
    symbol: "EURUSD",
    direction: "long",
    pnl: opts.pnl ?? -100,
    riskAmount: 100,
    rMultiple: -1,
    strategy: "",
    mistakes,
    setupQuality: 3,
    notes: "",
    screenshots: [],
    entryTime: opts.entryTime ?? "09:30",
    exitTime: "10:30",
    confluences: [],
    confidence: 3,
  } as Trade;
}

function tradeMap(trades: Trade[]) {
  return buildMistakeMap(trades, computeBehavioral(trades) as MistakeMapReport);
}

describe("buildMistakeMap", () => {
  test("réutilise les métriques de computeBehavioral et trie par fréquence", () => {
    // Ancre = 2026-03-10 : récent > 2026-02-08, précédent > 2026-01-09.
    const trades = [
      trade("2026-03-01", ["FOMO entry"], { pnl: -100, entryTime: "03:00" }),
      trade("2026-03-02", ["FOMO entry"], { pnl: -100, entryTime: "03:00" }),
      trade("2026-03-03", ["FOMO entry"], { pnl: -100, entryTime: "09:30" }),
      trade("2026-03-04", ["FOMO entry"], { pnl: -100, entryTime: "09:30" }),
      trade("2026-01-20", ["FOMO entry"], { pnl: 50, entryTime: "03:00" }),
      trade("2026-01-21", ["FOMO entry"], { pnl: 50, entryTime: "22:00" }),
      trade("2026-03-01", ["No stop loss"], { pnl: -40 }),
      trade("2026-03-02", ["No stop loss"], { pnl: -60 }),
      trade("2026-03-03", ["Custom mistake"], { pnl: 10 }),
    ];
    const data = tradeMap(trades);
    expect(data.minSample).toBe(MIN_BUCKET_SAMPLE);
    expect(data.items.map((i) => i.mistake)).toEqual([
      "FOMO entry",
      "No stop loss",
      "Custom mistake",
    ]);

    const fomo = data.items[0];
    expect(fomo.count).toBe(6);
    expect(fomo.totalPnl).toBe(-300);
    expect(fomo.family).toBe("fomo");
    expect(fomo.enoughSample).toBe(true);
    expect(fomo.recent).toBe(4);
    expect(fomo.previous).toBe(2);
    expect(fomo.deltaPct).toBe(100);
    expect(fomo.weekly.length).toBeLessThanOrEqual(8);
    expect(fomo.weekly.reduce((sum, n) => sum + n, 0)).toBe(6);
    expect(fomo.context.sessions).toEqual({ london: 3, newyork: 2, asia: 1 });
    // 2026-03-01 dimanche, 03-02 lundi, 03-03 mardi, 03-04 mercredi,
    // 01-20 mardi, 01-21 mercredi.
    expect(fomo.context.days[0]).toBe(1); // dimanche
    expect(fomo.context.days[1]).toBe(1); // lundi
    expect(fomo.context.days[2]).toBe(2); // mardi
    expect(fomo.context.days[3]).toBe(2); // mercredi
    expect(fomo.tradeIds.length).toBe(6);
  });

  test("sous MIN_BUCKET_SAMPLE, aucun chiffre dérivé n'est publiable", () => {
    const trades = [trade("2026-03-01", ["No stop loss"]), trade("2026-03-02", ["No stop loss"])];
    const item = tradeMap(trades).items[0];
    expect(item.count).toBe(2);
    expect(item.count < MIN_BUCKET_SAMPLE).toBe(true);
    expect(item.enoughSample).toBe(false);
  });

  test("une erreur hors taxonomie n'est ni perdue ni classée de force", () => {
    const trades = [trade("2026-03-01", ["Custom mistake"])];
    const item = tradeMap(trades).items[0];
    expect(item.family).toBeNull();
    expect(item.enoughSample).toBe(false);
  });
});

describe("summarizeReflections", () => {
  const reflection = (partial: Partial<TradeReflection>): TradeReflection => ({
    tradeId: "x",
    planRespected: null,
    reason: null,
    note: null,
    ...partial,
  });

  test("sépare les déclarations et applique le même seuil", () => {
    const ids = ["a", "b", "c", "d", "e"];
    const reflections: Record<string, TradeReflection> = {
      a: reflection({ tradeId: "a", reason: "fomo", planRespected: "yes" }),
      b: reflection({ tradeId: "b", reason: "fomo", planRespected: "yes" }),
      c: reflection({ tradeId: "c", reason: "fomo", planRespected: "partial" }),
      d: reflection({ tradeId: "d", reason: "revenge", planRespected: "no" }),
      e: reflection({ tradeId: "e", reason: "revenge", planRespected: "yes" }),
    };
    const summary = summarizeReflections(ids, reflections);
    expect(summary.declared).toBe(5);
    expect(summary.enoughSample).toBe(true);
    expect(summary.reasons).toEqual([
      { reason: "fomo", count: 3 },
      { reason: "revenge", count: 2 },
    ]);
    expect(summary.planRespected).toEqual({ yes: 3, partial: 1, no: 1 });
  });

  test("quatre déclarations ne suffisent pas pour une ventilation", () => {
    const ids = ["a", "b", "c", "d", "e"];
    const reflections: Record<string, TradeReflection> = {
      a: reflection({ tradeId: "a", reason: "fomo" }),
      b: reflection({ tradeId: "b", reason: "fomo" }),
      c: reflection({ tradeId: "c", reason: "fomo" }),
      d: reflection({ tradeId: "d", reason: "fomo" }),
    };
    const summary = summarizeReflections(ids, reflections);
    expect(summary.declared).toBe(4);
    expect(summary.enoughSample).toBe(false);
  });

  test("aucune réflexion : zéro déclaration, jamais un vide inventé", () => {
    const summary = summarizeReflections(["a", "b"], {});
    expect(summary.declared).toBe(0);
    expect(summary.reasons).toEqual([]);
    expect(summary.enoughSample).toBe(false);
  });
});

describe("les textes de la Mistake Map", () => {
  const all = { ...MAP_STRINGS_A, ...MAP_STRINGS_B } as Record<Lang, MapStrings>;

  test("les 12 langues existent, avec toutes les clés et tous les champs", () => {
    const keys = Object.keys(en).sort();
    for (const { code } of LANGUAGES) {
      const dict = all[code as Lang];
      expect(dict, code).toBeDefined();
      expect(Object.keys(dict).sort(), code).toEqual(keys);
      for (const key of keys) {
        expect(dict[key as keyof MapStrings].trim().length, `${code}.${key}`).toBeGreaterThan(0);
      }
    }
  });

  test("les variables {…} sont les mêmes dans toutes les langues", () => {
    const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const { code } of LANGUAGES) {
      for (const key of Object.keys(en) as (keyof MapStrings)[]) {
        expect(vars(all[code as Lang][key]), `${code}.${key}`).toEqual(vars(en[key]));
      }
    }
  });

  test("aucun texte ne promet une cause", () => {
    for (const { code } of LANGUAGES) {
      for (const value of Object.values(all[code as Lang])) {
        const lower = value.toLowerCase();
        for (const phrase of CAUSAL_PHRASES) {
          expect(lower.includes(phrase), `${code}: ${value}`).toBe(false);
        }
      }
    }
  });

  test("fillMapText remplace les variables sans toucher au reste", () => {
    expect(fillMapText("Hidden below {min} (current: {n}).", { min: 5, n: 2 })).toBe(
      "Hidden below 5 (current: 2).",
    );
    expect(fillMapText("Aucun jeton ici.")).toBe("Aucun jeton ici.");
  });
});
