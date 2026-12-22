import { readdirSync } from "node:fs";
import { join } from "node:path";

/** Tous les fichiers TypeScript de `src/`, chemins relatifs au dépôt. */
export function sourceFiles(dir = "src"): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(e.name) ? [path] : [];
  });
}
