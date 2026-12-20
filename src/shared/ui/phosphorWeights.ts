/**
 * LES GRAISSES PHOSPHOR EMBARQUÉES — un filtre de build, pas un composant.
 *
 * Chaque icône Phosphor publie ses six graisses (thin, light, regular, bold,
 * fill, duotone) dans une `Map` (`dist/defs/<Nom>.es.js`). Le produit n'en
 * dessine que deux (`icons.tsx` : « regular », et « fill » pour une classe
 * `fill-*`) ; les quatre autres pesaient environ les deux tiers des 422 kB que
 * Phosphor occupait dans le fichier d'entrée de l'app, téléchargés à chaque
 * premier chargement. `vite.config.ts` passe ce filtre sur ces fichiers au
 * build : le dessin rendu est identique (D-028).
 *
 * Prudence : un fichier qui n'a pas la forme attendue (six entrées lisibles,
 * les deux graisses gardées présentes) est laissé tel quel.
 */

/** Les seules graisses que `icons.tsx` demande. En ajouter une : l'ajouter ici. */
export const PHOSPHOR_WEIGHTS_KEPT = ["regular", "fill"] as const;
/** `icons.tsx` type sa graisse avec ceci : en demander une autre ne compile pas. */
export type PhosphorWeightKept = (typeof PHOSPHOR_WEIGHTS_KEPT)[number];

/** Les fichiers de dessins de Phosphor (séparateurs POSIX ou Windows). */
export const PHOSPHOR_DEFS_ID = /@phosphor-icons[\\/]react[\\/]dist[\\/]defs[\\/][^\\/]+\.es\.js$/;

const MAP_OPEN = "new Map([";
const MAP_CLOSE = "\n]);";
// Une entrée de la Map, telle que Phosphor la publie : `\n  [\n    "nom",\n … \n  ]`,
// suivie d'une virgule ou de la fin du contenu de la Map.
const ENTRY = /\n {2}\[\n {4}"(\w+)",\n[\s\S]*?\n {2}\](?=,\n|$)/g;

/** Le fichier de dessins réduit aux graisses gardées, ou `null` s'il est méconnaissable. */
export function keepPhosphorWeights(code: string): string | null {
  const open = code.indexOf(MAP_OPEN);
  const close = code.lastIndexOf(MAP_CLOSE);
  if (open < 0 || close < open) return null;
  const start = open + MAP_OPEN.length;
  const entries = [...code.slice(start, close).matchAll(ENTRY)];
  if (entries.length !== 6) return null;
  const kept = entries.filter((m) => (PHOSPHOR_WEIGHTS_KEPT as readonly string[]).includes(m[1]));
  if (kept.length !== PHOSPHOR_WEIGHTS_KEPT.length) return null;
  return code.slice(0, start) + kept.map((m) => m[0]).join(",") + code.slice(close);
}
