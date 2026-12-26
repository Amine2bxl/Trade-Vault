/* Le plan d'objectifs : cap du mois, objectifs mesurés et feuille de route.
   La frise des six mois remplace la pile de six accordéons : un seul mois
   détaillé à la fois, donc un seul écran à lire. */
import { useEffect, useMemo, useState } from "react";
import {
  Target,
  Wallet,
  TrendingUp,
  ShieldAlert,
  Percent,
  Scale,
  NotebookPen,
  PenLine,
  Check,
  Lock,
  Sparkles,
  Trash2,
} from "@/shared/ui/icons";
import { cn } from "@/shared/ui/cn";
import { useT } from "@/app/i18n/LanguageContext";
import type { TKey } from "@/app/i18n/translations";
import {
  type GoalDef,
  type GoalKind,
  type GoalPlan,
  type MeasureCtx,
  type PlanPersonalization,
  currentGoalValue,
  isGoalMetricAvailable,
  currentMonthIndex,
  goalDirection,
  goalProgress,
  milestoneReached,
  milestoneValue,
  monthOf,
  monthTaskCompletion,
  tasksForMonth,
} from "./goalPlan";
import type { GoalForecast } from "@/modules/probability/goals";
import { formatMoney } from "@/shared/currency";

const KIND_META: Record<GoalKind, { icon: typeof Target; unit: string }> = {
  capital: { icon: Wallet, unit: "$" },
  profit_factor: { icon: TrendingUp, unit: "" },
  max_drawdown: { icon: ShieldAlert, unit: "%" },
  win_rate: { icon: Percent, unit: "%" },
  avg_rr: { icon: Scale, unit: "R" },
  discipline: { icon: NotebookPen, unit: "%" },
  custom: { icon: PenLine, unit: "" },
};

/** « $ » est le marqueur d'un objectif monétaire : le montant s'écrit dans la
    devise du trader. */
const fmtVal = (g: GoalDef, v: number): string => {
  const meta = KIND_META[g.kind];
  const unit = g.kind === "custom" ? (g.unit ?? "") : meta.unit;
  const decimals = g.kind === "capital" ? 0 : v >= 100 ? 0 : 2;
  const s = v.toFixed(decimals);
  return unit === "$" ? formatMoney(v, { whole: decimals === 0 }) : `${s}${unit}`;
};

function goalName(g: GoalDef, t: (k: TKey) => string): string {
  return g.kind === "custom" ? (g.label ?? "") : t(`goals.kind.${g.kind}` as TKey);
}

/** Part du chemin parcourue entre le départ et la cible (0..1). */
function overallProgress(g: GoalDef, current: number, available: boolean): number {
  if (!available) return 0;
  const down = goalDirection(g) === "down";
  const span = down ? g.startValue - g.targetValue : g.targetValue - g.startValue;
  if (span === 0) return Math.abs(current - g.startValue) < 1e-9 ? 1 : 0;
  const raw = down ? (g.startValue - current) / span : (current - g.startValue) / span;
  return Math.max(0, Math.min(1, raw));
}

