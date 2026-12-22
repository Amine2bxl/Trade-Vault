import { expect, test } from "bun:test";
import { readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { readSource, stripComments } from "./helpers/source";

/**
 * Tout chargement différé de l'application passe par `lazyPage`.
 *
 * Un `React.lazy` brut ne reconnaît pas le fichier de code périmé après un
 * déploiement : au lieu de recharger une fois (garde partagée de
 * `src/shared/lazy-page.ts`), il lève, et la zone tombe — ou tout l'écran, en
 * « Error 500 ». Sept composants (décor en particules, transfert de trades)
 * l'avaient contourné. Les routes `/dev/*` (diagnostics) restent libres.
 */

const ROOT = resolve(import.meta.dir, "..");
const SCOPES = ["src/app", "src/shared"];
const ALLOWED = new Set(["src/shared/lazy-page.ts"]);

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

test("aucun React.lazy brut dans l'application : lazyPage seulement", () => {
  const offenders = SCOPES.flatMap((scope) => sources(resolve(ROOT, scope)))
    .map((abs) => relative(ROOT, abs).replaceAll("\\", "/"))
    .filter((rel) => !ALLOWED.has(rel))
    .filter((rel) => {
      const code = stripComments(readSource(ROOT, rel));
      return /(^|[^\w.])lazy\(|React\.lazy\(/.test(code);
    });
  expect(offenders).toEqual([]);
});
