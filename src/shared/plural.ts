/**
 * LES PLURIELS — une seule règle pour toute l'app : « 1 trades » ne se lit
 * nulle part.
 *
 * Un texte traduit porte ses deux formes entre crochets, juste là où elles
 * s'accordent :
 *
 *   anglais    "{n} [trade|trades]"   zéro au pluriel    (0 trades, 1 trade)
 *   français   "{n} [trade~trades]"   zéro au singulier  (0 trade, 1 trade)
 *
 * Le séparateur dit la règle : le texte se suffit, sans connaître la langue.
 * Un crochet s'accorde avec le nombre qui le PRÉCÈDE, sinon avec le suivant.
 * `tests/plurals.test.ts` vérifie qu'aucun crochet n'atteint l'écran.
 */

export type FillValue = string | number;

/** « 1 240 », « 1,240 » et 1240 sont le même nombre. */
function toNumber(value: FillValue): number {
  return typeof value === "number" ? value : Number(value.replace(/[\s\u00a0\u202f,]/g, ""));
}

const PART = /\{(\w+)\}|\[([^\]|~]*)([|~])([^\]]*)\]/g;

/** Remplit les `{variables}` d'un texte et accorde ses `[formes|au pluriel]`. */
export function fill(text: string, vars: Readonly<Record<string, FillValue>>): string {
  const numbers = [...text.matchAll(PART)]
    .filter((m) => m[1] !== undefined && m[1] in vars)
    .map((m) => ({ at: m.index, n: toNumber(vars[m[1]]) }))
    .filter((x) => Number.isFinite(x.n));
  return text.replace(PART, (whole, name, one, rule, many, at: number) => {
    if (name !== undefined) return name in vars ? String(vars[name]) : whole;
    const before = numbers.filter((x) => x.at < at).pop();
    const n = Math.abs((before ?? numbers[0])?.n ?? 2);
    return (rule === "~" ? n < 2 : n === 1) ? one : many;
  });
}

/** Pour un texte composé dans le code : `frCount(1, "séance", "séances")`. */
export const frCount = (n: number, one: string, many: string): string =>
  `${n} ${Math.abs(n) < 2 ? one : many}`;
export const enCount = (n: number, one: string, many: string): string =>
  `${n} ${Math.abs(n) === 1 ? one : many}`;