export function PlanView({
  plan,
  ctx,
  fr,
  lang,
  busy,
  onDelete,
  onToggleTask,
  onManualValue,
  forecast,
}: {
  plan: GoalPlan;
  ctx: MeasureCtx;
  fr: boolean;
  lang: string;
  busy: boolean;
  onDelete: () => void;
  onToggleTask: (key: string, done: boolean) => void;
  onManualValue: (goalId: string, value: number) => void;
  forecast?: GoalForecast | null;
}) {
  const { t } = useT();
  const cur = currentMonthIndex(plan);
  const [openMonth, setOpenMonth] = useState<number>(cur);

  // La tâche mensuelle partagée attaque l'erreur récurrente la plus coûteuse
  // du trader, lue dans ses vrais trades — aucun texte générique.
  const personal = useMemo<PlanPersonalization>(() => {
    const worst = Object.entries(ctx.stats.mistakeStats)
      .map(([name, v]) => ({ name, totalPnl: v.totalPnl, count: v.count }))
      .filter((m) => m.totalPnl < 0)
      .sort((a, b) => a.totalPnl - b.totalPnl)[0];
    return { topMistake: worst };
  }, [ctx.stats.mistakeStats]);

  const monthLabel = (ymStr: string) => {
    const [y, m] = ymStr.split("-").map(Number);
    return new Intl.DateTimeFormat(fr ? "fr-FR" : "en-US", {
      month: "short",
      year: "2-digit",
    }).format(new Date(y, m - 1, 15));
  };

  const monthIdx = Math.max(0, Math.min(plan.horizonMonths - 1, openMonth));
  const openLocked = monthIdx > cur;
  const openTasks = openLocked ? [] : tasksForMonth(plan, monthIdx, lang, personal);
  const openDone = openTasks.filter((task) => plan.tasksDone[task.key]).length;
  const monthPct = Math.round(monthTaskCompletion(plan, cur) * 100);
  const curDone = tasksForMonth(plan, cur, lang, personal).filter(
    (task) => plan.tasksDone[task.key],
  ).length;
  const curTasksCount = tasksForMonth(plan, cur, lang, personal).length;

  return (
    <div className="animate-fade-in-up space-y-3">
      {/* ══ LE CAP : où j'en suis ce mois, et mes objectifs mesurés ══ */}
      <div className="glass space-y-3 rounded-3xl p-4">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="min-w-0">
            <div className="tv-label text-slate-500">{t("goals.currentStep")}</div>
            <div className="tv-figure mt-0.5 text-base leading-none text-white">
              {t("goals.month")} {cur + 1}
              <span className="text-slate-600">/{plan.horizonMonths}</span>
              <span className="ml-2 text-[11px] font-semibold text-slate-500">
                {monthLabel(monthOf(plan, cur))}
              </span>
            </div>
          </div>

          <div className="min-w-[150px] flex-1">
            <div className="mb-1 flex items-baseline justify-between gap-2">
              <span className="tv-label text-slate-500">{t("goals.thisMonthSActions")}</span>
              <span className="tv-figure tv-figure-secondary text-[11px] text-slate-400">
                {curDone}/{curTasksCount} · {monthPct}%
              </span>
            </div>
            <div className="rp-bartrack">
              <span className="rp-fill-pos" style={{ width: `${monthPct}%` }} />
            </div>
          </div>

          <button
            onClick={onDelete}
            disabled={busy}
            aria-label={t("goals.deletePlan")}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-600 transition hover:bg-red-500/10 hover:text-red-400"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="space-y-2.5 border-t border-[var(--tv-border)] pt-3">
          {plan.goals.map((g) => {
            const meta = KIND_META[g.kind];
            const Icon = meta.icon;
            const current = currentGoalValue(g, ctx);
            const available = isGoalMetricAvailable(g, ctx);
            const reached =
              available && milestoneReached(g, plan.horizonMonths - 1, current, plan.horizonMonths);
            const pct = Math.round(overallProgress(g, current, available) * 100);
            return (
              <div key={g.id} className="flex items-center gap-2.5">
                <span
                  className={cn(
                    "grid h-8 w-8 shrink-0 place-items-center rounded-lg",
                    reached ? "bg-emerald-400/15 text-emerald-300" : "bg-white/10 text-white",
                  )}
                >
                  <Icon className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-[13px] font-semibold text-white">
                      {goalName(g, t)}
                    </span>
                    <span className="tv-figure tv-figure-secondary shrink-0 text-[11px] text-slate-400">
                      {available ? fmtVal(g, current) : "—"}
                      <span className="text-slate-600"> / {fmtVal(g, g.targetValue)}</span>
                      {reached && (
                        <Check
                          className="ml-1 inline h-3 w-3 text-emerald-300"
                          aria-label={t("goals.reached")}
                        />
                      )}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center gap-2">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/[0.06]">
                      <div
                        className={cn(
                          "h-full rounded-full transition-[width] duration-250",
                          reached ? "bg-emerald-400/80" : "bg-[var(--tv-accent)]",
                        )}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span className="tv-figure tv-figure-secondary w-8 shrink-0 text-right text-[10px] text-slate-500">
                      {available ? `${pct}%` : "—"}
                    </span>
                    {g.kind === "custom" && (
                      <ManualValueInput goal={g} onCommit={(v) => onManualValue(g.id, v)} />
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* La barre dit OÙ il en est ; elle ne dit pas si ça va se faire. Seul
            un objectif de capital est projetable — le moteur rééchantillonne
            des P&L — et il n'affiche rien quand la réponse ne serait pas honnête. */}
        {forecast && (
          <p className="tv-figure tv-figure-secondary border-t border-[var(--tv-border)] pt-2 text-[11px] text-slate-400">
            {t("goals.aChanceAtYour").replace(
              "{a}",
              String(Math.round(forecast.probability * 100)),
            )}
            {forecast.medianDaysToTarget !== null && (
              <span className="text-slate-500">
                {" · "}
                {t("goals.aDIfIt").replace("{a}", String(Math.round(forecast.medianDaysToTarget)))}
              </span>
            )}
          </p>
        )}
      </div>

      {/* ══ LA FEUILLE DE ROUTE : frise des six mois + détail du mois choisi ══ */}
      <div className="glass space-y-3 rounded-3xl p-4">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="tv-title">{t("goals.myPlan")}</h2>
          <span className="tv-num tv-row-label truncate">
            {t("goals.since")} {monthLabel(monthOf(plan, 0))}
          </span>
        </div>

        {/* La frise : six étapes, un clic pour ouvrir le mois. */}
        <div className="grid grid-cols-6 gap-1" role="tablist" aria-label={t("goals.myPlan")}>
          {Array.from({ length: plan.horizonMonths }, (_, i) => {
            const locked = i > cur;
            const completion = monthTaskCompletion(plan, i);
            const complete = completion === 1;
            const active = i === monthIdx;
            return (
              <button
                key={i}
                type="button"
                role="tab"
                aria-selected={active}
                aria-expanded={active}
                disabled={locked}
                onClick={() => setOpenMonth(i)}
                className={cn(
                  "flex min-w-0 flex-col items-center gap-1 rounded-xl border px-1 py-2 transition-colors",
                  active
                    ? "border-[var(--tv-border-accent)] bg-white/[0.08] text-white"
                    : locked
                      ? "cursor-not-allowed border-transparent text-slate-600"
                      : "border-[var(--tv-border)] text-slate-400 hover:border-[var(--tv-border-strong)] hover:text-white",
                )}
              >
                <span
                  className={cn(
                    "grid h-6 w-6 shrink-0 place-items-center rounded-full text-[11px] font-bold",
                    complete && !locked
                      ? "bg-emerald-400/15 text-emerald-300"
                      : i === cur
                        ? "bg-white/15 text-white"
                        : "bg-white/[0.05] text-slate-500",
                  )}
                >
                  {locked ? (
                    <Lock className="h-3 w-3" aria-hidden />
                  ) : complete ? (
                    <Check className="h-3.5 w-3.5" aria-hidden />
                  ) : (
                    i + 1
                  )}
                </span>
                <span className="tv-label w-full truncate text-center text-[10px] capitalize">
                  {monthLabel(monthOf(plan, i))}
                </span>
                <span className="tv-num text-[10px] text-slate-500">
                  {locked ? "·" : `${Math.round(completion * 100)}%`}
                </span>
              </button>
            );
          })}
        </div>

        {/* Le détail du mois choisi : jalons, avancement (mois en cours), actions. */}
        {!openLocked && (
          <div className="animate-fade-in space-y-3 rounded-2xl border border-[var(--tv-border)] bg-[var(--tv-plate-2)] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="tv-num text-[13px] font-semibold capitalize text-white">
                {t("goals.month")} {monthIdx + 1} · {monthLabel(monthOf(plan, monthIdx))}
              </span>
              {monthIdx === cur ? (
                <span className="tv-label rounded-full border border-white/12 bg-white/15 px-1.5 py-0.5 text-white">
                  {t("goals.current2")}
                </span>
              ) : (
                <span className="tv-label text-slate-500">
                  {t("goals.thisMonthSActions")} {openDone}/{openTasks.length}
                </span>
              )}
            </div>

            {/* Les jalons de l'étape, par objectif. */}
            <div className="flex flex-wrap gap-x-3 gap-y-1">
              {plan.goals.map((g) => {
                const available = isGoalMetricAvailable(g, ctx);
                const reached =
                  available &&
                  milestoneReached(g, monthIdx, currentGoalValue(g, ctx), plan.horizonMonths);
                return (
                  <span
                    key={g.id}
                    className="tv-figure tv-figure-secondary text-[11px] text-slate-500"
                  >
                    {goalName(g, t)}
                    {": "}
                    <span
                      className={cn("font-bold", reached ? "text-emerald-300" : "text-slate-200")}
                    >
                      {fmtVal(g, milestoneValue(g, monthIdx, plan.horizonMonths))}
                    </span>
                  </span>
                );
              })}
            </div>

            {/* Avancement par objectif — seulement pour le mois en cours, lui seul est live. */}
            {monthIdx === cur && (
              <div className="grid gap-1.5 border-t border-[var(--tv-border)] pt-2">
                {plan.goals.map((g) => {
                  const current = currentGoalValue(g, ctx);
                  const available = isGoalMetricAvailable(g, ctx);
                  const reached =
                    available && milestoneReached(g, monthIdx, current, plan.horizonMonths);
                  const prog = !available
                    ? null
                    : reached
                      ? 1
                      : goalProgress(g, monthIdx, current, plan.horizonMonths);
                  return (
                    <div key={g.id} className="flex items-center gap-2.5">
                      <span className="w-28 shrink-0 truncate text-[11px] text-slate-500">
                        {goalName(g, t)}
                      </span>
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/[0.06]">
                        <div
                          className={cn(
                            "h-full rounded-full transition-[width] duration-250",
                            reached ? "bg-emerald-400/80" : "bg-[var(--tv-accent)]",
                          )}
                          style={{ width: `${Math.round((prog ?? 0) * 100)}%` }}
                        />
                      </div>
                      <span
                        className={cn(
                          "tv-figure tv-figure-secondary w-9 shrink-0 text-right text-[10px]",
                          reached ? "text-emerald-300" : "text-slate-400",
                        )}
                      >
                        {prog === null ? "—" : `${Math.round(prog * 100)}%`}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Les actions de l'étape : on coche, c'est enregistré. */}
            <div className="space-y-1.5 border-t border-[var(--tv-border)] pt-2">
              <div className="flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 text-white" aria-hidden />
                <span className="tv-label text-white">{t("goals.thisMonthSActions")}</span>
                <span className="tv-num ml-auto text-[11px] text-slate-500">
                  {openDone}/{openTasks.length}
                </span>
              </div>
              {openTasks.map((task) => {
                const done = !!plan.tasksDone[task.key];
                return (
                  <button
                    key={task.key}
                    onClick={() => onToggleTask(task.key, !done)}
                    aria-pressed={done}
                    className={cn(
                      "flex w-full items-start gap-3 rounded-xl border px-3 py-2.5 text-left transition",
                      done
                        ? "border-white/12 bg-white/[0.04]"
                        : "border-white/[0.05] bg-white/[0.03] hover:border-white/[0.14]",
                    )}
                  >
                    <span
                      className={cn(
                        "mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-md border transition",
                        done
                          ? "border-white bg-white text-black"
                          : "border-white/[0.2] text-transparent",
                      )}
                    >
                      <Check className="h-3 w-3" aria-hidden />
                    </span>
                    <span className="min-w-0">
                      <span
                        className={cn(
                          "block text-[13px] font-semibold",
                          done ? "text-slate-400 line-through" : "text-slate-200",
                        )}
                      >
                        {task.title}
                      </span>
                      <span className="mt-0.5 block text-xs leading-relaxed text-slate-500">
                        {task.desc}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** Inline editor for a custom goal's manually-tracked current value. */
function ManualValueInput({ goal, onCommit }: { goal: GoalDef; onCommit: (v: number) => void }) {
  const { t } = useT();
  const [draft, setDraft] = useState(String(goal.manualValue ?? goal.startValue));
  useEffect(() => {
    setDraft(String(goal.manualValue ?? goal.startValue));
  }, [goal.manualValue, goal.startValue]);
  const commit = () => {
    const v = parseFloat(draft.replace(",", "."));
    if (Number.isFinite(v) && v !== (goal.manualValue ?? goal.startValue)) onCommit(v);
  };
  return (
    <input
      type="number"
      inputMode="decimal"
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
      aria-label={t("goals.currentValue")}
      className="tv-figure tv-figure-secondary h-8 w-16 shrink-0 rounded-lg border border-white/[0.1] bg-white/[0.05] px-2 text-right text-[11px] text-white focus:border-white/20 focus:outline-none"
    />
  );
}
