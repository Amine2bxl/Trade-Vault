import { useState, type CSSProperties, type ReactNode } from "react";
import { Check } from "@/shared/ui/icons";
import { cn } from "@/shared/ui/cn";
import { numericText } from "@/shared/ui/NumericText";
import { fill } from "@/shared/plural";
import type { TKey } from "@/app/i18n/translations";
import {
  Button,
  Card,
  Chip,
  CHIP_ROW,
  ChoiceGroup,
  Disclosure,
  Field,
  Input,
  Textarea,
} from "@/shared/ui";
import { useT } from "@/app/i18n/LanguageContext";
import { EMOTIONAL_STATES } from "@/app/trading/readiness";
import { HistoryLine, MemoryLines, RRBadge } from "./checklistParts";
import PlanLadder from "./PlanLadder";
import { planLadder } from "./ladderGeometry";
import { FIELD_KEYS, MOOD_KEYS, useBiasWord, useRFormat } from "./checklistLabels";
import {
  altStarted,
  MAX_TRADES_CHOICES,
  missingFields,
  planRR,
  planSteps,
  planWarnings,
  RISKY_MOODS,
  type AltScenario,
  type Bias,
  type DayAction,
  type Direction,
  type PlanHistory,
  type PlanWarning,
  type SessionDay,
  type SessionMemory,
  type SessionPlan,
} from "./sessionPlan";

/**
 * PLAN - l'écran d'avant l'open. Cinq blocs, dans l'ordre où l'on prépare une
 * séance : ce que les séances passées ont appris, le contexte (news, biais et
 * POURQUOI), le scénario A avec ses niveaux, le scénario B facultatif, puis
 * le risque et l'état. Ce que l'app sait déjà (news, R:R, historique) est
 * affiché, jamais demandé.
 */

/** Une rangée de la feuille : son nom à gauche, ses champs à droite. */
function PlanRow({
  id,
  title,
  done,
  children,
}: {
  id?: string;
  title: string;
  done: boolean;
  children: ReactNode;
}) {
  return (
    <section id={id} className="tvchk-row" data-done={done || undefined}>
      <h3 className="tvchk-row-title">
        <span className="tvchk-row-mark" aria-hidden>
          {done && <Check className="tvchk-pop h-3 w-3" strokeWidth={3} />}
        </span>
        {title}
      </h3>
      <div className="min-w-0 space-y-3">{children}</div>
    </section>
  );
}

interface Props {
  day: SessionDay;
  act: (a: DayAction) => SessionDay;
  tried: boolean;
  onLock: () => void;
  news: { id: string; label: string; time: string | null }[];
  history: PlanHistory;
  memory: SessionMemory;
  /** `risk.minRR` du plan de trading ; `null` sans règle. */
  minRR: number | null;
  /** Le point du jour (`useDailyFocus`), relu avant d'écrire le plan. */
  focus: { text: string; n: number; open: () => void } | null;
  onSizing: () => void;
}

