import { useMemo } from "react";
import type { Trade } from "@/app/types";
import { computeStats, formatShortDate } from "@/domain/tradeCalcs";
import { formatMoney } from "@/shared/currency";
import { useT } from "@/app/i18n/LanguageContext";
import EquityChart from "@/app/trading/EquityChart";
import { Card } from "@/shared/ui";

/**
 * LES ERREURS SUR LA COURBE.
 *
 * La même courbe que le tableau de bord, avec un losange sur chaque journée où
 * une erreur a été cochée : on voit où elles tombent dans le parcours. Au
 * survol, les erreurs et le P&L des trades concernés.
 *
 * Elle remplace un nuage de particules : beau, mais sans axe ni montant.
 */
export function MistakesCurve({ trades }: { trades: Trade[] }) {
  const { t, lang } = useT();
  const { equityCurve } = useMemo(() => computeStats(trades), [trades]);
  const marks = useMemo(() => {
    const byDate = new Map<string, { names: Set<string>; pnl: number }>();
    for (const tr of trades) {
      if (tr.mistakes.length === 0) continue;
      const day = byDate.get(tr.date) ?? { names: new Set<string>(), pnl: 0 };
      day.pnl += tr.pnl;
      for (const m of tr.mistakes) day.names.add(m);
      byDate.set(tr.date, day);
    }
    return new Map(
      [...byDate].map(([date, d]) => [date, { label: [...d.names].join(", "), pnl: d.pnl }]),
    );
  }, [trades]);

  if (equityCurve.length < 2) return null;

  return (
    <Card className="overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 pt-3.5 md:px-5">
        <h2 className="tv-title">{t("mistakes.curveTitle")}</h2>
        <span className="mst-legend">
          {marks.size > 0 ? (
            <>
              <i aria-hidden />
              {t("mistakes.curveFlagged")}
            </>
          ) : (
            t("mistakes.noMistakesGreat")
          )}
        </span>
      </header>
      <div className="mst-curve">
        <EquityChart data={equityCurve} legend={false} marks={marks} />
      </div>
      {/* Le survol n'existe pas pour un lecteur d'écran : la même liste, en texte. */}
      <ul className="sr-only">
        {[...marks].map(([date, m]) => (
          <li key={date}>
            {`${formatShortDate(date, lang)} · ${m.label} · ${formatMoney(m.pnl, { signed: true })}`}
          </li>
        ))}
      </ul>
    </Card>
  );
}
