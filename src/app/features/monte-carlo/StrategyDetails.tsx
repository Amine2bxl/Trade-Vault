import { fill } from "@/shared/plural";
import { useId, useMemo } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  Cell,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  ReferenceLine,
} from "recharts";
import { Kpi, InfoTip } from "@/shared/ui";
import { useT } from "@/app/i18n/LanguageContext";
import { formatMoney } from "@/shared/currency";
import { numericText } from "@/shared/ui/NumericText";
import { streakBins } from "./monteCarloViz";
import { AXIS_TICK, barMoneyScale, formatAxisMoney, tooltipStyle } from "@/app/trading/chartTheme";
import type { StrategyProjection } from "@/modules/probability/strategy";

const H_DISTRIB = "h-[180px]";
export function StrategyDetails({ result }: { result: StrategyProjection }) {
  const { t } = useT();
  const { config: c, model: m } = result;
  const hatch = `mcHatch-${useId().replace(/:/g, "")}`;
  const streaks = useMemo(() => streakBins(result.lossStreaks), [result]);
  const depth = useMemo(
    () => barMoneyScale(result.drawdownExceedance.map((p) => p.amount)),
    [result],
  );
  const lossProbability = result.maxDrawdowns.filter((v) => v >= c.lossLimit).length / result.runs;
  return (
    <div className="mc-deeper">
      <div className="mc-kpis mc-kpis-3">
        <Kpi
          label={t("lab.breakEvenWR")}
          value={
            result.breakEvenWinRate === null
              ? "—"
              : `${(result.breakEvenWinRate * 100).toFixed(1)}%`
          }
          adornment={<InfoTip text={t("lab.breakevenHelp")} />}
        />
        <Kpi
          label={t("analytics.profitFactor")}
          value={
            result.netProfitFactor === null
              ? result.netExpectancyR > 0
                ? "∞"
                : "—"
              : result.netProfitFactor.toFixed(2)
          }
          adornment={<InfoTip text={t("lab.pfHelp")} />}
        />
        <Kpi
          label={t("lab.mcPrecision")}
          value={`${(result.mcInterval95.low * 100).toFixed(2)}–${(result.mcInterval95.high * 100).toFixed(2)}%`}
          adornment={<InfoTip text={t("lab.precisionHelp")} />}
        />
      </div>
      <div className="mc-detail-charts">
        <section>
          <h4 className="mc-detail-title">{t("lab.streakDist")}</h4>
          <div className={H_DISTRIB}>
            <ResponsiveContainer debounce={100} width="100%" height="100%">
              <BarChart data={streaks} margin={{ left: 0, right: 10, top: 12, bottom: 0 }}>
                <defs>
                  <pattern
                    id={hatch}
                    width={4}
                    height={4}
                    patternUnits="userSpaceOnUse"
                    patternTransform="rotate(45)"
                  >
                    <rect width={4} height={4} className="mc-hatch-ground" />
                    <rect width={2} height={4} className="mc-hatch-line" />
                  </pattern>
                </defs>
                <CartesianGrid vertical={false} stroke="var(--tv-border)" />
                <XAxis
                  dataKey="label"
                  tick={AXIS_TICK}
                  tickLine={false}
                  axisLine={false}
                  minTickGap={6}
                />
                <YAxis
                  tick={AXIS_TICK}
                  tickLine={false}
                  axisLine={false}
                  width={35}
                  tickFormatter={(v) => `${v}%`}
                />
                <Tooltip
                  {...tooltipStyle}
                  cursor={{ fill: "rgb(255 255 255 / 0.05)" }}
                  labelFormatter={(v) => `${v} · ${t("lab.lossTrades")}`}
                  formatter={(v: number) => [`${v.toFixed(1)}%`, t("lab.paths")]}
                />
                <Bar dataKey="probability" radius={[3, 3, 0, 0]} isAnimationActive={false}>
                  {streaks.map((bin) => (
                    <Cell
                      key={bin.streak}
                      fill={bin.streak > result.longestStreak95 ? `url(#${hatch})` : "#c3c8cf"}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p className="mc-detail-note">
            {numericText(
              fill(t("lab.lossRunReading"), {
                n: Math.round(result.longestStreak95),
                r: formatMoney(c.risk * Math.round(result.longestStreak95)),
              }),
            )}
          </p>
        </section>
        <section>
          <h4 className="mc-detail-title">{t("lab.ddExceedance")}</h4>
          <div className={H_DISTRIB}>
            <ResponsiveContainer debounce={100} width="100%" height="100%">
              <AreaChart
                data={result.drawdownExceedance.map((p) => ({
                  ...p,
                  probability: p.probability * 100,
                }))}
                margin={{ left: 0, right: 10, top: 12, bottom: 0 }}
              >
                <CartesianGrid vertical={false} stroke="var(--tv-border)" />
                <XAxis
                  dataKey="amount"
                  type="number"
                  domain={depth.domain}
                  ticks={depth.ticks}
                  tick={AXIS_TICK}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(v) => formatAxisMoney(Number(v))}
                  minTickGap={20}
                />
                <YAxis
                  tick={AXIS_TICK}
                  tickLine={false}
                  axisLine={false}
                  width={35}
                  domain={[0, 100]}
                  tickFormatter={(v) => `${v}%`}
                />
                <Tooltip
                  {...tooltipStyle}
                  labelFormatter={(v) => formatMoney(Number(v))}
                  formatter={(v: number) => [`${v.toFixed(1)}%`, t("lab.exceeds")]}
                />
                <ReferenceLine x={c.lossLimit} stroke="var(--tv-chart-red)" strokeDasharray="3 3" />
                <Area
                  dataKey="probability"
                  type="linear"
                  stroke="#dfe3e7"
                  fill="#dfe3e7"
                  fillOpacity={0.08}
                  strokeWidth={2}
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <p className="mc-detail-note">
            {numericText(
              t("lab.ddReading")
                .replace("{p}", (lossProbability * 100).toFixed(1))
                .replace("{dd}", formatMoney(c.lossLimit)),
            )}
          </p>
        </section>
      </div>
      <div className="mc-explanations">
        <p>
          {numericText(
            t("lab.edgeReading")
              .replace("{w}", (m.metrics.winRate * 100).toFixed(1))
              .replace(
                "{b}",
                result.breakEvenWinRate === null ? "—" : (result.breakEvenWinRate * 100).toFixed(1),
              ),
          )}
        </p>
      </div>
    </div>
  );
}
