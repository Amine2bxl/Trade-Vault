import { fill } from "@/shared/plural";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  FileText,
  Loader2,
  AlertTriangle,
  RefreshCw,
  Bot,
  CheckCircle2,
  Printer,
  ChevronDown,
  Clock3,
} from "@/shared/ui/icons";
import { TradeVaultSymbol } from "@/shared/ui/TradeVaultSymbol";
import { SITE_URL } from "@/shared/site";
import { useAuth } from "@/app/contexts/AuthContext";
import { useToast } from "@/app/contexts/ToastContext";
import { useT } from "@/app/i18n/LanguageContext";
import { loadMonthlyReports, type MonthlyReportRow } from "@/app/store";
import {
  buildMonthlyReport,
  isLegacyMonthlyReport,
  prevMonthOf,
  type MonthlyReportData,
} from "@/domain/monthlyReport";
import { useAccounts } from "@/app/contexts/AccountContext";
import { localMonthOf, todayLocalDate } from "@/shared/calendar-date";
import { statsBySession, MIN_BUCKET_SAMPLE } from "@/domain/quantStats";
import { currencySymbol, formatMoney, useCurrency, useMoneyDisplay } from "@/shared/currency";
import { missingReportMonths } from "./reportMonths";
import { matchesReport, monthWeeks } from "./reportModel";
import { MonthDays } from "./MonthDays";
import { YearRail } from "./YearRail";
import "./reports.css";
import { generateMyMonthlyReport } from "@/backend/reports.functions";
import { formatPnl, formatPct, formatWinRate } from "@/domain/tradeCalcs";
import { Skeleton } from "@/app/components/Skeleton";
import EquityChart from "@/app/trading/EquityChart";
import { PnlFigure } from "@/app/trading/PnlFigure";
import { RBar } from "@/app/trading/RBar";
import MarkdownAnswer from "@/app/components/MarkdownAnswer";
import { cn } from "@/shared/ui/cn";
import type { Trade } from "@/app/types";
import { PageContainer, Button, Graduation, Kpi, ScrollArea } from "@/shared/ui";
import { usePageActions } from "@/app/contexts/PageActionsContext";
import { useLiveTable } from "@/app/hooks/useLiveTable";

const LOCALE_MAP: Record<string, string> = {
  en: "en-US",
  es: "es-ES",
  pt: "pt-PT",
  fr: "fr-FR",
  de: "de-DE",
  it: "it-IT",
  nl: "nl-NL",
  ru: "ru-RU",
  zh: "zh-CN",
  ja: "ja-JP",
  ar: "ar-SA",
  hi: "hi-IN",
};

/** "2026-06" → "June 2026" in the app language. */
/** Le domaine imprimé au pied du PDF (`tradevault.be`, sans protocole). */
const SITE_HOST = SITE_URL.replace(/^https?:\/\//, "");

function monthLabel(month: string, locale: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }).format(
    new Date(Date.UTC(y, m - 1, 1)),
  );
}

/**
 * LA PAGE RAPPORTS - un DOCUMENT, plus une pile d'accordéons.
 *
 * L'ancienne page empilait tous les mois repliés : on ouvrait une ligne, on
 * lisait un montant, on refermait. Le rapport n'existait jamais comme objet -
 * d'où la sensation de « juste le profit du mois ».
 *
 * Ici la page a deux étages, et un seul rapport à la fois :
 *
 *   • L'ANNÉE - douze mois : ouvrir un rapport, ou générer celui qui manque.
 *   • LA FEUILLE - le rapport, toujours déplié : résultat et constats, chiffres
 *     de tête, courbe, jours et semaines, setups, erreurs, composition,
 *     comparaison, débrief.
 *
 * Et parce que c'est une feuille, elle S'IMPRIME : `window.print()` plus la
 * feuille de style d'impression (`@media print` dans styles.css) donnent un
 * PDF A4 sur fond blanc via « Enregistrer au format PDF » du navigateur.
 * Zéro dépendance ajoutée, et le PDF contient le vrai texte - pas une image.
 */
/**
 * LE MOIS EN COURS - construit à la volée, jamais archivé.
 *
 * Les rapports stockés ne couvrent que des mois TERMINÉS (règle de
 * `reportMonths`). Le mois courant est calculé ici, depuis les trades du
 * compte, par le même `buildMonthlyReport` que le serveur : mêmes chiffres,
 * mêmes définitions. Il est marqué « en cours » partout où il s'affiche, pour
 * qu'on ne le prenne jamais pour un bilan définitif.
 */
