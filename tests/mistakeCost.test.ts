import { describe, expect, test } from "bun:test";
import { mistakeCost, type PatternId } from "../src/domain/mistakeCost";
import { rowToExample } from "./helpers/mistakeCostRows";
import {
  detectDateOrder,
  toReadableDate,
  withReadableDates,
} from "../src/app/features/journal/csvDates";
import { exampleCsv, orderOf, readTable, readTrades } from "../src/app/public/mistake-cost/reading";

const day = (i: number) => `2026-09-${String(i + 1).padStart(2, "0")}`;
const find = (r: ReturnType<typeof mistakeCost>, id: PatternId) =>
  r.patterns.find((p) => p.id === id)!;

/** Vingt jours : un gain de 100 à 9:30, puis ce que `extra` ajoute. */
const calm = (extra: (i: number) => ReturnType<typeof rowToExample>[] = () => []) =>
  Array.from({ length: 20 }, (_, i) => [
    rowToExample(day(i), "09:30", "09:40", 100),
    ...extra(i),
  ]).flat();

describe("ce que des trades repérés ont coûté", () => {
  test("une reprise dans le quart d'heure après une perte est repérée, pas une reprise lente", () => {
    const fast = mistakeCost(
      calm((i) =>
        i < 6
          ? [
              rowToExample(day(i), "10:00", "10:10", -50),
              rowToExample(day(i), "10:20", "10:30", -80),
            ]
          : [],
      ),
    );
    expect(find(fast, "quickReentry")).toMatchObject({ status: "measured", n: 6, pnl: -480 });
    const slow = mistakeCost(
      calm((i) =>
        i < 6
          ? [
              rowToExample(day(i), "10:00", "10:10", -50),
              rowToExample(day(i), "10:40", "10:50", -80),
            ]
          : [],
      ),
    );
    expect(find(slow, "quickReentry").n).toBe(0);
  });

  test("les gagnants comptent : un comportement peut rapporter", () => {
    const r = mistakeCost(
      calm((i) =>
        i < 6
          ? [
              rowToExample(day(i), "10:00", "10:10", -50),
              rowToExample(day(i), "10:20", "10:30", 90),
            ]
          : [],
      ),
    );
    expect(find(r, "quickReentry").pnl).toBe(540);
    expect(r.total).toBeGreaterThan(0);
  });

  test("un trade qui coche plusieurs repères ne compte qu'une fois", () => {
    // Troisième trade du jour, dix minutes après deux pertes.
    const r = mistakeCost(
      calm((i) =>
        i < 5
          ? [
              rowToExample(day(i), "10:00", "10:05", -50),
              rowToExample(day(i), "11:00", "11:05", -50),
              rowToExample(day(i), "11:10", "11:20", -70),
            ]
          : [],
      ),
    );
    expect(find(r, "quickReentry").n).toBe(5);
    expect(find(r, "afterTwoLosses").n).toBe(5);
    expect(find(r, "beyondUsualCount").n).toBeGreaterThanOrEqual(5);
    // La courbe et le total racontent la même soustraction.
    const last = r.curve.at(-1)!;
    expect(r.total).toBe(Math.round((last.actual - last.without) * 100) / 100);
    expect(r.total).toBeGreaterThanOrEqual(-5 * (70 + 50));
  });

  test("de l'habituel ne sort que l'excédent d'une perte hors norme", () => {
    const r = mistakeCost(
      calm((i) => [rowToExample(day(i), "14:00", "14:10", i < 5 ? -500 : -100)]),
    );
    // Perte habituelle 100, seuil 200, excédent 300 par cas.
    expect(find(r, "oversizedLoss")).toMatchObject({ n: 5, threshold: 200, pnl: -1500 });
    expect(find(r, "oversizedLoss").clear).toBeNull();
    expect(r.total).toBe(-1500);
  });

  test("sous cinq cas, aucun montant et rien dans le total", () => {
    const r = mistakeCost(
      calm((i) =>
        i < 4
          ? [
              rowToExample(day(i), "10:00", "10:10", -50),
              rowToExample(day(i), "10:20", "10:30", -50),
            ]
          : [],
      ),
    );
    expect(find(r, "quickReentry")).toMatchObject({ status: "tooFew", n: 4, pnl: 0 });
    expect(r.total).toBe(0);
  });

  test("sous vingt trades, aucun montant", () => {
    const r = mistakeCost(calm().slice(0, 19));
    expect(r.enough).toBe(false);
    expect(r.total).toBe(0);
  });

  test("sans heure ni risque dans le fichier, on dit ce qui manque", () => {
    const r = mistakeCost(calm().map((t) => ({ ...t, entryTime: "", exitTime: "" })));
    expect(find(r, "quickReentry")).toMatchObject({ status: "missing", missing: "time" });
    expect(find(r, "beyondUsualCount").status).toBe("missing");
    const timed = calm((i) => [rowToExample(day(i), "11:00", "11:05", 20)]);
    expect(find(mistakeCost(timed), "riskUpAfterLoss").missing).toBe("risk");
  });

  test("un risque relevé après une perte se lit sur le risque du fichier", () => {
    const r = mistakeCost(
      calm((i) =>
        i < 5
          ? [
              { ...rowToExample(day(i), "10:00", "10:10", -50), riskAmount: 100 },
              { ...rowToExample(day(i), "12:00", "12:10", -60), riskAmount: 200 },
            ]
          : [],
      ).map((t) => ({ ...t, riskAmount: t.riskAmount || 100 })),
    );
    expect(find(r, "riskUpAfterLoss")).toMatchObject({ n: 5, pnl: -300, threshold: 100 });
  });

  test("un fichier du plus récent au plus ancien donne le même résultat", () => {
    const rows = calm((i) => [
      rowToExample(day(i), "10:00", "10:05", -50),
      rowToExample(day(i), "10:10", "10:15", i % 2 ? 60 : -90),
    ]);
    const { curve: _a, ...forward } = mistakeCost(rows);
    const { curve: _b, ...backward } = mistakeCost([...rows].reverse());
    expect(backward).toEqual(forward);
  });

  test("un écart que le hasard explique n'est pas annoncé comme net", () => {
    const r = mistakeCost(
      calm((i) => [
        rowToExample(day(i), "10:00", "10:05", -100),
        rowToExample(day(i), "10:10", "10:15", i % 2 ? 105 : -95),
      ]),
    );
    expect(find(r, "quickReentry").clear).toBe(false);
  });
});

