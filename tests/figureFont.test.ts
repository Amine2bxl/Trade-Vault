import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

describe("typeface — Geist for text and numbers (D-023), Inter as fallback", () => {
  test("text, display and figure tokens are Geist with Inter as immediate fallback", () => {
    const styles = read("src/styles.css");
    expect(styles).toMatch(/--font-figure:\s*\n?\s*"Geist",\s*"Inter"/);
    expect(styles).toMatch(/--font-lucid:\s*\n?\s*"Geist",\s*"Inter"/);
    expect(styles).toMatch(/--font-sans:\s*\n?\s*"Geist",\s*"Inter"/);
    expect(styles).toMatch(/--font-display:\s*\n?\s*"Geist",\s*"Inter"/);
  });

  test("numeric classes still resolve through the figure token", () => {
    const styles = read("src/styles.css");
    expect(styles).toMatch(/\.tv-figure\s*\{[^}]*font-family:\s*var\(--font-figure\)/s);
    expect(styles).toMatch(/\.tabular-nums\s*\{[^}]*font-family:\s*var\(--font-figure\)/s);
    expect(styles).toMatch(/\.tv-label\s*\{[^}]*font-family:\s*var\(--font-lucid\)/s);
  });

  test("Geist is loaded from Google Fonts, with Inter as fallback", () => {
    const root = read("src/routes/__root.tsx");
    expect(root).toContain("family=Geist:wght@400;500;600;700;800");
    expect(root).toContain("family=Inter:wght@400;500;600;700");
  });

  test("the design docs record the split", () => {
    expect(read("AGENTS.md")).toContain("Geist");
    expect(read("docs/DESIGN_SYSTEM.md")).toContain("Geist");
    expect(read("docs/memory/DECISIONS.md")).toContain("D-023");
  });
});