function useLiveMonthRow(trades: Trade[], startingBalance: number): MonthlyReportRow | null {
  return useMemo(() => {
    if (trades.length === 0) return null;
    const month = localMonthOf(new Date());
    const prev = prevMonthOf(month);
    const monthTrades = trades.filter((tr) => tr.date.slice(0, 7) === month);
    const prevTrades = trades.filter((tr) => tr.date.slice(0, 7) === prev);
    return {
      id: `live-${month}`,
      month,
      report: buildMonthlyReport(month, monthTrades, prevTrades, startingBalance),
      createdAt: new Date().toISOString(),
    };
  }, [trades, startingBalance]);
}

export default function Reports({ trades }: { trades: Trade[] }) {
  const { user } = useAuth();
  const { activeAccount, accounts } = useAccounts();
  const { t, lang } = useT();
  const { toast } = useToast();
  const locale = LOCALE_MAP[lang] || "en-US";

  const [rows, setRows] = useState<MonthlyReportRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [selected, setSelected] = useState<string | null>(() => {
    // Deep link from the push notification: /?report=YYYY-MM
    if (typeof window === "undefined") return null;
    const m = new URLSearchParams(window.location.search).get("report");
    return m && /^\d{4}-\d{2}$/.test(m) ? m : null;
  });

  const refresh = useCallback(async () => {
    // Sans compte (déconnexion, banc d'essai) : rien à lire - on sort de
    // l'attente au lieu de laisser le squelette tourner pour toujours.
    if (!user) {
      setLoading(false);
      return;
    }
    try {
      setRows(await loadMonthlyReports(user.id));
    } catch (e) {
      console.error("Failed to load reports", e);
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    setLoading(true);
    refresh();
  }, [refresh]);
  // Rapport généré sur un autre appareil (ou par le cron) : la liste suit.
  useLiveTable("monthly_reports", () => void refresh());

  // Les mois générables viennent des TRADES, plus du seul « mois dernier ».
  // Un historique de six mois saisi à la main ou importé donne donc bien six
  // rapports - c'est exactement ce que le backfill CSV fait déjà, via la même
  // fonction pure (`missingReportMonths`) pour éviter deux définitions.
  const missing = useMemo(
    () =>
      missingReportMonths(
        trades.map((tr) => tr.date),
        rows.map((r) => r.month),
      ),
    [trades, rows],
  );

  /** Nombre de trades par mois - sert à montrer ce que le rapport contiendra. */
  const tradesByMonth = useMemo(() => {
    const map = new Map<string, number>();
    for (const tr of trades) {
      const m = tr.date.slice(0, 7);
      map.set(m, (map.get(m) ?? 0) + 1);
    }
    return map;
  }, [trades]);

  /** Génère une liste de mois à la suite, puis rafraîchit une seule fois. */
  const generateMonths = useCallback(
    async (months: string[], withAi = true) => {
      if (generating || months.length === 0) return;
      setGenerating(true);
      let done = 0;
      try {
        for (const month of months) {
          try {
            const res = await generateMyMonthlyReport({ data: { month, withAi } });
            if (res.report) done++;
          } catch (e) {
            console.error("Failed to generate report", month, e);
          }
        }
        if (done === 0) {
          toast(t("reports.noTradesForMonth"), "info");
        } else {
          toast(
            done === 1
              ? t("reports.generated")
              : t("reports.generatedN").replace("{n}", String(done)),
            "success",
          );
          if (months.length === 1) setSelected(months[0]);
          await refresh();
        }
      } finally {
        setGenerating(false);
      }
    },
    [generating, refresh, t, toast],
  );

  const liveRow = useLiveMonthRow(trades, activeAccount?.startingBalance ?? 0);
  /** Les rapports affichables : le mois en cours d'abord, puis les archivés. */
  const allRows = useMemo(
    () => (liveRow && !rows.some((r) => r.month === liveRow.month) ? [liveRow, ...rows] : rows),
    [liveRow, rows],
  );

  // Le mois affiché : celui qu'on a choisi s'il existe encore, sinon le plus
  // récent QUI A DES TRADES (un mois à peine entamé n'a rien à raconter). Un seul rapport est monté à la fois - c'est ce qui permet à
  // l'impression de n'avoir qu'une feuille à sortir.
  const current = useMemo(
    () =>
      allRows.find((r) => r.month === selected) ??
      allRows.find((r) => r.report.trades > 0) ??
      allRows[0] ??
      null,
    [allRows, selected],
  );
  const currentIsLive = !!current && current.id.startsWith("live-");
  const railReports = useMemo(
    () =>
      allRows.map((r) => ({
        month: r.month,
        live: r.id.startsWith("live-"),
        pnl: r.report.totalPnl,
        trades: r.report.trades,
      })),
    [allRows],
  );

  /* L'impression : la courbe se remet d'abord à la largeur du papier, sinon ses
     libellés sortent réduits d'autant. Chaque appui relance, même si le
     navigateur n'a jamais annoncé la fin de l'impression précédente. */
  const [printRun, setPrintRun] = useState(0);
  useEffect(() => {
    if (printRun === 0) return;
    const done = () => setPrintRun(0);
    window.addEventListener("afterprint", done, { once: true });
    const timer = window.setTimeout(() => window.print(), 300);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("afterprint", done);
    };
  }, [printRun]);

  // Étape 7: consulter un rapport positif arme la sollicitation d'avis.
  useEffect(() => {
    if (current && !current.id.startsWith("live-") && current.report.totalPnl > 0) {
      window.dispatchEvent(new CustomEvent("tv:trustpilot-nudge"));
    }
  }, [current]);

  const headerActions = useMemo(
    () => (
      <>
        {current && !loading && (
          <Button
            variant="subtle"
            size="sm"
            onClick={() => setPrintRun((n) => n + 1)}
            className="shrink-0 animate-fade-in-up"
            title={t("reports.exportPdf")}
          >
            <Printer className="h-4 w-4" />
            <span className="sr-only sm:not-sr-only sm:whitespace-nowrap">
              {t("reports.exportPdf")}
            </span>
          </Button>
        )}
        {missing.length > 0 && !loading && (
          <Button
            onClick={() => generateMonths(missing)}
            disabled={generating}
            className="shrink-0 disabled:opacity-60 animate-fade-in-up stagger-1"
          >
            {generating ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <RefreshCw className="w-4 h-4" />
            )}
            <span className="sr-only sm:not-sr-only sm:whitespace-nowrap">
              {generating
                ? t("reports.generating")
                : missing.length === 1
                  ? t("reports.generate")
                  : t("reports.generateAll").replace("{n}", String(missing.length))}
            </span>
          </Button>
        )}
      </>
    ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [missing, loading, generating, current, t],
  );
  usePageActions(headerActions);

  return (
    <PageContainer>
      {loading ? (
        <div className="space-y-3" aria-busy="true">
          <Skeleton className="h-11 rounded-2xl" />
          <Skeleton className="h-[420px] rounded-3xl" />
        </div>
      ) : (
        <div className="tv-col space-y-4">
          {(allRows.length > 0 || missing.length > 0) && (
            <YearRail
              reports={railReports}
              missing={missing}
              tradesByMonth={tradesByMonth}
              value={current?.month ?? null}
              busy={generating}
              locale={locale}
              onOpen={setSelected}
              onGenerate={(month) => void generateMonths([month])}
            />
          )}

          {allRows.length === 0 || !current ? (
            <div className="tv-empty glass animate-fade-in-up stagger-2 rounded-3xl p-10 md:p-14">
              <div className="tv-empty-icon">
                <FileText className="h-6 w-6" aria-hidden />
              </div>
              <h2 className="tv-title mb-1.5">{t("reports.empty")}</h2>
              <p className="mx-auto max-w-sm text-sm text-slate-500">{t("reports.emptySub")}</p>
            </div>
          ) : (
            <>
              {!currentIsLive && isLegacyMonthlyReport(current.report) && (
                <div className="rp-screen-only flex shrink-0 flex-wrap items-center gap-3 rounded-xl border border-amber-500/20 bg-amber-500/5 px-4 py-3 text-xs text-amber-200">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span className="min-w-0 flex-1">{t("reports.legacyWarning")}</span>
                  <Button
                    variant="subtle"
                    size="sm"
                    disabled={generating}
                    onClick={() => generateMonths([current.month], false)}
                  >
                    {generating ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <RefreshCw className="h-4 w-4" />
                    )}
                    {t("reports.recalculate")}
                  </Button>
                </div>
              )}

              <ScrollArea className="">
                <ReportSheet
                  key={current.id}
                  row={current}
                  locale={locale}
                  trades={trades}
                  generatedAt={current.createdAt}
                  inProgress={currentIsLive}
                  printing={printRun > 0}
                  recalculate={
                    accounts.length > 1 || currentIsLive || isLegacyMonthlyReport(current.report)
                      ? undefined
                      : { busy: generating, run: () => void generateMonths([current.month]) }
                  }
                  // Un rapport ARCHIVÉ est construit côté serveur sur tous les comptes
                  // du trader (la table n'a pas de compte) ; seul le mois en cours
                  // suit le compte actif. L'étiqueter du compte actif mentait sur
                  // son périmètre dès qu'il existe plusieurs comptes.
                  accountName={
                    !currentIsLive && accounts.length > 1
                      ? t("reports.allAccounts")
                      : (activeAccount?.name ?? null)
                  }
                />
              </ScrollArea>

              {missing.length === 0 && !rows.some((r) => isLegacyMonthlyReport(r.report)) && (
                <p className="tv-row-label flex shrink-0 items-center justify-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-white/70" />
                  {t("reports.upToDate")}
                </p>
              )}
            </>
          )}
        </div>
      )}
    </PageContainer>
  );
}

