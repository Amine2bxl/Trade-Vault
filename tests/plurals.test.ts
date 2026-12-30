import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { sourceFiles } from "./helpers/sources";
import { en } from "../src/app/i18n/translations";
import fr from "../src/app/i18n/locales/fr";
import { enCount, fill, frCount } from "../src/shared/plural";

/** « 1 occurrences », « 1 trades », « 3 trade(s) » : plus jamais à l'écran. */

const sources = sourceFiles()
  .filter((f) => !/i18n|\.test\./.test(f))
  .map((file) => ({ file, text: readFileSync(file, "utf8") }));

describe("fill", () => {
  test("accorde en anglais et en français, zéro compris", () => {
    const say = (n: number) => [fill(en["count.trades"], { n }), fill(fr["count.trades"]!, { n })];
    expect(say(0)).toEqual(["0 trades", "0 trade"]);
    expect(say(1)).toEqual(["1 trade", "1 trade"]);
    expect(say(2)).toEqual(["2 trades", "2 trades"]);
  });
  test("deux nombres dans une phrase s'accordent chacun de leur côté", () => {
    expect(fill(fr["edge.sample"]!, { n: 1, sessions: 4 })).toBe("1 trade · 4 séances");
    expect(fill(en["edge.sample"], { n: 4, sessions: 1 })).toBe("4 trades · 1 session");
  });
  test("un montant ne trompe pas l'accord", () => {
    expect(fill(en["analytics.s.tileHint"], { pnl: "+$1", n: 1, wr: "100%" })).toBe(
      "+$1 · 1 trade · 100% won",
    );
  });
  test("un nombre déjà mis en forme compte comme un nombre", () => {
    expect(fill("{n} [trade~trades]", { n: "1 240" })).toBe("1 240 trades");
  });
  test("les textes écrits dans le code suivent la même règle", () => {
    expect([frCount(0, "séance", "séances"), frCount(1, "séance", "séances")]).toEqual([
      "0 séance",
      "1 séance",
    ]);
    expect([enCount(0, "loss", "losses"), enCount(1, "loss", "losses")]).toEqual([
      "0 losses",
      "1 loss",
    ]);
  });
});

describe("les dictionnaires", () => {
  const marked = Object.keys(en).filter((k) =>
    /\[[^\]]*[|~][^\]]*\]/.test(`${en[k as keyof typeof en]} ${fr[k as keyof typeof fr] ?? ""}`),
  );
  test("l'anglais accorde avec « | », le français avec « ~ »", () => {
    for (const v of Object.values(en)) expect(v).not.toMatch(/\[[^\]]*~[^\]]*\]/);
    for (const v of Object.values(fr)) expect(v).not.toMatch(/\[[^\]]*\|[^\]]*\]/);
  });
  test("aucun « (s) » dans les textes", () => {
    const bad = [...Object.entries(en), ...Object.entries(fr)].filter(([, v]) =>
      /\p{L}\((s|es)\)/u.test(v ?? ""),
    );
    expect(bad).toEqual([]);
  });
  test("un texte à deux formes passe toujours par fill() : aucun crochet à l'écran", () => {
    expect(marked.length).toBeGreaterThan(50);
    const wrong: string[] = [];
    for (const { file, text } of sources)
      for (const key of marked) {
        let at = -1;
        while ((at = text.indexOf(`"${key}"`, at + 1)) >= 0) {
          const before = text.slice(Math.max(0, at - 160), at);
          if (!/fill\(\s*t\([^;]*$/.test(before)) wrong.push(`${file} ${key}`);
        }
      }
    expect(wrong).toEqual([]);
  });
  test("aucun « mot(s) » ni nombre collé à un pluriel fixe dans le code", () => {
    const wrong = sources.flatMap(({ file, text }) =>
      text
        .split("\n")
        .filter(
          (l) => !/^\s*(\/\/|\*|\/\*|\{\/\*)/.test(l) && !/console\.|Missing Supabase/.test(l),
        )
        .filter(
          (l) =>
            /["`][^"`]*(trade|ligne|row|fill|exécution|session|séance)\(s\)/.test(l) ||
            /\} ?(\{" "\})?\{t\("(common\.trades|import\.imported)"\)\}/.test(l) ||
            /\} \$\{t\("common\.trades"\)\}/.test(l),
        )
        .map((l) => `${file}: ${l.trim()}`),
    );
    expect(wrong).toEqual([]);
  });
});
