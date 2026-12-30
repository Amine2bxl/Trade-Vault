import { describe, expect, test } from "bun:test";
import { readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { readSource, stripComments } from "./helpers/source";
import { BUILTIN_THEMES, DEFAULT_THEME_ID } from "../src/app/utils/themes";

/**
 * LE LANGAGE « LIQUID » - CE QUI NE DOIT PAS DÉRIVER.
 *
 * Le verre est la seule matière translucide du produit, et il est réservé à la
 * COUCHE DE NAVIGATION (rail, barre mobile, en-tête collant, menus, feuilles).
 * Trois dérives se glissent facilement en revue, et aucune ne casse un rendu :
 *
 *   1. un `backdrop-filter` posé sur une CARTE de contenu - un chiffre se lit
 *      alors à travers un flou, et la page entière se re-floute au défilement ;
 *   2. un flou sans REPLI - sans `backdrop-filter` (ou avec la transparence
 *      réduite demandée par le système), le verre devient un voile illisible ;
 *   3. une ombre COLORÉE par l'accent - un halo, que la loi interdit toujours.
 *
 * On vérifie aussi que le fond SSR (`:root`) reste celui du thème par défaut.
 */

const css = stripComments(readSource(import.meta.dir, "../src/styles.css"));
const selection = stripComments(readSource(import.meta.dir, "../src/shared/ui/selection.css"));

/** Les règles `sélecteur { corps }` de premier niveau ou imbriquées d'un bloc. */
function rules(source: string): { selector: string; body: string }[] {
  const out: { selector: string; body: string }[] = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(source))) out.push({ selector: m[1].trim(), body: m[2] });
  return out;
}

const all = [...rules(css), ...rules(selection)];

/** Le sélecteur sur une ligne : Prettier le replie dès qu'il dépasse la largeur. */
const oneLine = (selector: string) =>
  selector.replace(/\s+/g, " ").replace(/\( /g, "(").replace(/ \)/g, ")");

