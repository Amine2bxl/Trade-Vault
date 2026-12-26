/* Choix des objectifs (GoalPicker). Le plan lui-même vit dans PlanView.tsx. */
import { useState } from "react";
import {
  Target,
  Wallet,
  TrendingUp,
  ShieldAlert,
  Percent,
  Scale,
  NotebookPen,
  PenLine,
  Bell,
  Check,
  Sparkles,
  Loader2,
} from "@/shared/ui/icons";
import { cn } from "@/shared/ui/cn";
import { useT } from "@/app/i18n/LanguageContext";
import type { TKey } from "@/app/i18n/translations";
import {
  type GoalDef,
  type GoalKind,
  type MeasureCtx,
  currentGoalValue,
  isGoalMetricAvailable,
} from "./goalPlan";
import { formatMoney } from "@/shared/currency";

export { PlanView } from "./PlanView";

const KIND_META: Record<
  GoalKind,
  {
    icon: typeof Target;
    unit: string;
    ph: string;
  }
> = {
  capital: {
    icon: Wallet,
    unit: "$",
    ph: "100000",
  },
  profit_factor: {
    icon: TrendingUp,
    unit: "",
    ph: "2.0",
  },
  max_drawdown: {
    icon: ShieldAlert,
    unit: "%",
    ph: "5",
  },
  win_rate: {
    icon: Percent,
    unit: "%",
    ph: "60",
  },
  avg_rr: {
    icon: Scale,
    unit: "R",
    ph: "2.0",
  },
  discipline: {
    icon: NotebookPen,
    unit: "%",
    ph: "100",
  },
  custom: {
    icon: PenLine,
    unit: "",
    ph: "10",
  },
};

interface Draft {
  selected: boolean;
  target: string;
  label: string;
  unit: string;
  direction: "up" | "down";
  current: string; // custom only — manual start/current value
}

