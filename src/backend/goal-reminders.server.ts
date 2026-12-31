import { serviceClient } from "./billing.server";
import { effectAllowed } from "./cron-tasks";
import { runCronTask, safeError, type CronResult } from "./cron-runner.server";
import { json } from "../shared/response";
import { sendWebPush, type PushSubRow } from "./push-crypto.server";

// Goal-plan push reminders. Piggybacks on the DAILY lifecycle cron (8:00 UTC,
// see src/server.ts) but only acts on MONDAYS: one weekly nudge listing how
// many of this month's plan actions are still open. Relevant, never spammy.

interface GoalRow {
  id?: string;
  kind?: string;
}

interface PlanRow {
  user_id: string;
  goals: GoalRow[] | null;
  tasks_done: Record<string, boolean> | null;
  started_at: string;
  horizon_months: number;
}

/** Months elapsed since started_at, clamped to the plan horizon. */
function monthIndex(startedAt: string, horizon: number, now: Date): number {
  const start = new Date(`${startedAt}T12:00:00Z`);
  const months =
    (now.getUTCFullYear() - start.getUTCFullYear()) * 12 +
    (now.getUTCMonth() - start.getUTCMonth());
  return Math.max(0, Math.min(horizon - 1, months));
}

/** Mirror of tasksForMonth's count (src/app/features/goals/goalPlan.ts):
 *  2 tasks per measured goal, 1 per custom goal, +1 generic. */
function expectedTaskCount(goals: GoalRow[]): number {
  let n = 1; // generic
  for (const g of goals) n += g.kind === "custom" ? 1 : 2;
  return n;
}

/** Le pluriel s'accorde : « 1 action(s) … encore ouvertes » ne se dit pas. */
const COPY: Record<string, { title: string; body: (n: number, month: number) => string }> = {
  en: {
    title: "Your action plan this week",
    body: (n, m) =>
      `${n} ${n === 1 ? "action" : "actions"} from month ${m} still open. Tick one off today.`,
  },
  fr: {
    title: "Ton plan d'action cette semaine",
    body: (n, m) =>
      `${n} ${n === 1 ? "action du mois" : "actions du mois"} ${m} encore ${n === 1 ? "ouverte" : "ouvertes"}. Coche-en une aujourd'hui.`,
  },
  es: {
    title: "Tu plan de acción esta semana",
    body: (n, m) =>
      `${n} ${n === 1 ? "acción" : "acciones"} del mes ${m} por completar. Marca una hoy.`,
  },
  pt: {
    title: "O seu plano de ação esta semana",
    body: (n, m) =>
      `${n} ${n === 1 ? "ação" : "ações"} do mês ${m} por concluir. Conclua uma hoje.`,
  },
  de: {
    title: "Dein Aktionsplan diese Woche",
    body: (n, m) =>
      `${n} ${n === 1 ? "Aktion" : "Aktionen"} aus Monat ${m} noch offen. Hak heute eine ab.`,
  },
};

export async function handleGoalRemindersCron(request: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET;
  const auth = request.headers.get("authorization");
  if (!secret || auth !== `Bearer ${secret}`) return json({ error: "unauthorized" }, 401);
  return runCronTask("goal-reminders", ({ dry }) => remindGoals(dry, new Date()));
}

/** Comptes traités par requête : sans borne, PostgREST tronque en silence. */
const PAGE = 500;

async function remindGoals(dry: boolean, now: Date): Promise<CronResult> {
  // Un rappel par semaine : le lundi seulement, bien que le passage soit quotidien.
  if (now.getUTCDay() !== 1) return { skipped: "not monday" };
  const sb = serviceClient();
  if (!sb) return { error: "supabase service credentials missing" };
  const silent = dry || !effectAllowed("goal-push");

  let plans = 0;
  let notified = 0;
  let waiting = 0;
  let failed = 0;
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await sb
      .from("goal_plans")
      .select("user_id, goals, tasks_done, started_at, horizon_months")
      .order("user_id", { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) return { error: error.message, plans, notified };
    const page = (data ?? []) as PlanRow[];
    plans += page.length;

    for (const plan of page) {
      try {
        const goals = Array.isArray(plan.goals) ? plan.goals : [];
        if (goals.length === 0) continue;
        const i = monthIndex(plan.started_at, Number(plan.horizon_months) || 6, now);
        const done = Object.entries(plan.tasks_done ?? {}).filter(
          ([k, v]) => v && k.startsWith(`${i}:`),
        ).length;
        const pending = expectedTaskCount(goals) - done;
        if (pending <= 0) continue;

        const [{ data: subs }, { data: prof }] = await Promise.all([
          sb
            .from("push_subscriptions")
            .select("id, endpoint, p256dh, auth")
            .eq("user_id", plan.user_id),
          sb.from("profiles").select("language").eq("id", plan.user_id).maybeSingle(),
        ]);
        if (!subs || subs.length === 0) continue;
        if (silent) {
          waiting++;
          continue;
        }

        const copy = COPY[(prof?.language as string) ?? "en"] ?? COPY.en;
        await sendWebPush(
          subs as PushSubRow[],
          {
            title: copy.title,
            body: copy.body(pending, i + 1),
            url: "/",
            icon: "/icon-512.png",
          },
          async (id) => {
            await sb.from("push_subscriptions").delete().eq("id", id);
          },
        );
        notified++;
      } catch (e) {
        failed++;
        console.error("[goal-reminders] un rappel a échoué", safeError(e));
      }
    }
    if (page.length < PAGE) break;
  }
  return { plans, notified, waiting, failed };
}
