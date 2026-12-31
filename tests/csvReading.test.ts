import { describe, expect, test } from "bun:test";
import { assignImportKeys, planCsvImport } from "../src/domain/importKey";
import { detectDateOrder, withReadableDates } from "../src/app/features/journal/csvDates";
import {
  JOURNAL_REQUIRED,
  guessMapping,
  mapRowsToTrades,
  parseCsv,
} from "../src/app/features/journal/csvImport";
import {
  decideDateOrder,
  earlierReadings,
  guessJournalMapping,
  readJournalRows,
} from "../src/app/features/journal/csvReading";
import type { DateOrder } from "../src/app/features/journal/csvDates";
import type { Trade } from "../src/domain/trade";

/** L'import tel qu'il était : mois d'abord, heure à part ignorée. */
async function oldImport(text: string): Promise<Trade[]> {
  const { headers, rows } = parseCsv(text);
  const read = mapRowsToTrades(rows, guessMapping(headers), { required: JOURNAL_REQUIRED });
  const plan = planCsvImport(await assignImportKeys(read.valid, read.sourceIds), []);
  return plan.fresh.map((r) => ({ ...r.trade, importKey: r.key }));
}

/** L'import d'aujourd'hui, comme la fenêtre l'enchaîne. */
async function newImport(text: string, existing: Trade[] = [], chosen: DateOrder | null = null) {
  const { headers, rows } = parseCsv(text);
  const mapping = guessJournalMapping(headers);
  const decision = decideDateOrder(rows, mapping, chosen);
  if (decision.kind !== "known") throw new Error(decision.kind);
  const read = readJournalRows(rows, mapping, decision.order);
  const earlier = await earlierReadings(rows, mapping, decision.order);
  const keyed = await assignImportKeys(read.valid, read.sourceIds);
  const plan = planCsvImport(
    keyed,
    existing,
    read.sourceRows.map((r) => earlier.get(r) ?? []),
  );
  return {
    read,
    plan,
    journal: [...existing, ...plan.fresh.map((r) => ({ ...r.trade, importKey: r.key }))],
  };
}

const HEAD = "Date;Symbole;Sens;Résultat\n";
const days = (trades: Trade[]) => trades.map((t) => t.date);
const decide = (dates: string[], chosen: DateOrder | null = null) =>
  decideDateOrder(
    dates.map((d) => [d]),
    { date: 0 },
    chosen,
  );

describe("l'ordre jour / mois à l'import du journal", () => {
  test("jour d'abord, prouvé par la colonne : le bon jour, aucune ligne rejetée", async () => {
    const text = `${HEAD}03/04/2026;NQ;long;50\n25/04/2026;NQ;short;-20\n`;
    // Le défaut corrigé : 4 mars au lieu du 3 avril, et le 25 avril rejeté.
    expect(days(await oldImport(text))).toEqual(["2026-03-04"]);
    const { read } = await newImport(text);
    expect(days(read.valid)).toEqual(["2026-04-03", "2026-04-25"]);
    expect(read.invalid).toBe(0);
  });

  test("mois d'abord : la lecture ne change pas, ni les clés", async () => {
    const text = `${HEAD}03/04/2026;NQ;long;50\n04/25/2026 2:05 PM;NQ;short;-20\n`;
    const before = await oldImport(text);
    const { plan, read } = await newImport(text, before);
    expect(days(read.valid)).toEqual(["2026-03-04", "2026-04-25"]);
    expect(plan).toMatchObject({ duplicates: 2, fresh: [], misread: [] });
  });

  test("sans preuve : la question est posée sur une date du fichier, rien n'est supposé", () => {
    const asked = decide(["05/05/2026", "03/04/2026 09:05"]);
    expect(asked).toEqual({
      kind: "ask",
      example: { raw: "03/04/2026", dmy: "2026-04-03", mdy: "2026-03-04" },
    });
    expect(decide(["03/04/2026"], "dmy")).toMatchObject({ kind: "known", order: "dmy" });
    expect(decide(["03/04/2026"], "mdy")).toMatchObject({ kind: "known", order: "mdy" });
  });

  test("aucune question quand la réponse ne changerait rien", () => {
    expect(decide(["05/05/2026"]).kind).toBe("known");
    expect(decide(["2026-04-03"]).kind).toBe("known");
  });

  test("une preuve l'emporte sur une réponse donnée avant un changement de colonne", () => {
    expect(decide(["25/04/2026"], "mdy")).toMatchObject({ kind: "known", order: "dmy" });
  });

  test("ordres mélangés : aucune lecture, même après une réponse", () => {
    expect(decide(["25/04/2026", "04/25/2026"], "dmy")).toEqual({ kind: "mixed" });
  });

  test("une date impossible dans les deux ordres ne prouve rien", () => {
    expect(detectDateOrder(["13/25/2026", "25/04/2026"])).toBe("dmy");
    expect(detectDateOrder(["13/25/2026"])).toBe("none");
  });

  test("la preuve d'import garde les lignes telles que reçues", async () => {
    const { read } = await newImport(`${HEAD}25/04/2026;NQ;long;50\n26/04/2026;NQ;?;50\n`);
    expect(read.sourceRows[0][0]).toBe("25/04/2026");
    expect(read.rejected[0].row[0]).toBe("26/04/2026");
  });
});

