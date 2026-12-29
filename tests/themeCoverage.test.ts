import { describe, expect, test } from "bun:test";
import { readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { readSource, stripComments } from "./helpers/source";

/**
 * CE QUE LE STUDIO DE THÈMES REPEINT VRAIMENT.
 *
 * `computeThemeVars` pose `--tv-accent`, `--tv-accent-2` et `--tv-highlight`
 * sur la racine du document. Tout ce qui les référence suit donc le thème
 * choisi — et tout ce qui écrit le cyan par défaut en dur ne le suit PAS.
 *
 * Le produit faisait les deux : `Analytics`, `Dashboard` et `TradingPlan`
 * passaient déjà par les variables, pendant que l'anneau de compte à rebours
 * de la checklist, la jauge de crédits de Jarvis et le graphe de Monte-Carlo
 * restaient cyan quel que soit le thème. Un trader qui se choisit un thème
 * violet gardait trois taches cyan, sans savoir pourquoi.
 *
 * ── CE QUI RESTE ÉCRIT EN DUR, VOLONTAIREMENT ───────────────────────────────
 *
 * Toutes les couleurs ne sont pas de la marque. Les recenser ici oblige à
 * décider, plutôt qu'à laisser passer : ajouter un cyan en dur dans le produit
 * fait échouer ce fichier.
 */

const APP = resolve(import.meta.dir, "..", "src", "app");
/** Le noyau `domain/` (ex-`app/utils/`) produit aussi des classes de style : même inventaire. */
const DOMAIN = resolve(import.meta.dir, "..", "src", "domain");

/** Les trois couleurs par défaut du thème — celles que le studio remplace. */
const BRAND_HEX = /#(?:22d3ee|06b6d4|14b8a6|2dd4bf)/gi;

function filesUnder(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const normalized = full.replaceAll("\\", "/");
    if (statSync(full).isDirectory()) out.push(...filesUnder(full));
    else if (/\.tsx?$/.test(normalized) && !normalized.includes("/tests/")) out.push(normalized);
  }
  return out;
}

const read = (abs: string) => readSource(import.meta.dir, relative(import.meta.dir, abs));

describe("les surfaces réparées suivent le thème", () => {
  const FIXED = {
    /* `--tv-accent-2` était attendu ici pour une raison précise : la jauge de
       crédits était un DISQUE radial, et son dégradé allait de `--tv-highlight`
       à `--tv-accent-2`. Le pied de la fenêtre de Jarvis est repassé en une
       ligne — la jauge est une barre pleine, qui n'a donc plus qu'une couleur.
       Ce que ce test protège reste entier : le fichier n'écrit aucun cyan en
       dur, et les couleurs qu'il porte sont celles que le studio repeint. */
    "features/jarvis/components/CreditsBar.tsx": ["var(--tv-highlight)", "var(--tv-accent)"],
    "features/monte-carlo/MonteCarlo.tsx": [],
    "features/checklist/Checklist.tsx": ["var(--tv-highlight)"],
  };

  for (const [file, expected] of Object.entries(FIXED)) {
    test(`${file} n'a plus de cyan en dur`, () => {
      const code = stripComments(read(join(APP, file)));
      expect(code.match(BRAND_HEX) ?? []).toEqual([]);
      for (const v of expected) expect(code).toContain(v);
    });
  }
});

describe("le lien entre la variable et le studio est réel", () => {
  test("les variables référencées sont bien celles que le studio écrit", () => {
    // Une variable que personne ne pose ne repeint rien : le composant
    // afficherait alors du transparent, pas du cyan — un « thème appliqué »
    // pire que le défaut.
    const themes = readSource(import.meta.dir, "../src/app/utils/themes.ts");
    for (const v of ["--tv-accent", "--tv-accent-2", "--tv-highlight"]) {
      expect(themes, v).toContain(`"${v}": theme.`);
    }
    expect(themes).toContain("root.style.setProperty");
  });
});

