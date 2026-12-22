import { fill } from "@/shared/plural";
import { useEffect, useState, type CSSProperties } from "react";
import { ChevronRight } from "@/shared/ui/icons";
import { Button, Card, Textarea } from "@/shared/ui";
import { cn } from "@/shared/ui/cn";
import { useT } from "@/app/i18n/LanguageContext";
import { RRBadge, TradeLines } from "./checklistParts";
import { biasTone, END_KEYS, LIMIT_KEYS, useBiasWord } from "./checklistLabels";
import EntryGate from "./EntryGate";
import PlanLadder from "./PlanLadder";
import { planLadder } from "./ladderGeometry";
import {
  activePlan,
  altComplete,
  CHANGE_COOLDOWN_S,
  MIN_CHANGE_REASON,
  planRR,
  type Blocker,
  type DayFacts,
  type EndReason,
  type GateQuestion,
  type SessionDay,
} from "./sessionPlan";
import {
  PAUSE_MINUTES,
  type BehaviorSignal,
  type LimitSplit,
  type SessionState,
} from "./sessionState";
import { SessionStateChip } from "./checklistParts";

/**
 * SÉANCE — l'écran qu'on garde ouvert à côté du graphique.
 *
 * Tout ce qui sert à décider se lit d'un coup d'œil (sens, pourquoi, niveaux,
 * R:R, trades restants, ce qui bloque). Trois gestes y sont rapides : la porte
 * d'entrée, l'encodage d'un trade, le passage au scénario B écrit le matin.
 * Un seul est volontairement lent : changer de plan sans l'avoir prévu.
 */

interface Props {
  day: SessionDay;
  facts: DayFacts;
  /** Limites atteintes, séparées en bloquantes / averties / franchies par dérogation. */
  limits: LimitSplit;
  blockerText: (b: Blocker) => string;
  state: SessionState;
  /** Heure locale de fin de pause (`HH:MM`), quand la séance est en pause. */
  pauseEnds: string | null;
  signals: BehaviorSignal[];
  questions: GateQuestion[];
  minRR: number | null;
  onLogTrade: () => void;
  onSwitchB: () => void;
  onEnd: (reason: EndReason) => void;
  onChangePlan: (reason: string) => void;
  onOverride: (limit: Blocker, reason: string) => void;
  onPause: () => void;
}

