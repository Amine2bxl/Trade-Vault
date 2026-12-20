import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

describe("marque des écrans de chargement — sigle + mot LUNEA", () => {
  test("LoadingScreen montre le symbole LUNEA en 3D et le mot de la marque, message traduit par défaut", () => {
    const screen = read("src/app/shell/LoadingScreen.tsx");
    expect(screen).toContain("<GlassIconReveal");
    expect(screen).toContain('logo="/branding/lunea-symbol.svg"');
    expect(screen).toContain("lg-logo-reveal--bare");
    expect(screen).toContain("<BrandWord");
    expect(screen).toContain('t("common.loading")');
    // L'ancien logo TradeVault et l'ancien point d'accent ne sont plus utilisés.
    expect(screen).not.toContain("/icon-192.png");
    expect(screen).not.toContain("tv-accent-fill");
  });

  test("le voile pré-hydratation porte le même couple sigle + nom", () => {
    const root = read("src/routes/__root.tsx");
    expect(root).toContain("url(/branding/lunea-symbol.svg)");
    expect(root).toContain('content:"LUNEA"');
    expect(root).toContain("tv-session-veil");
  });

  test("l'intro Ctrl+R révèle le symbole LUNEA en 3D, sans plaque sombre", () => {
    const root = read("src/routes/__root.tsx");
    expect(root).toContain('logo="/branding/lunea-symbol.svg"');
    expect(root).toContain("lg-logo-reveal--bare");
    expect(root).not.toContain('logo="/icon-192.png"');
  });

  test("le squelette public des routes connectées utilise BrandWord", () => {
    const shell = read("src/app/public/PublicShell.tsx");
    expect(shell).toContain("<BrandWord");
    expect(shell).not.toContain("font-bold tracking-tight text-white");
  });
});
