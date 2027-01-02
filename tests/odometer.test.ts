import { describe, expect, test } from "bun:test";
import { ODOMETER_SPRINGS, parseOdometerValue } from "../src/shared/ui/odometerValue";

/**
 * L'Odometer lit les valeurs formatées du dashboard (« 54.3% », « +0.42 R »,
 * « −0.42 R », « - ») sans jamais réécrire leur texte : il sépare le signe,
 * les chiffres entiers, les décimales et l'unité pour animer les colonnes.
 */
describe("Odometer — lecture des valeurs du dashboard", () => {
  test("garde les ressorts de tokens.css (--spring-settle et --count-width)", () => {
    expect(ODOMETER_SPRINGS.roll).toEqual({ stiffness: 280, damping: 22 });
    expect(ODOMETER_SPRINGS.width).toEqual({ stiffness: 380, damping: 22 });
    expect(ODOMETER_SPRINGS.staggerMs).toBe(70);
    expect(ODOMETER_SPRINGS.blur).toBe(1);
  });

  test("taux de réussite : 54.3% → deux entiers, une décimale, unité %", () => {
    const p = parseOdometerValue("54.3%", 3);
    expect(p.hasNumber).toBe(true);
    expect(p.prefix).toBe("");
    expect(p.suffix).toBe("%");
    expect(p.integerDigits).toBe("54");
    expect(p.fractionDigits).toBe("3");
    expect(p.decimalSeparator).toBe(".");
    expect(p.scaled).toBe(543);
    expect(p.integerColumns).toBe(3);
  });

  test("taux de réussite plein : 100.0% tient sur trois colonnes entières", () => {
    const p = parseOdometerValue("100.0%", 3);
    expect(p.integerDigits).toBe("100");
    expect(p.scaled).toBe(1000);
    expect(p.integerColumns).toBe(3);
  });

  test("R moyen : +0.42 R et −0.42 R gardent le signe en préfixe et R en suffixe", () => {
    const plus = parseOdometerValue("+0.42 R", 2);
    expect(plus.prefix).toBe("+");
    expect(plus.suffix).toBe(" R");
    expect(plus.integerDigits).toBe("0");
    expect(plus.fractionDigits).toBe("42");
    expect(plus.scaled).toBe(42);
    expect(plus.integerColumns).toBe(2);

    const minus = parseOdometerValue("−0.42 R", 2);
    expect(minus.prefix).toBe("−");
    expect(minus.suffix).toBe(" R");
    expect(minus.scaled).toBe(42);

    expect(parseOdometerValue("-0.42 R", 2).prefix).toBe("-");
  });

  test("profit factor : 2.31 est lu avec deux décimales", () => {
    const p = parseOdometerValue("2.31", 2);
    expect(p.integerDigits).toBe("2");
    expect(p.fractionDigits).toBe("31");
    expect(p.decimalSeparator).toBe(".");
    expect(p.scaled).toBe(231);
  });

  test("P&L héros : +$2,457.50 garde +$ en préfixe et la virgule des milliers", () => {
    const plus = parseOdometerValue("+$2,457.50", 7);
    expect(plus.prefix).toBe("+$");
    expect(plus.suffix).toBe("");
    expect(plus.integerDigits).toBe("2457");
    expect(plus.fractionDigits).toBe("50");
    expect(plus.decimalSeparator).toBe(".");
    expect(plus.scaled).toBe(245750);
    expect(plus.integerColumns).toBe(7);

    const moins = parseOdometerValue("-$215.00", 7);
    expect(moins.prefix).toBe("-$");
    expect(moins.integerDigits).toBe("215");
    expect(moins.fractionDigits).toBe("00");
    expect(moins.scaled).toBe(21500);
  });

  test("tiret seul : aucun chiffre, affichage statique", () => {
    const p = parseOdometerValue("-", 3);
    expect(p.hasNumber).toBe(false);
    expect(p.prefix).toBe("-");
    expect(p.scaled).toBe(0);
  });

  test("séparateurs de milliers et virgule décimale (formats US et FR)", () => {
    const us = parseOdometerValue("$1,234.56");
    expect(us.prefix).toBe("$");
    expect(us.integerDigits).toBe("1234");
    expect(us.fractionDigits).toBe("56");
    expect(us.decimalSeparator).toBe(".");
    expect(us.scaled).toBe(123456);

    const fr = parseOdometerValue("1 234,56 €");
    expect(fr.integerDigits).toBe("1234");
    expect(fr.fractionDigits).toBe("56");
    expect(fr.decimalSeparator).toBe(",");
    expect(fr.suffix).toBe(" €");
    expect(fr.scaled).toBe(123456);

    const grouped = parseOdometerValue("1,234,567");
    expect(grouped.integerDigits).toBe("1234567");
    expect(grouped.fractionDigits).toBe("");
    expect(grouped.decimalSeparator).toBe("");
    expect(grouped.scaled).toBe(1234567);

    const groupedFr = parseOdometerValue("1\u202f234,5");
    expect(groupedFr.integerDigits).toBe("1234");
    expect(groupedFr.fractionDigits).toBe("5");
    expect(groupedFr.decimalSeparator).toBe(",");
  });

  test("zéro : une colonne, valeur nulle", () => {
    const p = parseOdometerValue("0%", 3);
    expect(p.integerDigits).toBe("0");
    expect(p.scaled).toBe(0);
    expect(p.integerColumns).toBe(3);
  });
});
