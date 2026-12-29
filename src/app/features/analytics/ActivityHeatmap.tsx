import { fill } from "@/shared/plural";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Trade } from "@/app/types";
import { Card } from "@/shared/ui";
import { cn } from "@/shared/ui/cn";
import { useT } from "@/app/i18n/LanguageContext";
import { formatMoney } from "@/shared/currency";
import { ChevronLeft, ChevronRight } from "@/shared/ui/icons";
import { weekdayNamesFromMonday } from "@/shared/weekday";

/**
 * LA HEATMAP D'ACTIVITÉ — le P&L de chaque jour, façon calendrier de
 * contributions.
 *
 * Deux vues, une seule composante : l'ANNÉE (une colonne par semaine, comme
 * le calendrier annuel) et le MOIS (le mois choisi, en cases plus grandes
 * avec le montant du jour). Le passage de l'une à l'autre est un simple
 * `fade-in` de l'entrée autorisée (`--tv-dur-2`), pas un effet de plus.
 *
 * La teinte est celle du P&L : vert gain, rouge perte, gris jour sans trade.
 * L'intensité suit l'ampleur du jour, mise à l'échelle sur la plus forte
 * journée de l'historique pour que la même couleur veuille dire la même chose
 * dans les deux vues.
 */

interface DayCell {
  date: string;
  pnl: number;
  count: number;
}

const MONDAY = (d: Date) => (d.getDay() + 6) % 7;
const pad2 = (n: number) => String(n).padStart(2, "0");
const isoDay = (y: number, m: number, d: number) => `${y}-${pad2(m + 1)}-${pad2(d)}`;

function alphaFor(pnl: number, maxAbs: number): number {
  if (pnl === 0) return 0;
  const r = Math.min(1, Math.abs(pnl) / maxAbs);
  const level = r < 0.25 ? 1 : r < 0.5 ? 2 : r < 0.75 ? 3 : 4;
  return [0, 0.2, 0.42, 0.65, 0.9][level];
}

function cellBackground(cell: DayCell | null, maxAbs: number): string {
  if (!cell || cell.count === 0) return "rgb(255 255 255 / 0.045)";
  if (cell.pnl === 0) return "rgb(255 255 255 / 0.12)";
  const a = alphaFor(cell.pnl, maxAbs);
  return cell.pnl > 0 ? `rgb(var(--tv-chart-green-rgb) / ${a})` : lossHatch(a);
}

/** Un jour perdant est hachuré : il se distingue d'un gain sans la couleur. */
const lossHatch = (a: number) =>
  `repeating-linear-gradient(135deg, rgb(var(--tv-chart-red-rgb) / ${a}) 0 2px, rgb(var(--tv-chart-red-rgb) / ${a * 0.35}) 2px 4px)`;