describe("l'ordre des dates d'un fichier", () => {
  test("se prouve par la colonne, jamais par une supposition", () => {
    expect(detectDateOrder(["03/04/2026", "25/04/2026"])).toBe("dmy");
    expect(detectDateOrder(["03/04/2026", "04/25/2026"])).toBe("mdy");
    expect(detectDateOrder(["03/04/2026", "05/06/2026"])).toBe("ambiguous");
    expect(detectDateOrder(["25/04/2026", "04/25/2026"])).toBe("mixed");
    expect(detectDateOrder(["01.02.2026 10:00"])).toBe("dmy");
    expect(detectDateOrder(["2026-04-25 10:00"])).toBe("none");
  });

  test("réécrit sans perdre l'heure", () => {
    expect(toReadableDate("25/04/2026 14:05:33", "dmy")).toBe("04/25/2026 14:05:33");
    expect(toReadableDate("25.04.26", "dmy")).toBe("04/25/2026");
    expect(toReadableDate("4/5/2026 2:05 PM", "mdy")).toBe("4/5/2026 2:05 PM");
    expect(toReadableDate("2026-04-25", "dmy")).toBe("2026-04-25");
  });

  test("une colonne d'heure seule rejoint la date de sa ligne", () => {
    const rows = withReadableDates([["2026-04-25", "9:05", "x"]], { date: 0, entryTime: 1 }, "mdy");
    expect(rows).toEqual([["2026-04-25", "2026-04-25 09:05", "x"]]);
  });
});

describe("la lecture du fichier", () => {
  const read = (text: string) => {
    const table = readTable(new TextEncoder().encode(text).buffer as ArrayBuffer, "fr");
    if (typeof table === "string") throw new Error(table);
    return table;
  };

  test("un export européen : dates, montants et devise", () => {
    const table = read(
      "Date;Heure d'entrée;Symbole;Résultat\n25/04/2026;09:05;NQ;-1.234,50 €\n03/05/2026;10:15;ES;80,25 €\n",
    );
    expect(table.currency).toBe("EUR");
    const order = orderOf(table, table.mapping);
    expect(order).toBe("dmy");
    const { trades, ignored } = readTrades(table, table.mapping, "dmy");
    expect(ignored).toBe(0);
    expect(trades.map((t) => [t.date, t.pnl])).toEqual([
      ["2026-04-25", -1234.5],
      ["2026-05-03", 80.25],
    ]);
  });

  test("l'horodatage d'entrée tient lieu de date quand la colonne manque", () => {
    const table = read(
      "Instrument,Market pos.,Entry time,Exit time,Profit\nNQ,Long,4/25/2026 9:05:10 AM,4/25/2026 9:20:00 AM,$50.00\n",
    );
    const { trades } = readTrades(table, table.mapping, "mdy");
    expect(trades[0]).toMatchObject({ date: "2026-04-25", entryTime: "09:05", exitTime: "09:20" });
  });

  test("« Heure » ne prend jamais la place de « Date »", () => {
    const table = read("Date;Heure;Symbole;Résultat\n25/04/2026;09:05;DAX;-50,50 €\n");
    expect(table.mapping).toMatchObject({ date: 0, entryTime: 1 });
    expect(readTrades(table, table.mapping, "dmy").trades[0]).toMatchObject({
      date: "2026-04-25",
      entryTime: "09:05",
    });
    // Seule colonne temporelle (MT5 français) : elle porte bien la date.
    expect(read("Heure;Symbole;Profit\n2026.04.25 09:05;DAX;12.5\n").mapping.date).toBe(0);
  });

  test("un historique d'ordres et un binaire sont refusés clairement", () => {
    const asBuffer = (s: string) => new TextEncoder().encode(s).buffer as ArrayBuffer;
    expect(
      readTable(
        asBuffer("Symbol,Side,Quantity,Fill Price,Status,Closing Time\nNQ,Buy,1,1,Filled,x"),
        "en",
      ),
    ).toBe("orders");
    expect(readTable(asBuffer(""), "en")).toBe("noHeaders");
  });

  test("le fichier d'exemple est lisible en entier et reproductible", () => {
    expect(exampleCsv()).toBe(exampleCsv());
    const table = read(exampleCsv());
    const { trades, ignored } = readTrades(table, table.mapping, "mdy");
    expect(ignored).toBe(0);
    expect(trades.length).toBeGreaterThan(80);
    expect(table.currency).toBe("USD");
    const result = mistakeCost(trades);
    expect(result.enough).toBe(true);
    expect(find(result, "quickReentry").status).toBe("measured");
  });
});
