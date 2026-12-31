import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  PHOSPHOR_DEFS_ID,
  PHOSPHOR_WEIGHTS_KEPT,
  keepPhosphorWeights,
} from "../src/shared/ui/phosphorWeights";

const ROOT = join(import.meta.dir, "..");
const DEFS = join(ROOT, "node_modules/@phosphor-icons/react/dist/defs");
const icons = ["icons", "iconsPublic", "iconAdapter"]
  .map((f) => readFileSync(join(ROOT, `src/shared/ui/${f}.tsx`), "utf8"))
  .join("\n");
// Les icônes Phosphor réellement utilisées : `adapt(P.Nom, …)`, ou importées
// par leur fichier (`dist/csr/Nom`).
const used = [
  ...new Set([...icons.matchAll(/\bP\.(\w+)\b|dist\/csr\/(\w+)"/g)].map((m) => m[1] ?? m[2])),
];
/** La syntaxe du fichier réduit, sans l'exécuter : ses import/export retirés. */
function parses(code: string): boolean {
  const body = code.replace(/^import .*$/m, "").replace(/export \{[\s\S]*\};?\s*$/, "");
  try {
    new Function(body); // analysé, jamais appelé
    return true;
  } catch {
    return false;
  }
}

describe("graisses Phosphor embarquées", () => {
  test("icons.tsx ne demande que les graisses gardées au build", () => {
    const asked = [...icons.matchAll(/"(thin|light|regular|bold|fill|duotone)"/g)].map((m) => m[1]);
    expect(asked.length).toBeGreaterThan(0);
    for (const w of asked) expect(PHOSPHOR_WEIGHTS_KEPT as readonly string[]).toContain(w);
  });

  test("chaque icône utilisée est réduite à regular + fill, en JS valide", () => {
    expect(used.length).toBeGreaterThan(50);
    for (const name of used) {
      const file = join(DEFS, `${name}.es.js`);
      expect(PHOSPHOR_DEFS_ID.test(file)).toBe(true);
      const out = keepPhosphorWeights(readFileSync(file, "utf8"));
      expect(out, name).not.toBeNull();
      expect(out!).toContain('"regular"');
      expect(out!).toContain('"fill"');
      for (const gone of ["thin", "light", "bold", "duotone"])
        expect(out!).not.toContain(`"${gone}"`);
      expect(parses(out!), name).toBe(true);
    }
  });

  test("un fichier méconnaissable est laissé tel quel", () => {
    expect(keepPhosphorWeights("export default 1;")).toBeNull();
    expect(
      keepPhosphorWeights('const a = new Map([\n  [\n    "regular",\n    1\n  ]\n]);'),
    ).toBeNull();
  });

  test("le filtre reconnaît aussi un chemin Windows", () => {
    expect(
      PHOSPHOR_DEFS_ID.test("C:\\x\\node_modules\\@phosphor-icons\\react\\dist\\defs\\Check.es.js"),
    ).toBe(true);
    expect(
      PHOSPHOR_DEFS_ID.test("/x/node_modules/@phosphor-icons/react/dist/csr/Check.es.js"),
    ).toBe(false);
  });
});
