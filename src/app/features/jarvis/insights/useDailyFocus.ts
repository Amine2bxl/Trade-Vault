import { useMemo } from "react";
import type { Trade } from "@/app/types";
import { useT } from "@/app/i18n/LanguageContext";
import { intlLocale } from "@/app/i18n/locale";
import { openTrades } from "@/app/utils/navigate";
import { formatMoney, useMoneyDisplay } from "@/shared/currency";
import { fill } from "@/shared/plural";
import { weekdayNames } from "@/shared/weekday";
import { contextQuestions, dailyFocus, type ContextQuestion, type DailyFocus } from "./dailyFocus";

type T = ReturnType<typeof useT>["t"];

function focusText(f: DailyFocus, t: T): string {
  const money = (v: number) => formatMoney(v, { signed: true });
  switch (f.kind) {
    case "risk_after_loss":
      return fill(t("focus.riskAfterLoss"), { n: f.n, pct: f.driftPct });
    case "overtrading":
      return fill(t("focus.overtrading"), {
        k: f.threshold,
        n: f.n,
        busy: money(f.avgBusy),
        calm: money(f.avgCalm),
        max: f.threshold - 1,
      });
    case "costliest_mistake":
      return fill(t("focus.mistake"), { mistake: f.mistake, n: f.n, pnl: money(f.pnl) });
  }
}

/** Le point du jour, écrit dans la langue de l'app, et l'accès à ses trades. */
export function useDailyFocus(trades: readonly Trade[]) {
  const { t } = useT();
  const moneyDisplay = useMoneyDisplay();
  return useMemo(() => {
    const focus = dailyFocus(trades);
    if (!focus) return null;
    return { text: focusText(focus, t), n: focus.n, open: () => openTrades(focus.filter) };
  }, [trades, t, moneyDisplay]);
}

function questionText(q: ContextQuestion, t: T, locale: string): string {
  switch (q.kind) {
    case "risk_after_loss":
      return t("focus.qRisk");
    case "overtrading":
      return fill(t("focus.qBusy"), { k: q.threshold });
    case "costliest_mistake":
      return fill(t("focus.qMistake"), { mistake: q.mistake });
    case "setup":
      return fill(t("focus.qSetup"), { setup: q.setup });
    case "weekday":
      return fill(t("focus.qDay"), { day: weekdayNames(locale, "long")[q.day] });
    case "recent_form":
      return t("focus.qForm");
    case "last_day":
      return t("focus.qLastDay");
  }
}

export function useContextQuestions(trades: readonly Trade[]): string[] {
  const { t, lang } = useT();
  return useMemo(
    () => contextQuestions(trades).map((q) => questionText(q, t, intlLocale(lang))),
    [trades, t, lang],
  );
}
