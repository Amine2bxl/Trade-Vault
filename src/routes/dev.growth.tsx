import { useCallback, useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  activationReport,
  type ActivationCohort,
  type ActivationReport,
} from "@/backend/growth.functions";

/**
 * Ce que deviennent les inscrits, semaine par semaine — réservé aux
 * administrateurs. La server function `activationReport` porte la garde.
 */
export const Route = createFileRoute("/dev/growth")({
  head: () => ({
    meta: [{ title: "Activation · LUNEA" }, { name: "robots", content: "noindex,nofollow" }],
  }),
  component: DevGrowthPage,
});

type Lang = "fr" | "en";
type Step = Exclude<keyof ActivationCohort, "week" | "signups">;

const STEPS: Step[] = ["onboarded", "firstTrade", "fiveTrades", "stillActive", "paying"];

const COPY = {
  fr: {
    title: "Activation",
    denied: "Page indisponible depuis ce compte.",
    failed: "Mesure illisible. Réessaie dans un instant.",
    loading: "Chargement",
    refresh: "Actualiser",
    missing: "La migration activation_cohorts n'est pas encore appliquée : rien à lire.",
    empty: "Aucune inscription sur la période.",
    total: "Douze dernières semaines",
    week: "Semaine du",
    signups: "Inscrits",
    onboarded: "Accueil fini",
    firstTrade: "1er trade",
    fiveTrades: "5 trades",
    stillActive: "Actifs après 7 j",
    paying: "Payants",
    note: "Les trades d'exemple ne comptent pas. « Actifs après 7 j » : un trade saisi plus de sept jours après l'inscription, donc toujours zéro pour la dernière semaine.",
  },
  en: {
    title: "Activation",
    denied: "This page is not available from this account.",
    failed: "Figures could not be read. Try again in a moment.",
    loading: "Loading",
    refresh: "Refresh",
    missing: "The activation_cohorts migration is not applied yet: nothing to read.",
    empty: "No sign-up in this period.",
    total: "Last twelve weeks",
    week: "Week of",
    signups: "Sign-ups",
    onboarded: "Onboarded",
    firstTrade: "1st trade",
    fiveTrades: "5 trades",
    stillActive: "Active after 7d",
    paying: "Paying",
    note: "Example trades do not count. “Active after 7d” means a trade logged more than seven days after signing up, so the latest week is always zero.",
  },
} as const;

export function ActivationView({ report, lang }: { report: ActivationReport; lang: Lang }) {
  const c = COPY[lang];
  if (!report.available) return <p className="mt-6 text-sm text-slate-400">{c.missing}</p>;
  if (report.cohorts.length === 0) return <p className="mt-6 text-sm text-slate-400">{c.empty}</p>;

  const sum = (key: Step | "signups") => report.cohorts.reduce((n, r) => n + r[key], 0);
  const signups = sum("signups");
  const share = (n: number, of: number) => (of > 0 ? `${Math.round((n / of) * 100)}%` : "0%");

  return (
    <>
      <h2 className="tv-label mt-8 text-slate-500">{c.total}</h2>
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-3 lg:grid-cols-6">
        <div>
          <dt className="text-xs text-slate-500">{c.signups}</dt>
          <dd className="tv-num mt-1 text-2xl font-semibold text-white">{signups}</dd>
        </div>
        {STEPS.map((step) => (
          <div key={step}>
            <dt className="text-xs text-slate-500">{c[step]}</dt>
            <dd className="tv-num mt-1 text-2xl font-semibold text-white">
              {sum(step)}
              <span className="ml-2 text-sm font-normal text-slate-500">
                {share(sum(step), signups)}
              </span>
            </dd>
          </div>
        ))}
      </dl>

      <div className="mt-8 overflow-x-auto rounded-2xl border border-white/[0.08]">
        <table className="w-full min-w-[640px] text-left text-xs">
          <thead className="text-slate-500">
            <tr>
              <th scope="col" className="px-4 py-3 font-medium">
                {c.week}
              </th>
              {(["signups", ...STEPS] as const).map((key) => (
                <th key={key} scope="col" className="px-4 py-3 text-right font-medium">
                  {c[key]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.06] border-t border-white/[0.06]">
            {report.cohorts.map((r) => (
              <tr key={r.week}>
                <th scope="row" className="tv-num px-4 py-2.5 font-normal text-slate-300">
                  {new Date(`${r.week}T12:00:00`).toLocaleDateString(
                    lang === "fr" ? "fr-FR" : "en-US",
                    { day: "numeric", month: "short", year: "numeric" },
                  )}
                </th>
                {(["signups", ...STEPS] as const).map((key) => (
                  <td
                    key={key}
                    className={`tv-num px-4 py-2.5 text-right ${r[key] === 0 ? "text-slate-600" : "text-white"}`}
                  >
                    {r[key]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 max-w-[70ch] text-xs leading-relaxed text-slate-500">{c.note}</p>
    </>
  );
}

function DevGrowthPage() {
  const [lang, setLang] = useState<Lang>("en");
  const [report, setReport] = useState<ActivationReport | null>(null);
  const [problem, setProblem] = useState<"denied" | "failed" | null>(null);

  const load = useCallback(() => {
    activationReport()
      .then((r) => {
        setReport(r);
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
      <div className="mx-auto max-w-5xl px-4 py-10 md:px-6">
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
        ) : report ? (
          <ActivationView report={report} lang={lang} />
        ) : (
          <p className="mt-6 text-sm text-slate-500">{c.loading}</p>
        )}
      </div>
    </main>
  );
}
