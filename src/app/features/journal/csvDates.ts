/**
 * L'ORDRE JOUR / MOIS D'UN FICHIER — module PUR.
 *
 * `parseDateTime` lit « 03/04/2026 » à l'américaine. Un export européen de la
 * même forme y perdrait la moitié de ses lignes et lirait l'autre moitié au
 * mauvais mois, sans rien dire. Ici on regarde la COLONNE entière : un premier
 * nombre au-dessus de 12 prouve « jour d'abord », un second au-dessus de 12
 * prouve « mois d'abord ». Sans preuve, on rend « ambiguous » et c'est au trader
 * de trancher — jamais à nous de deviner.
 */
import type { Field } from "./csvImport";

export type DateOrder = "dmy" | "mdy";
export type DetectedOrder = DateOrder | "ambiguous" | "mixed" | "none";

const PARTS = /^(\d{1,2})([/.-])(\d{1,2})\2(\d{4}|\d{2})(?=$|[ T,])/;
const CLOCK = /^\d{1,2}:\d{2}(:\d{2})?(\.\d+)?\s*(AM|PM)?$/i;
const DATE_FIELDS: Field[] = ["date", "entryTime", "exitTime"];

export function detectDateOrder(values: readonly string[]): DetectedOrder {
  let seen = false;
  let dmy = false;
  let mdy = false;
  for (const raw of values) {
    const m = raw.trim().match(PARTS);
    if (!m) continue;
    seen = true;
    // Le point est une écriture européenne (31.12.2026) : jour d'abord.
    if (Number(m[1]) > 12 || m[2] === ".") dmy = true;
    if (Number(m[3]) > 12) mdy = true;
  }
  if (!seen) return "none";
  if (dmy && mdy) return "mixed";
  return dmy ? "dmy" : mdy ? "mdy" : "ambiguous";
}

/** Réécrit une date « à deux nombres » dans la forme que lit `parseDateTime`. */
export function toReadableDate(raw: string, order: DateOrder): string {
  const s = raw.trim();
  const m = s.match(PARTS);
  if (!m) return s;
  const [, a, , b, y] = m;
  const [month, day] = order === "dmy" ? [b, a] : [a, b];
  const rest = s.slice(m[0].length).replace(/^[T, ]+/, "");
  return `${month}/${day}/${y.length === 2 ? `20${y}` : y}${rest ? ` ${rest}` : ""}`;
}

/** Les valeurs des colonnes de date d'un fichier, pour en trouver l'ordre. */
export function dateCells(rows: readonly string[][], mapping: Partial<Record<Field, number>>) {
  return rows.flatMap((row) =>
    DATE_FIELDS.map((f) => mapping[f]).flatMap((i) => (i === undefined ? [] : [row[i] ?? ""])),
  );
}

/**
 * Les lignes, dates réécrites. Une colonne d'heure seule (« 14:05 ») est
 * rattachée à la date de sa ligne : sans elle, l'heure serait perdue.
 */
export function withReadableDates(
  rows: readonly string[][],
  mapping: Partial<Record<Field, number>>,
  order: DateOrder,
): string[][] {
  const columns = [...new Set(DATE_FIELDS.map((f) => mapping[f]))].filter(
    (i): i is number => i !== undefined,
  );
  return rows.map((row) => {
    const out = [...row];
    for (const i of columns) out[i] = toReadableDate(row[i] ?? "", order);
    const day = mapping.date === undefined ? "" : out[mapping.date].split(/[ T]/, 1)[0];
    for (const i of columns)
      if (day && i !== mapping.date && CLOCK.test(out[i]))
        out[i] = `${day} ${/^\d:/.test(out[i]) ? "0" : ""}${out[i]}`;
    return out;
  });
}
