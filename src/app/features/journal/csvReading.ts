/**
 * LIRE UN EXPORT POUR LE JOURNAL - module PUR.
 *
 * `csvImport` lit des cellules, `csvDates` connaît l'ordre jour / mois. Ici on
 * les réunit pour l'import, et on y ajoute la question que lui seul se pose :
 * ce fichier a-t-il déjà été importé, mais mal lu ?
 */
import { assignImportKeys, type EarlierReading } from "@/domain/importKey";
import {
  clockColumn,
  dateCells,
  detectDateOrder,
  isClockCell,
  toReadableDate,
  withReadableDates,
  type DateOrder,
} from "./csvDates";
import {
  JOURNAL_REQUIRED,
  guessMapping,
  mapRowsToTrades,
  parseDateTime,
  type Field,
} from "./csvImport";

type Mapping = Partial<Record<Field, number>>;

/** Les colonnes devinées, avec l'heure quand elle a sa propre colonne. */
export function guessJournalMapping(headers: string[]): Mapping {
  const mapping = guessMapping(headers);
  const clock = clockColumn(headers);
  if (mapping.entryTime === undefined && clock !== undefined && clock !== mapping.date)
    mapping.entryTime = clock;
  return mapping;
}

export type OrderDecision =
  /** L'ordre est prouvé, choisi, ou sans effet sur ce fichier. */
  | { kind: "known"; order: DateOrder; example: DateExample | null }
  /** Au trader de trancher, sur une date de son fichier. */
  | { kind: "ask"; example: DateExample }
  /** Les deux ordres sont prouvés : aucune lecture n'est sûre. */
  | { kind: "mixed" };

/** Une date du fichier et ses deux lectures (`YYYY-MM-DD`). */
export type DateExample = { raw: string } & Record<DateOrder, string>;

/** `example` accompagne « known » quand c'est le trader qui a choisi. */
export function decideDateOrder(
  rows: readonly string[][],
  mapping: Mapping,
  chosen: DateOrder | null,
): OrderDecision {
  const cells = dateCells(rows, mapping);
  const detected = detectDateOrder(cells);
  if (detected === "mixed") return { kind: "mixed" };
  if (detected === "dmy" || detected === "mdy")
    return { kind: "known", order: detected, example: null };
  const example = detected === "ambiguous" ? exampleOf(cells) : null;
  // Aucune date à deux nombres, ou seulement des « 05/05/2026 » : rien à demander.
  if (!example) return { kind: "known", order: "mdy", example: null };
  return chosen ? { kind: "known", order: chosen, example } : { kind: "ask", example };
}

function exampleOf(cells: readonly string[]): DateExample | null {
  for (const raw of cells) {
    const dmy = parseDateTime(toReadableDate(raw, "dmy"))?.date;
    const mdy = parseDateTime(toReadableDate(raw, "mdy"))?.date;
    if (dmy && mdy && dmy !== mdy) return { raw: raw.trim().split(/[T, ]/, 1)[0], dmy, mdy };
  }
  return null;
}

/** Les trades du fichier. La preuve d'import garde les lignes D'ORIGINE. */
export function readJournalRows(rows: string[][], mapping: Mapping, order: DateOrder) {
  return mapKeepingSource(rows, withReadableDates(rows, mapping, order), mapping);
}

function mapKeepingSource(rows: string[][], readable: string[][], mapping: Mapping) {
  const source = new Map(readable.map((r, i) => [r, rows[i]]));
  const read = mapRowsToTrades(readable, mapping, { required: JOURNAL_REQUIRED });
  return {
    ...read,
    sourceRows: read.sourceRows.map((r) => source.get(r) ?? r),
    rejected: read.rejected.map((r) => ({ ...r, row: source.get(r.row) ?? r.row })),
  };
}

/**
 * Ce qu'un import passé a pu écrire pour chaque ligne du fichier, par ligne
 * d'origine :
 *   1. l'ancien import : mois d'abord, une heure à part perdue ;
 *   2. le bon jour sans l'heure : un trade saisi à la main, ou mal lu puis
 *      corrigé par le trader ;
 *   3. l'autre ordre, si le trader s'est trompé en répondant à la question.
 */
export async function earlierReadings(
  rows: string[][],
  mapping: Mapping,
  order: DateOrder,
): Promise<Map<string[], EarlierReading[]>> {
  const out = new Map<string[], EarlierReading[]>();
  const add = async (readable: string[][], keyOnly: boolean) => {
    const read = mapKeepingSource(rows, readable, mapping);
    const keyed = await assignImportKeys(read.valid, read.sourceIds);
    keyed.forEach(({ key, trade }, i) => {
      const row = read.sourceRows[i];
      const list = out.get(row);
      if (list) list.push({ key, trade, keyOnly });
      else out.set(row, [{ key, trade, keyOnly }]);
    });
  };

  const today = withReadableDates(rows, mapping, order);
  const changed = today.some((row, r) => row.some((cell, c) => cell.trim() !== rows[r][c]?.trim()));
  if (changed) {
    // Copie : chaque lecture a besoin de lignes qui lui soient propres.
    await add(
      rows.map((row) => [...row]),
      false,
    );
    await add(
      today.map((row, r) =>
        row.map((cell, c) => (isClockCell(rows[r][c] ?? "") ? rows[r][c] : cell)),
      ),
      false,
    );
  }
  if (detectDateOrder(dateCells(rows, mapping)) !== "none")
    await add(withReadableDates(rows, mapping, order === "dmy" ? "mdy" : "dmy"), true);
  return out;
}
