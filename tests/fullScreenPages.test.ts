import { describe, expect, test } from "bun:test";
import { readSource, stripComments } from "./helpers/source";

/**
 * LA PAGE COULE - LE FOND SUIT (D-025, 2026-12-20).
 *
 * ── LA DÉCISION ─────────────────────────────────────────────────────────────
 *
 * Le « mode ajusté » logeait chaque page dans la fenêtre (`useAvailableHeight`
 * + `PageContainer fit`) et faisait défiler des régions internes : sur
 * ordinateur, la page paraissait bloquée (« on doit sentir que la page
 * descend », retour du propriétaire). Il est retiré : `<main>` défile, la page
 * coule avec son fond, ce qui est long s'allonge avec elle.
 *
 * Deux exceptions VOULUES gardent une hauteur mesurée : Jarvis (un fil de
 * conversation et son champ, posés au bas de l'écran) et le mur Premium (la
 * barre « Accès complet » tombe au même pixel sur toutes les pages verrouillées).
 *
 * ── LE BUG QUI NE DOIT PAS REVENIR ──────────────────────────────────────────
 *
 * Une page qui coule ne doit pas perdre ses graphes : un `ResponsiveContainer
 * height="100%"` ne dessine rien si son parent n'a pas de hauteur. Le tableau
 * du Dashboard (courbe d'equity) reçoit donc une hauteur FIXE en CSS au lieu
 * du reste de fenêtre qu'il recevait du composant.
 */

const read = (p: string) => stripComments(readSource(import.meta.dir, p));

/** Les pages qui étaient ajustées à l'écran et coulent désormais. */
const PAGES = [
  { nom: "Calendrier", chemin: "../src/app/features/calendar/CalendarPage.tsx" },
  { nom: "Bibliothèque", chemin: "../src/app/features/library/LibraryPage.tsx" },
  { nom: "Monte-Carlo", chemin: "../src/app/features/monte-carlo/MonteCarlo.tsx" },
  { nom: "Erreurs", chemin: "../src/app/features/mistakes/Mistakes.tsx" },
  { nom: "Saisonnalité", chemin: "../src/app/features/seasonality/Seasonality.tsx" },
  { nom: "Analytics", chemin: "../src/app/features/analytics/Analytics.tsx" },
  { nom: "Rapport mensuel", chemin: "../src/app/features/reports/Reports.tsx" },
  { nom: "Calendrier économique", chemin: "../src/app/features/news/EconomicNews.tsx" },
  { nom: "Calculateur", chemin: "../src/app/features/calculator/LotSizeCalculator.tsx" },
  { nom: "Objectifs", chemin: "../src/app/features/goals/Goals.tsx" },
  { nom: "Apparence", chemin: "../src/app/features/settings/Appearance.tsx" },
  { nom: "Brokers", chemin: "../src/app/features/brokers/Brokers.tsx" },
  { nom: "Journal", chemin: "../src/app/features/journal/Journal.tsx" },
  { nom: "Inbox", chemin: "../src/app/features/inbox/Inbox.tsx" },
  { nom: "Setups manqués", chemin: "../src/app/features/missed/MissedOpportunities.tsx" },
  { nom: "Abonnement", chemin: "../src/app/features/billing/Subscription.tsx" },
  { nom: "Tableau de bord", chemin: "../src/app/features/dashboard/Dashboard.tsx" },
] as const;