describe("l'inventaire de ce qui reste en dur", () => {
  test("chaque couleur de marque écrite en dur est une décision, pas un oubli", () => {
    /**
     * Fichier → pourquoi la variable serait FAUSSE ici.
     *
     * La vitrine (`public/landing/`) est hors périmètre :
     * elle s'affiche avant toute connexion, donc avant tout thème.
     */
    const DELIBERATE: Record<string, string> = {
      "store/accounts.ts":
        "la couleur par défaut d'un COMPTE, écrite en base : une donnée, pas un style",
    };

    const found: string[] = [];
    for (const file of [...filesUnder(APP), ...filesUnder(DOMAIN)]) {
      const rel = relative(APP, file).replaceAll("\\", "/");
      if (rel.startsWith("public/landing/")) continue;
      if (stripComments(read(file)).match(BRAND_HEX)) found.push(rel);
    }

    expect(found.sort()).toEqual(Object.keys(DELIBERATE).sort());
  });
});

/**
 * LE CYAN DE TAILWIND — L'ANGLE MORT DU TEST CI-DESSUS.
 *
 * `BRAND_HEX` ne cherche que des HEX. Or `bg-cyan-500/15`, `text-cyan-300` et
 * `border-cyan-400/50` peignent exactement la même couleur sans jamais écrire
 * `#22d3ee` — et les classes Tailwind sont, de loin, la façon la plus courante
 * de poser une couleur dans ce dépôt.
 *
 * Le résultat était visible là où il coûte le plus cher : l'ONBOARDING et la
 * CHECKLIST, les deux premiers écrans d'un compte, portaient plus de quatre
 * -vingts classes cyan en dur. Un trader qui choisit un thème violet, ou le
 * graphite par défaut, voyait ses tout premiers écrans dans une couleur qui
 * n'est nulle part ailleurs dans son produit. C'est exactement ce qui fait
 * lire une interface comme un gabarit générique plutôt que comme la sienne.
 *
 * Ces surfaces-là n'ont aucune raison d'échapper au thème : elles ne montrent
 * ni P&L (vert/rouge, sémantiques) ni palette décorative.
 */
describe("les écrans d'accueil portent le thème du trader", () => {
  /** Les surfaces où un cyan en dur est une régression, pas un choix. */
  const SURFACES = [
    "../src/app/features/onboarding/Onboarding.tsx",
    "../src/app/features/checklist/Checklist.tsx",
    // L'assistant de configuration a disparu avec la refonte en plan de
    // séance ; la porte d'entrée est la surface colorée qui l'a remplacé.
    "../src/app/features/checklist/EntryGate.tsx",
  ];

  /** `bg-cyan-500/15`, `text-cyan-300`, `hover:border-cyan-400/50`, `accent-cyan-500`… */
  const CLASSE_CYAN =
    /\b(?:[a-z-]+:)?(?:bg|text|border|ring|from|to|via|fill|stroke|accent|shadow|outline|decoration|divide)-(?:cyan|teal)-\d{2,3}\b/g;

  for (const chemin of SURFACES) {
    test(`${chemin.split("/").pop()} n'écrit aucune couleur de marque en dur`, () => {
      const src = stripComments(readSource(import.meta.dir, chemin));
      expect([...src.matchAll(CLASSE_CYAN)].map((m) => m[0])).toEqual([]);
    });
  }

  test("et elles référencent bien les variables du thème", () => {
    // Un fichier qui n'écrirait AUCUNE couleur passerait le test précédent
    // sans suivre le thème pour autant. On exige la contrepartie positive.
    for (const chemin of SURFACES) {
      const src = readSource(import.meta.dir, chemin);
      expect(src, chemin).toMatch(/--tv-accent|--tv-highlight/);
    }
  });
});

/**
 * LES DEUX VERTS DU TABLEAU DE BORD — le lot pilote du langage Lucid.
 *
 * Tout le langage repose sur le fait qu'il n'y a QUE DEUX verts et qu'ils se
 * distinguent : `--tv-accent` (#22e08a) dit « ceci agit », `--tv-chart-green`
 * (#34d399) dit « ceci est un gain ». Si un troisième vert s'invite, la
 * distinction ne tient plus, et le vert cesse de vouloir dire quoi que ce soit.
 *
 * Or le tableau de bord — la PREMIÈRE page que le trader voit — en peignait un
 * troisième : `#10b981` (emerald-500) sur l'anneau du taux de réussite, sur les
 * jauges de profit factor et de R moyen, et sur le cadran de l'Edge Score. Un
 * anneau d'un vert, le chiffre qu'il entoure d'un autre. Idem côté perte, avec
 * `#ef4444` (red-500) contre `#f87171`.
 *
 * Ce test tient la surface du lot pilote, et elle seule. `Analytics`,
 * `Mistakes` et `TradeModal` portent le même défaut et ne sont PAS ici : ils
 * appartiennent aux lots suivants, et un test qui échouerait sur du travail non
 * commencé ne protège rien — il apprend à désactiver les tests.
 */
