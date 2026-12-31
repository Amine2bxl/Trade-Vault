import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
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

  test("Lexend is loaded from Google Fonts as a variable face, Inter is no longer loaded", () => {
    const root = read("src/routes/__root.tsx");
    expect(root).toContain("family=Lexend:wght@300..800");
    expect(root).not.toContain("family=Inter");
  });

  test("the design docs record the split", () => {
    expect(read("docs/DESIGN_SYSTEM.md")).toContain("Lexend");
    expect(read("docs/memory/DECISIONS.md")).toContain("D-022");
  });
});
