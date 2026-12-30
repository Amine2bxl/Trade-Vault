import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

/**
 * Bascule % / $ et œil : seuls les chiffres se réécrivent. L'App ne remonte
 * plus la page sur une clé liée à la devise, à l'unité ou au masque — sinon
 * filtres, ligne dépliée, formulaire et défilement seraient perdus à chaque
 * clic. (D-066)
 */
describe("bascule % / $ et œil : pas de remontage", () => {
  const app = readFileSync("src/app/shell/App.tsx", "utf8");
  test("aucune clé de remontage sur la devise, l'unité ou le masque", () => {
    expect(app).not.toContain("key={`${currency}:${moneyUnit}:${figuresHidden");
    expect(app).toContain("<PageErrorBoundary resetKey={page}>");
    expect(app).toContain("useMoneyDisplay()");
  });

  test("les bascules lisent l'état courant (clics rapides sans perte)", () => {
    for (const f of ["src/app/shell/TopNavDockTools.tsx", "src/app/shell/AppleSpotlight.tsx"]) {
      const src = readFileSync(f, "utf8");
      expect(src).toContain("setFiguresHidden(!getFiguresHidden())");
      expect(src).toContain("flashMoneySwap()");
    }
  });

  test("la bascule d'unité ne remonte pas non plus la page", () => {
    const nav = readFileSync("src/app/shell/TopNav.tsx", "utf8");
    expect(nav).not.toContain("remonte sur la nouvelle clé");
    expect(nav).toContain("flashMoneySwap()");
  });
});
