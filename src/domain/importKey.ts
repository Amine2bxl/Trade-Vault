import type { Trade } from "./trade";

/**
 * IMPORTER DEUX FOIS NE DOUBLE RIEN, ET NE PERD RIEN - module pur (lot 1).
 *
 * L'ancienne détection de doublons comparait une signature
 * `date|symbole|P&L|heure` : deux trades RÉELS identiques d'un même fichier
 * (deux scalps NQ à +50 $ sans colonne d'heure) n'en faisaient qu'un, le
 * second étant compté « doublon » - une perte silencieuse de données. Et un
 * export corrigé (même trade, P&L rectifié) s'ajoutait à côté de l'ancien.
 *
 * Chaque ligne reçoit désormais une CLÉ D'OCCURRENCE stable :
 *   • avec une colonne d'identifiant (n° d'ordre, de ticket…) :
 *     `csv-id:<id>` - une ligne corrigée garde sa clé, change d'empreinte,
 *     et la base la met en conflit au lieu de l'ajouter (`raw_ingest_events`) ;
 *   • sans identifiant : `csv:<empreinte du contenu>#<rang>` - la k-ième
 *     ligne identique d'un fichier garde le rang k à chaque réimport. Deux
 *     lignes identiques restent deux trades ; réimporter le même export (ou un
 *     export plus long qui les contient) ne les recrée pas.
 *
 * La clé est unique PAR COMPTE (index `trades_user_account_import_key_uidx`).
 */

/** SHA-256 hexadécimal (Web Crypto : navigateur, Bun, Node ≥ 20). */
export async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const money = (n: number | null | undefined) =>
  typeof n === "number" && Number.isFinite(n) ? n.toFixed(2) : "";

/**
 * Le CONTENU FACTUEL d'une ligne importée, sous forme canonique.
 *
 * Les annotations (setup, notes) n'en font pas partie : corriger une note
 * dans le fichier ne fait pas d'un trade un autre trade.
 */
export function canonicalTradeContent(
  t: Pick<
    Trade,
    "date" | "symbol" | "direction" | "pnl" | "riskAmount" | "entryTime" | "exitTime"
  > &
    Partial<Pick<Trade, "fees" | "slippage">>,
): string {
  return [
    t.date,
    t.symbol.trim().toUpperCase(),
    t.direction,
    money(t.pnl),
    t.riskAmount > 0 ? money(t.riskAmount) : "",
    (t.entryTime ?? "").trim(),
    (t.exitTime ?? "").trim(),
    money(t.fees ?? null),
    money(t.slippage ?? null),
  ].join("|");
}

/** Identifiant de ligne fourni par le fichier, normalisé, ou `null`. */
export function normalizeSourceId(raw: string | null | undefined): string | null {
  const id = (raw ?? "").trim().replace(/\s+/g, " ");
  if (!id || id.length > 120) return null;
  return id;
}

export interface KeyedRow<T> {
  trade: T;
  /** Clé d'idempotence, qualifiée par la source. */
  key: string;
  /** Empreinte du contenu factuel : détecte une ligne corrigée sous la même clé. */
  contentSha256: string;
}

/** Attribue une clé à chaque ligne, dans l'ordre du fichier. */
export async function assignImportKeys<T extends Parameters<typeof canonicalTradeContent>[0]>(
  rows: readonly T[],
  sourceIds: readonly (string | null | undefined)[] = [],
): Promise<KeyedRow<T>[]> {
  const occurrences = new Map<string, number>();
  const out: KeyedRow<T>[] = [];
  for (let i = 0; i < rows.length; i++) {
    const trade = rows[i];
    const contentSha256 = await sha256Hex(canonicalTradeContent(trade));
    const id = normalizeSourceId(sourceIds[i]);
    if (id) {
      out.push({ trade, key: `csv-id:${id}`, contentSha256 });
      continue;
    }
    const rank = occurrences.get(contentSha256) ?? 0;
    occurrences.set(contentSha256, rank + 1);
    out.push({ trade, key: `csv:${contentSha256.slice(0, 40)}#${rank}`, contentSha256 });
  }
  return out;
}

