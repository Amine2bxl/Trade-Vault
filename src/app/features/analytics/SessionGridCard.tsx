import { Fragment, useMemo } from "react";
import { useT } from "@/app/i18n/LanguageContext";
import type { Trade } from "@/domain/trade";
import { hasUnverifiedEtTime, type TradingSession } from "@/domain/quantStats";
import { formatPnl } from "@/domain/tradeCalcs";
import { formatMoney } from "@/shared/currency";
import { fill } from "@/shared/plural";
import { cn } from "@/shared/ui/cn";
import { weekdayNames } from "@/shared/weekday";
import { ChartCard } from "./ChartCard";
import { sessionGrid, weekDaysWith } from "./statsModel";

const SESSIONS: TradingSession[] = ["london", "newyork", "asia"];

/** Session × jour. Une case vide reste un simple point : elle ne pèse pas
 *  autant qu'une case qui porte un résultat. */
export function SessionGridCard({ trades, locale }: { trades: Trade[]; locale: string }) {
  const { t } = useT();
  const grid = useMemo(() => sessionGrid(trades), [trades]);
  const names = useMemo(() => weekdayNames(locale), [locale]);
  const days = weekDaysWith(grid.byDay);
  // L'heure d'un broker ou d'un CSV non relu ne peut pas être supposée à New York.
  const unverified = useMemo(() => trades.filter(hasUnverifiedEtTime).length, [trades]);

  return (
    <ChartCard
      title={t("analytics.heatmap")}
      hint={t("analytics.heatmapSub")}
      className="st-sessions"
    >
      <div
        className="st-grid"
        style={{ gridTemplateColumns: `auto repeat(${days.length}, minmax(0, 1fr))` }}
      >
        <span />
        {days.map((d) => (
          <span key={d} className="st-grid-day">
            {names[d]}
          </span>
        ))}
        {SESSIONS.map((s) => (
          <Fragment key={s}>
            <span className="st-grid-session">{t(`session.${s}` as never)}</span>
            {days.map((d) => {
              const cell = grid.cells[`${s}-${d}`];
              if (!cell) return <span key={d} className="st-grid-cell is-empty" aria-hidden />;
              const strength = 0.08 + (grid.top > 0 ? Math.abs(cell.pnl) / grid.top : 0) * 0.4;
              const hue = cell.pnl >= 0 ? "green" : "red";
              return (
                <span
                  key={d}
                  className={cn("st-grid-cell", cell.pnl < 0 && "is-loss")}
                  title={`${formatPnl(cell.pnl)} · ${fill(t("count.trades"), { n: cell.count })}`}
                  style={{ backgroundColor: `rgb(var(--tv-chart-${hue}-rgb) / ${strength})` }}
                >
                  {/* Une case fait ~50px sur téléphone : le montant compact y
                      tient, le détail exact reste dans l'infobulle. */}
                  <b className="tv-num md:hidden">
                    {formatMoney(cell.pnl, { signed: true, compact: true })}
                  </b>
                  <b className="tv-num hidden md:inline">
                    {formatMoney(cell.pnl, { signed: true, whole: true })}
                  </b>
                  <span className="tv-num">{cell.count}</span>
                </span>
              );
            })}
          </Fragment>
        ))}
      </div>
      {unverified > 0 && (
        <p className="tv-hint mt-3" role="status">
          {t("analytics.timeZoneUnverified")} ({unverified})
        </p>
      )}
    </ChartCard>
  );
}
