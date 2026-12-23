import { useCallback, useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { cronStatus, type CronRunView, type CronStatus } from "@/backend/cron-status.functions";
import type { CronEffect, CronMode, CronTaskId } from "@/backend/cron-tasks";

/**
 * L'état des tâches planifiées — réservé aux administrateurs.
 *
 * La page ne protège rien : la server function `cronStatus` exige une adresse
 * de `ADMIN_EMAILS`. Ici, on ne fait qu'afficher ce refus proprement.
 */
export const Route = createFileRoute("/dev/crons")({
  head: () => ({
    meta: [{ title: "Crons · LUNEA" }, { name: "robots", content: "noindex,nofollow" }],
  }),
  component: DevCronsPage,
});

type Lang = "fr" | "en";

const TASKS: Record<CronTaskId, Record<Lang, string>> = {
  "monthly-reports": { fr: "Rapports mensuels", en: "Monthly reports" },
  "lifecycle-emails": { fr: "Échéances et e-mails", en: "Expiries and emails" },
  "goal-reminders": { fr: "Rappels d'objectifs", en: "Goal reminders" },
  maintenance: { fr: "Entretien de la base", en: "Database upkeep" },
  "economic-calendar": { fr: "Calendrier économique", en: "Economic calendar" },
  "market-history": { fr: "Historique des marchés", en: "Market history" },
  "pattern-scan": { fr: "Recherche de motifs", en: "Pattern scan" },
  "broker-sync": { fr: "Synchro broker", en: "Broker sync" },
};

const EFFECTS: Record<CronEffect, Record<Lang, string>> = {
  "welcome-email": { fr: "E-mail de bienvenue", en: "Welcome email" },
  "first-trade-email": { fr: "E-mail du premier trade", en: "First trade email" },
  "trial-email": { fr: "E-mail de fin d'essai", en: "Trial ending email" },
  "winback-email": { fr: "E-mail de relance", en: "Win-back email" },
  "report-push": { fr: "Notification de rapport", en: "Report notification" },
  "goal-push": { fr: "Notification d'objectifs", en: "Goal notification" },
  ai: { fr: "Appels IA payants", en: "Paid AI calls" },
};

const COPY = {
  fr: {
    title: "Tâches planifiées",
    denied: "Page indisponible depuis ce compte.",
    failed: "État illisible. Réessaie dans un instant.",
    loading: "Chargement",
    refresh: "Actualiser",
    noSecret: "CRON_SECRET est absente : aucune tâche ne tourne.",
    noTrace: "La table des passages n'existe pas encore : rien n'est enregistré.",
    noEmail: "RESEND_API_KEY ou EMAIL_FROM est absente : aucun e-mail ne part.",
    tasks: "Tâches",
    sends: "Envois et dépenses",
    runs: "Derniers passages",
    never: "Jamais passée",
    none: "Aucun passage enregistré.",
    mode: { on: "Active", dry: "À blanc", off: "Coupée" },
    status: { ok: "Réussi", error: "Échec", skipped: "Sans objet" },
    allowed: "Autorisé",
    blocked: "Coupé",
  },
  en: {
    title: "Scheduled tasks",
    denied: "This page is not available from this account.",
    failed: "Status could not be read. Try again in a moment.",
    loading: "Loading",
    refresh: "Refresh",
    noSecret: "CRON_SECRET is missing: no task runs.",
    noTrace: "The run table does not exist yet: nothing is recorded.",
    noEmail: "RESEND_API_KEY or EMAIL_FROM is missing: no email is sent.",
    tasks: "Tasks",
    sends: "Sends and spending",
    runs: "Latest runs",
    never: "Never ran",
    none: "No run recorded.",
    mode: { on: "On", dry: "Dry run", off: "Off" },
    status: { ok: "Done", error: "Failed", skipped: "Not needed" },
    allowed: "Allowed",
    blocked: "Off",
  },
} as const;

const summary = (r: CronRunView) =>
  Object.entries(r.result)
    .filter(([, v]) => v !== null && v !== false && v !== "")
    .map(([k, v]) => `${k} ${v}`)
    .join(" · ");

export function CronStatusView({ status, lang }: { status: CronStatus; lang: Lang }) {
  const c = COPY[lang];
  const when = (iso: string) =>
    new Date(iso).toLocaleString(lang === "fr" ? "fr-FR" : "en-US", {
      dateStyle: "short",
      timeStyle: "short",
    });
  const alerts = [
    !status.configured.cronSecret && c.noSecret,
    !status.traced && c.noTrace,
    !(status.configured.emailKey && status.configured.emailFrom) && c.noEmail,
  ].filter(Boolean) as string[];
  const modeTone: Record<CronMode, string> = {
    on: "text-white",
    dry: "text-slate-300",
    off: "text-slate-500",
  };

  return (
    <>
      {alerts.length > 0 && (
        <ul className="mt-6 space-y-1 rounded-2xl border border-amber-500/25 bg-amber-500/10 px-4 py-3 text-xs text-amber-300">
          {alerts.map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
      )}

      <h2 className="tv-label mt-8 text-slate-500">{c.tasks}</h2>
      <ul className="mt-2 divide-y divide-white/[0.06] rounded-2xl border border-white/[0.08]">
        {status.tasks.map((task) => (
          <li key={task.id} className="px-4 py-3 text-xs">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-sm font-semibold text-white">{TASKS[task.id][lang]}</span>
              <span className={modeTone[task.mode]}>{c.mode[task.mode]}</span>
            </div>
            <p
              className={
                task.last?.status === "error" ? "mt-1 text-red-400" : "mt-1 text-slate-500"
              }
            >
              {task.last
                ? `${when(task.last.startedAt)} · ${c.status[task.last.status]} · ${(task.last.durationMs / 1000).toFixed(1)} s`
                : c.never}
            </p>
          </li>
        ))}
      </ul>

      <h2 className="tv-label mt-8 text-slate-500">{c.sends}</h2>
      <ul className="mt-2 divide-y divide-white/[0.06] rounded-2xl border border-white/[0.08]">
        {status.effects.map((e) => (
          <li key={e.id} className="flex justify-between gap-3 px-4 py-2.5 text-xs">
            <span className="text-slate-300">{EFFECTS[e.id][lang]}</span>
            <span className={e.allowed ? "text-white" : "text-slate-500"}>
              {e.allowed ? c.allowed : c.blocked}
            </span>
          </li>
        ))}
      </ul>

      <h2 className="tv-label mt-8 text-slate-500">{c.runs}</h2>
      {status.runs.length === 0 ? (
        <p className="mt-2 text-xs text-slate-500">{c.none}</p>
      ) : (
        <ul className="mt-2 divide-y divide-white/[0.06] rounded-2xl border border-white/[0.08]">
          {status.runs.map((r) => (
            <li key={r.id} className="px-4 py-2.5 text-xs">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                <span className="tv-num text-slate-500">{when(r.startedAt)}</span>
                <span className="text-slate-200">
                  {TASKS[r.task as CronTaskId]?.[lang] ?? r.task}
                </span>
                <span className="text-slate-500">{c.mode[r.mode]}</span>
                <span className={r.status === "error" ? "text-red-400" : "text-slate-400"}>
                  {c.status[r.status]}
                </span>
              </div>
              {(r.error || summary(r)) && (
                <p className="mt-0.5 break-words text-slate-500">{r.error ?? summary(r)}</p>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function DevCronsPage() {
  const [lang, setLang] = useState<Lang>("en");
  const [status, setStatus] = useState<CronStatus | null>(null);
  const [problem, setProblem] = useState<"denied" | "failed" | null>(null);

  const load = useCallback(() => {
    cronStatus()
      .then((s) => {
        setStatus(s);
        setProblem(null);
      })
      .catch((e: unknown) => {
        const message = e instanceof Error ? e.message : String(e);
        setProblem(/FORBIDDEN|Unauthorized/.test(message) ? "denied" : "failed");
      });
  }, []);
  useEffect(() => {
    try {
      if (window.localStorage.getItem("tv.lang") === "fr") setLang("fr");
    } catch {
      // Stockage indisponible : l'anglais, langue par défaut.
    }
    load();
  }, [load]);

  const c = COPY[lang];
  return (
    <main className="min-h-screen text-slate-200" style={{ background: "var(--tv-bg)" }}>
      <div className="mx-auto max-w-3xl px-4 py-10 md:px-6">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-lg font-semibold text-white">{c.title}</h1>
          {problem !== "denied" && (
            <button type="button" onClick={load} className="btn-ghost">
              {c.refresh}
            </button>
          )}
        </div>
        {problem ? (
          <p className="mt-6 text-sm text-slate-400">{c[problem]}</p>
        ) : status ? (
          <CronStatusView status={status} lang={lang} />
        ) : (
          <p className="mt-6 text-sm text-slate-500">{c.loading}</p>
        )}
      </div>
    </main>
  );
}
