import { describe, expect, test } from "bun:test";
import { assignImportKeys } from "../src/domain/importKey";
import { rejectFile } from "../src/app/features/journal/csvImport";
import { readJournalRows } from "../src/app/features/journal/csvReading";
import { decodeImportBuffer } from "../src/app/features/journal/importRescue";
import {
  METATRADER_MAPPING,
  isHtml,
  readMetaTraderReport,
  withReportPrices,
} from "../src/app/features/journal/metatraderReport";

/**
 * Rapports écrits pour ce test, sur la structure de vrais rapports : cellule
 * cachée au milieu de la ligne, milliers séparés par une espace, titres dans la
 * langue du terminal. Aucun compte réel.
 */
const td = (cells: (string | number)[]) => cells.map((c) => `<td>${c}</td>`).join("");
const HIDDEN = '<td class="hidden" colspan="8">200011</td>';
const position = (before: (string | number)[], after: (string | number)[], profit: string) =>
  `<tr bgcolor="#FFFFFF" align="right">${td(before)}${HIDDEN}${td(after)}<td colspan="2">${profit}</td></tr>`;

const MT5 = `<!DOCTYPE html><html><body><table>
<tr><th colspan="14"><div><b>Posiciones</b></div></th></tr>
<tr>${td(["Fecha/Hora", "Posición", "Símbolo", "Tipo", "Volumen", "Precio", "S / L", "T / P", "Fecha/Hora", "Precio", "Comisión", "Swap", "Beneficio"])}</tr>
${position(["2026.03.02 23:50:12", 1001, "XAUUSD.s", "buy"], ["0.10", "2 650.50", "2 645.50", "", "2026.03.03 09:40:11", "2 660.50", "-0.70", "-1.25"], "1 100.00")}
${position(["2026.03.04 08:00:00", 1002, "EURUSD", "sell"], ["1.00", "1.08500", "", "", "2026.03.04 09:00:00", "1.08700", "-7.00", "0.30"], "-200.00")}
<tr><th colspan="14"><b>Órdenes</b></th></tr>
<tr>${td(["2026.03.02 23:50:12", 5001, "XAUUSD.s", "buy", "0.10 / 0.10", "market", "", "", "2026.03.02 23:50:12"])}<td colspan="2">filled</td><td colspan="3"></td></tr>
<tr>${td(["2026.03.04 08:00:00", 5002, "EURUSD", "sell", "1.00 / 1.00", "1.08500", "", "", "2026.03.04 08:00:00", "filled", "", "", "", ""])}</tr>
<tr><th colspan="14"><b>Transacciones</b></th></tr>
<tr>${td(["2026.03.01 00:00:00", 9000, "", "balance", "", "", "", ""])}<td class="hidden"></td>${td(["0.00", "0.00", "0.00", "10 000.00", "10 000.00", ""])}</tr>
<tr>${td(["2026.03.02 23:50:12", 9001, "XAUUSD.s", "buy", "in", "0.10", "2 650.50", 5001])}<td class="hidden"></td>${td(["-0.35", "0.00", "0.00", "0.00", "9 999.65", ""])}</tr>
<tr>${td(["2026.03.05 10:00:00", 1003, "GBPUSD", "buy", "0.02", "1.27043", "", "", "1.27125", "0.00", "1.50"])}<td colspan="3"></td></tr>
</table></body></html>`;

const MT4 = `<html><body><table>
<tr align=left><td colspan=14><b>Closed Transactions:</b></td></tr>
<tr align=right><td title="EA">701</td><td class=msdate nowrap>2026.06.11 22:12:00</td>${td(["sell", "0.34", "gbpusd", "1.34112", "0.00000", "0.00000", "2026.06.12 15:36:28", "1.33934", "-2.00", "-0.10", "-1.56", "60.52"])}</tr>
<tr align=right>${td([702, "2026.06.12 12:19:00", "buy", "0.00", "gbpusd", "1.34186", "0", "0", "2026.06.12 15:36:15", "1.34186", "0.00", "0.00", "0.00", "0.00"])}</tr>
<tr align=right>${td([703, "2026.06.11 07:34:16", "balance"])}<td colspan=10>WD</td><td>-20 000.00</td></tr>
<tr align=right>${td([704, "2026.06.15 01:00:00", "sell", "0.10", "gbpusd", "1.34252", "0", "0", "&nbsp;", "1.34446", "0.00", "0.00", "0.00", "-19.40"])}</tr>
</table></body></html>`;

