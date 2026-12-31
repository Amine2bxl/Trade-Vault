import { expect, test } from "bun:test";
import { formatShortDate } from "../src/domain/tradeCalcs";

const now = new Date(2026, 11, 23, 12);

test("la date courte écrit le mois en lettres, dans la langue du trader", () => {
  expect(formatShortDate("2026-10-05", "en", now)).toBe("Oct 5");
  expect(formatShortDate("2026-10-05", "fr", now)).toBe("5 oct.");
});

test("l'année ne s'affiche que si ce n'est pas l'année en cours", () => {
  expect(formatShortDate("2025-10-05", "en", now)).toBe("Oct 5, 2025");
  expect(formatShortDate("2025-10-05", "fr", now)).toBe("5 oct. 2025");
});

test("une date illisible est rendue telle quelle", () => {
  expect(formatShortDate("", "en", now)).toBe("");
});
