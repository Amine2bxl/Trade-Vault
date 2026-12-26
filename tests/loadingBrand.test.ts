import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

describe("marque des écrans de chargement — intro LUNEA unique", () => {
  test("LoadingScreen retient l'intro LUNEA au lieu de dessiner son propre écran", () => {
    const screen = read("src/app/shell/LoadingScreen.tsx");
    expect(screen).toContain("holdLuneaIntro(");
    expect(screen).toContain('t("common.loading")');
    // L'ancien logo TradeVault et l'ancien point d'accent ne sont plus utilisés.
    expect(screen).not.toContain("/icon-192.png");
    expect(screen).not.toContain("tv-accent-fill");
  });

  test("l'intro montre le symbole LUNEA en 3D, le mot de la marque et une barre", () => {
    const intro = read("src/app/shell/LuneaIntro.tsx");
    expect(intro).toContain("createLuneaLogoRenderer");
    expect(intro).toContain("<BrandWord");
    expect(intro).toContain('src="/branding/lunea-symbol.svg"');
    expect(intro).toContain("lunea-intro__bar");
    // Fond transparent prémultiplié : aucune plaque ni bord noir autour du symbole.
    const engine = read("src/shared/ui/lunea-logo-3d.ts");
    expect(engine).toContain("premultipliedAlpha: true");
    expect(engine).toContain("gl.clearColor(0, 0, 0, 0)");
  });

  test("le voile pré-hydratation ouvre la même intro, montée une seule fois à la racine", () => {
    const root = read("src/routes/__root.tsx");
    expect(root).toContain("tv-session-veil");
    expect(root).toContain("lunea-intro-on");
    expect(root).toContain("<LuneaIntro />");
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
