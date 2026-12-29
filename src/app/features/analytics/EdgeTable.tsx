import { useMemo, useState, type ReactNode } from "react";
import { RBar } from "@/app/trading/RBar";
import { useT } from "@/app/i18n/LanguageContext";
import { openTrades } from "@/app/utils/navigate";
import { marketOf } from "@/domain/futuresContracts";
import type { Trade } from "@/domain/trade";
import { formatPct, formatPnl } from "@/domain/tradeCalcs";
import { Button } from "@/shared/ui";
import { cn } from "@/shared/ui/cn";
import { ChartCard } from "./ChartCard";
import { Segments } from "./Segments";
import { edgeRows, sortEdgeRows, type EdgeRow, type EdgeSort } from "./statsModel";

type Dimension = "setup" | "market" | "direction";

const KEY_OF: Record<Dimension, (trade: Trade) => string | null> = {
  setup: (trade) => trade.strategy,
  market: (trade) => marketOf(trade.symbol),
  direction: (trade) => trade.direction,
};

/** Au-delà, la suite s'ouvre à la demande : un journal peut porter 40 marchés. */
const VISIBLE = 8;

/**
 * D'OÙ VIENT LE P&L — un seul tableau, trois angles : setup, marché, sens.
 *
 * Il remplace un tableau et deux graphiques qui répétaient les mêmes sommes.
 * La barre se lit de part et d'autre du zéro, sur une échelle commune ; un
 * clic sur une colonne trie.
 */
export function EdgeTable({ trades, footer }: { trades: Trade[]; footer?: ReactNode }) {
  const { t } = useT();
  const [dimension, setDimension] = useState<Dimension>("setup");
  const [sort, setSort] = useState<EdgeSort>("pnl");
  const [open, setOpen] = useState(false);
  const rows = useMemo(() => edgeRows(trades, KEY_OF[dimension]), [trades, dimension]);
  const sorted = useMemo(() => sortEdgeRows(rows, sort), [rows, sort]);
  const top = Math.max(0, ...rows.map((r) => Math.abs(r.pnl)));

  const nameOf = (key: string) =>
    dimension !== "direction"
      ? key
      : key === "long"
        ? t("common.long")
        : key === "short"
          ? t("common.short")
          : t("common.be");
  /* Le marché regroupe plusieurs contrats (NQH6, NQM6) que le filtre du
     Journal distingue : pas de lien, plutôt qu'une liste incomplète. */
  const openRow = (key: string) => {
    if (key === "—" || dimension === "market") return null;
    return () =>
      openTrades(
        dimension === "setup" ? { strategy: key } : { direction: key as "long" | "short" | "be" },
      );
  };

  const dimensions = [
    { value: "setup", label: t("analytics.setupCol") },
    { value: "market", label: t("analytics.dimMarket") },
    { value: "direction", label: t("trade.direction") },
  ] as const;
  const columns: { id: EdgeSort; label: string; wide?: boolean }[] = [
    { id: "count", label: t("stats.trades") },
    { id: "winRate", label: t("analytics.wrCol") },
    { id: "expectancy", label: t("quant.expectancy"), wide: true },
    { id: "profitFactor", label: "PF", wide: true },
    { id: "avgR", label: t("dashboard.avgRR"), wide: true },
    { id: "pnl", label: t("journal.colPnl") },
  ];
  const text: Record<EdgeSort, (row: EdgeRow) => string> = {
    count: (r) => String(r.count),
    winRate: (r) => (r.winRate === null ? "—" : formatPct(r.winRate)),
    expectancy: (r) => formatPnl(r.expectancy),
    profitFactor: (r) => (r.profitFactor === null ? "—" : r.profitFactor.toFixed(2)),
    avgR: (r) => (r.avgR === null ? "—" : `${r.avgR >= 0 ? "+" : ""}${r.avgR.toFixed(2)}R`),
    pnl: (r) => formatPnl(r.pnl),
  };

  return (
    <ChartCard
      title={t("analytics.sources")}
      className="st-edge"
      action={
        <Segments
          label={t("analytics.sources")}
          value={dimension}
          options={dimensions}
          onChange={(v) => {
            setDimension(v);
            setOpen(false);
          }}
        />
      }
    >
      <table className="st-table">
        <thead>
          <tr>
            <th scope="col">{dimensions.find((d) => d.value === dimension)!.label}</th>
            <th scope="col" className="st-wide" aria-hidden />
            {columns.map((c) => (
              <th
                key={c.id}
                scope="col"
                className={cn("st-num", c.wide && "st-wide")}
                aria-sort={sort === c.id ? "descending" : undefined}
              >
                <button type="button" onClick={() => setSort(c.id)}>
                  {c.label}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {(open ? sorted : sorted.slice(0, VISIBLE)).map((row) => {
            const name = nameOf(row.key);
            const go = openRow(row.key);
            return (
              <tr key={row.key}>
                <th scope="row">
                  {go ? (
                    <button
                      type="button"
                      onClick={go}
                      className="st-name"
                      title={t("links.tradesWith").replace("{v}", name)}
                    >
                      {name}
                    </button>
                  ) : (
                    <span className="st-name" title={name}>
                      {name}
                    </span>
                  )}
                  <RBar r={row.pnl} max={top} className="st-bar-narrow" />
                </th>
                <td className="st-wide st-bar-cell" aria-hidden>
                  <RBar r={row.pnl} max={top} />
                </td>
                {columns.map((c) => (
                  <td
                    key={c.id}
                    className={cn(
                      "tv-num st-num",
                      c.wide && "st-wide",
                      c.id === "pnl" && cn("st-pnl", row.pnl >= 0 ? "rp-pos" : "rp-neg"),
                    )}
                  >
                    {text[c.id](row)}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
      {sorted.length > VISIBLE && (
        <Button variant="ghost" size="sm" className="mt-2" onClick={() => setOpen(!open)}>
          {open ? t("common.showLess") : `${t("common.more")} (${sorted.length - VISIBLE})`}
        </Button>
      )}
      {footer}
    </ChartCard>
  );
}
