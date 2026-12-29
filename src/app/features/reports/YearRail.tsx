import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Plus } from "@/shared/ui/icons";
import { cn } from "@/shared/ui/cn";
import { fill } from "@/shared/plural";
import { formatMoney } from "@/shared/currency";
import { formatPnl } from "@/domain/tradeCalcs";
import { useT } from "@/app/i18n/LanguageContext";
import { railMonths, railYears, type RailMonth } from "./reportModel";

const monthName = (month: string, locale: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" }).format(
    new Date(`${month}-01T12:00:00Z`),
  );

/**
 * L'année en douze mois : le seul choix de période de la page.
 *
 * Un mois avec rapport s'ouvre, un mois clos sans rapport se génère d'un appui.
 * Il remplace le sélecteur « précédent · mois · suivant » et la liste séparée
 * des rapports à générer.
 */
export function YearRail({
  reports,
  missing,
  tradesByMonth,
  value,
  busy,
  locale,
  onOpen,
  onGenerate,
}: {
  reports: { month: string; live: boolean; pnl: number; trades: number }[];
  missing: string[];
  tradesByMonth: ReadonlyMap<string, number>;
  value: string | null;
  busy: boolean;
  locale: string;
  onOpen: (month: string) => void;
  onGenerate: (month: string) => void;
}) {
  const { t } = useT();
  const years = useMemo(
    () => railYears([...reports.map((r) => r.month), ...missing]),
    [reports, missing],
  );
  const shown = Number((value ?? missing[0] ?? "").slice(0, 4)) || years[years.length - 1];
  const [year, setYear] = useState(shown);
  useEffect(() => setYear(shown), [shown]);

  const months = useMemo(
    () => railMonths(year, reports, missing, tradesByMonth),
    [year, reports, missing, tradesByMonth],
  );
  const at = years.indexOf(year);

  const tile = (m: RailMonth) => {
    const short = monthName(m.month, locale, { month: "short" });
    const full = monthName(m.month, locale, { month: "long", year: "numeric" });
    if (m.state === "empty")
      return (
        <span className="rs-month is-empty" aria-hidden>
          <span className="rs-month-name">{short}</span>
        </span>
      );
    const count = fill(t("count.trades"), { n: m.trades });
    if (m.state === "missing")
      return (
        <button
          type="button"
          className="rs-month is-missing"
          disabled={busy}
          onClick={() => onGenerate(m.month)}
          title={t("reports.generateOne")}
          aria-label={`${t("reports.generateOne")} · ${full} · ${count}`}
        >
          <span className="rs-month-name">{short}</span>
          <span className="rs-month-add">
            <Plus className="h-3.5 w-3.5" aria-hidden />
            <span className="rs-month-count">{count}</span>
          </span>
        </button>
      );
    const pnl = m.pnl ?? 0;
    const live = m.state === "live";
    return (
      <button
        type="button"
        className={cn("rs-month", live && "is-live")}
        aria-current={m.month === value ? "true" : undefined}
        onClick={() => onOpen(m.month)}
        aria-label={[
          full,
          ...(live ? [t("reports.inProgress")] : []),
          ...(m.trades > 0 ? [formatPnl(pnl)] : []),
          count,
        ].join(" · ")}
      >
        <span className="rs-month-name">{short}</span>
        <span
          className={cn(
            "tv-figure rs-month-pnl",
            m.trades > 0 && pnl > 0 && "is-gain",
            m.trades > 0 && pnl < 0 && "is-loss",
          )}
        >
          {m.trades === 0 ? "—" : formatMoney(pnl, { signed: true, compact: true })}
        </span>
      </button>
    );
  };

  return (
    <nav className="rs-rail rp-screen-only" aria-label={t("reports.pickMonth")}>
      <div className="rs-rail-year">
        {years.length > 1 && (
          <button
            type="button"
            onClick={() => setYear(years[at - 1])}
            disabled={at <= 0}
            aria-label={String(years[at - 1] ?? year)}
          >
            <ChevronLeft className="h-4 w-4" aria-hidden />
          </button>
        )}
        <span className="tv-figure">{year}</span>
        {years.length > 1 && (
          <button
            type="button"
            onClick={() => setYear(years[at + 1])}
            disabled={at >= years.length - 1}
            aria-label={String(years[at + 1] ?? year)}
          >
            <ChevronRight className="h-4 w-4" aria-hidden />
          </button>
        )}
      </div>
      <ol className="rs-rail-months">
        {months.map((m) => (
          <li key={m.month}>{tile(m)}</li>
        ))}
      </ol>
    </nav>
  );
}
