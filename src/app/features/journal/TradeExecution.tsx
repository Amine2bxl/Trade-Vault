import { useEffect, useState } from "react";
import { useAuth } from "@/app/contexts/AuthContext";
import { useT } from "@/app/i18n/LanguageContext";
import type { TKey } from "@/app/i18n/translations";
import { saveExecutionOverride, type ExecutionOverride } from "@/app/store/tradeIntel";
import type {
  ComplianceAssessment,
  ComplianceVerdict,
  Deviation,
  ExecutionAssessment,
  ExecutionVerdict,
  RuleCheck,
} from "@/modules/discipline";
import { cn } from "@/shared/ui/cn";
import { VERDICT_KEYS } from "./executionLabels";
import { formatMoney } from "@/shared/currency";

/**
 * L'EXÉCUTION, À CÔTÉ DU RÉSULTAT - jamais mélangée avec lui.
 *
 * Le verdict vient du moteur (`modules/discipline/execution`) ; chaque écart
 * dit d'où il vient (observé, déclaré, à confirmer). Le trader peut corriger
 * le verdict : la correction est enregistrée comme telle, le calcul reste
 * visible dans les écarts.
 *
 * Présentation à plat (D-062) : un verdict en texte et point de couleur, pas
 * de pastille encadrée ; une seule phrase d'explication au lieu de deux.
 */

const DEVIATION_KEYS: Record<Deviation["kind"], TKey> = {
  direction: "exec.dev.direction",
  extra: "exec.dev.extra",
  observation: "exec.dev.observation",
  entry_outside_zone: "exec.dev.entryOutsideZone",
  stop_beyond_plan: "exec.dev.stopBeyondPlan",
  over_risk: "exec.dev.overRisk",
  mistake: "exec.dev.mistake",
  plan_not_respected: "exec.dev.planNotRespected",
  reflection_reason: "exec.dev.reflectionReason",
  early_exit: "exec.dev.earlyExit",
};

const VERDICT_TEXT: Record<ExecutionVerdict, string> = {
  good_execution: "text-[var(--tv-highlight)]",
  bad_execution: "text-red-300",
  unknown: "text-slate-400",
};

const COMPLIANCE_TEXT: Record<ComplianceVerdict, string> = {
  respected: "text-[var(--tv-highlight)]",
  partial: "text-amber-300",
  violated: "text-red-300",
  undetermined: "text-slate-400",
};

export function TradeExecution({
  tradeId,
  assessment,
  label = true,
}: {
  tradeId: string;
  /** `null` pendant le chargement du plan du jour. */
  assessment: (ExecutionAssessment & { compliance?: ComplianceAssessment }) | null;
  label?: boolean;
}) {
  const { t } = useT();
  const { user } = useAuth();
  // Correction optimiste : affichée tout de suite, retirée si la base refuse.
  const [pending, setPending] = useState<{ value: ExecutionOverride | null } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setPending(null);
    setFailed(false);
  }, [tradeId, assessment]);
  if (!assessment) return null;

  const detailText = (d: Deviation): string => {
    if (d.detail == null) return "";
    if (d.kind === "reflection_reason") return t(`trade.reason.${d.detail}` as TKey);
    if (d.kind === "over_risk") return formatMoney(Number(d.detail));
    return d.detail;
  };
  const manual = pending ? pending.value !== null : assessment.source === "manual";
  const verdict: ExecutionVerdict = pending?.value ?? assessment.verdict;
  const correct = async (value: ExecutionOverride | null) => {
    if (!user) return;
    setPending({ value });
    setFailed(false);
    const ok = await saveExecutionOverride(user.id, tradeId, value, null);
    if (!ok) {
      setPending(null);
      setFailed(true);
    }
  };

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        {label && <span className="tv-label text-slate-500">{t("exec.title")}</span>}
        <span className="ml-auto flex items-center gap-1">
          {(["good_execution", "bad_execution"] as const).map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={manual && verdict === v}
              onClick={() => void correct(manual && verdict === v ? null : v)}
              className="tv-tdetail-action"
            >
              {t(v === "good_execution" ? "exec.markGood" : "exec.markBad")}
            </button>
          ))}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
        <span className={cn("tv-tdetail-verdict", VERDICT_TEXT[verdict])}>
          <span className="tv-tdetail-dot" aria-hidden />
          {t(VERDICT_KEYS[verdict])}
        </span>
        {manual && <span className="text-[11px] text-slate-500">{t("exec.manual")}</span>}
      </div>
      {assessment.deviations.length > 0 ? (
        <ul className="space-y-1.5 pl-3">
          {assessment.deviations.map((d, i) => (
            <li
              key={i}
              className={cn(
                "text-xs leading-relaxed",
                d.certainty === "to_confirm" ? "text-amber-300" : "text-slate-300",
              )}
            >
              {t(DEVIATION_KEYS[d.kind]).replace("{v}", detailText(d))}
            </li>
          ))}
        </ul>
      ) : verdict === "unknown" ? (
        <p className="text-xs text-slate-500">{t("exec.unknownHint")}</p>
      ) : null}
      {failed && <p className="text-xs text-red-400">{t("exec.overrideFailed")}</p>}
      {assessment.compliance && <TradeCompliance compliance={assessment.compliance} />}
    </div>
  );
}

/**
 * Le plan, règle par règle : seules les règles que le plan pose sont listées.
 * Une règle enfreinte propose sa catégorie d'erreur ; une règle sans donnée
 * est « non vérifiable », jamais devinée. La phrase « pas assez de données »
 * n'est dite qu'une fois, au-dessus.
 */
function TradeCompliance({ compliance }: { compliance: ComplianceAssessment }) {
  const { t } = useT();
  const checks = compliance.checks.filter((c) => c.state !== "not_applicable");
  const stateLabel = (c: RuleCheck) =>
    t(`compliance.state.${c.certainty === "to_confirm" ? "to_confirm" : c.state}` as TKey);
  return (
    <div className="space-y-2 pt-1">
      <div className="flex items-center justify-between gap-3">
        <span className="tv-label text-slate-500">{t("compliance.title")}</span>
        <span className={cn("tv-tdetail-verdict text-xs", COMPLIANCE_TEXT[compliance.verdict])}>
          <span className="tv-tdetail-dot" aria-hidden />
          {t(`compliance.verdict.${compliance.verdict}` as TKey)}
        </span>
      </div>
      {checks.length > 0 ? (
        <ul className="space-y-1.5">
          {checks.map((c, i) => (
            <li
              key={`${c.rule}-${i}`}
              className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5 text-xs"
            >
              <span className="min-w-0 flex-1 text-slate-300">
                {t(`compliance.rule.${c.rule}` as TKey)}
                {c.rule === "confluence" && c.detail ? ` · ${c.detail}` : ""}
              </span>
              {c.state === "violated" && c.mistake && (
                <span className="w-full text-right text-[11px] text-slate-500">
                  {t("compliance.suggest").replace("{v}", c.mistake)}
                </span>
              )}
              <span
                className={cn(
                  "shrink-0 text-[11.5px]",
                  c.state === "respected" && "text-emerald-400/90",
                  c.state === "violated" && "text-red-400/90",
                  c.state === "unverifiable" && "text-slate-500",
                  c.certainty === "to_confirm" && "text-amber-300",
                )}
              >
                {stateLabel(c)}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {compliance.needsExplanation && (
        <p className="text-xs text-amber-300">{t("compliance.explain")}</p>
      )}
    </div>
  );
}
