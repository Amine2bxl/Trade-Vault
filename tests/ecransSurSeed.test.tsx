import { describe, expect, test } from "bun:test";
import { JournalSeasonality } from "../src/app/features/seasonality/Seasonality";
import { ReportSheet } from "../src/app/features/reports/Reports";
import PricingPlans from "../src/app/features/billing/PricingPlans";
import Subscription from "../src/app/features/billing/Subscription";
import type { Subscription as Sub } from "../src/app/hooks/useSubscription";
import { pageTitle } from "../src/app/shell/pageTitle";
import { PAGES } from "../src/app/types";
import { en } from "../src/app/i18n/translations";
import fr from "../src/app/i18n/locales/fr";
import { seed } from "../scripts/l0-ui-check/seed.mjs";
import { EQUITY_CURVE_TYPE, formatAxisDate } from "../src/app/trading/chartTheme";
import { computeStats } from "../src/domain/tradeCalcs";
import { buildMonthlyReport } from "../src/domain/monthlyReport";
import { monthlyObjective } from "../src/domain/monthlyObjective";
import { LIFETIME_EUR, MONTHLY_EUR } from "../src/domain/plans";
import { formatMoney } from "../src/shared/currency";
import { weekdayNames, weekdayNamesFromMonday } from "../src/shared/weekday";
import { Line, LineChart, YAxis } from "recharts";
import { rendre, seedProfile, seedTrades, texte } from "./helpers/ecran";

describe("Saisonnalité : le meilleur jour porte son vrai nom", () => {
  // Les mardis du jeu de données gagnent 1 250 $ : +300 (6 octobre),
  // +150 (13), +300 (20), +200 (8 septembre), +200 (15), +100 (22).
  test("en anglais, mardi est « Tuesday »", () => {
    const t = texte(rendre(<JournalSeasonality trades={seedTrades} tradesLoading={false} />));
    expect(t).toContain("Tuesday +$1,250.00");
  });
  test("en français, mardi est « Mardi »", () => {
    const t = texte(rendre(<JournalSeasonality trades={seedTrades} tradesLoading={false} />, "fr"));
    expect(t).toContain("Mardi +$1,250.00");
  });
});

