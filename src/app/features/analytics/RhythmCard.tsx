import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useT } from "@/app/i18n/LanguageContext";
import type { Trade } from "@/domain/trade";
import type { TradeStats } from "@/app/types";
import { statsByHour } from "@/domain/quantStats";
import { formatMoney } from "@/shared/currency";
import { fill } from "@/shared/plural";
import { cn } from "@/shared/ui/cn";
import { weekdayNames } from "@/shared/weekday";
import { ChartCard, ChartEmpty } from "./ChartCard";
import { Segments } from "./Segments";
import { monthBuckets, rhythmRow, signedScale, type RhythmRow } from "./statsModel";

type View = "hour" | "day" | "month";

/** Rang d'un jour `getDay()` dans une semaine qui commence le lundi. */
const mondayFirst = (day: number) => (day + 6) % 7;

/**
 * LE RYTHME — heure d'entrée, jour ou mois : un seul graphique, trois angles.
 *
 * Le taux de réussite n'est pas une courbe sur un second axe : deux échelles
 * superposées inventent des croisements qui n'existent pas. Il est écrit sous
 * chaque colonne, avec son nombre de trades.
 */
export function RhythmCard({
  trades,
  stats,
  locale,
  footer,
}: {
  trades: Trade[];
  stats: TradeStats;
  locale: string;
  footer?: ReactNode;
}) {
  const { t } = useT();
  const [view, setView] = useState<View>("hour");

  const rows = useMemo<RhythmRow[]>(() => {
    if (view === "hour")
      return Object.entries(statsByHour(trades))
        .sort(([a], [b]) => Number(a) - Number(b))
        .map(([h, b]) => rhythmRow(h, `${h}h`, b));
    if (view === "day") {
      const names = weekdayNames(locale);
      return Object.entries(stats.pnlByDayOfWeek)
        .sort(([a], [b]) => mondayFirst(Number(a)) - mondayFirst(Number(b)))
        .map(([d, b]) => rhythmRow(d, names[Number(d)], b));
    }
    const month = new Intl.DateTimeFormat(locale, { month: "short" });
    return monthBuckets(trades).map(([key, b]) => {
      const [y, m] = key.split("-");
      return rhythmRow(key, `${month.format(new Date(2000, Number(m) - 1, 1))} '${y.slice(-2)}`, b);
    });
  }, [view, trades, stats.pnlByDayOfWeek, locale]);

  const title = {
    hour: t("analytics.byHour"),
    day: t("analytics.pnlWinRateByDay"),
    month: t("analytics.monthlyPerformance"),
  }[view];

  return (
    <ChartCard
      title={title}
      hint={view === "hour" ? t("analytics.byHourSub") : undefined}
      action={
        <Segments
          label={t("analytics.viewTiming")}
          value={view}
          options={[
            { value: "hour", label: t("analytics.segHour") },
            { value: "day", label: t("journal.filterDay") },
            { value: "month", label: t("analytics.heatMonth") },
          ]}
          onChange={setView}
        />
      }
    >
      {rows.length > 0 ? (
        <SignedColumns key={view} rows={rows} wide={view === "month"} />
      ) : (
        <ChartEmpty label={t("analytics.noData")} className="h-56" />
      )}
      {footer}
    </ChartCard>
  );
}

/** Gain plein au-dessus du zéro, perte hachurée en dessous. */
function SignedColumns({ rows, wide }: { rows: RhythmRow[]; wide: boolean }) {
  const { t } = useT();
  const [active, setActive] = useState<RhythmRow | null>(null);
  const { up, top } = signedScale(rows.map((r) => r.pnl));
  const line = (r: RhythmRow) =>
    [
      r.label,
      formatMoney(r.pnl, { signed: true }),
      fill(t("count.trades"), { n: r.trades }),
      `${t("analytics.winRateLabel")} ${r.winRate === null ? "—" : `${r.winRate}%`}`,
    ].join(" · ");

  /* Trois ans de mois ne tiennent pas au téléphone : on ouvre sur les derniers. */
  const box = useRef<HTMLOListElement>(null);
  useEffect(() => {
    if (wide && box.current) box.current.scrollLeft = box.current.scrollWidth;
  }, [wide, rows]);

  return (
    <>
      <p className="st-readout" aria-hidden>
        {active ? line(active) : `${t("journal.colPnl")} · ${t("analytics.winRateLabel")} · n`}
      </p>
      <ol
        ref={box}
        className={cn("st-cols", wide && "is-wide")}
        onPointerLeave={() => setActive(null)}
      >
        {rows.map((r) => {
          const size = (Math.abs(r.pnl) / top) * 100;
          const zero = up * 100;
          return (
            <li key={r.key} onPointerEnter={() => setActive(r)} onPointerDown={() => setActive(r)}>
              <span className="sr-only">{line(r)}</span>
              <span className="st-col" aria-hidden>
                <span className="st-col-zero" style={{ top: `${zero}%` }} />
                <span
                  className={cn("st-col-bar", r.pnl < 0 ? "is-loss" : "is-gain")}
                  style={{ top: `${r.pnl < 0 ? zero : zero - size}%`, height: `${size}%` }}
                />
                <span
                  className={cn("st-col-value tv-num", r.pnl < 0 && "is-loss")}
                  style={{ top: `${r.pnl < 0 ? zero + size : zero - size}%` }}
                >
                  {formatMoney(r.pnl, { signed: true, compact: true })}
                </span>
              </span>
              <span className="st-col-label" aria-hidden>
                {r.label}
              </span>
              <span className="st-col-rate tv-num" aria-hidden>
                {r.winRate === null ? "—" : `${r.winRate}%`}
              </span>
              <span className="st-col-count tv-num" aria-hidden>
                {r.trades}
              </span>
            </li>
          );
        })}
      </ol>
    </>
  );
}