/** L'ancienne signature, gardée pour reconnaître l'historique SANS clé. */
export function legacySignature(tr: Pick<Trade, "date" | "symbol" | "pnl" | "entryTime">): string {
  return `${tr.date}|${tr.symbol}|${tr.pnl}|${tr.entryTime}`;
}

export type ImportRowStatus = "accepted" | "duplicate" | "probable_duplicate" | "in_file_conflict";

/**
 * CE QU'UNE LECTURE PRÉCÉDENTE A PU ÉCRIRE POUR LA MÊME LIGNE.
 *
 * La clé d'occurrence contient la date et l'heure. Un fichier lu autrefois
 * jour et mois inversés, ou sans son heure, a donc laissé au journal des clés
 * que la lecture d'aujourd'hui ne retrouve pas : sans ce rapprochement, le
 * réimporter doublerait chaque trade sans rien dire.
 */
export interface EarlierReading {
  key: string;
  trade: Pick<Trade, "date" | "symbol" | "pnl" | "entryTime">;
  /** Lecture que seul un import À CLÉ a pu produire : l'historique sans clé
   *  (saisies à la main) ne lui est pas comparé, il donnerait de faux positifs. */
  keyOnly?: boolean;
}

/** Une ligne du fichier déjà au journal, mais mal lue à l'époque. */
export interface MisreadRow<T, E> {
  row: KeyedRow<T>;
  /** Le trade du journal, tel qu'il y est. Il n'est jamais réécrit. */
  stored: E;
  /** `date` : enregistré un autre jour. `time` : enregistré sans son heure. */
  kind: "date" | "time";
  /** Reconnu par son identifiant : cette ligne ne peut pas être ajoutée. */
  sameId: boolean;
}

export interface CsvImportPlan<T, E = unknown> {
  fresh: KeyedRow<T>[];
  /** Ligne par ligne, dans l'ordre du fichier. */
  statuses: { row: KeyedRow<T>; status: ImportRowStatus; misread?: boolean }[];
  /** Même clé déjà au journal (réimport exact). */
  duplicates: number;
  /**
   * Un trade SANS clé (saisi à la main ou importé avant le lot 1) porte la
   * même signature : probablement le même trade, écarté - et compté à part,
   * pour que le trader sache que ce n'est pas un doublon certain.
   */
  probableDuplicates: number;
  /** Deux lignes du fichier sous le même identifiant avec des contenus différents. */
  inFileConflicts: number;
  /** Déjà au journal sous une lecture erronée : écartées, et dites une à une. */
  misread: MisreadRow<T, E>[];
}

/**
 * Ce que l'import fera, AVANT toute écriture.
 *
 * `existing` = les trades du compte de destination. La comparaison avec
 * l'historique sans clé est un MULTI-ENSEMBLE : un fichier qui contient deux
 * lignes identiques face à un seul trade correspondant au journal en importe
 * une, au lieu de zéro (ancienne règle) ou de deux.
 *
 * `earlier`, aligné sur `rows`, donne pour chaque ligne ses lectures passées
 * possibles. Elles ne sont comparées qu'aux trades qu'AUCUNE ligne du fichier
 * n'explique déjà : un vrai trade du 4 mars ne masque pas celui du 3 avril.
 */
export function planCsvImport<
  T extends Pick<Trade, "date" | "symbol" | "pnl" | "entryTime">,
  E extends Pick<Trade, "date" | "symbol" | "pnl" | "entryTime"> &
    Partial<Pick<Trade, "importKey">>,
