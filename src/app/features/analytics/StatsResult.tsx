import type { ReactNode } from "react";
import EquityChart from "@/app/trading/EquityChart";
import { useT } from "@/app/i18n/LanguageContext";
import type { TradeStats } from "@/app/types";
import { MIN_BUCKET_SAMPLE, type QuantStats } from "@/domain/quantStats";
import { formatPct, formatPnl, formatWinRate } from "@/domain/tradeCalcs";
import { formatMoney } from "@/shared/currency";
import { fill } from "@/shared/plural";
import { Graduation, InfoTip } from "@/shared/ui";
import { cn } from "@/shared/ui/cn";
import { TrendingDown, TrendingUp } from "@/shared/ui/icons";

/**
 * LE RÉSULTAT — une seule feuille : combien, comment on y est arrivé, et les
 * six mesures qui l'expliquent. Trois d'entre elles ont un seuil à passer, et
 * la règle graduée le montre ; les trois autres sont des montants.
 */
export function StatsResult({ stats, quant }: { stats: TradeStats; quant: QuantStats }) {
  const { t } = useT();
  /* Un taux de réussite ne se juge pas seul : à gain moyen 2,5 fois la perte
     moyenne, 29 % suffisent à ne rien perdre. Trades décidés seulement, comme
     le taux affiché au-dessus. */
  const breakEvenRate =
    stats.payoffRatio !== null && stats.wins + stats.losses >= MIN_BUCKET_SAMPLE
      ? 1 / (1 + stats.payoffRatio)
      : null;
  const counts = [
    fill(t("count.wins"), { n: stats.wins }),
    fill(t("count.losses"), { n: stats.losses }),
    ...(stats.breakEven > 0 ? [fill(t("count.flat"), { n: stats.breakEven })] : []),
  ].join(" · ");
  const falling = quant.expectancy < 0;

  return (
    <section
      className="ins-block st-result animate-fade-in-up"
      aria-label={t("analytics.ob.netPnl")}
    >
      <header className="st-result-head">
        <p className="ins-read-meta">
          <span>{t("analytics.ob.netPnl")}</span>
          <span aria-hidden>·</span>
          <span className="tv-num">
            {fill(t("analytics.ob.nTrades"), { n: stats.totalTrades })}
          </span>
        </p>
        <p className="ins-read-row">
          <span className="tv-figure ins-figure">{formatPnl(stats.totalPnl)}</span>
          {stats.totalTrades > 0 && (
            /* La flèche et le signe disent le sens ; la couleur le répète. */
            <span
              className={cn("ins-delta", falling ? "is-loss" : "is-gain")}
              title={t("quant.expectancy")}
            >
              {falling ? (
                <TrendingDown className="h-3.5 w-3.5" aria-hidden />
              ) : (
                <TrendingUp className="h-3.5 w-3.5" aria-hidden />
              )}
              <span className="sr-only">{t("quant.expectancy")}</span>
              <span className="tv-figure">{formatPnl(quant.expectancy)}</span>
              <span>{t("analytics.ob.perTrade")}</span>
              {quant.expectancyR !== null && (
                <span className="tv-figure">
                  {`· ${quant.expectancyR >= 0 ? "+" : ""}${quant.expectancyR.toFixed(2)}R`}
                </span>
              )}
            </span>
          )}
        </p>
      </header>

      <div className="st-result-chart chart-draw">
        {stats.equityCurve.length > 0 ? (
          <EquityChart data={stats.equityCurve} legend={false} underwater />
        ) : (
          <div className="st-empty">{t("analytics.noData")}</div>
        )}
      </div>

      <div className="st-strip">
        <Cell
          label={t("analytics.profitFactor")}
          value={stats.profitFactor === null ? "—" : stats.profitFactor.toFixed(2)}
          sub={
            <>
              {stats.profitFactor !== null && (
                <span>
                  {fill(t("analytics.s.pfPlain"), {
                    won: formatMoney(stats.profitFactor),
                    lost: formatMoney(1, { whole: true }),
                  })}
                </span>
              )}
              <span className="tv-num">
                {formatPnl(stats.grossProfit)} / {formatPnl(-stats.grossLoss)}
              </span>
            </>
          }
        >
          <Graduation
            value={stats.profitFactor === null ? 0 : stats.profitFactor / 3}
            mark={1 / 3}
            title="1.00"
          />
        </Cell>
        <Cell
          label={stats.breakEven > 0 ? t("analytics.winRateExclBe") : t("analytics.winRateLabel")}
          value={formatWinRate(stats)}
          sub={
            <>
              <span>{counts}</span>
              {breakEvenRate !== null && (
                <span title={t("analytics.s.breakEvenHint")}>
                  {fill(t("analytics.s.breakEvenAt"), { pct: formatPct(breakEvenRate) })}
                </span>
              )}
            </>
          }
        >
          <Graduation value={stats.winRate} mark={breakEvenRate} />
        </Cell>
        <Cell
          label={t("dashboard.avgRR")}
          info={t("quant.infoAvgRR")}
          value={stats.avgRR === null ? "—" : `${stats.avgRR.toFixed(2)}R`}
          // Le n du R moyen n'est pas celui de la période : seuls les trades au
          // risque initial connu le portent.
          sub={
            <span>
              {fill(t("quant.rSample"), { n: stats.rSampleSize, total: stats.totalTrades })}
            </span>
          }
        >
          {/* De −1 R à +2 R : un R moyen négatif reste sous le repère. */}
          <Graduation
            value={stats.avgRR === null ? 0 : (stats.avgRR + 1) / 3}
            mark={1 / 3}
            title="0 R"
          />
        </Cell>
        <Cell
          label={t("analytics.ob.avgWin")}
          info={t("quant.infoAvgWin")}
          value={stats.wins > 0 ? formatPnl(stats.avgWin) : "—"}
          tone="rp-pos"
          sub={
            <span>
              {stats.avgWinR !== null
                ? `+${stats.avgWinR.toFixed(2)}R`
                : fill(t("count.wins"), { n: stats.wins })}
            </span>
          }
        />
        <Cell
          label={t("analytics.ob.avgLoss")}
          info={t("quant.infoAvgLoss")}
          value={stats.losses > 0 ? formatPnl(stats.avgLoss) : "—"}
          tone="rp-neg"
          sub={
            <span>
              {stats.avgLossR !== null
                ? `${stats.avgLossR.toFixed(2)}R`
                : fill(t("count.losses"), { n: stats.losses })}
            </span>
          }
        />
        <Cell
          label={t("analytics.ob.maxDd")}
          info={t("quant.infoMaxDd")}
          value={formatMoney(stats.maxDrawdown, { whole: true })}
          sub={<span>{t("quant.maxDdSub")}</span>}
        />
      </div>
    </section>
  );
}

/** Une mesure : son nom, son chiffre, sa règle si elle a un seuil, son origine. */
export function Cell({
  label,
  info,
  value,
  tone,
  sub,
  children,
}: {
  label: string;
  info?: string;
  value: string;
  tone?: string;
  sub?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="st-cell">
      <span className="st-cell-label">
        <span className="tv-label">{label}</span>
        {info && <InfoTip text={info} />}
      </span>
      <span className={cn("tv-figure ins-cell-value", value !== "—" && tone)}>{value}</span>
      {children}
      {sub && <span className="st-cell-sub">{sub}</span>}
    </div>
  );
}
