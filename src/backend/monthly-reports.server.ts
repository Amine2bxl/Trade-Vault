import type { SupabaseClient } from "@supabase/supabase-js";
import { serviceClient } from "./billing.server";
import { effectAllowed } from "./cron-tasks";
import { runCronTask, safeError, type CronResult } from "./cron-runner.server";
import { json } from "../shared/response";
import { chainNextInvocation, cursorFrom, runUserBatch } from "./cron-batch";
import type { Trade } from "@/domain/trade";
import { loadTrades } from "./ai-tools/trades";
import {
  buildMonthlyReport,
  monthRange,
  prevMonthOf,
  type MonthlyReportData,
} from "@/domain/monthlyReport";
import { sendWebPush, type PushSubRow } from "./push-crypto.server";
import { currencySymbol, formatMoney, parseCurrency, type CurrencyCode } from "@/shared/currency";

// Monthly report generation core — used by the Vercel cron (service role,
// all active users) and by the on-demand server function (RLS client, self).

/* eslint-disable @typescript-eslint/no-explicit-any */
type AnyClient = SupabaseClient<any, any, any>;

/**
 * Les trades d'un mois, TOUS comptes confondus — par le chargeur UNIQUE du
 * serveur (`ai-tools/trades`), paginé et porteur de la provenance.
 *
 * L'ancienne copie locale lisait sans `.range()` : au-delà de `db.max_rows`
 * (1 000) le rapport était calculé sur une partie du mois sans le dire, et
 * elle ignorait la source du risque et les instants UTC prouvés — le R d'un
 * trade broker et son heure Eastern y restaient inconnus quand l'Analytics,
 * lui, les connaissait.
 */
function loadTradesBetween(
  sb: AnyClient,
  userId: string,
  start: string,
  end: string,
): Promise<Trade[]> {
  return loadTrades(sb, userId, { since: start, until: end });
}

const LANG_NAMES: Record<string, string> = {
  en: "English",
  es: "Spanish",
  pt: "Portuguese",
  fr: "French",
  de: "German",
  it: "Italian",
  nl: "Dutch",
  ru: "Russian",
  zh: "Chinese",
  ja: "Japanese",
  ar: "Arabic",
  hi: "Hindi",
};

/**
 * Étape 5 (option A): a compact Gemini synthesis embedded in the report.
 * Strictly best-effort — any failure returns null and the report ships
 * without a summary rather than failing the whole generation.
 */
async function generateAiSummary(
  report: MonthlyReportData,
  language: string,
  currency: CurrencyCode,
): Promise<string | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || report.trades === 0) return null;

  const targetLanguage = LANG_NAMES[language] || "English";
  const systemPrompt = `You are a quantitative trading performance coach. You receive one month of aggregated journal metrics (JSON). Write a SHORT monthly debrief in ${targetLanguage} using GitHub-flavored Markdown:
- 3 to 5 bullet points max, each citing real numbers from the data (money, %, R).
- Every amount of money is in ${currency}: write it with the ${currencySymbol(currency)} symbol, exactly like ${formatMoney(-1234.5, { currency })} — never with another currency.
- Describe the strongest OBSERVED result (with its sample size when available) and one concrete process action for next month. Do not claim a proven edge or statistical significance.
- The mistakes list contains net P&L of trades TAGGED by the trader, NOT losses caused by mistakes. Trades can have multiple tags; never add these rows together, claim losses were avoidable, or call a tag's P&L a causal cost.
- Null metrics and absent evidence are unavailable, not zero. Never fill in missing Sharpe, Sortino, R, drawdown, execution quality, or trading-rule adherence.
- No headers, no intro, no outro — bullets only. Never invent numbers.`;

  try {
    const res = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: "user", parts: [{ text: JSON.stringify(report) }] }],
          generationConfig: { maxOutputTokens: 1024 },
        }),
      },
    );
    if (!res.ok) {
      console.error("[monthly-report] synthèse refusée", res.status);
      return null;
    }
    const json = await res.json();
    const content: string =
      json?.candidates?.[0]?.content?.parts?.map((p: any) => p.text ?? "").join("") ?? "";
    return content.trim() || null;
  } catch (e) {
    console.error("[monthly-report] synthèse en échec", safeError(e));
    return null;
  }
}

/**
 * Builds and upserts the report for one user + month. Returns null when the
 * user has no trades that month (no empty reports in the history).
 */
export async function generateReportForUser(
  sb: AnyClient,
  userId: string,
  month: string,
  opts: { withAi?: boolean } = {},
): Promise<MonthlyReportData | null> {
  const { start, end } = monthRange(month);
  const prevM = prevMonthOf(month);
  const prevRange = monthRange(prevM);

  const [monthTrades, prevTrades, profileRes] = await Promise.all([
    loadTradesBetween(sb, userId, start, end),
    loadTradesBetween(sb, userId, prevRange.start, prevRange.end),
    // `*` : la colonne `currency` est récente ; un schéma sans elle ne doit pas
    // faire échouer la génération du rapport.
    sb.from("profiles").select("*").eq("id", userId).maybeSingle(),
  ]);
  if (monthTrades.length === 0) return null;

  const startingBalance = Number(profileRes.data?.starting_balance ?? 0) || 0;
  const language = (profileRes.data?.language as string | undefined) || "en";
  // La devise du trader : le débrief écrit par Gemini cite ses montants dans
  // CETTE devise, et non en dollars par défaut.
  const currency = parseCurrency((profileRes.data as { currency?: unknown } | null)?.currency);

  const report = buildMonthlyReport(month, monthTrades, prevTrades, startingBalance);
  if (opts.withAi !== false) {
    report.aiSummary = await generateAiSummary(report, language, currency);
  }

  const { error } = await sb
    .from("monthly_reports")
    .upsert(
      { user_id: userId, month, report, updated_at: new Date().toISOString() },
      { onConflict: "user_id,month" },
    );
  if (error) throw error;
  return report;
}