function importReport(html: string) {
  const report = readMetaTraderReport(html);
  if (!report) throw new Error("rapport non reconnu");
  const read = readJournalRows(report.rows, METATRADER_MAPPING, "mdy");
  return { report, read, trades: withReportPrices(read.valid, read.sourceRows) };
}

describe("rapport MetaTrader 5", () => {
  test("seules les positions fermées deviennent des trades, titres en espagnol compris", () => {
    const { report, read, trades } = importReport(MT5);
    expect(report.platform).toBe("MetaTrader 5");
    expect(trades.map((t) => t.symbol)).toEqual(["XAUUSD.S", "EURUSD"]);
    expect(read.invalid).toBe(0);
    expect(read.sourceIds).toEqual(["1001", "1002"]);
  });

  test("le P&L est net de la commission et du swap, la cellule cachée ne décale rien", () => {
    const [gold, euro] = importReport(MT5).trades;
    expect(gold.pnl).toBe(1098.05);
    expect(euro.pnl).toBe(-206.7);
    expect([gold.fees, euro.fees]).toEqual([0.7, 7]);
    expect([gold.quantity, gold.entryPrice, gold.exitPrice]).toEqual([0.1, 2650.5, 2660.5]);
  });

  test("date et heures telles qu'écrites, aucun risque ni fuseau deviné", () => {
    const [gold, euro] = importReport(MT5).trades;
    expect([gold.date, gold.entryTime, gold.exitTime]).toEqual(["2026-03-02", "23:50", "09:40"]);
    expect([gold.direction, euro.direction]).toEqual(["long", "short"]);
    expect([gold.riskAmount, gold.rMultiple, gold.sourceTimezone]).toEqual([0, 0, null]);
  });

  test("le fichier UTF-16 qu'enregistre le terminal est lu pareil", () => {
    const bytes = new Uint8Array(Buffer.from(`\uFEFF${MT5}`, "utf16le"));
    const { text } = decodeImportBuffer(bytes.buffer, "en");
    expect(readMetaTraderReport(text)).toEqual(readMetaTraderReport(MT5));
  });

  test("une position fermée en deux fois donne deux clés, stables d'un import à l'autre", async () => {
    const half = (close: string, profit: string) =>
      position(
        ["2026.03.02 10:00:00", 77, "EURUSD", "buy"],
        ["0.50", "1.1", "", "", close, "1.2", "0.00", "0.00"],
        profit,
      );
    const html = `<table>${half("2026.03.02 11:00:00", "10.00")}${half("2026.03.02 12:00:00", "25.00")}</table>`;
    const keys = async () => {
      const { read } = importReport(html);
      return (await assignImportKeys(read.valid, read.sourceIds)).map((r) => r.key);
    };
    expect(await keys()).toEqual(["csv-id:77", "csv-id:77-2"]);
    expect(await keys()).toEqual(await keys());
  });

  test("un montant illisible fait refuser la ligne au lieu de fausser le P&L", () => {
    const html = `<table>${position(["2026.03.02 10:00:00", 1, "EURUSD", "buy"], ["1", "1.1", "", "", "2026.03.02 11:00:00", "1.2", "n/a", "0.00"], "10.00")}</table>`;
    const { read } = importReport(html);
    expect([read.valid.length, read.invalid]).toEqual([0, 1]);
  });
});

test("relevé MetaTrader 4 : ordres fermés seulement, taxes comprises", () => {
  const { report, trades } = importReport(MT4);
  expect(report.platform).toBe("MetaTrader 4");
  expect(trades).toHaveLength(1);
  expect(trades[0]).toMatchObject({
    symbol: "GBPUSD",
    direction: "short",
    date: "2026-06-11",
    pnl: 56.86,
    fees: 2.1,
    quantity: 0.34,
  });
});

describe("ce qui n'est pas un rapport", () => {
  test("une autre page HTML et un CSV ne sont pas pris pour un rapport", () => {
    const page = "<html><body><table><tr><td>Bonjour</td></tr></table></body></html>";
    expect([isHtml(page), readMetaTraderReport(page)]).toEqual([true, null]);
    const csv = "Date,Symbol,P&L\n2026-03-02,NQ,50\n";
    expect([isHtml(csv), readMetaTraderReport(csv)]).toEqual([false, null]);
  });

  test("seul l'appelant qui sait lire un rapport accepte une page HTML", () => {
    const file = { name: "ReportHistory.html", size: 10, type: "text/html" };
    expect(rejectFile(file)).toBe("notCsv");
    expect(rejectFile(file, { reports: true })).toBeNull();
  });
});