describe("l'heure dans sa propre colonne", () => {
  const FILE =
    "Date;Heure;Symbole;Sens;Résultat\n03/04/2026;9:05;NQ;long;50\n25/04/2026;14:30;NQ;long;60\n";

  test("elle rejoint la date de sa ligne", async () => {
    const { read } = await newImport(FILE);
    expect(read.valid.map((t) => [t.date, t.entryTime])).toEqual([
      ["2026-04-03", "09:05"],
      ["2026-04-25", "14:30"],
    ]);
  });

  test("« 2:05 PM » se lit aussi après une date ISO", () => {
    const rows = [
      ["2026-04-25", "2:05 PM"],
      ["2026-04-25", "12:10:09.5 am"],
      ["2026-04-25", "14:05 PM"],
    ];
    const out = withReadableDates(rows, { date: 0, entryTime: 1 }, "mdy");
    expect(out.map((r) => r[1])).toEqual([
      "2026-04-25 14:05",
      "2026-04-25 00:10:09",
      "2026-04-25 14:05 PM",
    ]);
  });

  test("une seule colonne temporelle reste la date", () => {
    expect(guessJournalMapping(["Heure", "Symbole", "Profit"])).toMatchObject({ date: 0 });
    expect(guessJournalMapping(["Heure", "Symbole", "Profit"]).entryTime).toBeUndefined();
  });

  test("un fichier déjà importé sans ses heures n'est pas doublé", async () => {
    const text =
      "Date,Time,Symbol,Side,P&L\n2026-04-03,9:05,NQ,Long,50\n2026-04-03,9:30,NQ,Long,50\n";
    const before = await oldImport(text);
    expect(before.map((t) => t.entryTime)).toEqual(["", ""]);
    const { plan } = await newImport(text, before);
    expect(plan.fresh).toHaveLength(0);
    expect(plan.misread.map((m) => m.kind)).toEqual(["time", "time"]);
  });
});

