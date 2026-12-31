import { describe, expect, test } from "bun:test";
import { barMoneyScale, formatAxisMoney } from "../src/app/trading/chartTheme";

/** La longueur d'une barre est sa valeur : l'axe part toujours de zéro. */
describe("échelle des histogrammes", () => {
  test("que des gains : l'axe commence à zéro, pas à la plus petite barre", () => {
    const { domain, ticks } = barMoneyScale([1530, 1710, 1800]);
    expect(domain[0]).toBe(0);
    expect(domain[1]).toBeGreaterThanOrEqual(1800);
    expect(ticks[0]).toBe(0);
  });

  test("que des pertes : l'axe finit à zéro", () => {
    const { domain, ticks } = barMoneyScale([-400, -120]);
    expect(domain[1]).toBe(0);
    expect(domain[0]).toBeLessThanOrEqual(-400);
    expect(ticks.at(-1)).toBe(0);
  });

  test("gains et pertes : le zéro est une graduation", () => {
    const { domain, ticks } = barMoneyScale([-900, 2400]);
    expect(domain[0]).toBeLessThanOrEqual(-900);
    expect(domain[1]).toBeGreaterThanOrEqual(2400);
    expect(ticks).toContain(0);
  });

  test("aucune valeur, ou que des zéros : une échelle dessinable", () => {
    for (const values of [[], [0, 0]]) {
      const { domain, ticks } = barMoneyScale(values);
      expect(domain[1]).toBeGreaterThan(domain[0]);
      expect(ticks.length).toBeGreaterThan(1);
    }
  });

  test("aucune étiquette d'axe en double, à toutes les tailles de compte", () => {
    for (const max of [3, 47, 180, 1300, 4900, 13_000, 48_000, 720_000, 3_100_000]) {
      const labels = barMoneyScale([max, -max / 3]).ticks.map(formatAxisMoney);
      expect(new Set(labels).size).toBe(labels.length);
    }
  });

  test("un palier rond s'écrit rond et exact", () => {
    expect(formatAxisMoney(2000)).toBe("$2k");
    expect(formatAxisMoney(1250)).toBe("$1.25k");
    expect(formatAxisMoney(12_500)).toBe("$12.5k");
    expect(formatAxisMoney(-500)).toBe("-$500");
  });
});
