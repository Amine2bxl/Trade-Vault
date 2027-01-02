import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

describe("typeface - Lexend partout (voix MyFundedFutures)", () => {
  test("the figure token is Lexend, and the MyFundedFutures layer sets Lexend everywhere", () => {
    const styles = read("src/styles.css");
    expect(styles).toMatch(/--font-figure:\s*\n?\s*"Lexend",\s*"Inter"/);
    const mffu = read("src/app/theme/mffu-type.css");
    expect(mffu).toMatch(/--font-sans:\s*\n?\s*"Lexend"/);
    expect(mffu).toMatch(/--font-display:\s*\n?\s*"Lexend"/);
    expect(mffu).toMatch(/--font-lucid:\s*\n?\s*"Lexend"/);
    expect(read("src/routes/__root.tsx")).toContain("../app/theme/mffu-type.css");
  });

  test("numeric classes still resolve through the figure token", () => {
    const styles = read("src/styles.css");
    expect(styles).toMatch(/\.tv-figure\s*\{[^}]*font-family:\s*var\(--font-figure\)/s);
    expect(styles).toMatch(/\.tabular-nums\s*\{[^}]*font-family:\s*var\(--font-figure\)/s);
    expect(styles).toMatch(/\.tv-label\s*\{[^}]*font-family:\s*var\(--font-lucid\)/s);
  });

  test("Lexend is self-hosted with the exact MFFU woff2 files, no Google Fonts", () => {
    const root = read("src/routes/__root.tsx");
    expect(root).not.toContain("fonts.googleapis.com");
    expect(root).not.toContain("fonts.gstatic.com");
    expect(root).toContain("/fonts/lexend-latin.woff2");
    const mffu = read("src/app/theme/mffu-type.css");
    expect(mffu).toContain('@font-face');
    expect(mffu).toContain('url("/fonts/lexend-latin.woff2")');
    for (const f of ["lexend-latin.woff2", "lexend-latin-ext.woff2", "lexend-vietnamese.woff2"]) {
      expect(existsSync(join(ROOT, "public/fonts", f))).toBe(true);
    }
    expect(read("src/shared/error-page.ts")).not.toContain("fonts.googleapis.com");
  });

  test("the design docs record the split", () => {
    expect(read("docs/DESIGN_SYSTEM.md")).toContain("Lexend");
    expect(read("docs/memory/DECISIONS.md")).toContain("D-022");
  });
});
