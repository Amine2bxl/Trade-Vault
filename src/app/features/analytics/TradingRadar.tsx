import { useMemo } from "react";
import {
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
} from "recharts";
import { Card, InfoTip } from "@/shared/ui";
import { cn } from "@/shared/ui/cn";
import { useT } from "@/app/i18n/LanguageContext";
import type { TradeStats } from "@/app/types";
import type { QuantStats } from "@/domain/quantStats";
import { formatPct } from "@/domain/tradeCalcs";
import { useChartAnimation } from "@/app/trading/chartTheme";

/**
 * LE PROFIL DE TRADING — un radar hexagonal, six axes.
 *
 * Chaque axe est une note de 0 à 100 calculée à partir d'un indicateur déjà
 * connu de la page : taux de réussite, profit factor, ratio gain/perte, R
 * moyen, régularité, part de trades sans erreur. La valeur réelle est écrite
 * sous chaque axe — le dessin ne remplace pas le chiffre, il le rend lisible
 * d'un coup d'œil. Aucun nouvel indicateur n'est inventé ici.
 */

interface RadarRow {
  key: string;
  label: string;
  value: string;
  score: number;
  hint?: string;
}

const clamp = (v: number) => Math.max(0, Math.min(100, v));

export function TradingRadar({
  stats,
  quant,
  payoffRatio,
  className,
}: {
  stats: TradeStats;
  quant: QuantStats;
  payoffRatio: number | null;
  className?: string;
}) {
  const { t } = useT();
  const chartAnimation = useChartAnimation();

  const rows = useMemo<RadarRow[]>(() => {
    const decided = stats.wins + stats.losses;
    const wr = decided > 0 ? stats.winRate : null;
    const pf = stats.profitFactor;
    const avgR = stats.avgRR;
    const consistency = quant.consistencyScore;
    const clean = quant.cleanTrades * 100;
    return [
      {
        key: "winRate",
        label: t("analytics.winRateLabel"),
        value: wr === null ? "—" : formatPct(wr),
        score: wr === null ? 0 : clamp(wr * 100),
      },
      {
        key: "profitFactor",
        label: t("analytics.profitFactor"),
        value: pf === null ? "—" : pf.toFixed(2),
        score: pf === null ? 0 : clamp((pf / 3) * 100),
      },
      {
        key: "payoff",
        label: t("quant.payoff"),
        value: payoffRatio === null ? "—" : payoffRatio.toFixed(2),
        score: payoffRatio === null ? 0 : clamp((payoffRatio / 3) * 100),
      },
      {
        key: "avgR",
        label: t("dashboard.avgRR"),
        value: avgR === null ? "—" : `${avgR >= 0 ? "+" : ""}${avgR.toFixed(2)}R`,
        score: avgR === null ? 0 : clamp(((avgR + 1) / 2.5) * 100),
      },
      {
        key: "consistency",
        label: t("quant.consistency"),
        value: consistency === null ? "—" : `${consistency.toFixed(0)}/100`,
        score: consistency === null ? 0 : clamp(consistency),
      },
      {
        key: "clean",
        label: t("analytics.radarClean"),
        value: `${Math.round(clean)}%`,
        score: clamp(clean),
      },
    ];
  }, [stats, quant, payoffRatio, t]);

  const summary = rows.map((r) => `${r.label} ${r.value}`).join(", ");

  return (
    <Card className={cn("flex flex-col p-3 md:p-4", className)}>
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
        <div className="min-w-0">
          <h3 className="tv-title flex items-center gap-1.5">
            {t("analytics.radarTitle")}
            <InfoTip text={t("analytics.radarSub")} />
          </h3>
        </div>
        <span className="flex shrink-0 items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-white" aria-hidden />
          <span className="text-[11px] text-slate-500">{t("analytics.radarYou")}</span>
        </span>
      </div>

      <div className="h-64 w-full" role="img" aria-label={summary}>
        <ResponsiveContainer debounce={100} width="100%" height="100%">
          <RadarChart cx="50%" cy="52%" outerRadius="60%" data={rows}>
            <PolarGrid gridType="polygon" stroke="rgba(255,255,255,0.10)" />
            <PolarAngleAxis
              dataKey="label"
              tickLine={false}
              axisLine={false}
              tick={(props: {
                x?: number;
                y?: number;
                cx?: number;
                cy?: number;
                index?: number;
              }) => <RadarTick {...props} rows={rows} />}
            />
            <PolarRadiusAxis domain={[0, 100]} tick={false} axisLine={false} tickCount={5} />
            <Radar
              dataKey="score"
              {...chartAnimation}
              stroke="var(--tv-highlight)"
              strokeWidth={1.5}
              fill="rgba(255,255,255,0.10)"
              fillOpacity={1}
              dot={{ r: 2.5, fill: "var(--tv-highlight)", strokeWidth: 0 }}
            />
          </RadarChart>
        </ResponsiveContainer>
      </div>
    </Card>
  );
}

function RadarTick({
  x = 0,
  y = 0,
  cx = 0,
  cy = 0,
  index = 0,
  rows,
}: {
  x?: number;
  y?: number;
  cx?: number;
  cy?: number;
  index?: number;
  rows: RadarRow[];
}) {
  const row = rows[index];
  if (!row) return null;
  const dxFromCenter = x - cx;
  const side = Math.abs(dxFromCenter) > 14;
  const anchor = !side ? "middle" : dxFromCenter > 0 ? "start" : "end";
  const dx = !side ? 0 : dxFromCenter > 0 ? 6 : -6;
  const dy = y < cy - 8 ? -6 : y > cy + 8 ? 12 : 4;
  return (
    <g>
      <text
        x={x + dx}
        y={y + dy}
        textAnchor={anchor}
        fill="var(--tv-text-secondary)"
        style={{ fontSize: 11 }}
      >
        {row.label}
      </text>
      <text
        x={x + dx}
        y={y + dy + 13}
        textAnchor={anchor}
        fill="var(--tv-text-primary)"
        style={{ fontSize: 12, fontWeight: 600, fontFamily: "var(--font-figure)" }}
      >
        {row.value}
      </text>
    </g>
  );
}