export function GoalPicker({
  ctx,
  busy,
  onGenerate,
}: {
  ctx: MeasureCtx;
  busy: boolean;
  onGenerate: (goals: GoalDef[]) => void;
}) {
  const { t } = useT();
  const kinds = Object.keys(KIND_META) as GoalKind[];
  const [drafts, setDrafts] = useState<Record<GoalKind, Draft>>(
    () =>
      Object.fromEntries(
        kinds.map((k) => [
          k,
          { selected: false, target: "", label: "", unit: "", direction: "up", current: "" },
        ]),
      ) as Record<GoalKind, Draft>,
  );

  const patch = (k: GoalKind, p: Partial<Draft>) =>
    setDrafts((d) => ({ ...d, [k]: { ...d[k], ...p } }));

  const measuredCurrent = (k: GoalKind): number =>
    currentGoalValue({ id: "x", kind: k, startValue: 0, targetValue: 0 }, ctx);

  const buildGoals = (): GoalDef[] | null => {
    const out: GoalDef[] = [];
    for (const k of kinds) {
      const d = drafts[k];
      if (!d.selected) continue;
      const target = parseFloat(d.target.replace(",", "."));
      if (!Number.isFinite(target) || target < 0) return null;
      if (k === "custom") {
        const start = parseFloat(d.current.replace(",", "."));
        if (!d.label.trim() || !Number.isFinite(start)) return null;
        out.push({
          id: crypto.randomUUID(),
          kind: k,
          label: d.label.trim(),
          unit: d.unit.trim() || undefined,
          direction: d.direction,
          startValue: start,
          targetValue: target,
          manualValue: start,
        });
      } else {
        if (!isGoalMetricAvailable({ kind: k }, ctx)) return null;
        out.push({
          id: crypto.randomUUID(),
          kind: k,
          startValue: Math.round(measuredCurrent(k) * 100) / 100,
          targetValue: target,
        });
      }
    }
    return out.length > 0 ? out : null;
  };

  const goals = buildGoals();
  const selectedCount = kinds.filter((k) => drafts[k].selected).length;

  return (
    /* La carte porte `glass`, pas `glass-strong` : elle est POSÉE sur la page,
       elle ne flotte pas au-dessus. La plaque forte est celle des modales. */
    <div className="glass animate-fade-in-up rounded-3xl p-3 md:p-4">
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <div className="min-w-0">
          <h2 className="tv-title">{t("goals.pickYourGoals")}</h2>
          <p className="tv-row-label mt-0.5">{t("goals.selectAsManyAs")}</p>
        </div>
        {selectedCount > 0 && (
          <span className="tv-num shrink-0 rounded-full border border-white/12 bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-white">
            {selectedCount}
          </span>
        )}
      </div>

      <div className="mb-4 grid gap-1.5 sm:grid-cols-2">
        {kinds.map((k) => {
          const m = KIND_META[k];
          const Icon = m.icon;
          const d = drafts[k];
          const available = isGoalMetricAvailable({ kind: k }, ctx);
          const cur = k === "custom" || !available ? null : measuredCurrent(k);
          return (
            <div
              key={k}
              className={cn(
                "overflow-hidden rounded-xl border transition",
                d.selected
                  ? "border-white/20 bg-white/[0.08] sm:col-span-2"
                  : "border-white/[0.06] bg-white/[0.02] hover:border-[var(--tv-border-strong)]",
              )}
            >
              {/* Une rangée, pas une carte : le choix se lit d'un coup d'œil. */}
              <button
                onClick={() => patch(k, { selected: !d.selected })}
                disabled={!available && !d.selected}
                aria-pressed={d.selected}
                className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left"
              >
                <span
                  className={cn(
                    "grid h-7 w-7 shrink-0 place-items-center rounded-lg transition-colors",
                    d.selected ? "bg-white/20 text-white" : "bg-white/[0.04] text-slate-400",
                  )}
                >
                  <Icon className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-semibold text-white">
                    {t(`goals.kind.${k}` as TKey)}
                  </span>
                  <span className="tv-row-label block truncate">
                    {t(`goals.kind.${k}.desc` as TKey)}
                    {cur !== null && (
                      <>
                        {" · "}
                        <span className="tv-figure text-slate-300">
                          {t("goals.current")}:{" "}
                          {m.unit === "$"
                            ? formatMoney(cur, { whole: k === "capital" })
                            : `${cur.toFixed(k === "capital" ? 0 : 2)}${m.unit ?? ""}`}
                        </span>
                      </>
                    )}
                  </span>
                </span>
                <span
                  className={cn(
                    "grid h-5 w-5 shrink-0 place-items-center rounded-md border transition",
                    d.selected
                      ? "border-white/25 bg-white/10 text-white"
                      : "border-white/[0.15] text-transparent",
                  )}
                >
                  <Check className="h-3 w-3" />
                </span>
              </button>

              {d.selected && (
                <div className="animate-fade-in px-3 pb-3">
                  {k === "custom" && (
                    <div className="mb-2.5 grid grid-cols-2 gap-2">
                      <input
                        value={d.label}
                        onChange={(e) => patch(k, { label: e.target.value })}
                        placeholder={t("goals.nameEGBacktest")}
                        className="col-span-2 h-10 rounded-xl border border-white/[0.1] bg-white/[0.05] px-3 text-sm text-white placeholder:text-slate-600 focus:border-white/20 focus:outline-none"
                      />
                      <input
                        value={d.unit}
                        onChange={(e) => patch(k, { unit: e.target.value })}
                        placeholder={t("goals.unitHTrades")}
                        className="h-10 rounded-xl border border-white/[0.1] bg-white/[0.05] px-3 text-sm text-white placeholder:text-slate-600 focus:border-white/20 focus:outline-none"
                      />
                      <div className="flex overflow-hidden rounded-xl border border-white/[0.1]">
                        {(["up", "down"] as const).map((dir) => (
                          <button
                            key={dir}
                            onClick={() => patch(k, { direction: dir })}
                            className={cn(
                              "flex-1 text-xs font-bold transition-colors",
                              d.direction === dir
                                ? "bg-white/20 text-white"
                                : "bg-white/[0.03] text-slate-500",
                            )}
                          >
                            {dir === "up" ? t("goals.increase") : t("goals.decrease")}
                          </button>
                        ))}
                      </div>
                      <input
                        type="number"
                        inputMode="decimal"
                        value={d.current}
                        onChange={(e) => patch(k, { current: e.target.value })}
                        placeholder={t("goals.currentValue2")}
                        className="col-span-2 h-10 rounded-xl border border-white/[0.1] bg-white/[0.05] px-3 text-sm font-bold text-white placeholder:text-slate-600 focus:border-white/20 focus:outline-none"
                      />
                    </div>
                  )}
                  <div className="relative max-w-[240px]">
                    <input
                      type="number"
                      inputMode="decimal"
                      value={d.target}
                      onChange={(e) => patch(k, { target: e.target.value })}
                      placeholder={m.ph}
                      className="h-10 w-full rounded-xl border border-white/[0.1] bg-white/[0.05] px-3 pr-20 text-sm font-bold text-white placeholder:text-slate-600 focus:border-white/20 focus:outline-none"
                    />
                    <span className="tv-label absolute right-3 top-1/2 -translate-y-1/2 text-slate-500">
                      {t("goals.6MoTarget")}
                    </span>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <button
        onClick={() => goals && onGenerate(goals)}
        disabled={busy || !goals}
        className={cn(
          "flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-bold transition",
          goals && !busy ? "tv-accent-fill" : "cursor-not-allowed bg-white/[0.04] text-slate-600",
        )}
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
        {busy
          ? t("goals.generating")
          : selectedCount > 1
            ? t("goals.generateMyActionPlan2").replace("{a}", String(selectedCount))
            : t("goals.generateMyActionPlan")}
      </button>
      <p className="tv-row-label mt-2.5 flex items-center justify-center gap-1.5">
        <Bell className="h-3 w-3" aria-hidden />
        {t("goals.youLlGetPush")}
      </p>
    </div>
  );
}
