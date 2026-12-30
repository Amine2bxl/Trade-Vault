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

  test("l'intro montre le logo Liquid Chrome, le mot et une barre", () => {
    const intro = read("src/app/shell/TradeVaultIntro.tsx");
    expect(intro).toContain("<BrandWord");
    expect(intro).toContain('src="/branding/tradevault-mark.webp"');
    expect(intro).toContain("TradeVaultChromeScene");
    expect(intro).toContain("tradevault-intro__bar");
    // Le logo 2048 px existe (webp, qualite 94) et la scene WebGL aussi.
    const mark = readFileSync(join(ROOT, "public/branding/tradevault-mark.webp"));
    expect(mark.length).toBeGreaterThan(10_000);
    expect(read("src/app/shell/TradeVaultChromeScene.tsx")).toContain("uReveal");
    // Le mot de la marque est TradeVault.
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