describe("les noms de jours viennent d'une seule fonction", () => {
  test("l'indice est celui de Date.getDay(), quel que soit le fuseau", () => {
    expect(weekdayNames("en-US", "long")).toEqual([
      "Sunday",
      "Monday",
      "Tuesday",
      "Wednesday",
      "Thursday",
      "Friday",
      "Saturday",
    ]);
    expect(weekdayNames("fr-FR", "long")[2]).toBe("mardi");
    expect(weekdayNamesFromMonday("en-US")[0]).toBe("Mon");
  });

  test("aucun écran ne refabrique sa semaine de référence", async () => {
    const glob = new Bun.Glob("src/**/*.{ts,tsx}");
    const fautifs: string[] = [];
    for await (const f of glob.scan(".")) {
      if (f === "src/shared/weekday.ts" || /tests?[/.]/.test(f)) continue;
      const source = await Bun.file(f).text();
      // Une date littérale décalée d'un indice : `new Date(2023, 0, 1 + i)`.
      if (/new Date\((?:Date\.UTC\()?20\d\d, \d+, (?:\d+ \+ |Number\()/.test(source))
        fautifs.push(f);
    }
    expect(fautifs).toEqual([]);
  });
});

describe("Tableau de bord : l'objectif du mois", () => {
  test("5 % de 27 220 $ font 1 361 $, pas 136 100 $", () => {
    const o = monthlyObjective(
      seedTrades,
      seedProfile.starting_balance,
      seedProfile.onboarding_monthly_target,
      "2026-12",
    );
    expect(formatMoney(o.targetAmount as number, { whole: true })).toBe("$1,361");
    expect(o.monthTrades).toBe(0);
    expect(o.share).toBe(0);
  });

  test("la jauge mesure le P&L du mois contre ce montant", () => {
    // 25 000 $ de départ + 900 $ gagnés en septembre : 5 % de 25 900 $.
    const o = monthlyObjective(seedTrades, 25000, 5, "2026-10");
    expect(o.targetAmount).toBeCloseTo(1295, 0);
    expect(o.share).toBeCloseTo(o.monthPnl / 1295, 5);
  });

  test("sans objectif ni capital, aucun montant", () => {
    expect(monthlyObjective(seedTrades, 25000, null, "2026-12").targetAmount).toBeNull();
    expect(monthlyObjective([], 0, 5, "2026-12").targetAmount).toBeNull();
  });
});

describe("Tarifs : un seul prix, celui du catalogue", () => {
  for (const lang of ["fr", "en"] as const) {
    test(`la grille ${lang} affiche ${MONTHLY_EUR} et ${LIFETIME_EUR}, jamais l'ancien 15`, () => {
      const t = texte(rendre(<PricingPlans lang={lang} onChoose={() => {}} />, lang));
      expect(t).toMatch(new RegExp(`(?<!\\d)${MONTHLY_EUR}(?!\\d)`));
      expect(t).toMatch(new RegExp(`(?<!\\d)${LIFETIME_EUR}(?!\\d)`));
      expect(t).not.toMatch(/(?<!\d)15(?!\d)/);
    });
  }

  test("`utils/pricing` ne redéfinit ni ne réexporte un prix", async () => {
    const source = await Bun.file("src/app/utils/pricing.ts").text();
    expect(source).not.toMatch(/export const \w*_(EUR|PRICE|MONTH|SAVING)\b/);
    expect(source).not.toMatch(/^export \{/m);
  });
});

describe("la courbe ne dépasse jamais les points réels", () => {
  test("aucun point de contrôle au-dessus du sommet ni sous le creux", () => {
    // Un taux de réussite qui touche 100 % puis retombe : `natural` montait à 110 %.
    const data = [0, 100, 100, 20, 0, 90, 100].map((v, i) => ({ i, v }));
    const html = rendre(
      <LineChart width={600} height={200} data={data}>
        <YAxis hide domain={[-50, 150]} />
        <Line type={EQUITY_CURVE_TYPE} dataKey="v" isAnimationActive={false} dot />
      </LineChart>,
    );
    const d = /class="recharts-curve recharts-line-curve"[^>]* d="([^"]+)"/.exec(html)?.[1] ?? "";
    const ys = [...d.matchAll(/(-?[\d.]+),(-?[\d.]+)/g)].map((m) => Number(m[2]));
    const cy = [...html.matchAll(/<circle[^>]* cy="([\d.]+)"/g)].map((m) => Number(m[1]));
    expect(ys.length).toBeGreaterThan(data.length);
    expect(cy).toHaveLength(data.length);
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(Math.min(...cy) - 0.01);
    expect(Math.max(...ys)).toBeLessThanOrEqual(Math.max(...cy) + 0.01);
  });
});

describe("Rapports : un mois sans trade n'affiche pas de résultat", () => {
  const feuille = (month: string, trades: typeof seedTrades, lang: "fr" | "en" = "en") =>
    texte(
      rendre(
        <ReportSheet
          row={{
            id: "r",
            month,
            createdAt: "",
            report: buildMonthlyReport(
              month,
              trades.filter((t) => t.date.startsWith(month)),
              trades.filter((t) => t.date.startsWith("2026-10")),
              25000,
            ),
          }}
          view="summary"
          locale={lang === "fr" ? "fr-FR" : "en-US"}
          trades={trades}
          generatedAt=""
          inProgress={false}
          accountName={null}
        />,
        lang,
      ),
    );

  test("novembre, vide : « — » partout, ni 0,0 % ni 0,00 $", () => {
    const t = feuille("2026-11", seedTrades);
    expect(t).toContain("Win rate —");
    expect(t).not.toContain("0.0%");
    expect(t).not.toContain("$0.00");
    expect(t).not.toContain("Positive");
  });

  test("octobre, 14 trades : les vrais chiffres", () => {
    const oct = seedTrades.filter((t) => t.date.startsWith("2026-10"));
    const s = computeStats(oct);
    const t = feuille("2026-10", seedTrades);
    expect(t).toContain(`${s.totalTrades} trades`);
    expect(t).toContain(`${(s.winRate * 100).toFixed(1)}%`);
  });
});

describe("Abonnement : un accès offert n'a pas de prix", () => {
  const row = seed.tables.subscriptions[0];
  const sub = {
    plan: row.plan,
    status: row.status,
    source: row.source,
    trialEndsAt: null,
    // Minuit LOCAL : l'écran écrit la date du fuseau du trader, la même ici partout.
    currentPeriodEnd: new Date(row.current_period_end.slice(0, 19)),
    cancelAtPeriodEnd: false,
    hasStripeCustomer: false,
  } as unknown as Sub;

  for (const [lang, word, until] of [
    ["fr", "Offert", "Accès offert jusqu'au 1er septembre 2027."],
    ["en", "Complimentary", "Complimentary access until"],
  ] as const)
    test(`en ${lang} : « ${word} » et la date de fin, ni tarif ni échéance`, () => {
      const html = rendre(<Subscription trades={seedTrades} preview={sub} />, lang);
      const hero = texte(html.slice(html.indexOf("sub-hero"), html.indexOf("pw-card")));
      expect(hero).toContain(word);
      expect(hero).toContain(until);
      expect(hero).toContain("LUNEA");
      expect(hero).not.toMatch(/€|\/ an|year|Next billing|Prochaine échéance|TradeVault/);
    });

  test("un abonné mensuel par carte garde son prix et son échéance", () => {
    const paid = { ...sub, plan: "elite_monthly", source: "stripe" } as Sub;
    const t = texte(rendre(<Subscription trades={seedTrades} preview={paid} />, "fr"));
    expect(t).toContain("Prochaine échéance 1er septembre 2027");
    expect(t).toMatch(/\d+ €/);
  });
});

describe("le titre de l'onglet nomme la page et LUNEA", () => {
  test("en français et en anglais", () => {
    expect(pageTitle("journal", en)).toBe("Journal · LUNEA");
    expect(pageTitle("settings", { ...en, ...fr })).toBe("Réglages · LUNEA");
  });
  test("chaque page a un titre à elle", () => {
    expect(new Set(PAGES.map((p) => pageTitle(p, en))).size).toBe(PAGES.length);
  });
});

test("les dates des courbes suivent la langue du compte", () => {
  expect(formatAxisDate("2026-10-20", "fr")).toBe("20 oct.");
  expect(formatAxisDate("2026-10-20", "en")).toBe("Oct 20");
});