describe("réimporter un fichier autrefois lu à l'envers", () => {
  const FILE = `${HEAD}03/04/2026;NQ;long;50\n03/04/2026;NQ;long;50\n04/03/2026;ES;short;-20\n25/04/2026;NQ;long;60\n`;

  test("les trades mal datés sont signalés, seules les lignes jadis rejetées s'ajoutent", async () => {
    const before = await oldImport(FILE);
    const snapshot = structuredClone(before);
    const { plan } = await newImport(FILE, before);
    expect(plan.misread.map((m) => [m.kind, m.stored.date, m.row.trade.date])).toEqual([
      ["date", "2026-03-04", "2026-04-03"],
      ["date", "2026-03-04", "2026-04-03"],
      ["date", "2026-04-03", "2026-03-04"],
    ]);
    expect(days(plan.fresh.map((r) => r.trade))).toEqual(["2026-04-25"]);
    expect(plan.statuses.map((s) => s.status)).toEqual([
      "probable_duplicate",
      "probable_duplicate",
      "probable_duplicate",
      "accepted",
    ]);
    // Rien de ce qui est au journal n'est réécrit.
    expect(before).toEqual(snapshot);
  });

  test("heure à part ET dates inversées : reconnu aussi", async () => {
    const text =
      "Date;Heure;Symbole;Sens;Résultat\n03/04/2026;9:05;NQ;long;50\n25/04/2026;9:05;NQ;long;60\n";
    const { plan } = await newImport(text, await oldImport(text));
    expect(plan.misread).toHaveLength(1);
    expect(plan.fresh).toHaveLength(1);
  });

  test("historique d'avant les clés d'import", async () => {
    const before = (await oldImport(FILE)).map((t) => ({ ...t, importKey: null }));
    const { plan } = await newImport(FILE, before);
    expect(plan.misread).toHaveLength(3);
    expect(plan.fresh).toHaveLength(1);
  });

  test("avec un n° de trade : reconnu par l'identifiant, et la mauvaise date est dite", async () => {
    const text =
      "Trade ID;Date;Symbole;Sens;Résultat\nT1;03/04/2026;NQ;long;50\nT2;25/04/2026;NQ;long;60\n";
    const before = await oldImport(text);
    const { plan } = await newImport(text, before);
    expect(plan.misread).toMatchObject([{ kind: "date", sameId: true }]);
    expect(plan.duplicates).toBe(0);
    expect(plan.fresh).toHaveLength(1);
    // Déplacé par le trader à un tout autre jour : son choix, pas notre erreur.
    const moved = [{ ...before[0], date: "2026-06-01" }];
    expect((await newImport(text, moved)).plan).toMatchObject({ duplicates: 1, misread: [] });
  });

  test("dates déjà corrigées à la main : simple doublon, sans alerte", async () => {
    const before = (await oldImport(FILE)).map((t) => ({
      ...t,
      date: t.date === "2026-03-04" ? "2026-04-03" : "2026-03-04",
    }));
    const { plan } = await newImport(FILE, before);
    expect(plan.misread).toHaveLength(0);
    expect(plan.probableDuplicates).toBe(3);
    expect(plan.fresh).toHaveLength(1);
  });

  test("une mauvaise réponse à la question se rattrape de la même façon", async () => {
    const text = `${HEAD}03/04/2026;NQ;long;50\n`;
    const wrong = await newImport(text, [], "mdy");
    const right = await newImport(text, wrong.journal, "dmy");
    expect(right.plan).toMatchObject({ fresh: [], misread: [{ kind: "date" }] });
    // Et dans l'autre sens.
    const wrong2 = await newImport(text, [], "dmy");
    expect((await newImport(text, wrong2.journal, "mdy")).plan.misread).toHaveLength(1);
  });

  test("un vrai trade du jour miroir, expliqué par le fichier, ne masque rien", async () => {
    const march = `${HEAD}04/03/2026;NQ;long;50\n25/03/2026;NQ;long;60\n`;
    const { journal } = await newImport(march);
    const longer = `${march}03/04/2026;NQ;long;50\n`;
    const { plan } = await newImport(longer, journal);
    expect(plan).toMatchObject({ duplicates: 2, misread: [] });
    expect(days(plan.fresh.map((r) => r.trade))).toEqual(["2026-04-03"]);
  });

  test("réimporter après correction n'ajoute plus rien", async () => {
    const first = await newImport(FILE, await oldImport(FILE));
    const again = await newImport(FILE, first.journal);
    expect(again.plan.fresh).toHaveLength(0);
  });

  test("une saisie manuelle au jour miroir n'est pas prise pour un import américain inversé", async () => {
    const manual = [{ date: "2026-03-04", symbol: "NQ", pnl: 50, entryTime: "" } as Trade];
    const { plan } = await newImport(
      `${HEAD}04/03/2026;NQ;long;50\n04/25/2026;NQ;long;5\n`,
      manual,
    );
    expect(plan.fresh).toHaveLength(2);
  });
});
