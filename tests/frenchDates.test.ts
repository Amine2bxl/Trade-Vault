import { describe, expect, test } from "bun:test";
import { withFrenchFirst } from "../src/shared/calendar-date";

describe("le premier du mois en français", () => {
  test("« 1er », dans une date courte ou longue", () => {
    expect(withFrenchFirst("1 septembre 2027", "fr")).toBe("1er septembre 2027");
    expect(withFrenchFirst("mardi 1 décembre", "fr-FR")).toBe("mardi 1er décembre");
  });
  test("ne touche ni les autres jours, ni les autres langues", () => {
    expect(withFrenchFirst("11 septembre 2027", "fr")).toBe("11 septembre 2027");
    expect(withFrenchFirst("21 janvier", "fr")).toBe("21 janvier");
    expect(withFrenchFirst("September 1, 2027", "en")).toBe("September 1, 2027");
  });
});
