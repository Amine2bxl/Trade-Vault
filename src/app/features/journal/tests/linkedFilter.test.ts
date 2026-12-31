import { describe, expect, it } from "bun:test";
import type { TKey } from "@/app/i18n/translations";
import type { UnifiedFilter } from "@/app/trading/tradeFilter";
import { filterParam, readFilterParam } from "../deepLink";
import { linkedFilterParts } from "../linkedFilter";

const t = (key: TKey) => `<${key}>`;
const weekdays = ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."];
const parts = (f: UnifiedFilter) => linkedFilterParts(f, t, weekdays);

/** Une valeur par dimension : `Required` oblige à compléter la liste quand le
 *  filtre unifié gagne une dimension. */
const EVERY: Required<UnifiedFilter> = {
  period: "30d",
  weekday: 4,
  symbol: "NQ",
  direction: "long",
  result: "loss",
  strategy: "ORB",
  mistake: "Revenge trade",
  session: "london",
  hour: 9,
  context: "after_loss",
  confluence: "VWAP",
  aplus: true,
  trades: ["t1", "t2"],
};

describe("linkedFilter - un lien ne filtre jamais en silence", () => {
  it("nomme l'erreur, sans l'attribuer à Jarvis", () => {
    // Le lien « Voir les trades » de la page Erreurs, lu comme le fait le journal.
    const filter = readFilterParam(`?${filterParam({ mistake: "Revenge trade" })}`);
    expect(parts(filter)).toEqual([{ label: "<mistakes.colMistake>", value: "Revenge trade" }]);
  });

  it("garde « sélection de Jarvis » pour une liste de trades", () => {
    expect(parts({ trades: ["t1"] })).toEqual([{ label: null, value: "<journal.fromJarvis>" }]);
  });

  it("chaque dimension donne un critère lisible", () => {
    for (const key of Object.keys(EVERY) as (keyof UnifiedFilter)[]) {
      const found = parts({ [key]: EVERY[key] });
      expect(found.length, key).toBe(1);
      expect(found[0].value.length > 0, key).toBe(true);
    }
    expect(parts(EVERY)).toHaveLength(Object.keys(EVERY).length);
  });

  it("rien à annoncer quand le lien ne filtre rien", () => {
    expect(parts({})).toEqual([]);
    expect(parts({ period: "all" })).toEqual([]);
  });

  it("jour, heure et contexte se lisent en clair", () => {
    expect(parts({ weekday: 4 })[0].value).toBe("jeu.");
    expect(parts({ hour: 9 })[0].value).toBe("09:00");
    expect(parts({ context: "after_win" })[0].value).toBe("<journal.afterWin>");
  });
});
