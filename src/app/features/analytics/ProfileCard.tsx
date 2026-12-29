import { useState } from "react";
import { useT } from "@/app/i18n/LanguageContext";
import type { TradeStats } from "@/app/types";
import type { QuantStats } from "@/domain/quantStats";
import { Disclosure, Graduation } from "@/shared/ui";
import { ChartCard } from "./ChartCard";
import { Cell } from "./StatsResult";

/**
 * LE PROFIL — trois règles graduées au lieu d'un radar : on compare des
 * longueurs sur une même base, et le repère dit le niveau à passer. Le taux de
 * réussite, le facteur de profit et le R moyen sont déjà en tête de page.
 */
export function ProfileCard({ stats, quant }: { stats: TradeStats; quant: QuantStats }) {
  const { t } = useT();
  const [more, setMore] = useState(false);
  const payoff = stats.payoffRatio;
  const consistency = quant.consistencyScore;

  return (
    <ChartCard title={t("analytics.radarTitle")} hint={t("analytics.profileSub")}>
      <div className="st-profile">
        <Cell
          label={t("quant.payoff")}
          info={t("quant.infoPayoff")}
          value={payoff === null ? "—" : payoff.toFixed(2)}
          sub={<span>{t("analytics.s.winLossSizeSub")}</span>}
        >
          <Graduation value={payoff === null ? 0 : payoff / 3} mark={1 / 3} title="1.00" />
        </Cell>
        <Cell
          label={t("quant.consistency")}
          info={t("quant.infoConsistency")}
          value={consistency === null ? "—" : `${consistency.toFixed(0)}/100`}
          sub={
            <span>
              {quant.bestDayShare === null
                ? "—"
                : `${t("quant.bestDay")} ${(quant.bestDayShare * 100).toFixed(0)}%`}
            </span>
          }
        >
          <Graduation
            value={consistency === null ? 0 : consistency / 100}
            mark={0.6}
            title="60/100"
          />
        </Cell>
        <Cell label={t("analytics.radarClean")} value={`${Math.round(quant.cleanTrades * 100)}%`}>
          <Graduation value={quant.cleanTrades} />
        </Cell>
      </div>
      {/* Mesures d'appoint, repliées : elles demandent d'être comprises avant
          d'être suivies, et l'une d'elles parle de taille de position. */}
      <Disclosure
        title={t("analytics.moreMeasures")}
        open={more}
        onChange={setMore}
        className="mt-3"
      >
        <div className="st-more">
          <Cell
            label={t("quant.recovery")}
            info={t("quant.infoRecovery")}
            value={
              quant.recoveryDays === null
                ? "—"
                : quant.recoveryDays === -1
                  ? t("quant.inDrawdown")
                  : `${quant.recoveryDays} ${t("quant.daysShort")}`
            }
            sub={<span>{t("quant.recoverySub")}</span>}
          />
          <Cell
            label="Kelly"
            info={t("quant.infoKelly")}
            value={quant.kelly === null ? "—" : `${(quant.kelly * 100).toFixed(1)}%`}
            sub={<span>{t("quant.kellyHint")}</span>}
          />
        </div>
      </Disclosure>
    </ChartCard>
  );
}