export default function PlanCard({
  day,
  act,
  tried,
  onLock,
  news,
  history,
  memory,
  minRR,
  focus,
  onSizing,
}: Props) {
  const { t } = useT();
  const biasWord = useBiasWord();
  const fmt = useRFormat();
  const { plan, mood } = day;
  const set = (patch: Partial<SessionPlan>) => act({ type: "setPlan", patch });
  const setAlt = (patch: Partial<AltScenario>) => act({ type: "setAlt", patch });
  const missing = missingFields(plan, mood);
  const directional = plan.bias === "long" || plan.bias === "short";
  const rr = planRR(plan);
  const ladder = planLadder(plan);
  const warnings = planWarnings(plan, minRR);
  const [altOpen, setAltOpen] = useState(() => altStarted(plan.alt));

  /* La checklist du plan : chaque étape se coche quand elle est écrite, et
     un clic amène au champ manquant. L'avancement est celui que lisent déjà
     le tableau de bord et la série (`checked`, voir `planSteps`). */
  const steps = planSteps(plan, mood);
  const stepList: { label: TKey; target: string }[] =
    plan.bias === "none"
      ? [
          { label: "chk.fBias", target: "chk-step-bias" },
          { label: "chk.fMood", target: "chk-step-mood" },
        ]
      : [
          { label: "chk.fBias", target: "chk-step-bias" },
          { label: "chk.fNarrative", target: "chk-step-narrative" },
          { label: "chk.fTarget", target: "chk-step-target" },
          { label: "chk.fEntry", target: "chk-step-entry" },
          { label: "chk.fInvalidation", target: "chk-step-invalidation" },
          { label: "chk.fRisk", target: "chk-step-risk" },
          { label: "chk.fMood", target: "chk-step-mood" },
        ];
  /** Une rangée est faite quand toutes ses étapes demandées sont écrites. */
  const stepsDone = (...ids: string[]) =>
    stepList.every((s, i) => !ids.includes(s.target) || !!steps[i]);
  const jumpTo = (id: string) => {
    const root = document.getElementById(id);
    if (!root) return;
    root.scrollIntoView({ block: "center", behavior: "smooth" });
    root.querySelector<HTMLElement>("input, textarea, button")?.focus({ preventScroll: true });
  };

  const warningText = (w: PlanWarning) => {
    const bias = biasWord(plan.bias);
    switch (w) {
      case "targetSide":
        return t("chk.wTargetSide").replace("{bias}", bias);
      case "invSide":
        return t("chk.wInvSide").replace("{bias}", bias);
      case "rrLow":
        return t("chk.wRrLow")
          .replace("{rr}", rr === null ? "-" : fmt.format(rr))
          .replace("{min}", minRR === null ? "-" : fmt.format(minRR));
    }
  };

  return (
    // Deux colonnes sur grand écran : on ÉCRIT à gauche, on RELIT à droite
    // (mémoire, carte du plan, historique) - la colonne de lecture reste
    // collée pendant la saisie. Sur téléphone, la lecture passe d'abord :
    // on relit avant d'écrire. Rien à relire encore : une seule colonne.
    <div
      className="dash-arrive grid gap-3 md:gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(300px,360px)] lg:has-[>aside:empty]:grid-cols-1"
      style={{ "--d": "0.08s" } as CSSProperties}
    >
      {/* La colonne du milieu tient toute la hauteur de la feuille : sans le
          rappel « prochaine fois » (parti dans les notifications), la carte
          du jour s'étire pour combler l'espace. */}
      <aside className="flex flex-col gap-3 empty:hidden md:gap-4 lg:order-2">
        {focus && (
          <Card variant="glass" pad="tight" className="flex flex-1 flex-col gap-1">
            <h3 className="tv-label text-slate-500">{t("focus.title")}</h3>
            <p className="text-sm text-slate-200">{numericText(focus.text)}</p>
            <button type="button" onClick={focus.open} className="dash-link mt-auto text-xs">
              {fill(t("focus.see"), { n: focus.n })}
            </button>
          </Card>
        )}
        <MemoryLines memory={memory} />
        {ladder && (
          <Card variant="glass" pad="tight" className="hidden space-y-2 lg:block">
            <h3 className="tv-label text-slate-500">{t("chk.ladder")}</h3>
            <PlanLadder ladder={ladder} />
          </Card>
        )}
        {history.inPlan.n + history.offPlan.n > 0 && (
          <Card variant="glass" pad="tight">
            <HistoryLine history={history} />
          </Card>
        )}
      </aside>

      <Card variant="glass" pad="none" className="tvchk-sheet lg:order-1">
        {/* La progression, sur l'arête de la feuille ; ce qui manque se lit à
            côté du verrou, là où l'on en a besoin. */}
        <div className="tvchk-meter" aria-hidden>
          <span
            className="tvchk-meter-fill"
            style={{ transform: `scaleX(${steps.filter(Boolean).length / stepList.length})` }}
          />
        </div>

        {/* ══ Contexte ══ */}
        <PlanRow
          title={t("chk.secContext")}
          done={stepsDone("chk-step-bias", "chk-step-narrative")}
        >
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="tv-label text-slate-500">{t("chk.news")}</span>
            {news.length === 0 ? (
              <span className="text-xs text-slate-400">{t("chk.newsNone")}</span>
            ) : (
              news.slice(0, 3).map((n) => (
                <span key={n.id} className="text-xs font-semibold text-red-400">
                  {n.label}
                  {n.time && <span className="tv-figure tv-figure-secondary"> {n.time}</span>}
                </span>
              ))
            )}
            {news.length > 3 && (
              <span className="tv-num text-xs text-slate-500">+{news.length - 3}</span>
            )}
          </div>
          <div id="chk-step-bias">
            <Field label={t("chk.bias")}>
              <ChoiceGroup<Bias>
                label={t("chk.bias")}
                value={plan.bias}
                options={[
                  { value: "long", label: t("common.long"), tone: "positive" },
                  { value: "short", label: t("common.short"), tone: "negative" },
                  { value: "none", label: t("chk.biasNone") },
                ]}
                onChange={(bias) => set({ bias })}
              />
            </Field>
          </div>
          {directional && (
            <div id="chk-step-narrative">
              <Field label={t("chk.narrative")} htmlFor="chk-narrative">
                <Textarea
                  id="chk-narrative"
                  rows={2}
                  value={plan.narrative}
                  placeholder={t("chk.narrativePh")}
                  onChange={(e) => set({ narrative: e.target.value })}
                />
              </Field>
            </div>
          )}
        </PlanRow>

        {directional && (
          <>
            {/* ══ Scénario A ══ */}
            <PlanRow
              title={t("chk.secPlanA")}
              done={stepsDone("chk-step-target", "chk-step-entry", "chk-step-invalidation")}
            >
              <div className="grid gap-3 sm:grid-cols-3">
                <div id="chk-step-target">
                  <Field label={t("chk.target")} htmlFor="chk-target">
                    <Input
                      id="chk-target"
                      value={plan.target}
                      placeholder={t("chk.targetPh")}
                      onChange={(e) => set({ target: e.target.value })}
                    />
                  </Field>
                </div>
                <div id="chk-step-entry">
                  <Field label={t("chk.entry")} htmlFor="chk-entry">
                    <Input
                      id="chk-entry"
                      value={plan.entry}
                      placeholder={t("chk.entryPh")}
                      onChange={(e) => set({ entry: e.target.value })}
                    />
                  </Field>
                </div>
                <div id="chk-step-invalidation">
                  <Field label={t("chk.invalidation")} htmlFor="chk-inv">
                    <Input
                      id="chk-inv"
                      value={plan.invalidation}
                      placeholder={t("chk.invalidationPh")}
                      onChange={(e) => set({ invalidation: e.target.value })}
                    />
                  </Field>
                </div>
              </div>
              {/* La carte se dessine pendant la saisie : une cible du mauvais
                côté se voit avant le verrou, pas après le stop. */}
              {ladder && <PlanLadder ladder={ladder} className="lg:hidden" />}
              {((rr !== null && !ladder) || warnings.length > 0) && (
                <div className="flex flex-wrap items-center gap-2">
                  {/* La carte porte déjà le R de la cible ; le badge ne revient
                    que sans carte, ou pour signaler un R:R sous le minimum. */}
                  {(!ladder || warnings.includes("rrLow")) && (
                    <RRBadge rr={rr} low={warnings.includes("rrLow")} />
                  )}
                  {warnings.map((w) => (
                    <span key={w} className="text-xs font-semibold text-amber-300">
                      {warningText(w)}
                    </span>
                  ))}
                </div>
              )}
              <Disclosure
                title={t("chk.secPlanB")}
                // Un B commencé mais incomplet bloque le verrou : il doit se voir.
                open={altOpen || (tried && missing.some((f) => f.startsWith("alt")))}
                onChange={setAltOpen}
              >
                <div className="space-y-3">
                  <Field label={t("chk.altCondition")} htmlFor="chk-alt-cond">
                    <Input
                      id="chk-alt-cond"
                      value={plan.alt.condition}
                      placeholder={t("chk.altConditionPh")}
                      onChange={(e) => setAlt({ condition: e.target.value })}
                    />
                  </Field>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <Field label={t("chk.altBias")}>
                      <ChoiceGroup<Direction>
                        label={t("chk.altBias")}
                        value={plan.alt.bias}
                        options={[
                          { value: "long", label: t("common.long"), tone: "positive" },
                          { value: "short", label: t("common.short"), tone: "negative" },
                        ]}
                        onChange={(bias) => setAlt({ bias })}
                      />
                    </Field>
                    <Field label={t("chk.altTarget")} htmlFor="chk-alt-target">
                      <Input
                        id="chk-alt-target"
                        value={plan.alt.target}
                        onChange={(e) => setAlt({ target: e.target.value })}
                      />
                    </Field>
                    <Field label={t("chk.altEntry")} htmlFor="chk-alt-entry">
                      <Input
                        id="chk-alt-entry"
                        value={plan.alt.entry}
                        onChange={(e) => setAlt({ entry: e.target.value })}
                      />
                    </Field>
                  </div>
                </div>
              </Disclosure>
            </PlanRow>

            {/* ══ Risque ══ */}
            <PlanRow title={t("chk.secRisk")} done={stepsDone("chk-step-risk")}>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div id="chk-step-risk">
                  <Field label={t("chk.risk")} htmlFor="chk-risk">
                    <Input
                      id="chk-risk"
                      inputMode="decimal"
                      value={plan.risk}
                      placeholder="250"
                      onChange={(e) => set({ risk: e.target.value })}
                    />
                  </Field>
                  <button type="button" onClick={onSizing} className="dash-link mt-1.5 text-xs">
                    {t("merged.sizing")}
                  </button>
                </div>
                <Field label={t("chk.maxTrades")}>
                  <ChoiceGroup<number>
                    label={t("chk.maxTrades")}
                    value={plan.maxTrades}
                    options={MAX_TRADES_CHOICES.map((n) => ({ value: n, label: String(n) }))}
                    onChange={(maxTrades) => set({ maxTrades })}
                  />
                </Field>
                <Field label={t("chk.maxLoss")} htmlFor="chk-max-loss">
                  <Input
                    id="chk-max-loss"
                    inputMode="decimal"
                    value={plan.maxLoss}
                    placeholder={t("chk.maxLossPh")}
                    onChange={(e) => set({ maxLoss: e.target.value })}
                  />
                </Field>
              </div>
            </PlanRow>
          </>
        )}

        {/* ══ État ══ */}
        <PlanRow id="chk-step-mood" title={t("chk.secState")} done={stepsDone("chk-step-mood")}>
          <div role="group" aria-label={t("chk.secState")} className={CHIP_ROW}>
            {EMOTIONAL_STATES.map((m) => (
              <Chip
                key={m}
                selected={mood === m}
                tone={RISKY_MOODS.includes(m) ? "warning" : "accent"}
                onClick={() => act({ type: "setMood", mood: mood === m ? null : m })}
              >
                {t(MOOD_KEYS[m])}
              </Chip>
            ))}
          </div>
          {mood && RISKY_MOODS.includes(mood) && (
            <p className="tv-prose font-semibold text-amber-300">{t("chk.moodRisky")}</p>
          )}
        </PlanRow>

        <div className="tvchk-foot">
          <Button
            className="h-12 w-full text-sm font-bold sm:w-auto sm:min-w-[240px]"
            onClick={onLock}
          >
            {plan.bias === "none" ? t("chk.lockObserve") : t("chk.lock")}
          </Button>
          <div role="group" aria-label={t("chk.progress")} className="flex flex-wrap gap-1.5">
            {stepList.map((s, i) =>
              steps[i] ? null : (
                <button
                  key={s.target}
                  type="button"
                  onClick={() => jumpTo(s.target)}
                  className={cn("tvchk-todo", tried && "tvchk-todo-late")}
                >
                  {t(s.label)}
                </button>
              ),
            )}
          </div>
          {tried && missing.length > 0 && (
            <p className="tv-prose w-full text-amber-300" role="status">
              {t("chk.missing").replace("{list}", missing.map((f) => t(FIELD_KEYS[f])).join(", "))}
            </p>
          )}
        </div>
      </Card>
    </div>
  );
}
