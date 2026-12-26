import { createServerFn } from "@tanstack/react-start";
import { requireAdminAccess } from "./require-admin";
import {
  CRON_EFFECTS,
  CRON_TASK_IDS,
  cronMode,
  effectAllowed,
  type CronEffect,
  type CronMode,
  type CronTaskId,
} from "./cron-tasks";

/**
 * L'ÉTAT DES TÂCHES PLANIFIÉES — pour la page `/dev/crons`, réservée aux
 * adresses de `ADMIN_EMAILS` (la garde est ici, pas dans la page).
 *
 * Ne rend que des compteurs et des oui/non : ni valeur de variable, ni compte.
 */
export interface CronRunView {
  id: number;
  task: string;
  mode: CronMode;
  status: "ok" | "error" | "skipped";
  startedAt: string;
  durationMs: number;
  result: Record<string, string | number | boolean | null>;
  error: string | null;
}

export interface CronStatus {
  /** `false` tant que la migration `cron_runs` n'est pas appliquée. */
  traced: boolean;
  configured: { cronSecret: boolean; emailKey: boolean; emailFrom: boolean };
  tasks: { id: CronTaskId; mode: CronMode; last: CronRunView | null }[];
  effects: { id: CronEffect; allowed: boolean }[];
  runs: CronRunView[];
}

export const cronStatus = createServerFn({ method: "GET" })
  .middleware([requireAdminAccess])
  .handler(async (): Promise<CronStatus> => {
    const { serviceClient } = await import("./billing.server");
    const sb = serviceClient();
    const { data, error } = sb
      ? await sb
          .from("cron_runs")
          .select("id, task, mode, status, started_at, duration_ms, result, error")
          .order("started_at", { ascending: false })
          .limit(200)
      : { data: null, error: true };

    const runs = ((data ?? []) as Record<string, unknown>[]).map(
      (r): CronRunView => ({
        id: Number(r.id),
        task: String(r.task),
        mode: r.mode as CronMode,
        status: r.status as CronRunView["status"],
        startedAt: String(r.started_at),
        durationMs: Number(r.duration_ms),
        result: (r.result ?? {}) as CronRunView["result"],
        error: (r.error as string | null) ?? null,
      }),
    );
    return {
      traced: !error,
      configured: {
        cronSecret: !!process.env.CRON_SECRET,
        emailKey: !!process.env.RESEND_API_KEY,
        emailFrom: !!process.env.EMAIL_FROM,
      },
      tasks: CRON_TASK_IDS.map((id) => ({
        id,
        mode: cronMode(id),
        last: runs.find((r) => r.task === id) ?? null,
      })),
      effects: CRON_EFFECTS.map((id) => ({ id, allowed: effectAllowed(id) })),
      runs: runs.slice(0, 50),
    };
  });
