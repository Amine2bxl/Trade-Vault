import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import * as Icons from "../src/shared/ui/icons";
import { readSource } from "./helpers/source";

/**
 * LE CATALOGUE D'ICÔNES.
 *
 * Les ~100 fichiers de l'app importent des NOMS (`Trash2`, `ChevronDown`…)
 * depuis `shared/ui/icons`. Le dessin a changé (Phosphor + pictogrammes
 * métier), le contrat des points d'appel non : 24 px par défaut, décoratif
 * pour les lecteurs d'écran sauf nom accessible, variante pleine sur une
 * classe `fill-*`, et aucune couleur écrite dans un dessin.
 */

const html = (el: React.ReactElement) => renderToStaticMarkup(el);

describe("le contrat des icônes", () => {
  test("24 px et masquée aux lecteurs d'écran par défaut", () => {
    const out = html(<Icons.Trash2 />);
    expect(out).toContain('width="24"');
    expect(out).toContain('aria-hidden="true"');
  });

  test("une icône nommée reste lisible par les lecteurs d'écran", () => {
    const out = html(<Icons.X aria-label="Fermer" />);
    expect(out).not.toContain("aria-hidden");
    expect(out).toContain('aria-label="Fermer"');
  });

  test("une classe fill-* donne la variante pleine", () => {
    const paths = (out: string) => out.match(/ d="[^"]+"/g) ?? [];
    const regular = paths(html(<Icons.Star className="h-4 w-4" />));
    const filled = paths(html(<Icons.Star className="h-4 w-4 fill-amber-400" />));
    expect(regular.length).toBeGreaterThan(0);
    expect(filled).not.toEqual(regular);
  });

  test("les pictogrammes métier n'écrivent aucune couleur", () => {
    const glyphs = readSource(import.meta.dir, "../src/shared/ui/tradeGlyphs.tsx");
    expect(glyphs.match(/#[0-9a-f]{3,8}\b|rgba?\(/gi) ?? []).toEqual([]);
    for (const Glyph of [
      Icons.TvJournal,
      Icons.TvAnalytics,
      Icons.TvMistakes,
      Icons.TvMonteCarlo,
    ]) {
      const out = html(<Glyph className="h-4 w-4" />);
      expect(out).toContain('stroke="currentColor"');
      expect(out).toContain('aria-hidden="true"');
    }
  });

  test("l'app ne dépend plus de Lucide en dehors de la vitrine", () => {
    const catalogue = readSource(import.meta.dir, "../src/shared/ui/icons.tsx");
    expect(catalogue).not.toContain('from "lucide-react"');
  });
});
