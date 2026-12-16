import { describe, expect, test } from "bun:test";
import { isOrderTable, mapColumns, rowToEvent } from "../src/adapters/shared/columns";
import { adapterForHost } from "../src/adapters/registry";
import { emptyTracker, track, type TrackerState } from "../src/detector/tracker";

/**
 * ADAPTATEURS — FIXTURES SYNTHÉTIQUES. Les en-têtes ci-dessous reprennent des
 * noms de colonnes courants des gestionnaires d'ordres (dont ceux, publics, du
 * Paper Trading de TradingView). Ils n'ont PAS été capturés sur les vraies
 * plateformes : ces tests prouvent la lecture par colonnes, pas la
 * compatibilité avec Alltra ou TradingView en conditions réelles.
 */

const TV_HISTORY = [
  "Symbol",
  "Side",
  "Type",
  "Qty",
  "Filled Qty",
  "Limit Price",
  "Stop Price",
  "Avg Fill Price",
  "Status",
  "Placing Time",
  "Order ID",
];
const TV_STRATEGY = ["Trade #", "Type", "Signal", "Date/Time", "Price", "Contracts", "Profit"];
const FILLS = ["Time", "Instrument", "Action", "Qty", "Price", "Order ID", "Fill ID", "Commission"];

describe("tableaux lus par colonnes nommées", () => {
  test("en-têtes reconnus, quelle que soit la casse ou la ponctuation", () => {
    const map = mapColumns(TV_HISTORY);
    expect(map).toMatchObject({
      symbol: 0,
      side: 1,
      type: 2,
      quantity: 3,
      filled: 4,
      price: 7,
      status: 8,
      orderId: 10,
    });
    expect(isOrderTable(map)).toBe(true);
    expect(isOrderTable(mapColumns(["Name", "Email", "Status"]))).toBe(false);
  });

  test("ordre exécuté partiellement : cumul et prix moyen lus là où la plateforme les met", () => {
    const ev = rowToEvent(
      TV_HISTORY,
      [
        "CME_MINI:NQ1!",
        "Buy",
        "Limit",
        "3",
        "1",
        "12000",
        "",
        "12000",
        "Partially Filled",
        "2023-03-14 09:31:05",
        "88123",
      ],
      "America/New_York",
    );
    expect(ev).toMatchObject({
      status: "partially_filled",
      side: "buy",
      symbol: "NQ",
      quantity: 1,
      filledQuantity: 1,
      price: 12000,
      orderId: "88123",
      source: "dom",
      at: "2023-03-14T13:31:05.000Z",
    });
  });

  test("stop en attente : le prix stop, jamais le prix moyen", () => {
    const ev = rowToEvent(
      TV_HISTORY,
      [
        "CME_MINI:NQ1!",
        "Sell",
        "Stop",
        "3",
        "0",
        "",
        "11990",
        "",
        "Working",
        "2023-03-14 09:31:06",
        "88124",
      ],
      "America/New_York",
    );
    expect(ev).toMatchObject({ status: "working", side: "sell", kind: "stop", price: 11990 });
  });

  test("tableau d'exécutions : chaque ligne est un fill identifié, sans colonne de statut", () => {
    const ev = rowToEvent(
      FILLS,
      ["2023-03-14 10:02:00", "ESH3", "Sell", "2", "4,000.25", "O-7", "F-91", "2.10"],
      "America/New_York",
    );
    expect(ev).toMatchObject({
      status: "filled",
      side: "sell",
      symbol: "ES",
      contract: "ESH3",
      quantity: 2,
      price: 4000.25,
      orderId: "O-7",
      fillId: "F-91",
    });
  });

  test("ligne illisible (pas de sens, pas d'instrument) : rien plutôt qu'un ordre inventé", () => {
    expect(
      rowToEvent(
        TV_HISTORY,
        ["", "Buy", "Market", "1", "1", "", "", "100", "Filled", "", "1"],
        "UTC",
      ),
    ).toBeNull();
    expect(
      rowToEvent(
        TV_HISTORY,
        ["NQ", "?", "Market", "1", "1", "", "", "100", "Filled", "", "1"],
        "UTC",
      ),
    ).toBeNull();
  });
});