export function ActivityHeatmap({
  trades,
  locale,
  className,
}: {
  trades: Trade[];
  locale: string;
  className?: string;
}) {
  const { t } = useT();
  const byDate = useMemo(() => {
    const map = new Map<string, DayCell>();
    for (const tr of trades) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(tr.date)) continue;
      const cur = map.get(tr.date);
      if (cur) {
        cur.pnl += tr.pnl;
        cur.count += 1;
      } else {
        map.set(tr.date, { date: tr.date, pnl: tr.pnl, count: 1 });
      }
    }
    return map;
  }, [trades]);

  const latest = useMemo(() => {
    let max = "";
    for (const d of byDate.keys()) if (d > max) max = d;
    if (!max) return null;
    return { year: Number(max.slice(0, 4)), month: Number(max.slice(5, 7)) - 1 };
  }, [byDate]);

  const [view, setView] = useState<"year" | "month">("year");
  const [year, setYear] = useState(latest?.year ?? new Date().getFullYear());
  const [month, setMonth] = useState(latest?.month ?? new Date().getMonth());
  const [hover, setHover] = useState<DayCell | null>(null);

  const maxAbs = useMemo(() => {
    let m = 1;
    for (const c of byDate.values()) m = Math.max(m, Math.abs(c.pnl));
    return m;
  }, [byDate]);

  const monthFmt = useMemo(() => new Intl.DateTimeFormat(locale, { month: "short" }), [locale]);
  const monthLongFmt = useMemo(
    () => new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }),
    [locale],
  );
  const dayFmt = useMemo(
    () => new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric" }),
    [locale],
  );
  const weekdayShort = useMemo(() => weekdayNamesFromMonday(locale), [locale]);

  /* ── L'ANNÉE — une colonne par semaine, lundi en haut ─────────────────── */
  const yearWeeks = useMemo(() => {
    const weeks: (DayCell | null)[][] = [];
    let cur: (DayCell | null)[] = Array(7).fill(null);
    const jan1 = new Date(year, 0, 1);
    const pad = MONDAY(jan1);
    for (let i = 0; i < pad; i++) cur[i] = null;
    const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    const daysInYear = leap ? 366 : 365;
    for (let d = 1; d <= daysInYear; d++) {
      const date = new Date(year, 0, d);
      const key = isoDay(date.getFullYear(), date.getMonth(), date.getDate());
      cur[MONDAY(date)] = byDate.get(key) ?? { date: key, pnl: 0, count: 0 };
      if (MONDAY(date) === 6 || d === daysInYear) {
        weeks.push(cur);
        cur = Array(7).fill(null);
      }
    }
    return weeks;
  }, [year, byDate]);

  const monthLabels = useMemo(() => {
    const out: { week: number; label: string }[] = [];
    if (!yearWeeks.length) return out;
    for (let m = 0; m < 12; m++) {
      const first = new Date(year, m, 1);
      const wi = yearWeeks.findIndex((w) => w.some((c) => c && c.date === isoDay(year, m, 1)));
      if (wi < 0) continue;
      if (out.length && wi - out[out.length - 1].week < 3) continue;
      out.push({ week: wi, label: monthFmt.format(first) });
    }
    return out;
  }, [yearWeeks, year, monthFmt]);

  const yearSummary = useMemo(() => {
    let pnl = 0;
    let days = 0;
    for (const c of byDate.values()) {
      if (!c.date.startsWith(`${year}-`)) continue;
      pnl += c.pnl;
      days += 1;
    }
    return { pnl, days };
  }, [byDate, year]);

  /* ── LE MOIS — un calendrier de sept colonnes ─────────────────────────── */
  const monthWeeks = useMemo(() => {
    const weeks: (DayCell | null)[][] = [];
    const first = new Date(year, month, 1);
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    let cur: (DayCell | null)[] = Array(7).fill(null);
    for (let i = 0; i < MONDAY(first); i++) cur[i] = null;
    for (let d = 1; d <= daysInMonth; d++) {
      const date = new Date(year, month, d);
      const key = isoDay(year, month, d);
      cur[MONDAY(date)] = byDate.get(key) ?? { date: key, pnl: 0, count: 0 };
      if (MONDAY(date) === 6 || d === daysInMonth) {
        weeks.push(cur);
        cur = Array(7).fill(null);
      }
    }
    return weeks;
  }, [year, month, byDate]);

  const monthSummary = useMemo(() => {
    const prefix = `${year}-${pad2(month + 1)}-`;
    let pnl = 0;
    let days = 0;
    for (const c of byDate.values()) {
      if (!c.date.startsWith(prefix)) continue;
      pnl += c.pnl;
      days += 1;
    }
    return { pnl, days };
  }, [byDate, year, month]);

  const step = (dir: -1 | 1) => {
    setHover(null);
    if (view === "year") {
      setYear((y) => y + dir);
      return;
    }
    let nextMonth = month + dir;
    let nextYear = year;
    if (nextMonth < 0) {
      nextMonth = 11;
      nextYear -= 1;
    } else if (nextMonth > 11) {
      nextMonth = 0;
      nextYear += 1;
    }
    setMonth(nextMonth);
    setYear(nextYear);
  };

  /* Sur téléphone l'année déborde : elle s'ouvre sur les dernières semaines
     tradées, pas sur un mois de janvier vide. */
  const yearScroll = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = yearScroll.current;
    if (!el || view !== "year" || latest?.year !== year) return;
    const week = Math.ceil((latest.month + 1) * 4.4);
    el.scrollLeft = Math.max(0, 28 + week * 14 - el.clientWidth);
  }, [view, year, latest]);

  const summary = view === "year" ? yearSummary : monthSummary;
  const periodLabel =
    view === "year" ? String(year) : monthLongFmt.format(new Date(year, month, 1));

  return (
    <Card className={cn("flex flex-col p-3 md:p-4", className)}>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="min-w-0">
          <h3 className="tv-title">{t("analytics.activity")}</h3>
        </div>
        <div
          role="tablist"
          aria-label={t("analytics.activity")}
          className="flex shrink-0 items-center gap-0.5 rounded-full border border-[var(--tv-border)] bg-white/[0.02] p-0.5"
        >
          {(["month", "year"] as const).map((v) => {
            const active = view === v;
            return (
              <button
                key={v}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setHover(null);
                  setView(v);
                }}
                className={cn(
                  "rounded-full px-3 py-1 text-[11px] font-semibold transition-colors duration-150",
                  active ? "bg-white/[0.10] text-white" : "text-slate-500 hover:text-slate-300",
                )}
              >
                {v === "month" ? t("analytics.heatMonth") : t("analytics.heatYear")}
              </button>
            );
          })}
        </div>
      </div>

      <div className="mb-2 flex min-h-[20px] flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <p className="tv-row-label min-w-0 truncate">
          {hover ? (
            <>
              <span className="tv-num text-slate-300">
                {dayFmt.format(new Date(`${hover.date}T12:00:00`))}
              </span>
              {hover.count > 0 && (
                <>
                  <span className="text-slate-600"> · </span>
                  <span
                    className={cn(
                      "tv-figure",
                      hover.pnl > 0
                        ? "text-[var(--tv-chart-green)]"
                        : hover.pnl < 0
                          ? "text-[var(--tv-chart-red)]"
                          : "text-slate-300",
                    )}
                  >
                    {formatMoney(hover.pnl, { signed: true })}
                  </span>
                  <span className="text-slate-600"> · </span>
                  {fill(t("count.trades"), { n: hover.count })}
                </>
              )}
            </>
          ) : (
            <span className="tv-num">{fill(t("analytics.heatDays"), { n: summary.days })}</span>
          )}
        </p>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            aria-label={t("analytics.heatPrev")}
            onClick={() => step(-1)}
            className="flex h-6 w-6 items-center justify-center rounded-full border border-[var(--tv-border)] text-slate-400 transition-colors hover:border-[var(--tv-border-strong)] hover:text-white"
          >
            <ChevronLeft className="h-3.5 w-3.5" aria-hidden />
          </button>
          <span className="tv-num min-w-[88px] text-center text-[11px] font-semibold text-slate-300">
            {periodLabel}
          </span>
          <button
            type="button"
            aria-label={t("analytics.heatNext")}
            onClick={() => step(1)}
            className="flex h-6 w-6 items-center justify-center rounded-full border border-[var(--tv-border)] text-slate-400 transition-colors hover:border-[var(--tv-border-strong)] hover:text-white"
          >
            <ChevronRight className="h-3.5 w-3.5" aria-hidden />
          </button>
        </div>
      </div>

      {/* Le passage d'une vue à l'autre : l'entrée autorisée, 180 ms. */}
      <div key={view} className="my-auto animate-fade-in" onMouseLeave={() => setHover(null)}>
        {view === "year" ? (
          <div ref={yearScroll} className="overflow-x-auto pb-1">
            <div className="inline-block min-w-max">
              {/* Cases et étiquettes en pixels, pas en rem : l'app réduit la taille
                  de base, et « sept. » se posait au-dessus d'octobre. */}
              <div className="flex" style={{ paddingLeft: 28 }}>
                <div className="relative h-4" style={{ width: yearWeeks.length * 14 }} aria-hidden>
                  {monthLabels.map((m) => (
                    <span
                      key={m.label + m.week}
                      className="absolute top-0 text-[10px] font-medium text-slate-500"
                      style={{ left: m.week * 14 }}
                    >
                      {m.label}
                    </span>
                  ))}
                </div>
              </div>
              <div className="flex gap-[2px]">
                <div className="flex w-[26px] flex-col gap-[2px] pr-1" aria-hidden>
                  {[0, 1, 2, 3, 4, 5, 6].map((i) => (
                    <span key={i} className="h-[12px] text-[10px] leading-[12px] text-slate-500">
                      {i === 0 || i === 2 || i === 4 ? weekdayShort[i] : ""}
                    </span>
                  ))}
                </div>
                {yearWeeks.map((week, wi) => (
                  <div key={wi} className="flex flex-col gap-[2px]">
                    {week.map((cell, di) => (
                      <span
                        key={di}
                        onMouseEnter={() => cell && setHover(cell)}
                        title={
                          cell && cell.count > 0
                            ? `${dayFmt.format(new Date(`${cell.date}T12:00:00`))} · ${formatMoney(cell.pnl, { signed: true })} · ${fill(t("count.trades"), { n: cell.count })}`
                            : cell
                              ? dayFmt.format(new Date(`${cell.date}T12:00:00`))
                              : undefined
                        }
                        className="h-[12px] w-[12px] rounded-[3px]"
                        style={{ background: cell ? cellBackground(cell, maxAbs) : "transparent" }}
                      />
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div>
            <div className="mb-1 grid grid-cols-7 gap-1.5">
              {weekdayShort.map((w, i) => (
                <span key={i} className="text-center text-[10px] font-medium text-slate-500">
                  {w}
                </span>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-1.5">
              {monthWeeks.flat().map((cell, i) => {
                if (!cell) return <span key={i} className="h-12 rounded-lg" aria-hidden />;
                const dayNum = Number(cell.date.slice(8, 10));
                const traded = cell.count > 0;
                return (
                  <div
                    key={i}
                    onMouseEnter={() => setHover(cell)}
                    title={
                      traded
                        ? `${dayFmt.format(new Date(`${cell.date}T12:00:00`))} · ${formatMoney(cell.pnl, { signed: true })} · ${fill(t("count.trades"), { n: cell.count })}`
                        : dayFmt.format(new Date(`${cell.date}T12:00:00`))
                    }
                    className="flex h-12 flex-col justify-between rounded-lg p-1.5"
                    style={{ background: cellBackground(cell, maxAbs) }}
                  >
                    <span
                      className={cn(
                        "tv-num text-[10px] leading-none",
                        traded ? "text-white/80" : "text-slate-500",
                      )}
                    >
                      {dayNum}
                    </span>
                    {traded && (
                      <span
                        // La case porte déjà la couleur du résultat : le montant
                        // reste en blanc, sinon du vert s'écrit sur du vert.
                        className="tv-figure tv-figure-secondary truncate text-[10px] leading-none text-white"
                      >
                        {formatMoney(cell.pnl, { signed: true, compact: true })}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
        <div className="flex items-center gap-1.5" aria-hidden>
          <span className="text-[10px] text-slate-500">{t("analytics.heatLess")}</span>
          {[
            "rgb(255 255 255 / 0.045)",
            "rgb(var(--tv-chart-green-rgb) / 0.2)",
            "rgb(var(--tv-chart-green-rgb) / 0.42)",
            "rgb(var(--tv-chart-green-rgb) / 0.65)",
            "rgb(var(--tv-chart-green-rgb) / 0.9)",
          ].map((bg, i) => (
            <span key={i} className="h-2.5 w-2.5 rounded-[2px]" style={{ background: bg }} />
          ))}
          <span className="text-[10px] text-slate-500">{t("analytics.heatMore")}</span>
          <span className="ml-2 flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-[2px]" style={{ background: lossHatch(0.9) }} />
            <span className="text-[10px] text-slate-500">{t("analytics.heatLoss")}</span>
          </span>
        </div>
        <span className="tv-figure tv-figure-secondary text-[11px] text-slate-400">
          {fill(t("analytics.heatDays"), { n: summary.days })}
          {summary.days > 0 && (
            <>
              {" · "}
              <span
                className={
                  summary.pnl > 0
                    ? "text-[var(--tv-chart-green)]"
                    : summary.pnl < 0
                      ? "text-[var(--tv-chart-red)]"
                      : "text-slate-300"
                }
              >
                {formatMoney(summary.pnl, { signed: true })}
              </span>
            </>
          )}
        </span>
      </div>
    </Card>
  );
}
