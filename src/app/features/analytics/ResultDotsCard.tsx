import { useMemo, useState } from "react";
import { useT } from "@/app/i18n/LanguageContext";
import type { Trade } from "@/domain/trade";
import type { TradeStats } from "@/app/types";
import { formatPct } from "@/domain/tradeCalcs";
import { formatMoney } from "@/shared/currency";
import { fill } from "@/shared/plural";
import { cn } from "@/shared/ui/cn";
import { ChartCard, ChartEmpty } from "./ChartCard";
import { resultDots, type DotColumn } from "./statsModel";

/**
 * CHAQUE TRADE EST UN POINT — pertes creuses à gauche du zéro, gains pleins à
 * droite. On voit d'un coup la forme du résultat : des pertes serrées, des
 * gains étalés, et la perte qui dépasse les autres.
 *
 * Une colonne est UN élément peint par un dégradé répété : mille trades ne
 * font pas mille nœuds.
 */
export function ResultDotsCard({ trades, stats }: { trades: Trade[]; stats: TradeStats }) {
  const { t } = useT();
  const { columns, perDot, rows } = useMemo(() => resultDots(trades), [trades]);
  const [active, setActive] = useState<DotColumn | null>(null);

  const money = (v: number) => formatMoney(v, { signed: true });
  const rangeOf = (c: DotColumn) => {
    if (c.side === 0) return t("common.be");
    const [near, far] = [money(c.from), money(c.to)];
    // Au bord ouvert, seule la borne la plus proche du zéro est vraie.
    if (c.open) return c.side > 0 ? `> ${near}` : `< ${near}`;
    return c.side > 0 ? `${near} → ${far}` : `${far} → ${near}`;
  };
  const line = (c: DotColumn) => `${rangeOf(c)} · ${fill(t("count.trades"), { n: c.count })}`;

  const groups = [
    { side: -1, label: t("common.loss"), n: stats.losses },
    { side: 0, label: t("common.be"), n: stats.breakEven },
    { side: 1, label: t("common.win"), n: stats.wins },
  ].filter((g) => g.side !== 0 || g.n > 0);
  const first = columns[0];
  const last = columns.at(-1);
  const edge = (c: DotColumn) =>
    `${c.open ? (c.side > 0 ? "> " : "< ") : ""}${formatMoney(c.open ? c.from : c.to, { signed: true, compact: true })}`;

  return (
    <ChartCard title={t("analytics.everyTrade")} hint={t("analytics.dotsHint")} className="st-dots">
      {columns.length === 0 ? (
        <ChartEmpty label={t("analytics.noData")} />
      ) : (
        <>
          <dl className="st-dots-key">
            {groups.map((g) => (
              <div key={g.side}>
                <dt>
                  <span className={cn("st-dot", SIDE[g.side])} aria-hidden />
                  {g.label}
                </dt>
                <dd className="tv-figure">
                  {g.n}
                  <span>{formatPct(g.n / stats.totalTrades)}</span>
                </dd>
              </div>
            ))}
          </dl>
          <p className="st-readout" aria-hidden>
            {active
              ? line(active)
              : perDot > 1
                ? t("analytics.dotsPer").replace("{n}", String(perDot))
                : ""}
          </p>
          <div className="st-dots-plot" aria-hidden onPointerLeave={() => setActive(null)}>
            {columns.map((c) => {
              const dots = Math.ceil(c.count / perDot);
              return (
                <span
                  key={`${c.side}${c.from}`}
                  className={cn("st-dots-col", c.side > 0 && c.from === 0 && "is-first-win")}
                  style={{ aspectRatio: `1 / ${rows}` }}
                  onPointerEnter={() => setActive(c)}
                  onPointerDown={() => setActive(c)}
                >
                  {dots > 0 && (
                    <span
                      className={SIDE[c.side]}
                      style={{
                        height: `${(dots / rows) * 100}%`,
                        backgroundSize: `100% ${100 / dots}%`,
                      }}
                    />
                  )}
                </span>
              );
            })}
          </div>
          <div className="st-dots-axis tv-num" aria-hidden>
            <span>{first && first.side < 0 ? edge(first) : ""}</span>
            <span>{last && last.side > 0 ? edge(last) : ""}</span>
          </div>
          <ul className="sr-only">
            {columns
              .filter((c) => c.count > 0)
              .map((c) => (
                <li key={`${c.side}${c.from}`}>{line(c)}</li>
              ))}
          </ul>
        </>
      )}
    </ChartCard>
  );
}

const SIDE: Record<number, string> = { [-1]: "is-loss", 0: "is-flat", 1: "is-gain" };