describe("adaptateurs par plateforme", () => {
  test("le site choisit son adaptateur ; aucun ne se dit vérifié sans preuve réelle", () => {
    expect(adapterForHost("www.tradingview.com").id).toBe("tradingview");
    expect(adapterForHost("alltra.app").id).toBe("alltra");
    expect(adapterForHost("app.alltra.app").id).toBe("alltra");
    expect(adapterForHost("fxreplay.com").id).toBe("generic");
    expect(adapterForHost("evil-tradingview.com").id).toBe("generic");
    for (const host of ["tradingview.com", "alltra.app", "x.io"]) {
      expect(adapterForHost(host).verified).toBe(false);
    }
  });

  test("TradingView : les résultats du Strategy Tester ne sont pas des fills", () => {
    const tv = adapterForHost("tradingview.com");
    expect(tv.acceptsTable(TV_STRATEGY)).toBe(false);
    expect(tv.acceptsTable(TV_HISTORY)).toBe(true);
  });
});

describe("du tableau au trade : cumul d'un ordre identifié", () => {
  test("Partially Filled 1/3 puis Filled 3/3 : UN trade de 3, prix du 2e fill déduit du prix moyen", () => {
    const ctx = (n: number) => ({
      site: "www.tradingview.com",
      timeZone: "America/New_York",
      now: Date.parse("2026-11-29T15:00:00Z") + n * 120_000,
      clockAt: null,
    });
    const row = (filled: string, avg: string, status: string, time: string) =>
      rowToEvent(
        TV_HISTORY,
        ["CME_MINI:NQ1!", "Buy", "Limit", "3", filled, "12000", "", avg, status, time, "88123"],
        "America/New_York",
      );
    let s: TrackerState = emptyTracker();
    s = track(s, row("1", "12000", "Partially Filled", "2023-03-14 09:31:05")!, ctx(0)).state;
    // Même ligne relue (rendu de la liste) : rien de nouveau.
    const again = track(s, row("1", "12000", "Partially Filled", "2023-03-14 09:31:05")!, ctx(1));
    expect(again.observations).toEqual([]);
    // Deux minutes plus tard : l'ordre est complet ; prix moyen 12 001.
    const r = track(s, row("3", "12001", "Filled", "2023-03-14 09:33:00")!, ctx(2));
    expect(r.state.executions.map((e) => [e.quantity, e.price])).toEqual([
      [1, 12000],
      [2, 12001.5],
    ]);
    expect(r.observations[0]).toMatchObject({ entryOrderId: "88123", status: "open" });
  });
});

import { platformLabel } from "../../src/modules/platforms/types";

describe("noms lisibles", () => {
  test("contrat continu (« NQ1! ») : pas un contrat daté ; « NQH3 » : oui", () => {
    const tv = rowToEvent(
      TV_HISTORY,
      ["CME_MINI:NQ1!", "Buy", "Market", "1", "1", "", "", "100", "Filled", "", "9"],
      "UTC",
    );
    expect(tv).toMatchObject({ symbol: "NQ", contract: null });
    const dated = rowToEvent(FILLS, ["", "NQH3", "Buy", "1", "100", "O", "F", ""], "UTC");
    expect(dated).toMatchObject({ symbol: "NQ", contract: "NQH3" });
  });
  test("plateforme : son nom, pas son nom d'hôte", () => {
    expect(platformLabel("www.tradingview.com")).toBe("TradingView");
    expect(platformLabel("app.alltra.app")).toBe("Alltra");
    expect(platformLabel("fxreplay.com")).toBe("fxreplay.com");
    expect(platformLabel("nottradingview.com")).toBe("nottradingview.com");
  });
});