describe("le tableau de bord ne connaît que les deux verts du langage", () => {
  /** Emerald-500 et red-500 : voisins des couleurs de donnée, donc invisibles
   *  en relecture de code et parfaitement visibles à l'écran. */
  const FAUX_PL = /#(?:10b981|ef4444)/gi;

  /* `CopilotBlock.tsx` en faisait partie : il a quitté le tableau de bord
     (qui tient désormais en un écran) et le dépôt avec lui. */
  const SURFACE = ["features/dashboard/Dashboard.tsx", "trading/EquityChart.tsx"];

  for (const file of SURFACE) {
    test(`${file} n'écrit aucune couleur de P&L en dur`, () => {
      const code = stripComments(read(join(APP, file)));
      expect(code.match(FAUX_PL) ?? []).toEqual([]);
    });
  }

  test("la courbe et l'écart du P&L passent par les tokens de la donnée", () => {
    // La présence des tokens, et pas seulement l'absence des hex : supprimer la
    // couleur ferait passer le test ci-dessus tout en effaçant le signe.
    const courbe = stripComments(read(join(APP, "trading/EquityChart.tsx")));
    expect(courbe).toContain("CHART_GREEN");
    expect(courbe).toContain("CHART_RED");
    const css = readSource(import.meta.dir, "../src/app/theme/instrument.css");
    expect(css).toMatch(/\.ins-delta\.is-gain \{[^}]*var\(--tv-chart-green\)/);
    expect(css).toMatch(/\.ins-delta\.is-loss \{[^}]*var\(--tv-chart-red\)/);
  });
});

describe("le système de chiffres reste identique sur toutes les surfaces", () => {
  const styles = readSource(import.meta.dir, "../src/styles.css");

  test("le profit reprend exactement le vert de la référence", () => {
    expect(styles).toContain("--tv-chart-green: #61f8ab;");
    expect(styles).toContain("--tv-chart-green-rgb: 97 248 171;");
    expect(styles).toContain("--color-profit: #61f8ab;");
  });

  test("figures, nombres tabulaires et saisies numériques partagent la même police", () => {
    expect(styles).toMatch(/\.tv-figure\s*\{[^}]*font-family:\s*var\(--font-figure\)/s);
    expect(styles).toMatch(/\.tabular-nums\s*\{[^}]*font-family:\s*var\(--font-figure\)/s);
    expect(styles).toMatch(/input\[type="number"\]\s*\{[^}]*font-family:\s*var\(--font-figure\)/s);
  });
});

describe("la sortie d'onboarding est une transition, pas une coupure", () => {
  const onboarding = readSource(import.meta.dir, "../src/app/features/onboarding/Onboarding.tsx");

  test("affiche le prénom avant de révéler l'application", () => {
    expect(onboarding).toContain('c.personalWelcome.replace("{name}"');
    expect(onboarding).toContain("onb-launch-logo");
    expect(onboarding).toContain("onb-launch-title");
    expect(onboarding).toContain("onb-dashboard-reveal");
    expect(onboarding).toContain("prefers-reduced-motion: reduce");
  });

  /* Décision du propriétaire, 2026-11-15 : le décor de « terminal de
     calibration » (codes ID-01/ARN-02, rail des modules, boîte SYSTEM)
     faisait « généré ». L'onboarding garde ses effets (la courbe du marché,
     le tracé du verrou) dans un cadre épuré : une progression continue et
     le portrait du trader qui se compose. */
  test("garde ses effets dans un cadre épuré, sans décor de terminal", () => {
    expect(onboarding).toContain("onb-market-pulse");
    expect(onboarding).toContain("onb-lock-sweep");
    expect(onboarding).toContain("onb-progress");
    expect(onboarding).toContain("<Portrait");
    expect(onboarding).not.toContain("STEP_CODES");
    expect(onboarding).not.toContain("c.systemModules");
  });
});
