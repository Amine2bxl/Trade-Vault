import { describe, expect, test } from "bun:test";
import {
  DEFAULT_PINS,
  MAX_PINS,
  PINNABLE,
  activePinFor,
  sanitizePins,
  togglePin,
} from "../src/app/shell/navPins";
import { PAGE_DESC, PAGE_KEYS, sectionForPage } from "../src/app/shell/navigation";

/**
 * LA BARRE PERSONNALISÉE (D-025) — les pages épinglées dans le dock.
 *
 * Le stockage est sur l'appareil : il peut contenir n'importe quoi (une
 * ancienne version, une page retirée, une main qui l'édite). La barre ne doit
 * jamais s'en trouver vide, dupliquée, désordonnée ou trop longue.
 */
describe("les épingles de la barre", () => {
  test("une liste illisible rend la barre par défaut", () => {
    expect(sanitizePins(null)).toEqual([...DEFAULT_PINS]);
    expect(sanitizePins("journal")).toEqual([...DEFAULT_PINS]);
    expect(sanitizePins([])).toEqual([...DEFAULT_PINS]);
    expect(sanitizePins(["nope", 42])).toEqual([...DEFAULT_PINS]);
  });

  test("pages connues, épinglables, uniques, dans l'ordre de la séance", () => {
    const pins = sanitizePins(["analytics", "journal", "journal", "settings", "brokers", "inbox"]);
    expect(pins).toEqual(["journal", "analytics"]);
  });

  test("jamais plus que le plafond", () => {
    expect(sanitizePins([...PINNABLE]).length).toBe(MAX_PINS);
  });

  test("épingler garde l'ordre ; la dernière page ne s'enlève pas", () => {
    expect(togglePin(["journal"], "dashboard")).toEqual(["dashboard", "journal"]);
    expect(togglePin(["journal"], "journal")).toEqual(["journal"]);
    expect(togglePin(["journal", "analytics"], "journal")).toEqual(["analytics"]);
  });

  test("le plafond tient, une page non épinglable est refusée", () => {
    const full = PINNABLE.slice(0, MAX_PINS);
    const extra = PINNABLE[MAX_PINS];
    expect(togglePin(full, extra)).toEqual(full);
    expect(togglePin(["journal"], "settings")).toEqual(["journal"]);
  });

  test("la page ouverte allume elle-même, sinon son espace, sinon « Plus »", () => {
    const pins = ["dashboard", "journal", "analytics"] as const;
    expect(activePinFor("journal", [...pins])).toBe("journal");
    expect(activePinFor("calendar", [...pins])).toBe("journal");
    expect(activePinFor("montecarlo", [...pins])).toBe("analytics");
    expect(activePinFor("goals", [...pins])).toBeNull();
  });

  test("la barre par défaut est valide", () => {
    expect(sanitizePins([...DEFAULT_PINS])).toEqual([...DEFAULT_PINS]);
  });
});

describe("le menu « Plus »", () => {
  test("chaque page épinglable a sa phrase et sa lettre", () => {
    for (const page of PINNABLE) {
      expect(PAGE_DESC[page]).toBeDefined();
      expect(PAGE_KEYS[page]).toMatch(/^[A-Z]$/);
    }
  });

  test("une lettre ne sert qu'une fois, et jamais G", () => {
    const keys = Object.values(PAGE_KEYS);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).not.toContain("G");
  });

  test("les pages épinglables restent hors du compte", () => {
    for (const page of PINNABLE) expect(sectionForPage(page)).not.toBe("settings");
  });
});
