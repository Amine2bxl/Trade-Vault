import { Suspense, lazy, useMemo } from "react";
import type { Trade } from "@/app/types";
import { computeStats, formatPct } from "@/domain/tradeCalcs";
import { formatMoney } from "@/shared/currency";
import { useT } from "@/app/i18n/LanguageContext";
import { Kpi } from "@/shared/ui";

/* Le moteur en particules (WebGL) part dans son propre morceau. */
const ParticleEquityCurve = lazy(() =>
  import("@/shared/ui/particle/ParticleEquityCurve").then((m) => ({
    default: m.ParticleEquityCurve,
  })),
);

/**
 * LA COURBE, AU BAS DES ERREURS.
 *
 * Après la carte des erreurs, le trader voit où elles l'ont mené : sa courbe
 * d'equity en poussière (les creux sous le plus haut virent au rouge), puis
 * cinq chiffres lus dans le moteur de calcul — rien n'est recalculé ici.
 *
 * Les montants gardent leurs couleurs de P&L ; les ratios et les comptes
 * sont à l'encre blanche.
 */
export function MistakesCurve({ trades }: { trades: Trade[] }) {
  const { t } = useT();
  const stats = useMemo(() => computeStats(trades), [trades]);
  // Le point de départ (0) d'abord : la courbe part du compte vierge.
  const values = useMemo(() => [0, ...stats.equityCurve.map((p) => p.equity)], [stats.equityCurve]);

  if (values.length < 3) return null;

  const pnlTone = stats.totalPnl >= 0 ? "pos" : "neg";

  return (
    <section className="tv-mistakes-curve dash-arrive" aria-labelledby="mistakes-curve-title">
      <header className="tv-section-head">
        <h2 id="mistakes-curve-title" className="tv-section-title">
          {t("mistakes.curveTitle")}
        </h2>
        <p className="tv-section-sub">{t("mistakes.curveSub")}</p>
      </header>

      <div className="tv-mistakes-curve-stage" aria-hidden>
        <Suspense fallback={null}>
          <ParticleEquityCurve values={values} grid={false} className="relative h-full w-full" />
        </Suspense>
      </div>

      <div className="tv-mistakes-curve-metrics">
        <Kpi
          label={t("dashboard.netPnl")}
          value={formatMoney(stats.totalPnl, { signed: true })}
          hint={`${stats.totalTrades} ${t("common.trades")}`}
          tone={pnlTone}
        />
        <Kpi label={t("stats.winRate")} value={formatPct(stats.winRate)} tone="neutral" />
        <Kpi
          label={t("dashboard.profitFactor")}
          value={stats.profitFactor === null ? "—" : stats.profitFactor.toFixed(2)}
          tone="neutral"
        />
        <Kpi
          label={t("dashboard.maxDrawdown")}
          value={stats.maxDrawdown > 0 ? formatMoney(-stats.maxDrawdown) : "—"}
          tone={stats.maxDrawdown > 0 ? "neg" : "neutral"}
        />
        <Kpi label={t("stats.trades")} value={String(stats.totalTrades)} tone="neutral" />
      </div>
    </section>
  );
}