// Short push copy in the user's language (falls back to English).
const PUSH_COPY: Record<string, { title: string; body: string }> = {
  en: {
    title: "Your monthly report is ready",
    body: "See your {month} performance, setups and leaks.",
  },
  fr: {
    title: "Ton rapport mensuel est prêt",
    body: "Découvre ta performance, tes setups et tes fuites de {month}.",
  },
  es: {
    title: "Tu informe mensual está listo",
    body: "Mira tu rendimiento, setups y fugas de {month}.",
  },
  pt: {
    title: "O seu relatório mensal está pronto",
    body: "Veja o seu desempenho, setups e fugas de {month}.",
  },
  de: {
    title: "Dein Monatsbericht ist fertig",
    body: "Sieh dir deine Performance, Setups und Lecks für {month} an.",
  },
  it: {
    title: "Il tuo report mensile è pronto",
    body: "Guarda la tua performance, i setup e le perdite di {month}.",
  },
  nl: {
    title: "Je maandrapport is klaar",
    body: "Bekijk je prestaties, setups en lekken van {month}.",
  },
  ru: {
    title: "Ваш месячный отчёт готов",
    body: "Посмотрите результаты, сетапы и утечки за {month}.",
  },
  zh: { title: "您的月度报告已生成", body: "查看您 {month} 的表现、策略与失误成本。" },
  ja: {
    title: "月次レポートが完成しました",
    body: "{month} のパフォーマンス、セットアップ、ミスを確認しましょう。",
  },
  ar: { title: "تقريرك الشهري جاهز", body: "اطّلع على أدائك وإعداداتك وأخطائك لشهر {month}." },
  hi: {
    title: "आपकी मासिक रिपोर्ट तैयार है",
    body: "{month} का प्रदर्शन, सेटअप और गलतियाँ देखें।",
  },
};

async function notifyUser(
  sb: AnyClient,
  userId: string,
  month: string,
  language: string,
): Promise<boolean> {
  const { data: subs, error } = await sb
    .from("push_subscriptions")
    .select("id, endpoint, p256dh, auth")
    .eq("user_id", userId);
  if (error || !subs || subs.length === 0) return false;

  const copy = PUSH_COPY[language] ?? PUSH_COPY.en;
  try {
    await sendWebPush(
      subs as PushSubRow[],
      {
        title: copy.title,
        body: copy.body.replace("{month}", month),
        // Deep link: App.tsx reads ?report=YYYY-MM and opens the Reports page.
        url: `/?report=${month}`,
        icon: "/icon-512.png",
      },
      async (id) => {
        await sb.from("push_subscriptions").delete().eq("id", id);
      },
    );
    return true;
  } catch (e) {
    console.error("[monthly-report] notification non envoyée", safeError(e));
    return false;
  }
}

/**
 * Vercel cron entrypoint (see src/server.ts). Runs on the 1st of each month
 * and generates the PREVIOUS month's report for every user who traded then.
 */
export async function handleMonthlyReportsCron(request: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET;
  const auth = request.headers.get("authorization");
  if (!secret || auth !== `Bearer ${secret}`) return json({ error: "unauthorized" }, 401);
  return runCronTask("monthly-reports", ({ dry }) => monthlyPass(request, dry));
}

async function monthlyPass(request: Request, dry: boolean): Promise<CronResult> {
  const sb: AnyClient | null = serviceClient();
  if (!sb) return { error: "supabase service credentials missing" };

  // Previous month (UTC): running on the 1st produces the just-closed month.
  const now = new Date();
  const month = prevMonthOf(
    `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`,
  );
  // Seule la borne BASSE sert au balayage : `runUserBatch` cherche les comptes
  // actifs depuis le début du mois, et `generateReportForUser` re-borne lui-même
  // sur le mois complet.
  const { start } = monthRange(month);

  // Reprise : le curseur voyage dans l'URL, posé par le maillon précédent.
  const after = cursorFrom(request);
  const withAi = effectAllowed("ai");
  const push = effectAllowed("report-push");
  let reports = 0;
  let notified = 0;

  const sweep = { since: start, after, startedAt: Date.now() };
  const batch = await runUserBatch(sb, sweep, async (userId) => {
    if (dry) return;
    const report = await generateReportForUser(sb, userId, month, { withAi });
    if (!report) return;
    reports++;
    if (!push) return;
    const { data: prof } = await sb
      .from("profiles")
      .select("language")
      .eq("id", userId)
      .maybeSingle();
    if (await notifyUser(sb, userId, month, (prof?.language as string | undefined) || "en"))
      notified++;
  });

  // Budget épuisé : on relance la suite plutôt que de laisser la plateforme
  // couper au milieu. Sans ce chaînage, tout ce qui suivait la coupure était
  // perdu jusqu'au mois suivant.
  let chained = false;
  if (batch.hasMore && batch.lastUserId) {
    chained = await chainNextInvocation(request, { after: batch.lastUserId });
  }

  return {
    month,
    accounts: batch.processed,
    reports,
    notified,
    // Une synthèse par rapport au plus : c'est le nombre d'appels IA.
    aiCalls: dry || !withAi ? 0 : reports,
    failed: batch.failed,
    hasMore: batch.hasMore,
    chained,
    resumeAfter: batch.hasMore ? batch.lastUserId : null,
  };
}
