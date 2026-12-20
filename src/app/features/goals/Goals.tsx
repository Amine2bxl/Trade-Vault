import { Button, EmptyState, PageContainer, ScrollArea } from "@/shared/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import MonthCelebration from "./MonthCelebration";
import { Loader2, Flag } from "@/shared/ui/icons";
import { useServerFn } from "@tanstack/react-start";
import { useAuth } from "@/app/contexts/AuthContext";
import { useAccounts } from "@/app/contexts/AccountContext";
import { useT } from "@/app/i18n/LanguageContext";
import { useToast } from "@/app/contexts/ToastContext";
import { useConfirm } from "@/app/contexts/ConfirmContext";
import type { Trade } from "@/app/types";
import { computeStats } from "@/domain/tradeCalcs";
import { useGoalProgress } from "./useGoalProgress";
import { buildDataset } from "@/modules/probability/dataset";
import { forecastCapitalGoal } from "@/modules/probability/goals";
import { loadStartingBalance } from "@/app/store";
import { sendPushToSelf } from "@/backend/push.functions";
import {
  HORIZON,
  type GoalDef,
  type GoalPlan,
  type MeasureCtx,
  currentMonthIndex,
  deleteGoalPlan,
  accountsWithGoalPlan,
  loadGoalPlan,
  monthTaskCompletion,
  saveGoalPlan,
  setTaskDone,
} from "./goalPlan";

// Goals 2.0 — pick SEVERAL fully customizable goals at once; TradeVault
// generates a progressive 6-month action plan: per-goal milestones + concrete
// monthly tasks, checkable and persisted, with push reminders.

import { GoalPicker, PlanView } from "./views";
import { todayLocalDate } from "@/shared/calendar-date";
import { useLiveTable } from "@/app/hooks/useLiveTable";

