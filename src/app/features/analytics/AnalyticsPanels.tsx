import { fill } from "@/shared/plural";
import { useMemo } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { Trade } from "@/app/types";
import { formatMoney } from "@/shared/currency";
import { Card } from "@/shared/ui";
import { InfoTip } from "@/shared/ui/InfoTip";
import { cn } from "@/shared/ui/cn";
import { numericText } from "@/shared/ui/NumericText";
import { useT } from "@/app/i18n/LanguageContext";
import {
  AXIS_TICK,
  BAR_MAX,
  BAR_RADIUS,
  CHART_GREEN,
  CHART_RED,
  EQUITY_GRID,
  tooltipStyle,
  useChartAnimation,
} from "@/app/trading/chartTheme";
import { journalOutlook, OUTLOOK_MIN_TRADES, OUTLOOK_TRADES } from "@/modules/probability/outlook";
import { histogram } from "../monte-carlo/monteCarloViz";

/**
 * « TES 100 PROCHAINS TRADES » — le panneau de projection des Analyses.
 *
 * Il n'affiche que des résultats : « tes 100 prochains trades » (de
 * `journalOutlook`, le moteur Monte Carlo appliqué au journal). Aucune mécanique à l'écran — pas
 * de « trajectoires », de « tirages » ni de courbe de dépassement : un
 * histogramme et trois chiffres en clair.
 */

export function NextTradesPanel({
  trades,
  balance,
  className,
}: {
  trades: Trade[];
  balance: number;
  className?: string;
}) {
  const { t } = useT();
  const chartAnimation = useChartAnimation();
  const outlook = useMemo(() => journalOutlook(trades, balance), [trades, balance]);
  const view = useMemo(() => {
    if (!outlook) return null;
    const f = outlook.projection.finalPnl; // trié, du pire au meilleur
    const q = (p: number) => f[Math.min(f.length - 1, Math.floor(p * f.length))];
    const bins = histogram(f, Math.min(0, f[0]), Math.max(0, f.at(-1) ?? 0), 20).map((b) => ({
      ...b,
      share: (b.count / f.length) * 100,
    }));
    const dd = outlook.projection.maxDrawdowns;
    return {
      bins,
      median: q(0.5),
      lo: q(0.05),
      hi: q(0.95),
      lossChance: f.filter((v) => v < 0).length / f.length,
      ddChance: dd.filter((v) => v >= outlook.drawdownLimit).length / dd.length,
    };
  }, [outlook]);
  const realCount = trades.filter((x) => !x.isExample).length;
  const pct = (v: number) => `${(v * 100).toFixed(v > 0 && v < 0.01 ? 1 : 0)}%`;
  // Assez de trades mais aucun chiffre (capital hors des bornes du moteur,
  // issues non mesurables) : « pas assez de trades » serait faux. Le panneau
  // se retire plutôt que de mentir.
  if (!outlook && realCount >= OUTLOOK_MIN_TRADES) return null;

  return (
    <Card className={cn("p-3 md:p-4 animate-fade-in-up", className)}>
      <div className="mb-3 flex items-start justify-between gap-2">
        <h3 className="tv-title">
          {t("analytics.s.next100").replace("{n}", String(OUTLOOK_TRADES))}
        </h3>
        {outlook && <InfoTip text={fill(t("analytics.s.nextHow"), { n: outlook.sample })} />}
      </div>
      {outlook && view ? (
        <>
          <div className="ana-chart">
            <ResponsiveContainer debounce={100} width="100%" height="100%">
              <BarChart data={view.bins} margin={{ left: 0, right: 6, top: 6, bottom: 0 }}>
                <CartesianGrid {...EQUITY_GRID} />
                <XAxis
                  dataKey="center"
                  tick={AXIS_TICK}
                  tickLine={false}
                  axisLine={false}
                  minTickGap={64}
                  tickFormatter={(v) => formatMoney(v, { compact: true })}
                />
                <YAxis hide />
                <Tooltip
                  {...tooltipStyle}
                  labelFormatter={(v) => formatMoney(Number(v))}
                  formatter={(v: number) => [`${v.toFixed(1)}%`, t("analytics.s.chance")]}
                />
                <Bar dataKey="share" radius={BAR_RADIUS} maxBarSize={BAR_MAX} {...chartAnimation}>
                  {view.bins.map((b, i) => (
                    <Cell key={i} fill={b.center < 0 ? CHART_RED : CHART_GREEN} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="dash-month-stats ana-next-stats">
            <span>
              <small className="tv-label">{t("analytics.s.typical")}</small>
              <b
                className="tv-figure"
                // La couleur en style : la règle `.dash-month-stats b` (hors couche)
                // l'emporterait sur une classe utilitaire.
                style={{ color: view.median >= 0 ? CHART_GREEN : CHART_RED }}
              >
                {formatMoney(view.median, { whole: true, signed: true })}
              </b>
            </span>
            <span>
              <small className="tv-label">{t("analytics.s.range")}</small>
              <b className="tv-figure">
                {numericText(
                  `${formatMoney(view.lo, { whole: true, signed: true })} → ${formatMoney(view.hi, { whole: true, signed: true })}`,
                )}
              </b>
            </span>
            <span>
              <small className="tv-label">{t("analytics.s.lossChance")}</small>
              <b className="tv-figure">{pct(view.lossChance)}</b>
            </span>
            <span>
              <small className="tv-label">
                {t("analytics.s.ddChance").replace(
                  "{dd}",
                  formatMoney(outlook.drawdownLimit, { whole: true, compact: true }),
                )}
              </small>
              <b className="tv-figure">{pct(view.ddChance)}</b>
            </span>
          </div>
        </>
      ) : (
        <div className="ana-empty">
          <p className="tv-prose">
            {numericText(
              t("analytics.ob.notEnough")
                .replace("{n}", String(OUTLOOK_MIN_TRADES))
                .replace("{have}", String(realCount)),
            )}
          </p>
        </div>
      )}
    </Card>
  );
}