export default function LiveCard({
  day,
  facts,
  limits,
  blockerText,
  state,
  pauseEnds,
  signals,
  questions,
  minRR,
  onLogTrade,
  onSwitchB,
  onEnd,
  onChangePlan,
  onOverride,
  onPause,
}: Props) {
  const { t } = useT();
  const biasWord = useBiasWord();
  const plan = activePlan(day);
  const observation = plan.bias === "none";
  const rr = planRR(plan);
  // Le B actif devient le plan : sa cible n'a plus à apparaître en pointillé.
  // Une géométrie incohérente (cible du mauvais côté) ne se dessine pas.
  const drawn = planLadder(
    day.scenario === "B" ? { ...plan, alt: { ...plan.alt, bias: null } } : plan,
  );
  const ladder =
    drawn && (drawn.levels.find((l) => l.kind === "target")?.r ?? 0) > 0 ? drawn : null;
  const first = limits.blocking[0];
  const paused = state === "paused";
  const blockedText = first
    ? blockerText(first)
    : paused
      ? t("chk.blockPaused").replace("{time}", pauseEnds ?? "")
      : null;

  // Les niveaux : la carte quand les prix se lisent, sinon les niveaux tels
  // qu'écrits — on n'invente pas une carte. Rendus dans la carte sur
  // téléphone, dans la colonne de droite sur grand écran.
  const levels = (
    <>
      {ladder && (
        <>
          <PlanLadder ladder={ladder} />
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
            {minRR !== null && rr !== null && rr < minRR && <RRBadge rr={rr} low />}
            <span>
              {t("chk.risk")} <span className="tv-figure text-slate-200">{plan.risk.trim()}</span>
            </span>
          </div>
        </>
      )}

      {/* Sans prix lisibles (ou B sans géométrie cohérente), les niveaux tels
          qu'écrits : on n'invente pas une carte. */}
      {!ladder && (
        <>
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-2">
            {(
              [
                ["chk.target", plan.target],
                ["chk.entry", plan.entry],
                ["chk.invalidation", plan.invalidation],
                ["chk.risk", plan.risk],
              ] as const
            ).map(([k, v]) => (
              <div
                key={k}
                className="min-w-0 rounded-xl border border-[var(--tv-border)] bg-[var(--tv-plate-2)] px-3 py-2"
              >
                <dt className="tv-label text-slate-500">{t(k)}</dt>
                <dd className="truncate text-sm font-semibold text-white">{v.trim()}</dd>
              </div>
            ))}
          </dl>
          {rr !== null && <RRBadge rr={rr} low={minRR !== null && rr < minRR} />}
        </>
      )}
    </>
  );

  return (
    // Grand écran : à gauche ce qu'on FAIT (porte, encodage, sorties), à
    // droite ce qu'on REGARDE (carte du plan, trades du jour), collé.
    <div
      className="dash-arrive grid gap-3 md:gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(300px,380px)] lg:items-start"
      style={{ "--d": "0.08s" } as CSSProperties}
    >
      <Card variant="glass" pad="default" className="relative space-y-4 overflow-hidden">
        {/* Le liseré du haut porte le sens du jour, comme celui d'un trade. */}
        <div
          className="tv-trade-stripe"
          data-tone={plan.bias === "long" ? "up" : plan.bias === "short" ? "down" : undefined}
          aria-hidden
        />
        {/* ══ Le plan en vigueur ══ */}
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-2">
              <span
                className={cn("text-2xl font-extrabold tracking-[-0.02em]", biasTone(plan.bias))}
              >
                {biasWord(plan.bias)}
              </span>
              {!observation && (
                <span className="tv-label text-slate-500">
                  {day.scenario === "B" ? t("chk.scenarioB") : t("chk.scenarioA")}
                </span>
              )}
            </div>
            <p className="tv-row-label">
              {t("chk.lockedAt").replace("{time}", day.lockedAt ?? "—")}
              {/* Le plan a-t-il été écrit AVANT l'open ? C'est la question du
                jour, elle se lit ici sans avoir à la poser. */}
              {day.lockLead !== null && (
                <span
                  className={cn(
                    "font-semibold",
                    day.lockLead > 0 ? "text-[var(--tv-highlight)]" : "text-amber-300",
                  )}
                >
                  {" · "}
                  {day.lockLead > 0
                    ? t("chk.leadBefore").replace("{min}", String(day.lockLead))
                    : t("chk.leadAfter")}
                </span>
              )}
              {day.planChanges.length > 0 &&
                ` · ${t("chk.changed").replace("{n}", String(day.planChanges.length))}`}
              {day.scenarioAt && ` · ${t("chk.altActive").replace("{time}", day.scenarioAt)}`}
            </p>
          </div>
          <div className="flex flex-col items-end gap-1.5 text-right">
            <SessionStateChip state={state} />
            {!observation && (
              <div>
                <span className="tv-figure text-xl text-white">
                  {facts.count}/{plan.maxTrades}
                </span>{" "}
                <span className="tv-label text-slate-500">{t("chk.trades")}</span>
              </div>
            )}
          </div>
        </div>

        {plan.narrative.trim() && (
          <p className="border-l-2 border-[var(--tv-border-strong)] pl-3 text-sm text-slate-300">
            {plan.narrative.trim()}
          </p>
        )}

        {!observation && <div className="space-y-2 lg:hidden">{levels}</div>}

        {/* ══ Ce qui bloque — ou rien ══ */}
        <p
          className={cn(
            "text-sm font-semibold",
            !blockedText
              ? "text-[var(--tv-highlight)]"
              : // Ne pas trader était le plan : un choix tenu, pas une alerte.
                first === "observation"
                ? "text-slate-300"
                : first === "window" || !first
                  ? "text-amber-300"
                  : "text-red-400",
          )}
        >
          {blockedText ?? t("chk.readyLine")}
        </p>

        {/* Averties : affichées, rien ne se ferme. Franchies : la trace reste. */}
        {limits.warnings.map((w) => (
          <p key={w} className="text-xs font-semibold text-amber-300">
            {blockerText(w)}
          </p>
        ))}
        {limits.overridden.length > 0 && (
          <p className="text-xs text-slate-400">
            {t("chk.overridden").replace(
              "{list}",
              limits.overridden.map((o) => t(LIMIT_KEYS[o])).join(", "),
            )}
          </p>
        )}

        {/* Une invitation, pas un diagnostic : la pause se choisit. */}
        {!paused && signals.length > 0 && !observation && (
          <div className="flex flex-col gap-2 rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2.5 sm:flex-row sm:items-center">
            <p className="min-w-0 flex-1 text-sm text-amber-200">
              {t(
                signals.includes("reentryUrge") ? "chk.signalReentry" : "chk.signalLossStreak",
              ).replace("{n}", String(PAUSE_MINUTES))}
            </p>
            <Button variant="subtle" size="sm" className="shrink-0" onClick={onPause}>
              {t("chk.pause").replace("{n}", String(PAUSE_MINUTES))}
            </Button>
          </div>
        )}

        <TradeLines facts={facts} plan={day.plan} scenario={day.scenario} onlyOff />

        {!observation && (
          <div className="space-y-2">
            <EntryGate questions={questions} blocked={blockedText} onGo={onLogTrade} />
            {/* Une limite bloquante se franchit — jamais en silence. */}
            {first && first !== "observation" && (
              <ReasonPanel
                trigger={t("chk.override")}
                title={t("chk.overrideTitle").replace("{limit}", t(LIMIT_KEYS[first]))}
                hint={t("chk.overrideHint")}
                placeholder={t("chk.overrideReasonPh")}
                onConfirm={(reason) => onOverride(first, reason)}
              />
            )}
            {/* Encoder un trade ne demande jamais de repasser par la porte : le
              trade est pris, il doit entrer au journal sans détour. */}
            <Button variant="subtle" size="sm" className="w-full" onClick={onLogTrade}>
              {t("chk.logTradeQuick")}
            </Button>
            {/* La taille se calcule juste avant d'entrer, sur la même page. */}
            <button
              type="button"
              onClick={() =>
                document
                  .getElementById("sizing")
                  ?.scrollIntoView({ behavior: "smooth", block: "start" })
              }
              className="dash-link mx-auto inline-flex items-center gap-1 text-xs"
            >
              {t("merged.sizing")}
              <ChevronRight className="h-3.5 w-3.5" aria-hidden />
            </button>
          </div>
        )}

        {/* ══ Scénario B : prévu, donc immédiat ══ */}
        {day.scenario === "A" && altComplete(day.plan.alt) && (
          <div className="flex flex-col gap-2.5 rounded-xl border border-[var(--tv-border)] bg-[var(--tv-plate-2)] px-3 py-2.5 sm:flex-row sm:items-center sm:gap-3">
            <div className="min-w-0 flex-1">
              <p className="tv-label text-slate-500">{t("chk.scenarioB")}</p>
              <p className="text-sm text-slate-200">
                {t("chk.altReady")
                  .replace("{condition}", day.plan.alt.condition.trim())
                  .replace("{bias}", biasWord(day.plan.alt.bias))
                  .replace("{target}", day.plan.alt.target.trim())}
              </p>
            </div>
            <Button variant="accent" size="sm" className="shrink-0" onClick={onSwitchB}>
              {t("chk.altSwitch")}
            </Button>
          </div>
        )}

        <div className="space-y-2 border-t border-[var(--tv-border)] pt-3">
          <span className="tv-label text-slate-500">{t("chk.end")}</span>
          <div className="flex flex-wrap gap-2">
            {(observation ? (["done"] as const) : (["missed", "invalidated", "done"] as const)).map(
              (r) => (
                <Button key={r} variant="subtle" size="sm" onClick={() => onEnd(r)}>
                  {t(END_KEYS[r])}
                </Button>
              ),
            )}
          </div>
        </div>

        <ReasonPanel
          trigger={t("chk.changePlan")}
          title={t("chk.changeTitle")}
          hint={t("chk.changeHint")}
          placeholder={t("chk.changeReasonPh")}
          onConfirm={onChangePlan}
        />
      </Card>

      <aside className="hidden space-y-4 lg:sticky lg:top-24 lg:block">
        {!observation && (
          <Card variant="glass" pad="tight" className="space-y-2">
            <h3 className="tv-label text-slate-500">{t("chk.ladder")}</h3>
            {levels}
          </Card>
        )}
        {facts.count > 0 && (
          <Card variant="glass" pad="tight" className="space-y-2">
            <h3 className="tv-label text-slate-500">{t("chk.todayTrades")}</h3>
            <TradeLines facts={facts} plan={day.plan} scenario={day.scenario} />
          </Card>
        )}
      </aside>
    </div>
  );
}