/* ────────────────────────────────────────────────────────────────────────────
   LA FEUILLE
   ──────────────────────────────────────────────────────────────────────────*/

export function ReportSheet({
  row,
  locale,
  trades,
  generatedAt,
  inProgress,
  accountName,
  printing = false,
  recalculate,
}: {
  row: MonthlyReportRow;
  locale: string;
  trades: Trade[];
  generatedAt: string;
  inProgress: boolean;
  accountName: string | null;
  /** La feuille part à l'impression : la courbe prend la largeur du papier. */
  printing?: boolean;
  /** Refaire ce rapport, quand ses trades ont changé depuis. */
  recalculate?: { busy: boolean; run: () => void };
}) {
  const { t } = useT();
  const currency = useCurrency();
  const moneyDisplay = useMoneyDisplay();
  const r = row.report;
  /** « 13 gagnants · 7 perdants » : l'issue des trades, dans la langue du compte. */
  const outcome = [
    fill(t("count.wins"), { n: r.wins }),
    fill(t("count.losses"), { n: r.losses }),
    ...(r.breakEven ? [fill(t("count.flat"), { n: r.breakEven })] : []),
  ].join(" · ");
  // Un mois sans trade n'a ni résultat, ni taux, ni moyenne : « - », pas « 0 ».
  const empty = r.trades === 0;

  /* OÙ EN EST LE MOIS. Pour le mois en cours : le jour atteint sur le nombre de
     jours du mois, et la date jusqu'à laquelle les données vont. */
  const progress = useMemo(() => {
    if (!inProgress) return null;
    const today = todayLocalDate();
    const [y, m] = row.month.split("-").map(Number);
    const daysInMonth = new Date(y, m, 0).getDate();
    const day = Number(today.slice(8, 10));
    const through = new Intl.DateTimeFormat(locale, { day: "numeric", month: "long" }).format(
      new Date(`${today}T12:00:00`),
    );
    return { day, daysInMonth, through };
  }, [inProgress, row.month, locale]);

  /** La période couverte, en toutes lettres - pour la couverture du PDF. */
  const period = useMemo(() => {
    const [y, m] = row.month.split("-").map(Number);
    const fmt = new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", year: "numeric" });
    const start = fmt.format(new Date(y, m - 1, 1, 12));
    const endDate = inProgress ? new Date(`${todayLocalDate()}T12:00:00`) : new Date(y, m, 0, 12);
    return `${start} - ${fmt.format(endDate)}`;
  }, [row.month, locale, inProgress]);

  /* LES SESSIONS DU MOIS - seulement celles qui ont assez de trades pour dire
     quelque chose (même plancher que les setups). */
  const sessions = useMemo(() => {
    const monthTrades = trades.filter((tr) => tr.date.slice(0, 7) === row.month);
    const by = statsBySession(monthTrades);
    return (Object.keys(by) as (keyof typeof by)[])
      .map((k) => ({ key: k, ...by[k] }))
      .filter((b) => b.count >= MIN_BUCKET_SAMPLE)
      .sort((a, b) => b.pnl - a.pnl);
  }, [trades, row.month]);

  /* LES CONSTATS - tirés des chiffres du rapport, jamais inventés. Une ligne
     n'apparaît que si la donnée qui la fonde existe. */
  const takeaways = useMemo(() => {
    const out: string[] = [];
    const bestWeek = [...r.weekly].sort((a, b) => b.pnl - a.pnl)[0];
    if (bestWeek && r.weekly.length > 1)
      out.push(
        t("reports.tkBestWeek")
          .replace("{week}", String(bestWeek.week))
          .replace("{pnl}", formatPnl(bestWeek.pnl)),
      );
    if (r.bestSetups[0])
      out.push(
        t("reports.tkBestSetup")
          .replace("{setup}", r.bestSetups[0].strategy)
          .replace("{pnl}", formatPnl(r.bestSetups[0].pnl)),
      );
    if (r.mistakes[0] && r.mistakes[0].cost < 0)
      out.push(
        fill(t("reports.tkMistakeObserved"), {
          mistake: r.mistakes[0].name,
          n: r.mistakes[0].count,
          pnl: formatPnl(r.mistakes[0].cost),
        }),
      );
    if (r.prev && r.trades > 0 && r.prev.trades > 0)
      out.push(
        t(r.totalPnl >= r.prev.totalPnl ? "reports.tkMomUp" : "reports.tkMomDown").replace(
          "{pnl}",
          // « En baisse de 1 357 $ », jamais « en baisse de +1 357 $ » : le
          // sens est dans le verbe, le montant reste non signé.
          formatMoney(Math.abs(r.totalPnl - r.prev.totalPnl)),
        ),
      );
    return out;
    // Devise, unité et œil : les montants des constats se réécrivent, sans
    // remonter la page.
  }, [r, t, currency, moneyDisplay]);

  /* LE DÉTAIL DU MOIS vient des trades du compte affiché. Il n'est montré que
     s'il retombe sur le total du rapport : un rapport archivé porte sur tous
     les comptes, et ne doit pas s'illustrer avec la courbe d'un seul. */
  const days = useMemo(() => monthWeeks(row.month, trades), [trades, row.month]);
  const detailed = matchesReport(days, r);
  const curve = useMemo(() => {
    let cum = 0;
    return days
      .flatMap((w) => w.days)
      .filter((d) => d.trades > 0)
      .map((d) => {
        cum += d.pnl;
        return { date: d.date, equity: Math.round(cum * 100) / 100 };
      });
  }, [days]);
  const weeks = detailed ? days : r.weekly.map((w) => ({ ...w, days: [] }));

  const printedOn = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, { dateStyle: "long" }).format(
        new Date(generatedAt || Date.now()),
      ),
    [locale, generatedAt],
  );

  /* Une seule échelle pour les meilleurs et les pires : -575 $ ne se dessine
     pas aussi long que +1 900 $. */
  const setupMax = Math.max(1, ...[...r.bestSetups, ...r.worstSetups].map((x) => Math.abs(x.pnl)));
  /* Le débrief de Jarvis est replié à l'écran (le rapport se lit en
     chiffres d'abord) et toujours déplié sur le papier. */
  const [debriefOpen, setDebriefOpen] = useState(false);

  return (
    <article
      className="tv-print-sheet rs-sheet glass animate-fade-in-up overflow-hidden rounded-3xl"
      data-printing={printing || undefined}
    >
      {/* LE BANDEAU DE TÊTE DU PDF - invisible à l'écran (la page a déjà son
          titre et son sélecteur).

          Il remplace une COUVERTURE pleine page : un logo, un titre et quatre
          métadonnées sur une feuille A4 entière, soit un tiers du document pour
          ne rien dire que ces quatre lignes ne disent pas. Le rapport visait
          trois ou quatre pages ; il en vise désormais une, deux au plus, et
          tout ce que la couverture annonçait - marque, nature du document,
          statut, compte, période, devise, date - tient ici sur deux lignes. */}
      <div className="rp-print-only rp-masthead">
        <div className="rp-mast-row">
          <span className="rp-paper-brand">
            <TradeVaultSymbol size={22} />
            TradeVault
          </span>
          <span className="rp-mast-doc">{t("reports.docLabel")}</span>
          <span className={cn("rp-cover-status", inProgress && "rp-cover-status-live")}>
            {inProgress ? t("reports.inProgress") : t("reports.final")}
          </span>
        </div>
        <dl className="rp-mast-meta">
          {accountName && (
            <div>
              <dt>{t("reports.coverAccount")}</dt>
              <dd>{accountName}</dd>
            </div>
          )}
          <div>
            <dt>{t("reports.coverPeriod")}</dt>
            <dd>{period}</dd>
          </div>
          <div>
            <dt>{t("reports.coverCurrency")}</dt>
            <dd>
              {currency} · {currencySymbol(currency)}
            </dd>
          </div>
          <div>
            <dt>{t("reports.coverGenerated")}</dt>
            <dd>{printedOn}</dd>
          </div>
        </dl>
      </div>

      {/* ── LE RÉSULTAT ET CE QU'IL FAUT EN RETENIR ── */}
      <header className="rp-section rs-head">
        <div className="min-w-0">
          <p className="rp-eyebrow tv-label">
            {inProgress ? t("reports.currentMonth") : t("reports.docLabel")}
          </p>
          <h2 className="rs-title">{monthLabel(row.month, locale)}</h2>
          {empty ? (
            <p className="tv-pnl rs-pnl">
              <span className="tv-label">{t("stats.totalPnl")}</span>
              <span className="tv-figure ins-figure tv-pnl-value is-empty">-</span>
            </p>
          ) : (
            <PnlFigure
              className="rs-pnl"
              label={t("stats.totalPnl")}
              value={r.totalPnl}
              // Un mois en cours n'a pas encore de verdict.
              detail={
                inProgress
                  ? undefined
                  : t(r.totalPnl >= 0 ? "reports.positive" : "reports.negative")
              }
            />
          )}
          <p className="tv-row-label rs-meta">
            {fill(t("count.trades"), { n: r.trades })} · {outcome}
          </p>
          {progress && (
            <div className="rs-progress">
              <Graduation value={progress.day / progress.daysInMonth} />
              <span className="tv-row-label">
                {t("reports.progressDays")
                  .replace("{d}", String(progress.day))
                  .replace("{n}", String(progress.daysInMonth))
                  .replace("{date}", progress.through)}
              </span>
            </div>
          )}
        </div>
        {takeaways.length > 0 && (
          <div className="rs-notes">
            <h3 className="tv-label">{t("reports.takeaways")}</h3>
            <ul>
              {takeaways.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
        )}
      </header>

      {inProgress && (
        <div className="rp-section rp-provisional rp-print-only">
          <Clock3 className="h-3.5 w-3.5 shrink-0" />
          <span>{t("reports.provisionalNote")}</span>
        </div>
      )}

      <div className="rp-section rs-kpis">
        <Kpi
          inset
          label={t("stats.winRate")}
          value={formatWinRate(r)}
          hint={
            r.prev && r.prev.trades > 0
              ? `${formatPct(r.prev.winRate)} · ${monthLabel(r.prev.month, locale)}`
              : outcome
          }
        />
        <Kpi
          inset
          label={t("quant.expectancy")}
          value={empty ? "-" : formatPnl(r.expectancy)}
          hint={
            empty || r.expectancyR === null
              ? "-"
              : `${r.expectancyR >= 0 ? "+" : ""}${r.expectancyR.toFixed(2)}R ${t("reports.perTrade")}`
          }
          tone={empty || r.expectancy === 0 ? "neutral" : r.expectancy > 0 ? "pos" : "neg"}
        />
        <Kpi
          inset
          label={t("reports.profitFactor")}
          value={r.profitFactor === null ? "-" : r.profitFactor.toFixed(2)}
          hint={`Sharpe ${r.sharpe ?? "-"} · Sortino ${r.sortino ?? "-"}`}
        />
        <Kpi
          inset
          label={t("reports.maxDrawdown")}
          value={empty || r.maxDrawdown === null ? "-" : formatPnl(-r.maxDrawdown)}
          hint={t("dashboard.peakToTrough")}
        />
      </div>

      {detailed && curve.length > 1 && (
        <section className="rp-section">
          <SectionTitle>{t("reports.curve")}</SectionTitle>
          <div className="rp-curve rs-curve">
            {/* Le creux n'est dessiné que si le drawdown est vérifiable. */}
            <EquityChart data={curve} legend={false} underwater={r.maxDrawdown !== null} />
          </div>
        </section>
      )}

      {weeks.length > 0 && !empty && (
        <section className="rp-section">
          <SectionTitle>{t("reports.weekly")}</SectionTitle>
          <MonthDays weeks={weeks} detail={detailed} locale={locale} />
          {!detailed && (
            <div className="rs-scope">
              <p>{t("reports.otherTrades")}</p>
              {recalculate && (
                <Button
                  variant="subtle"
                  size="sm"
                  className="rp-screen-only"
                  disabled={recalculate.busy}
                  onClick={recalculate.run}
                >
                  {recalculate.busy ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  ) : (
                    <RefreshCw className="h-4 w-4" aria-hidden />
                  )}
                  {t("reports.recalculate")}
                </Button>
              )}
            </div>
          )}
        </section>
      )}

      <div className="rs-columns">
        {r.bestSetups.length > 0 && (
          <section className="rp-section">
            <SectionTitle aside={`n · ${t("stats.winRate")}`}>
              {t("reports.bestSetups")}
            </SectionTitle>
            <SetupRows setups={r.bestSetups} max={setupMax} />
          </section>
        )}
        {r.worstSetups.length > 0 && (
          <section className="rp-section">
            <SectionTitle aside={`n · ${t("stats.winRate")}`}>
              {t("reports.worstSetups")}
            </SectionTitle>
            <SetupRows setups={r.worstSetups} max={setupMax} />
          </section>
        )}
        {r.mistakes.length > 0 && (
          <section className="rp-section">
            <SectionTitle>{t("reports.mistakesObserved")}</SectionTitle>
            <BarRows
              rows={r.mistakes.map((m) => ({
                key: m.name,
                label: m.name,
                meta: `×${m.count}`,
                value: m.cost,
              }))}
            />
            <p className="tv-row-label rs-foot">{t("reports.mistakesNote")}</p>
          </section>
        )}
        {(!empty || r.prev) && (
          <section className="rp-section">
            {!empty && (
              <div className="rs-sub">
                <SectionTitle>{t("reports.mix")}</SectionTitle>
                <MixBar wins={r.wins} losses={r.losses} breakEven={r.breakEven} total={r.trades} />
              </div>
            )}
            {detailed && sessions.length > 0 && (
              <div className="rs-sub">
                <SectionTitle>{t("reports.sessions")}</SectionTitle>
                <BarRows
                  rows={sessions.map((b) => ({
                    key: b.key,
                    label: t(`session.${b.key}` as never),
                    meta: `×${b.count}`,
                    value: Math.round(b.pnl * 100) / 100,
                  }))}
                />
              </div>
            )}
            {r.prev && (
              <div className="rs-sub">
                <SectionTitle>{t("reports.mom")}</SectionTitle>
                <table className="rs-ledger">
                  <thead>
                    <tr>
                      <td />
                      <th scope="col">{monthLabel(r.prev.month, locale)}</th>
                      <th scope="col">{monthLabel(row.month, locale)}</th>
                    </tr>
                  </thead>
                  <tbody className="tv-figure">
                    <tr>
                      <th scope="row">{t("stats.totalPnl")}</th>
                      <td>{r.prev.trades === 0 ? "-" : formatPnl(r.prev.totalPnl)}</td>
                      <td>{empty ? "-" : formatPnl(r.totalPnl)}</td>
                    </tr>
                    <tr>
                      <th scope="row">{t("stats.winRate")}</th>
                      <td>{r.prev.trades === 0 ? "-" : formatPct(r.prev.winRate)}</td>
                      <td>{formatWinRate(r)}</td>
                    </tr>
                    <tr>
                      <th scope="row">{t("stats.trades")}</th>
                      <td>{r.prev.trades}</td>
                      <td>{r.trades}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}
      </div>

      {/* ── LE DÉBRIEF DE JARVIS ───────────────────────────────────────── */}
      {r.aiSummary && (
        <section className="rp-section rp-debrief-wrap" data-open={debriefOpen}>
          <button
            type="button"
            className="rp-debrief-toggle"
            onClick={() => setDebriefOpen((v) => !v)}
            aria-expanded={debriefOpen}
          >
            <Bot className="h-4 w-4 text-[var(--tv-accent)]" aria-hidden />
            <span className="tv-label min-w-0 flex-1 text-left text-slate-300">
              {t("reports.aiSummary")}
            </span>
            <ChevronDown
              className={cn(
                "h-4 w-4 text-slate-500 transition-transform",
                debriefOpen && "rotate-180",
              )}
              aria-hidden
            />
          </button>
          <div className="rp-debrief">
            <MarkdownAnswer content={r.aiSummary} />
          </div>
        </section>
      )}

      {/* LE PIED - le domaine d'abord : c'est l'adresse où l'on retrouve le
          produit quand le PDF circule hors de l'application. */}
      <div className="rp-print-only rp-paper-foot">
        <span className="rp-paper-domain">{SITE_HOST}</span>
        <span>
          TradeVault · <span className="tv-num capitalize">{monthLabel(row.month, locale)}</span> ·{" "}
          {inProgress ? t("reports.inProgress") : printedOn}
        </span>
      </div>
    </article>
  );
}

/* ────────────────────────────────────────────────────────────────────────────
   LES PIÈCES DE LA FEUILLE
   ──────────────────────────────────────────────────────────────────────────*/

function SectionTitle({ children, aside }: { children: React.ReactNode; aside?: string }) {
  return (
    <h3 className="tv-label rs-section-title">
      {children}
      {aside && <span className="tv-row-label rs-aside">{aside}</span>}
    </h3>
  );
}

/**
 * LA COMPOSITION DU MOIS - une seule barre segmentée.
 *
 * Trois nombres (gagnants, perdants, neutres) et leur proportion, lus d'un
 * coup d'œil. Un camembert aurait demandé une légende pour trois valeurs.
 */
function MixBar({
  wins,
  losses,
  breakEven,
  total,
}: {
  wins: number;
  losses: number;
  breakEven: number;
  total: number;
}) {
  const { t } = useT();
  const parts = [
    { key: "w", n: wins, cls: "rp-fill-pos", label: t("reports.wins") },
    { key: "l", n: losses, cls: "rp-fill-neg", label: t("reports.losses") },
    { key: "b", n: breakEven, cls: "rp-fill-flat", label: t("reports.breakEvenTrades") },
  ].filter((p) => p.n > 0);

  return (
    <div>
      <div
        className="rp-mix"
        role="img"
        aria-label={parts.map((p) => `${p.label} ${p.n}`).join(", ")}
      >
        {parts.map((p) => (
          <span key={p.key} className={p.cls} style={{ width: `${(p.n / total) * 100}%` }} />
        ))}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
        {parts.map((p) => (
          <span key={p.key} className="flex items-center gap-1.5">
            <span aria-hidden className={cn("h-2 w-2 shrink-0 rounded-full", p.cls)} />
            <span className="tv-row-label">{p.label}</span>
            <span className="tv-figure tv-figure-secondary text-[11px] text-slate-300">
              {p.n} · {Math.round((p.n / total) * 100)}%
            </span>
          </span>
        ))}
      </div>
    </div>
  );
}

/**
 * Des montants sur un même axe : le gain à droite, la perte hachurée à gauche.
 * `max` partage l'échelle entre deux listes qui se comparent.
 */
function BarRows({
  rows,
  max = Math.max(1, ...rows.map((x) => Math.abs(x.value))),
}: {
  rows: { key: string; label: string; meta: string; value: number }[];
  max?: number;
}) {
  return (
    <ul className="rs-rows">
      {rows.map((row) => (
        <li key={row.key}>
          <span className="rs-row-name">
            {row.label} <span className="rs-row-meta">{row.meta}</span>
          </span>
          <RBar r={row.value} max={max} />
          <span
            className={cn(
              "tv-figure rs-row-value",
              row.value > 0 ? "rp-pos" : row.value < 0 && "rp-neg",
            )}
          >
            {formatPnl(row.value)}
          </span>
        </li>
      ))}
    </ul>
  );
}

function SetupRows({ setups, max }: { setups: MonthlyReportData["bestSetups"]; max: number }) {
  return (
    <BarRows
      max={max}
      rows={setups.map((s) => ({
        key: s.strategy,
        label: s.strategy,
        meta: `×${s.count}${s.winRate === null ? "" : ` · ${Math.round(s.winRate * 100)}%`}`,
        value: s.pnl,
      }))}
    />
  );
}
