import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

describe("marque des écrans de chargement - intro TradeVault unique", () => {
  test("LoadingScreen retient l'intro au lieu de dessiner son propre écran", () => {
    const screen = read("src/app/shell/LoadingScreen.tsx");
    expect(screen).toContain("holdTradeVaultIntro(");
    expect(screen).toContain('t("common.loading")');
    expect(screen).not.toContain("/icon-192.png");
    expect(screen).not.toContain("tv-accent-fill");
  });

  test("l'intro montre l'ancien logo TradeVault en chrome, le mot et une barre", () => {
    const intro = read("src/app/shell/TradeVaultIntro.tsx");
    expect(intro).toContain("<BrandWord");
    expect(intro).toContain('src="/branding/tradevault-mark.svg"');
    expect(intro).toContain("tradevault-intro__bar");
    // La marque est blanche et chromée, sans vert néon.
    const mark = read("public/branding/tradevault-mark.svg");
    expect(mark).toContain("chrome");
    expect(mark).not.toMatch(/31d68a|34d399|10b981|2dd4bf/i);
    // Le mot de la marque est revenu à TradeVault.
    expect(read("src/shared/ui/Brand.tsx")).toContain("TradeVault");
  });

  test("le voile pré-hydratation ouvre la même intro, montée une seule fois à la racine", () => {
    const root = read("src/routes/__root.tsx");
    expect(root).toContain("tv-session-veil");
    expect(root).toContain("tradevault-intro-on");
    expect(root).toContain("<TradeVaultIntro />");
    expect(root).toContain("introCss");
    // Plus d'interception de Ctrl+R qui retardait le rechargement.
    expect(root).not.toContain("window.location.reload(), 2800");
    expect(root).not.toContain('logo="/icon-192.png"');
  });

  test("le squelette public des routes connectées utilise BrandWord", () => {
    const shell = read("src/app/public/PublicShell.tsx");
    expect(shell).toContain("<BrandWord");
    expect(shell).not.toContain("font-bold tracking-tight text-white");
  });
});
