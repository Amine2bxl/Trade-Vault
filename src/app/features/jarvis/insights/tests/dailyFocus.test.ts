import { describe, expect, test } from "bun:test";
import { applyFilter } from "@/app/trading/tradeFilter";
import { contextQuestions, dailyFocus, MAX_QUESTIONS } from "../dailyFocus";
import {
  costliestMistakeTrader,
  disciplineStreakTrader,
  makeTrade,
  normalTrader,
  overtradingTrader,
  riskAfterLossTrader,
  thinJournal,
} from "./fixtures";

/** Le jour du dernier trade : la fenêtre de 90 jours couvre tout le journal d'essai. */
const last = (trades: { date: string }[]) =>
  trades
    .map((t) => t.date)
    .sort()
    .at(-1)!;

describe("le point du jour", () => {
  for (const [kind, build] of [
    ["risk_after_loss", riskAfterLossTrader],
    ["overtrading", overtradingTrader],
    ["costliest_mistake", costliestMistakeTrader],
  ] as const) {
    test(`${kind} : le nombre annoncé est celui des trades que le lien ouvre`, () => {
      const trades = build();
      const focus = dailyFocus(trades, last(trades));
      expect(focus?.kind).toBe(kind);
      expect(applyFilter(trades, focus!.filter)).toHaveLength(focus!.n);
    });
  }

  test("rien à corriger : ni constat positif, ni conclusion sur peu de trades", () => {
    for (const trades of [thinJournal(), normalTrader(), disciplineStreakTrader(), []]) {
      expect(dailyFocus(trades, trades.length ? last(trades) : "2026-05-01")).toBeNull();
    }
  });

  test("une habitude de plus de 90 jours n'est plus celle d'aujourd'hui", () => {
    const trades = costliestMistakeTrader();
    expect(dailyFocus(trades, "2026-12-01")).toBeNull();
    expect(contextQuestions(trades, "2026-12-01")).toEqual([]);
  });

  test("un trade daté du futur ne compte pas", () => {
    const trades = costliestMistakeTrader();
    const focus = dailyFocus(
      [...trades, makeTrade("2027-01-01", -5000, { mistakes: ["FOMO entry"] })],
      last(trades),
    );
    expect(focus?.kind === "costliest_mistake" && focus.pnl).toBe(-1000);
  });
});

describe("les questions de la page vide de Jarvis", () => {
  test("trois au plus, la fuite principale d'abord", () => {
    const trades = overtradingTrader();
    const questions = contextQuestions(trades, last(trades));
    expect(questions.length).toBeLessThanOrEqual(MAX_QUESTIONS);
    expect(questions[0].kind).toBe("overtrading");
  });

  test("peu de trades : seulement ce qu'on peut demander", () => {
    const trades = thinJournal();
    expect(contextQuestions(trades, last(trades))).toEqual([{ kind: "last_day" }]);
  });

  test("aucun trade, aucune question", () => {
    expect(contextQuestions([], "2026-05-01")).toEqual([]);
  });
});