describe("les pages coulent avec leur fond", () => {
  for (const { nom, chemin } of PAGES) {
    test(`${nom} ne se loge pas dans la fenêtre`, () => {
      const src = read(chemin);
      expect(src).not.toContain("useAvailableHeight");
      expect(src).not.toContain("height={height}");
      expect(src).not.toMatch(/style=\{height \?/);
      expect(src).not.toMatch(/\bfit=\{|\sfit\s/);
    });
  }

  test("le cadre commun n'a plus de mode ajusté", () => {
    const cadre = read("../src/shared/ui/PageContainer.tsx");
    expect(cadre).not.toContain("fit");
    expect(cadre).not.toContain("--fit-h");
    const css = readSource(import.meta.dir, "../src/styles.css");
    expect(css).not.toMatch(/\.tv-fit\s*\{/);
    expect(css).not.toContain("var(--fit-h");
  });

  test("le tableau du Dashboard garde une hauteur fixe pour sa courbe", () => {
    // Le dessin d'avant la refonte (D-044) vit dans dashboard.css.
    const css = readSource(import.meta.dir, "../src/app/features/dashboard/dashboard.css");
    const bloc = css.slice(css.indexOf("@media (min-width: 1024px) {\n  .dash-board {"));
    const regle = bloc.slice(0, bloc.indexOf("}"));
    expect(regle).toMatch(/height: clamp\(\d+px, \d+vh, \d+px\)/);
  });

  test("seuls Jarvis et le mur Premium gardent une hauteur mesurée", () => {
    expect(read("../src/app/features/billing/PremiumGate.tsx")).toContain("useAvailableHeight()");
    expect(read("../src/app/features/jarvis/Jarvis.tsx")).toContain("observeLayout(");
  });
});

/**
 * LE GRAPHE QUI DISPARAÎT SANS RIEN CASSER.
 *
 * ── LE BUG ──────────────────────────────────────────────────────────────────
 *
 * `ResponsiveContainer height="100%"` ne dessine RIEN quand son parent n'a pas
 * de hauteur définie. Monte-Carlo posait ses graphes dans une chaîne
 * `flex-1 → min-h-0 → 100 %`, qui fonctionnait tant que la PAGE portait une
 * hauteur fixe. En la faisant passer en `minHeight` + `overflow-y-auto` - la
 * correction juste, celle qui empêche l'écrasement testé plus haut - un maillon
 * de cette chaîne est redevenu un bloc ordinaire : la section n'était plus
 * étirée, sa hauteur est retombée sur son contenu, le conteneur a mesuré 0.
 *
 * Rien n'a échoué. Pas d'erreur, pas de typage rouge, pas de test rouge : la
 * page s'affichait entière, sans sa courbe. Le retour utilisateur a été « pas
 * de courbe ». Deux corrections structurelles justes se sont annulées l'une
 * l'autre - c'est le mode de panne le plus coûteux, parce que rien ne le
 * signale.
 *
 * ── CE QUI EST VÉRIFIÉ ──────────────────────────────────────────────────────
 *
 * Une hauteur en PIXELS ne dépend d'aucun parent : elle ne peut pas se rompre.
 * On exige donc qu'elle soit là, juste avant chaque conteneur.
 */
describe("les graphes de Monte-Carlo", () => {
  const chart = read("../src/app/features/monte-carlo/StrategyChart.tsx");
  const details = read("../src/app/features/monte-carlo/StrategyDetails.tsx");
  test("le nuage raster et le SVG principal ont une hauteur réelle, indépendante du parent", () => {
    expect(chart).toMatch(/const PLOT_HEIGHT = [1-9]\d*/);
    expect(chart).toContain("style={{ height: PLOT_HEIGHT }}");
    expect(chart).toContain("height={PLOT_HEIGHT}");
    expect(chart).toContain("pixelHeight = Math.round(PLOT_HEIGHT * dpr)");
    expect(chart).toContain("height: pixelHeight");
    const raster = read("../src/app/features/monte-carlo/cloud.worker.ts");
    expect(raster).toContain("new OffscreenCanvas(width, height)");
  });
  test("les graphes détaillés gardent des parents de hauteur définie", () => {
    const parts = details.split("<ResponsiveContainer");
    expect(parts.length - 1).toBeGreaterThanOrEqual(2);
    expect(details).toMatch(/const H_DISTRIB = "h-\[\d+px\]"/);
    for (let i = 1; i < parts.length; i++) expect(parts[i - 1].slice(-300)).toContain("H_DISTRIB");
  });
  test("les cinq percentiles calculés atteignent les bandes et la médiane", () => {
    const engine = read("../src/modules/probability/strategy.ts");
    for (const [p, q] of [
      ["p5", "0.05"],
      ["p25", "0.25"],
      ["p50", "0.5"],
      ["p75", "0.75"],
      ["p95", "0.95"],
    ])
      expect(engine).toContain(`${p}: percentile(column, ${q})`);
    expect(chart).toContain('area("p5", "p95")');
    expect(chart).toContain('area("p25", "p75")');
    expect(chart).toContain('path("p50")');
  });
});

describe("la grille du calendrier", () => {
  const src = read("../src/app/features/calendar/CalendarPage.tsx");

  test("garde un plancher de hauteur sur ses cellules", () => {
    // Le plancher a existé (`md:min-h-[112px]`), puis a été remplacé par
    // `md:min-h-[0]` - ce qui revient à n'en avoir aucun. Une cellule doit
    // pouvoir porter la date, le P&L et le nombre de trades : ~52 px.
    // Demande du propriétaire (14/11/2026) : un mois de SIX semaines tient à
    // l'écran sans défiler, comme un mois de cinq. Le plancher s'écrit donc en
    // rem (il suit la base de l'app) et descend à 3,25 rem minimum (52 px à la
    // base de référence) - assez pour le contenu, pas assez pour déborder.
    const planchers = [...src.matchAll(/md:min-h-\[(\d+(?:\.\d+)?)(px|rem)\]/g)].map((m) =>
      m[2] === "rem" ? Number(m[1]) * 16 : Number(m[1]),
    );
    expect(planchers.length).toBeGreaterThan(0);
    for (const p of planchers) expect(p).toBeGreaterThanOrEqual(52);
    // Et surtout : jamais un plancher nul, qui annule la protection.
    expect(src).not.toContain("md:min-h-[0]");
    expect(src).not.toContain("md:min-h-0");
  });

  test("n'autorise AUCUN maillon à rétrécir sous son contenu", () => {
    // La permission se propage le long de la chaîne flex : un seul `min-h-0`
    // entre le cadre et les cellules suffit à réécraser la grille, quel que
    // soit le plancher de celles-ci. Cette page n'a pas de graphe, donc aucun
    // `min-h-0` n'y est légitime.
    expect(src).not.toContain("min-h-0");
  });
});
