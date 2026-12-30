import { useMemo, useState, type CSSProperties } from "react";
import { cn } from "@/shared/ui/cn";
import { fill } from "@/shared/plural";
import { formatPnl } from "@/domain/tradeCalcs";
import { useMoneyDisplay } from "@/shared/currency";
import { useT } from "@/app/i18n/LanguageContext";
import { dayScale, type DayCell, type WeekCell } from "./reportModel";

/**
 * Le mois jour par jour : une colonne par jour, au-dessus du zéro pour un gain,
 * hachurée en dessous pour une perte, et le total de chaque semaine au pied.
 * Sans détail fiable (`detail={false}`), il ne reste que les totaux du rapport.
 */
export function MonthDays({
  weeks,
  detail,
  locale,
}: {
  weeks: WeekCell[];
  detail: boolean;
  locale: string;
}) {
  const { t } = useT();
  const moneyDisplay = useMoneyDisplay();
  const [day, setDay] = useState<DayCell | null>(null);
  const { zero, perCent } = useMemo(() => dayScale(weeks), [weeks]);
  const label = useMemo(() => {
    const format = new Intl.DateTimeFormat(locale, {
      weekday: "short",
      day: "numeric",
      month: "long",
    });
    return (d: DayCell) =>
      `${format.format(new Date(`${d.date}T12:00:00`))} · ${formatPnl(d.pnl)} · ${fill(t("count.trades"), { n: d.trades })}`;
  }, [locale, t, moneyDisplay]);

  return (
    <>
      {detail && (
        <p className="tv-figure rs-readout rp-screen-only" aria-hidden>
          {day ? label(day) : " "}
        </p>
      )}
      <ol
        className="rs-weeks"
        style={{ "--rs-zero": `${zero}%` } as CSSProperties}
        onPointerLeave={() => setDay(null)}
      >
        {weeks.map((w) => (
          <li key={w.week} className={cn("rs-week", w.trades === 0 && "is-empty")}>
            {detail && (
              <ul className="rs-days">
                {w.days.map((d) => (
                  <li
                    key={d.date}
                    className="rs-day"
                    aria-hidden={d.trades === 0 || undefined}
                    onPointerEnter={() => setDay(d.trades > 0 ? d : null)}
                  >
                    {d.trades > 0 && (
                      <>
                        <span
                          className={cn("rs-day-bar", d.pnl < 0 ? "is-loss" : "is-gain")}
                          style={{ height: `${Math.max(1.5, Math.abs(d.pnl) * perCent)}%` }}
                          aria-hidden
                        />
                        <span className="sr-only">{label(d)}</span>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}
            <div className="rs-week-foot">
              <span className="tv-label">
                {t("reports.week")} {w.week}
              </span>
              <span
                className={cn(
                  "tv-figure rs-week-pnl",
                  w.trades === 0 ? "is-empty" : w.pnl > 0 ? "rp-pos" : w.pnl < 0 && "rp-neg",
                )}
              >
                {w.trades === 0 ? "—" : formatPnl(w.pnl)}
              </span>
              <span className="tv-row-label">{fill(t("count.trades"), { n: w.trades })}</span>
            </div>
          </li>
        ))}
      </ol>
    </>
  );
}