>(
  rows: readonly KeyedRow<T>[],
  existing: readonly E[],
  earlier: readonly (readonly EarlierReading[])[] = [],
): CsvImportPlan<T, E> {
  /** Trades du journal qu'aucune ligne du fichier n'a encore expliqués. */
  const byKey = new Map<string, E>();
  const legacy = new Map<string, E[]>();
  for (const t of existing) {
    if (t.importKey) {
      byKey.set(t.importKey, t);
      continue;
    }
    const s = legacySignature(t);
    const same = legacy.get(s);
    if (same) same.push(t);
    else legacy.set(s, [t]);
  }
  const knownKeys = new Set(byKey.keys());
  const seenIds = new Map<string, string>();
  const plan: CsvImportPlan<T, E> = {
    fresh: [],
    statuses: [],
    duplicates: 0,
    probableDuplicates: 0,
    inFileConflicts: 0,
    misread: [],
  };
  rows.forEach((row, i) => {
    const sameId = row.key.startsWith("csv-id:");
    if (sameId) {
      const prior = seenIds.get(row.key);
      if (prior !== undefined) {
        // Un identifiant répété dans le fichier : même contenu = ligne en
        // double, contenu différent = le fichier se contredit.
        const status = prior === row.contentSha256 ? "duplicate" : "in_file_conflict";
        if (status === "duplicate") plan.duplicates++;
        else plan.inFileConflicts++;
        plan.statuses.push({ row, status });
        return;
      }
      seenIds.set(row.key, row.contentSha256);
    }
    if (knownKeys.has(row.key)) {
      const stored = byKey.get(row.key);
      byKey.delete(row.key);
      // L'identifiant ne dépend pas de la date : le trade est bien là, mais
      // peut-être au mauvais jour. Seule une lecture passée le prouve ; une
      // date corrigée à la main, ou par le broker, n'en est pas une.
      const kind = stored && misreadKind(row.trade, stored);
      if (
        sameId &&
        stored &&
        kind &&
        earlier[i]?.some(
          (r) => r.trade.date === stored.date && r.trade.entryTime === stored.entryTime,
        )
      ) {
        plan.misread.push({ row, stored, kind, sameId });
        plan.statuses.push({ row, status: "probable_duplicate", misread: true });
        return;
      }
      plan.duplicates++;
      plan.statuses.push({ row, status: "duplicate" });
      return;
    }
    if (legacy.get(legacySignature(row.trade))?.shift()) {
      plan.probableDuplicates++;
      plan.statuses.push({ row, status: "probable_duplicate" });
      return;
    }
    knownKeys.add(row.key);
    plan.statuses.push({ row, status: "accepted" });
  });

  // Second passage, une fois TOUTES les lectures d'aujourd'hui rapprochées.
  plan.statuses.forEach((entry, i) => {
    if (entry.status !== "accepted") return;
    const stored = takeEarlier(earlier[i] ?? [], byKey, legacy);
    if (!stored) {
      plan.fresh.push(entry.row);
      return;
    }
    const kind = misreadKind(entry.row.trade, stored);
    entry.status = "probable_duplicate";
    // Date déjà corrigée à la main dans le journal : rien à signaler.
    if (!kind) plan.probableDuplicates++;
    else {
      entry.misread = true;
      plan.misread.push({ row: entry.row, stored, kind, sameId: false });
    }
  });
  return plan;
}

function misreadKind(
  read: Pick<Trade, "date" | "entryTime">,
  stored: Pick<Trade, "date" | "entryTime">,
): "date" | "time" | null {
  if (read.date !== stored.date) return "date";
  return read.entryTime && !stored.entryTime ? "time" : null;
}

function takeEarlier<E>(
  readings: readonly EarlierReading[],
  byKey: Map<string, E>,
  legacy: Map<string, E[]>,
): E | undefined {
  for (const r of readings) {
    const stored = byKey.get(r.key);
    if (stored) {
      byKey.delete(r.key);
      return stored;
    }
  }
  for (const r of readings) {
    const stored = r.keyOnly ? undefined : legacy.get(legacySignature(r.trade))?.shift();
    if (stored) return stored;
  }
  return undefined;
}