/**
 * Les deux gestes lents de l'écran, et c'est voulu : changer de plan en
 * séance, et franchir une limite bloquante.
 *
 * Les journaux le montrent : la perte typique commence par un biais retourné
 * EN SÉANCE (« ah non, finalement… »), ou une limite « juste une fois ». Le
 * geste reste possible, mais il coûte : un motif écrit d'au moins
 * `MIN_CHANGE_REASON` caractères, puis une attente de `CHANGE_COOLDOWN_S`
 * secondes avant de pouvoir confirmer. Le motif est gardé et relu au bilan.
 * Le compte à rebours est un texte, pas une animation.
 */
function ReasonPanel({
  trigger,
  title,
  hint,
  placeholder,
  onConfirm,
}: {
  trigger: string;
  title: string;
  hint: string;
  placeholder: string;
  onConfirm: (reason: string) => void;
}) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [left, setLeft] = useState(CHANGE_COOLDOWN_S);

  useEffect(() => {
    if (!open || left <= 0) return;
    const id = window.setTimeout(() => setLeft((s) => s - 1), 1000);
    return () => window.clearTimeout(id);
  }, [open, left]);

  const close = () => {
    setOpen(false);
    setReason("");
    setLeft(CHANGE_COOLDOWN_S);
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="-my-2 inline-flex min-h-[36px] items-center text-xs font-semibold text-slate-500 underline decoration-dotted underline-offset-2 hover:text-slate-300"
      >
        {trigger}
      </button>
    );
  }

  const short = MIN_CHANGE_REASON - reason.trim().length;
  const ready = short <= 0 && left <= 0;
  return (
    <div className="space-y-2.5 rounded-xl border border-amber-500/25 bg-amber-500/10 p-3">
      <p className="text-sm font-bold text-amber-300">{title}</p>
      <p className="tv-prose text-slate-300">{hint}</p>
      <Textarea
        rows={2}
        value={reason}
        autoFocus
        aria-label={placeholder}
        placeholder={placeholder}
        onChange={(e) => setReason(e.target.value)}
      />
      <div className="flex flex-wrap items-center gap-2">
        <span className="tv-num flex-1 text-xs text-slate-400">
          {short > 0
            ? fill(t("chk.changeTooShort"), { n: short })
            : left > 0
              ? t("chk.changeWait").replace("{s}", String(left))
              : ""}
        </span>
        <Button variant="subtle" size="sm" onClick={close}>
          {t("common.cancel")}
        </Button>
        <Button
          variant="danger"
          size="sm"
          disabled={!ready}
          onClick={() => {
            onConfirm(reason.trim());
            close();
          }}
        >
          {t("common.confirm")}
        </Button>
      </div>
    </div>
  );
}
