import { serviceClient } from "./billing.server";
import { cronMode, type CronMode, type CronTaskId } from "./cron-tasks";
import { safeError } from "./safe-error";
import { json } from "../shared/response";

export { safeError };

/**
 * L'EXÉCUTION D'UNE TÂCHE PLANIFIÉE — mode, chronomètre, trace.
 *
 * Chaque passage laisse une ligne dans `cron_runs` : quand, combien de temps,
 * dans quel mode, avec quel résultat ou quelle erreur. Avant, une tâche qui ne
 * tournait pas et une tâche sans rien à faire se ressemblaient : silence.
 *
 * La trace ne contient que des NOMBRES. Jamais une adresse, un prénom ou un
 * identifiant de compte (`safeResult`).
 */

/** Ce qu'une tâche rend : des compteurs, à plat. */
export type CronResult = Record<string, number | string | boolean | null | undefined>;

export interface CronContext {
  /** À blanc : compter, ne rien écrire, ne rien envoyer. */
  dry: boolean;
}

function safeResult(result: CronResult): CronResult {
  const out: CronResult = {};
  for (const [key, value] of Object.entries(result)) {
    // Le curseur de reprise est un identifiant de compte : il voyage dans la
    // réponse et l'URL du maillon suivant, jamais dans la trace.
    if (key === "resumeAfter" || value === undefined) continue;
    out[key] = typeof value === "string" ? safeError(value) : value;
  }
  return out;
}

export interface CronRunRow {
  task: CronTaskId;
  mode: CronMode;
  status: "ok" | "error" | "skipped";
  started_at: string;
  duration_ms: number;
  result: CronResult;
  error: string | null;
}

/** Sans la table (migration pas encore appliquée), la trace va au journal du
 *  serveur ; la tâche, elle, n'échoue jamais pour cette raison. */
async function record(row: CronRunRow): Promise<void> {
  console.log(
    `[cron] ${row.task} ${row.mode} ${row.status} ${row.duration_ms}ms`,
    JSON.stringify(row.result),
    row.error ?? "",
  );
  try {
    const sb = serviceClient();
    if (!sb) return;
    const { error } = await sb.from("cron_runs").insert(row);
    if (error) console.warn("[cron] trace non enregistrée", safeError(error));
  } catch (e) {
    console.warn("[cron] trace non enregistrée", safeError(e));
  }
}

/** L'appelant doit avoir vérifié `CRON_SECRET`. */
export async function runCronTask(
  task: CronTaskId,
  work: (ctx: CronContext) => Promise<CronResult>,
  save: (row: CronRunRow) => Promise<void> = record,
): Promise<Response> {
  const mode = cronMode(task);
  const started = Date.now();
  const base = { task, mode, started_at: new Date(started).toISOString() };

  if (mode === "off") {
    await save({ ...base, status: "skipped", duration_ms: 0, result: {}, error: null });
    return json({ task, mode, skipped: "off" });
  }
  try {
    const result = await work({ dry: mode === "dry" });
    // Une tâche qui rend `error` a échoué sans lever : la trace le dit.
    const failed = typeof result.error === "string" && result.error !== "";
    await save({
      ...base,
      status: failed ? "error" : typeof result.skipped === "string" ? "skipped" : "ok",
      duration_ms: Date.now() - started,
      result: safeResult({ ...result, error: undefined }),
      error: failed ? safeError(result.error) : null,
    });
    return json({ task, mode, ...result });
  } catch (e) {
    const error = safeError(e);
    await save({ ...base, status: "error", duration_ms: Date.now() - started, result: {}, error });
    return json({ task, mode, error }, 500);
  }
}
