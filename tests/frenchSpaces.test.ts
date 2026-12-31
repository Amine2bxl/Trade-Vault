import { describe, expect, test } from "bun:test";
import { frenchSpaces } from "../src/shared/frenchSpaces";
import { tr } from "../src/app/public/landing/i18n";

const NB = "\u00a0";

describe("espaces insécables du français", () => {
  test("ponctuation double, pourcentage, euro et guillemets", () => {
    expect(frenchSpaces("Prêt ? 1,8 % ou 9 €.")).toBe(`Prêt${NB}? 1,8${NB}% ou 9${NB}€.`);
    expect(frenchSpaces("« oui » : non")).toBe(`«${NB}oui${NB}»${NB}: non`);
  });

  test("ni les variables ni les pluriels ne bougent", () => {
    expect(frenchSpaces("{n} [trade~trades] à {v}")).toBe("{n} [trade~trades] à {v}");
  });

  test("la vitrine française les porte, l'anglaise non", () => {
    expect(tr("fr", "faq.q5").endsWith(`${NB}?`)).toBe(true);
    expect(tr("en", "faq.q5")).not.toContain(NB);
  });
});
