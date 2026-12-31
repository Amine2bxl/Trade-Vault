import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

describe("marque des écrans de chargement — sigle + mot TradeVault", () => {
  test("LoadingScreen montre le sigle vectoriel et le mot de la marque, message traduit par défaut", () => {
    const screen = read("src/app/shell/LoadingScreen.tsx");
    expect(screen).toContain("IntroLiquidMark");
    expect(screen).toContain('viewBox="8 8 48 48"');
    expect(screen).toContain("<BrandWord");
    expect(screen).toContain('t("common.loading")');
    // L'ancien point d'accent isolé ne remplace plus le sigle.
    expect(screen).not.toContain("tv-accent-fill");
  });

  test("le voile pré-hydratation porte le même couple sigle + nom", () => {
    const root = read("src/routes/__root.tsx");
    expect(root).toContain("url(/icon-192.png)");
    expect(root).toContain('content:"TradeVault"');
    expect(root).toContain("tv-session-veil");
  });

  test("le squelette public des routes connectées utilise BrandWord", () => {
    const shell = read("src/app/public/PublicShell.tsx");
    expect(shell).toContain("<BrandWord");
    expect(shell).not.toContain("font-bold tracking-tight text-white");
  });
});
