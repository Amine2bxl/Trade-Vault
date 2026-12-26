import { serviceClient } from "./billing.server";
import { runCronTask, type CronResult } from "./cron-runner.server";
import { expireStaleProposals } from "./proposals.functions";
import { AGENT_RUNS_RETENTION_DAYS, purgeOldAgentRuns } from "./telemetry.server";
import { json } from "../shared/response";

/**
 * L'ENTRETIEN DE LA BASE — mesures IA de plus de 90 jours, propositions
 * échues, traces de tâches de plus de 90 jours.
 *
 * Greffé sur le passage quotidien de `lifecycle-emails` (`server.ts`) : le
 * plan Vercel limite le nombre de tâches. C'est pourtant une tâche à part,
 * avec son interrupteur et sa trace : couper les e-mails ne doit pas couper
 * les purges, ni l'inverse.
 */
const CRON_RUNS_RETENTION_DAYS = 90;

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();

export async function handleMaintenanceCron(request: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`)
    return json({ error: "unauthorized" }, 401);
  return runCronTask("maintenance", ({ dry }) => maintenancePass(dry));
}

async function maintenancePass(dry: boolean): Promise<CronResult> {
  const sb = serviceClient();
  if (!sb) return { error: "supabase service credentials missing" };

  if (dry) {
    const [runs, proposals] = await Promise.all([
      sb
        .from("ai_agent_runs")
        .select("id", { count: "exact", head: true })
        .lt("created_at", daysAgo(AGENT_RUNS_RETENTION_DAYS)),
      sb
        .from("agent_proposals")
        .select("id", { count: "exact", head: true })
        .eq("status", "pending")
        .lt("expires_at", new Date().toISOString()),
    ]);
    return { agentRunsToPurge: runs.count ?? 0, proposalsToExpire: proposals.count ?? 0 };
  }

  const { purged } = await purgeOldAgentRuns();
  const proposalsExpired = await expireStaleProposals(sb);
  await sb.from("cron_runs").delete().lt("started_at", daysAgo(CRON_RUNS_RETENTION_DAYS));
  return { agentRunsPurged: purged, proposalsExpired };
}