export default function Goals({
  trades,
  embedded,
}: {
  trades: Trade[];
  /** Imbriqué sous le plan (D-027) : pas de second cadre de page. */
  embedded?: boolean;
}) {
  const { user } = useAuth();
  const { activeId, accounts, switchAccount } = useAccounts();
  const { lang, t } = useT();
  const { toast } = useToast();
  const confirm = useConfirm();
  const fr = lang === "fr";
  const sendPush = useServerFn(sendPushToSelf);

  const [plan, setPlan] = useState<GoalPlan | null>(null);
  const [loading, setLoading] = useState(true);
  /* Un chargement raté affichait le CHOIX des objectifs, vide — exactement
     l'écran « mes objectifs ont disparu ». Il est désormais dit, avec un
     bouton pour réessayer, et rien n'invite à recréer un plan par-dessus. */
  const [loadFailed, setLoadFailed] = useState(false);
  const [elsewhere, setElsewhere] = useState<string[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [startingBalance, setStartingBalance] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    /* Même raison que dans le plan de trading : sans utilisateur ni compte,
       il n'y a rien à charger — donc plus rien à attendre. `loading` restait
       à `true` et la page ne montrait qu'un rond qui tourne. */
    if (!user || !activeId) {
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    setLoadFailed(false);
    Promise.all([
      loadGoalPlan(user.id, activeId),
      loadStartingBalance(user.id),
      accountsWithGoalPlan(user.id).catch(() => [] as string[]),
    ])
      .then(([p, b, ids]) => {
        if (!active) return;
        setPlan(p);
        setStartingBalance(b);
        setElsewhere(ids.filter((id) => id !== activeId));
      })
      .catch((e) => {
        console.error("Failed to load goal plan", e);
        if (active) setLoadFailed(true);
      })
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [user?.id, activeId, attempt]);

  // Plan d'objectifs, compte ou solde changés sur un autre appareil : relecture
  // SILENCIEUSE — pas de retour à l'écran de chargement pour un changement distant.
  const activeIdRef = useRef(activeId);
  activeIdRef.current = activeId;
  const reloadLive = () => {
    if (!user || !activeId) return;
    const key = activeId;
    Promise.all([loadGoalPlan(user.id, key), loadStartingBalance(user.id)])
      .then(([p, b]) => {
        if (key !== activeIdRef.current) return;
        setPlan(p);
        setStartingBalance(b);
      })
      .catch(() => {});
  };
  useLiveTable("profiles", reloadLive);
  useLiveTable("accounts", reloadLive);
  useLiveTable("goal_plans", reloadLive);
  const otherPlanAccount = accounts.find((a) => elsewhere.includes(a.id)) ?? null;

  // Contexte de mesure : hook PARTAGÉ avec Jarvis. Deux implémentations de
  // « où en est cet objectif ? » auraient divergé au premier changement de
  // formule — le trader aurait alors lu deux chiffres différents pour le même
  // objectif selon la page ouverte.
  const { ctx } = useGoalProgress(trades, user?.id, activeId);

  // Projection de l'objectif de capital. La barre de progression dit ou le
  // trader en est ; elle ne dit pas si ca va se faire. `null` quand la
  // question n'a pas de reponse honnete (historique trop court, echeance
  // depassee, objectif deja atteint) — l'interface n'affiche alors rien.
  const capitalForecast = useMemo(() => {
    const goal = plan?.goals.find((g) => g.kind === "capital");
    if (!goal) return null;
    const current = ctx.startingBalance + ctx.stats.totalPnl;
    // Jours de bourse restants sur l'horizon du plan, ~21 par mois.
    const monthsLeft = Math.max(0, (plan?.horizonMonths ?? HORIZON) - currentMonthIndex(plan!));
    return forecastCapitalGoal(buildDataset(trades), {
      currentBalance: current,
      targetBalance: goal.targetValue,
      daysRemaining: Math.round(monthsLeft * 21),
    });
  }, [plan, ctx, trades]);

  const generate = useCallback(
    async (goals: GoalDef[]) => {
      if (!user || !activeId || busy || goals.length === 0) return;
      setBusy(true);
      const p: GoalPlan = {
        goals,
        startedAt: todayLocalDate(),
        horizonMonths: HORIZON,
        tasksDone: {},
      };
      try {
        await saveGoalPlan(user.id, activeId, p);
        setPlan(p);
        toast(t("goals.actionPlanGenerated6"), "success");
        // Confirmation push (mobile + desktop) — best-effort.
        sendPush({
          data: {
            title: t("goals.yourActionPlanIs"),
            body: t("goals.aGoalSB")
              .replace("{a}", String(goals.length))
              .replace("{b}", String(HORIZON)),
            url: "/",
          },
        }).catch(() => {});
      } catch (e) {
        console.error("Failed to save goal plan", e);
        toast(t("app.saveTradeFailed"), "error");
      } finally {
        setBusy(false);
      }
    },
    [user, activeId, busy, toast, t, sendPush],
  );

  const removePlan = useCallback(async () => {
    if (!user || !activeId || busy || !plan) return;
    if (!(await confirm(t("goals.deleteThisPlanAnd"), { danger: true }))) return;
    setBusy(true);
    try {
      await deleteGoalPlan(user.id, activeId);
      setPlan(null);
    } catch (e) {
      console.error("Failed to delete goal plan", e);
    } finally {
      setBusy(false);
    }
  }, [user, activeId, busy, plan, confirm, t]);

  const toggleTask = useCallback(
    async (key: string, done: boolean) => {
      if (!user || !activeId || !plan) return;
      // Optimistic — revert on failure.
      const prev = plan;
      const optimistic = {
        ...plan,
        tasksDone: done
          ? { ...plan.tasksDone, [key]: true }
          : Object.fromEntries(Object.entries(plan.tasksDone).filter(([k]) => k !== key)),
      };
      setPlan(optimistic);
      try {
        await setTaskDone(user.id, activeId, prev, key, done);
        // All tasks of the current month just completed → celebrate + push.
        const i = currentMonthIndex(optimistic);
        if (done && monthTaskCompletion(optimistic, i) === 1) {
          /* UNE ANIMATION, PAS UN TOAST DE PLUS. Le jalon se fêtait dans la
             même bande grise que « trade enregistré » : un mois de travail et
             un clic recevaient exactement le même accusé de réception. */
          setFete({ mois: i + 1, total: optimistic.horizonMonths });
          sendPush({
            data: {
              title: t("goals.monthComplete"),
              body: t("goals.stepABEvery")
                .replace("{a}", String(i + 1))
                .replace("{b}", String(optimistic.horizonMonths)),
              url: "/",
            },
          }).catch(() => {});
        }
      } catch (e) {
        console.error("Failed to toggle task", e);
        setPlan(prev);
      }
    },
    [user, activeId, plan, toast, t, sendPush],
  );

  const [fete, setFete] = useState<{ mois: number; total: number } | null>(null);

  const updateManualValue = useCallback(
    async (goalId: string, value: number) => {
      if (!user || !activeId || !plan) return;
      const next: GoalPlan = {
        ...plan,
        goals: plan.goals.map((g) => (g.id === goalId ? { ...g, manualValue: value } : g)),
      };
      setPlan(next);
      try {
        await saveGoalPlan(user.id, activeId, next);
      } catch (e) {
        console.error("Failed to update goal value", e);
      }
    },
    [user, activeId, plan],
  );

  if (loading) {
    return (
      <Frame embedded={embedded}>
        <div className="glass rounded-3xl p-10 flex justify-center">
          <Loader2 className="w-6 h-6 text-white/70 animate-spin" />
        </div>
      </Frame>
    );
  }

  return (
    <Frame embedded={embedded}>
      <ScrollArea className="">
        {loadFailed ? (
          <EmptyState
            icon={<Flag className="h-6 w-6" />}
            title={t("goals.loadFailed")}
            action={
              <Button size="sm" variant="ghost" onClick={() => setAttempt((n) => n + 1)}>
                {t("error.retry")}
              </Button>
            }
          />
        ) : !plan ? (
          <>
            {otherPlanAccount && (
              <div className="mb-3 flex items-center gap-3 rounded-xl border border-[var(--tv-border)] bg-[var(--tv-plate-1)] px-3 py-2.5">
                <Flag className="h-4 w-4 shrink-0 text-[var(--tv-accent)]" />
                <span className="min-w-0 flex-1 truncate text-sm text-slate-300">
                  {t("goals.onOtherAccount").replace("{account}", otherPlanAccount.name)}
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => switchAccount(otherPlanAccount.id)}
                >
                  {t("goals.openThere")}
                </Button>
              </div>
            )}
            <GoalPicker ctx={ctx} busy={busy} onGenerate={generate} />
          </>
        ) : (
          <PlanView
            plan={plan}
            ctx={ctx}
            fr={fr}
            lang={lang}
            busy={busy}
            onDelete={removePlan}
            onToggleTask={toggleTask}
            onManualValue={updateManualValue}
            forecast={capitalForecast}
          />
        )}
      </ScrollArea>

      {fete && (
        <MonthCelebration mois={fete.mois} total={fete.total} onDone={() => setFete(null)} />
      )}
    </Frame>
  );
}

/** Le cadre de la page, ou rien quand les objectifs vivent sous le plan. */
function Frame({ embedded, children }: { embedded?: boolean; children: React.ReactNode }) {
  return embedded ? (
    <div className="min-w-0">{children}</div>
  ) : (
    <PageContainer>{children}</PageContainer>
  );
}

/* ───────────────────────── Goal picker (multi-select) ───────────────────────── */
