import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

describe("typeface - Geist for text and numbers (D-023), Inter as fallback", () => {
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

  test("fonts are served by TradeVault, never by a third party", () => {
    const root = read("src/routes/__root.tsx");
    const fonts = read("src/shared/fonts.css");
    expect(root).toContain('"/fonts/geist-v5-latin.woff2"');
    expect(read("src/styles.css")).toContain('@import "./shared/fonts.css"');
    for (const source of [root, fonts, read("src/shared/error-page.ts"), read("vercel.json")]) {
      expect(source).not.toMatch(/fonts\.(googleapis|gstatic)\.com/);
    }
    const files = [...fonts.matchAll(/url\("(\/fonts\/[^"]+)"\)/g)].map((m) => m[1]);
    expect(files.length).toBe(7);
    for (const f of files) expect(existsSync(join(ROOT, "public", f)), f).toBe(true);
  });

  test("the design docs record the split", () => {
    expect(read("docs/DESIGN_SYSTEM.md")).toContain("Geist");
    expect(read("docs/memory/DECISIONS.md")).toContain("D-023");
  });
});
