import { expect, test } from "bun:test";
import fr from "../src/app/i18n/locales/fr";

/**
 * L'application tutoie, partout. Les pages légales vouvoient : elles vivent
 * dans `public/legal-content.ts`, pas ici.
 */
test("aucun « vous » dans l'application en français", () => {
  const vous = Object.entries(fr)
    .filter(([, v]) => /(?<![\p{L}-])(vous|votre|vos)(?!\p{L})/iu.test(String(v)))
    .map(([k]) => k);
  expect(vous).toEqual([]);
});