describe("le langage Liquid", () => {
  test("le fond SSR est celui du thème par défaut", () => {
    const lucid = BUILTIN_THEMES.find((theme) => theme.id === DEFAULT_THEME_ID);
    expect(lucid?.background).toBe("#010102");
    expect(css).toMatch(/--tv-bg:\s*#010102;/);
  });

  test("le matériau verre est déclaré une fois, en jetons", () => {
    for (const token of [
      "--tv-glass-fill",
      "--tv-glass-fill-solid",
      "--tv-glass-fill-strong",
      "--tv-glass-blur",
      "--tv-glass-edge",
      "--tv-glass-specular",
      "--tv-spring",
    ]) {
      expect(css, token).toContain(`${token}:`);
    }
  });

  test("aucune carte de contenu ne porte de verre", () => {
    const cartes = /(^|[\s,])\.(glass|panel|stat-card|stat-card-elevated|card-premium)(?![\w-])/;
    const fautives = all.filter(
      (r) => /backdrop-filter:\s*blur/.test(r.body) && cartes.test(r.selector),
    );
    expect(fautives.map((r) => r.selector)).toEqual([]);
  });

  test("le flou ne vit que sur le verre flottant, avec son repli", () => {
    /* D-024 (2026-12-20) : le flou revient, mais pour la seule COUCHE
       FLOTTANTE (menus, sélecteurs, feuilles, modales), déclarée une fois
       dans `argent.css`, sous `@supports` et avec un repli opaque quand le
       système demande moins de transparence. Ailleurs - contenu, coque,
       vitrine - aucun `backdrop-filter` ne doit revenir par une surcouche. */
    const argent = stripComments(readSource(import.meta.dir, "../src/app/theme/argent.css"));
    const flottant =
      /^html :is\(\.tv-dialog, \.tv-selection-panel, \.glass-strong\):not\(\.app-main \*, \.tv-terminal, \.tv-trade-sheet\)$/;
    const floues = rules(argent).filter((r) =>
      /backdrop-filter\s*:\s*var\(--lu-float-blur\)/.test(r.body),
    );
    expect(floues.length).toBeGreaterThan(0);
    for (const r of floues) expect(oneLine(r.selector), r.selector).toMatch(flottant);
    expect(argent).toMatch(/@supports \(\(-webkit-backdrop-filter: blur\(1px\)\)/);
    expect(argent).toMatch(/@media \(prefers-reduced-transparency: reduce\)/);
    const files = [
      "../src/styles.css",
      "../src/shared/ui/selection.css",
      "../src/shared/ui/liquid-glass.css",
      "../src/shared/ui/liquid-glass-pages.css",
      "../src/shared/ui/liquid-cta.css",
      "../src/shared/ui/button-liquid.css",
      "../src/app/shell/tradevault-intro.css",
      "../src/app/theme/argent.css",
      "../src/app/theme/instrument.css",
      "../src/app/public/landing/landing.css",
      "../src/app/shell/TopAccount.css",
    ];
    const coupables: string[] = [];
    for (const f of files) {
      const src = stripComments(readSource(import.meta.dir, f));
      // Une requête `@supports (backdrop-filter: …)` teste le flou, elle n'en pose pas.
      const declarations = src.replace(/@supports[^{]*\{/g, "{");
      for (const m of declarations.matchAll(/(?:-webkit-)?backdrop-filter\s*:\s*([^;]+)/g)) {
        const valeur = m[1].trim().toLowerCase();
        const flottant = f.endsWith("argent.css") && valeur === "var(--lu-float-blur)";
        if (!valeur.startsWith("none") && !flottant)
          coupables.push(`${f}: backdrop-filter ${valeur}`);
      }
    }
    expect(coupables).toEqual([]);
  });

  test("les pleins écrans (terminal, aperçu d'un trade) échappent au verre : la page ne se lit pas à travers", () => {
    /* Ils remplacent la page au lieu de flotter dessus. Le verre ET son repli sont
       posés en `!important` : un seul oubli suffit à reprendre leur fond. */
    const argent = stripComments(readSource(import.meta.dir, "../src/app/theme/argent.css"));
    const fenetres = rules(argent).filter(
      (r) => r.selector.includes(".tv-dialog,") && /background:[^;]*!important/.test(r.body),
    );
    expect(fenetres.length).toBe(2);
    for (const r of fenetres)
      expect(oneLine(r.selector)).toContain(":not(.app-main *, .tv-terminal, .tv-trade-sheet)");
  });

  test("aucun composant ne pose de classe Tailwind de flou d'arrière-plan", () => {
    const src = resolve(import.meta.dir, "../src");
    const coupables: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        if (statSync(full).isDirectory()) walk(full);
        else if (/\.tsx?$/.test(full)) {
          const code = stripComments(readSource(import.meta.dir, full));
          if (/\bbackdrop-blur(?:-\w+)?\b/.test(code)) coupables.push(full.slice(src.length + 1));
        }
      }
    };
    walk(src);
    expect(coupables).toEqual([]);
  });

  test("aucune ombre ne rayonne dans la couleur de l'accent", () => {
    /* Un HALO est une couche extérieure, floutée, teintée par l'accent. Un
       anneau interne (`inset 0 0 0 1px …`) ou un anneau de focus sans flou
       restent permis : ils dessinent un contour, ils n'éclairent rien. */
    const estHalo = (couche: string) => {
      const c = couche.trim();
      if (!c.includes("--tv-accent-rgb") || c.startsWith("inset")) return false;
      const longueurs = c.split("rgb(")[0].trim().split(/\s+/);
      return parseFloat(longueurs[2] ?? "0") > 0;
    };
    const halos = all.filter((r) =>
      [...r.body.matchAll(/box-shadow:([^;]*);/g)].some((m) => m[1].split(",").some(estHalo)),
    );
    expect(halos.map((r) => r.selector)).toEqual([]);
  });

  test("la lueur d'ambiance reste légère, et derrière les blocs", () => {
    /* Décision du propriétaire (2026-11-15) : une lueur TRÈS légère derrière
       les blocs. Elle a une seule intensité, plafonnée, et ne vit que dans un
       pseudo-élément d'arrière-plan - jamais dans l'ombre d'un objet. */
    const alpha = css.match(/--tv-glow-alpha:\s*([\d.]+)/);
    expect(alpha).not.toBeNull();
    expect(parseFloat(alpha![1])).toBeLessThanOrEqual(0.08);
    const usages = all.filter(
      (r) => r.body.includes("--tv-glow-alpha") && !r.selector.startsWith(":root"),
    );
    expect(usages.length).toBeGreaterThan(0);
    for (const r of usages) {
      expect(r.selector, r.selector).toMatch(/::before/);
      expect(r.body, r.selector).not.toMatch(/box-shadow/);
    }
    /* La lumière SOUS les cartes passe par un seul jeton, déclaré une fois
       dans `:root`, à l'alpha plafonné. Toute autre ombre teintée par
       l'accent reste interdite (test précédent). */
    const carte = css.match(/--tv-card-glow-alpha:\s*([\d.]+)/);
    expect(carte).not.toBeNull();
    expect(parseFloat(carte![1])).toBeLessThanOrEqual(0.3);
    expect(css.match(/--tv-card-glow:/g)?.length).toBe(1);
  });

  test("le bouton d'action est un rectangle adouci plein, texte blanc", () => {
    const primary = all.find((r) => r.selector === ".btn-primary");
    expect(primary?.body).toContain("border-radius: var(--radius-md)");
    expect(primary?.body).toContain("color: #ffffff");
  });

  test("ActionButton est une primitive partagée", () => {
    const index = readSource(import.meta.dir, "../src/shared/ui/index.ts");
    expect(index).toContain('export { ActionButton } from "./ActionButton";');
  });
});
