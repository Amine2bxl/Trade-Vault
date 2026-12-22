import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { sourceFiles } from "./helpers/sources";
import { en } from "../src/app/i18n/translations";
import fr from "../src/app/i18n/locales/fr";
import { tr, type LandingKey } from "../src/app/public/landing/i18n";

/**
 * Une clé absente s'affiche telle quelle : le menu public disait « nav.menu ».
 * On relit donc chaque `t("…")` du code, vitrine et application.
 */
const files = sourceFiles()
  .filter((f) => f.endsWith(".tsx"))
  .filter((f) => !f.includes(".test."))
  .map((file) => ({ file, text: readFileSync(file, "utf8") }));

const keysOf = (text: string) =>
  [...text.matchAll(/(?<![\w.])t\(\s*((?:[^()"`]*\?\s*)?"[^"]+"(?:\s*:\s*"[^"]+")?)/g)].flatMap(
    (m) => [...m[1].matchAll(/"([\w-]+(?:\.[\w-]+)+)"/g)].map((k) => k[1]),
  );

describe("aucune clé brute à l'écran", () => {
  test("vitrine : chaque clé existe en français et en anglais", () => {
    const missing: string[] = [];
    let seen = 0;
    for (const { file, text } of files.filter((f) => f.text.includes("useLandingT")))
      for (const key of keysOf(text)) {
        seen++;
        for (const lang of ["fr", "en"] as const)
          if (tr(lang, key as LandingKey) === key) missing.push(`${file} ${lang} ${key}`);
      }
    expect(seen).toBeGreaterThan(100);
    expect(missing).toEqual([]);
  });

  test("application : chaque clé existe en français et en anglais", () => {
    const missing: string[] = [];
    let seen = 0;
    for (const { file, text } of files.filter((f) => !f.text.includes("useLandingT")))
      for (const key of keysOf(text)) {
        seen++;
        if (!(key in en)) missing.push(`${file} en ${key}`);
        if (!(key in fr)) missing.push(`${file} fr ${key}`);
      }
    expect(seen).toBeGreaterThan(1000);
    expect(missing).toEqual([]);
  });

  test("les deux dictionnaires de l'application ont les mêmes clés", () => {
    expect(Object.keys(en).filter((k) => !(k in fr))).toEqual([]);
    expect(Object.keys(fr).filter((k) => !(k in en))).toEqual([]);
  });

  test("un texte cite les mêmes variables dans les deux langues", () => {
    const vars = (v: string) =>
      [...new Set([...v.matchAll(/\{([^}]*)\}/g)].map((m) => m[1]))].sort();
    for (const [key, value] of Object.entries(en))
      expect([key, ...vars(fr[key as keyof typeof fr] ?? "")]).toEqual([key, ...vars(value)]);
  });
});
