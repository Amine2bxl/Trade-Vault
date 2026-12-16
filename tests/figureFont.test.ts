import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

describe("figure typeface — Lexend for numbers, Inter for text", () => {
  test("the figure token is Lexend with Inter as immediate fallback", () => {
    const styles = read("src/styles.css");
    expect(styles).toMatch(/--font-figure:\s*\n?\s*"Lexend",\s*"Inter"/);
    expect(styles).toMatch(/--font-lucid:\s*\n?\s*"Inter"/);
  });

  test("numeric classes still resolve through the figure token", () => {
    const styles = read("src/styles.css");
    expect(styles).toMatch(/\.tv-figure\s*\{[^}]*font-family:\s*var\(--font-figure\)/s);
    expect(styles).toMatch(/\.tabular-nums\s*\{[^}]*font-family:\s*var\(--font-figure\)/s);
    expect(styles).toMatch(/\.tv-label\s*\{[^}]*font-family:\s*var\(--font-lucid\)/s);
  });

  test("Lexend is loaded from Google Fonts alongside Inter", () => {
    const root = read("src/routes/__root.tsx");
    expect(root).toContain("family=Lexend:wght@400;500;600;700;800");
    expect(root).toContain("family=Inter:wght@400;500;600;700;800");
  });

  test("the design docs record the split", () => {
    expect(read("AGENTS.md")).toContain("Lexend");
    expect(read("docs/DESIGN_SYSTEM.md")).toContain("Lexend");
    expect(read("docs/memory/DECISIONS.md")).toContain("D-022");
  });
});
