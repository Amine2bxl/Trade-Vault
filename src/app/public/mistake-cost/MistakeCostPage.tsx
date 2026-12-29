import { Suspense, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronDown, Download, FileUp, Lock, RotateCcw, Share2 } from "lucide-react";
import { LiquidCta } from "@/shared/ui/LiquidCta";
import { cn } from "@/shared/ui/cn";
import { fill } from "@/shared/plural";
import { MISTAKE_COST_PATHS, breadcrumbJsonLd } from "@/shared/seo";
import { SITE_DOMAIN } from "@/shared/site";
import { MIN_BUCKET_SAMPLE } from "@/domain/quantStats";
import { MIN_FILE_TRADES, mistakeCost, type MistakeCost, type Pattern } from "@/domain/mistakeCost";
import { REQUIRED, rejectFile, type Field } from "../../features/journal/csvImport";
import type { DateOrder } from "../../features/journal/csvDates";
import { AuthModal, usePrechargeAuthModal } from "../landing/authModalLazy";
import { PublicHeader } from "../landing/PublicHeader";
import { LangMenuPied } from "../landing/LangMenu";
import { LandingLangProvider, useLandingT } from "../landing/i18n";
import { COPY, type ToolCopy } from "./content";
import {
  exampleCsv,
  orderOf,
  readTable,
  readTrades,
  type Currency,
  type FileTable,
  type Mapping,
} from "./reading";
import { drawShareCard } from "./shareImage";
import "../landing/landing.css";

/**
 * L'OUTIL PUBLIC — « Combien tes erreurs de trading t'ont-elles coûté ? ».
 *
 * Tout se passe dans cette page : le fichier est lu avec `File.arrayBuffer`,
 * calculé par `domain/mistakeCost`, et l'image à partager est dessinée ici.
 * AUCUN appel réseau ne part de ces fichiers (`tests/mistakeCostPage.test.tsx`).
 */
const SHOWN_FIELDS = ["date", "symbol", "pnl", "entryTime", "exitTime", "risk"] as const;

function Select({
  label,
  value,
  onChange,
  children,
}: {
  label: string;
  value: string | number;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <label className="block min-w-0">
      <span className="mb-1.5 block text-[13px] text-slate-400">{label}</span>
      <span className="relative block">
        <select
          className="h-11 w-full min-w-0 cursor-pointer appearance-none truncate rounded-xl border border-white/10 bg-white/[0.04] pl-3 pr-9 text-[14px] text-white outline-none focus-visible:border-white/40"
          value={value}
          onChange={(e) => onChange(e.target.value)}
        >
          {children}
        </select>
        <ChevronDown
          aria-hidden
          className="pointer-events-none absolute inset-y-0 right-3 my-auto h-4 w-4 text-slate-400"
        />
      </span>
    </label>
  );
}

function Panel({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <section
      className={cn(
        "rounded-2xl border border-white/[0.07] bg-white/[0.015] p-5 sm:p-7",
        className,
      )}
    >
      {children}
    </section>
  );
}

function useMoney(lang: "en" | "fr", currency: Currency) {
  return useMemo(() => {
    const format = new Intl.NumberFormat(lang === "fr" ? "fr-FR" : "en-US", {
      maximumFractionDigits: 0,
      ...(currency ? { style: "currency", currency, currencyDisplay: "narrowSymbol" } : {}),
    });
    return {
      plain: (n: number) => format.format(Math.abs(n)),
      signed: (n: number) =>
        `${Math.round(n) > 0 ? "+" : Math.round(n) < 0 ? "−" : ""}${format.format(Math.abs(n))}`,
    };
  }, [lang, currency]);
}
type Money = ReturnType<typeof useMoney>;

/* ── 1. Le fichier ───────────────────────────────────────────────────────── */

function Drop({
  c,
  error,
  onFile,
  onExample,
}: {
  c: ToolCopy;
  error: string | null;
  onFile: (f: File) => void;
  onExample: () => void;
}) {
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  return (
    <div>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          const file = e.dataTransfer.files[0];
          if (file) onFile(file);
        }}
        className={cn(
          "flex flex-col items-center rounded-3xl border border-dashed px-5 py-12 text-center transition-colors sm:py-16",
          over ? "border-white/60 bg-white/[0.06]" : "border-white/20 bg-white/[0.02]",
        )}
      >
        <FileUp aria-hidden className="h-7 w-7 text-white" />
        <p className="mt-4 hidden text-[17px] font-semibold text-white sm:block">{c.drop}</p>
        <input
          ref={input}
          type="file"
          accept=".csv,.txt,.htm,.html,text/csv,text/plain,text/html"
          aria-label={c.choose}
          className="sr-only"
          tabIndex={-1}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) onFile(file);
          }}
        />
        <div className="mt-6 flex flex-col items-center gap-3 sm:flex-row">
          <LiquidCta onClick={() => input.current?.click()}>{c.choose}</LiquidCta>
          <LiquidCta variant="quiet" onClick={onExample}>
            {c.example}
          </LiquidCta>
        </div>
      </div>
      {error && (
        <p role="alert" className="mt-4 text-center text-[14px] leading-6 text-amber-200">
          {error}
        </p>
      )}
      <p className="mx-auto mt-5 flex max-w-[560px] items-start justify-center gap-2 text-[13px] leading-6 text-slate-400">
        <Lock aria-hidden className="mt-1 h-3.5 w-3.5 shrink-0 text-white" />
        {c.privacy}
      </p>
    </div>
  );
}

/* ── 2. La vérification ──────────────────────────────────────────────────── */

function Preview({
  c,
  lang,
  table,
  example,
  onBack,
  onAnalyse,
}: {
  c: ToolCopy;
  lang: "en" | "fr";
  table: FileTable;
  example: boolean;
  onBack: () => void;
  onAnalyse: (cost: MistakeCost, currency: Currency) => void;
}) {
  const [mapping, setMapping] = useState<Mapping>(table.mapping);
  const [chosenOrder, setChosenOrder] = useState<DateOrder | null>(null);
  const [currency, setCurrency] = useState<Currency>(table.currency);
  const detected = useMemo(() => orderOf(table, mapping), [table, mapping]);
  const unsure = detected === "ambiguous";
  // Un point de départ seulement : la page le dit et laisse choisir.
  const dayFirst = lang === "fr" || table.currency === "EUR" || table.currency === "GBP";
  const order: DateOrder =
    chosenOrder ?? (detected === "dmy" || detected === "mdy" ? detected : dayFirst ? "dmy" : "mdy");
  const missing = REQUIRED.some((f) => mapping[f] === undefined);
  const { trades, ignored } = useMemo(
    () => (missing ? { trades: [], ignored: 0 } : readTrades(table, mapping, order)),
    [table, mapping, order, missing],
  );
  const money = useMoney(lang, currency);
  const dateLabel = (d: string) =>
    new Date(`${d}T12:00:00Z`).toLocaleDateString(lang === "fr" ? "fr-FR" : "en-US", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    });

  const setField = (f: Field, value: string) =>
    setMapping((m) => ({ ...m, [f]: value === "" ? undefined : Number(value) }));

  return (
    <Panel>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[20px] font-semibold text-white">{c.previewTitle}</h2>
        {example && (
          <span className="rounded-full border border-white/15 px-3 py-1 text-[12px] text-slate-300">
            {c.exampleBadge}
          </span>
        )}
      </div>
      <p className="mt-2 text-[14px] leading-6 text-slate-400" aria-live="polite">
        {table.format ? fill(c.format, { name: table.format }) : c.formatUnknown}
        {" · "}
        <span className="text-white">{fill(c.read, { n: trades.length })}</span>
        {ignored > 0 && ` · ${fill(c.ignored, { n: ignored })}`}
      </p>

      <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {SHOWN_FIELDS.map((f) => (
          <Select
            key={f}
            label={c.fields[f]}
            value={mapping[f] ?? ""}
            onChange={(v) => setField(f, v)}
          >
            <option value="">{c.notInFile}</option>
            {table.headers.map((h, i) => (
              <option key={i} value={i}>
                {h || `#${i + 1}`}
              </option>
            ))}
          </Select>
        ))}
        {(unsure || chosenOrder) && (
          <Select
            label={c.dateOrder}
            value={order}
            onChange={(v) => setChosenOrder(v as DateOrder)}
          >
            <option value="dmy">{c.dmy}</option>
            <option value="mdy">{c.mdy}</option>
          </Select>
        )}
        <Select
          label={c.currency}
          value={currency ?? ""}
          onChange={(v) => setCurrency((v || null) as Currency)}
        >
          <option value="">{c.noCurrency}</option>
          <option value="USD">$</option>
          <option value="EUR">€</option>
          <option value="GBP">£</option>
        </Select>
      </div>
      {unsure && <p className="mt-3 text-[13px] text-amber-200">{c.dateAsk}</p>}
      {detected === "mixed" && <p className="mt-3 text-[13px] text-amber-200">{c.dateMixed}</p>}

      {trades.length > 0 ? (
        <div className="mt-6 overflow-x-auto">
          <table className="w-full min-w-[460px] text-left text-[14px]">
            <thead className="text-[13px] text-slate-500">
              <tr>
                {[c.fields.date, c.fields.symbol, c.fields.entryTime, c.fields.exitTime].map(
                  (h) => (
                    <th key={h} className="pb-2 pr-4 font-medium">
                      {h}
                    </th>
                  ),
                )}
                <th className="pb-2 text-right font-medium">{c.fields.pnl}</th>
              </tr>
            </thead>
            <tbody className="tv-figure text-slate-200">
              {trades.slice(0, 5).map((t) => (
                <tr key={t.id} className="border-t border-white/[0.06]">
                  <td className="whitespace-nowrap py-2.5 pr-4">{dateLabel(t.date)}</td>
                  <td className="py-2.5 pr-4">{t.symbol}</td>
                  <td className="py-2.5 pr-4">{t.entryTime || "–"}</td>
                  <td className="py-2.5 pr-4">{t.exitTime || "–"}</td>
                  <td
                    className={cn(
                      "py-2.5 text-right",
                      t.pnl > 0 ? "text-emerald-300" : t.pnl < 0 ? "text-red-300" : "",
                    )}
                  >
                    {money.signed(t.pnl)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p role="alert" className="mt-6 text-[14px] text-amber-200">
          {missing ? c.needColumns : c.noTrades}
        </p>
      )}

      <div className="mt-7 flex flex-wrap gap-3">
        <LiquidCta
          arrow
          disabled={trades.length === 0 || detected === "mixed"}
          onClick={() => onAnalyse(mistakeCost(trades), currency)}
        >
          {c.analyse}
        </LiquidCta>
        <LiquidCta variant="quiet" onClick={onBack}>
          {c.otherFile}
        </LiquidCta>
      </div>
    </Panel>
  );
}

/* ── 3. Le résultat ──────────────────────────────────────────────────────── */

function Curve({ c, cost }: { c: ToolCopy; cost: MistakeCost }) {
  const [w, h] = [720, 200];
  const values = cost.curve.flatMap((p) => [p.actual, p.without]);
  const low = Math.min(0, ...values);
  const high = Math.max(0, ...values);
  const path = (key: "actual" | "without") =>
    cost.curve
      .map((p, i) => {
        const x = (i / Math.max(1, cost.curve.length - 1)) * w;
        const y = h - 4 - ((p[key] - low) / (high - low || 1)) * (h - 8);
        return `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join("");
  return (
    <figure className="mt-8">
      <svg
        viewBox={`0 0 ${w} ${h}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`${c.curveActual}, ${c.curveWithout}`}
        className="h-[160px] w-full sm:h-[200px]"
      >
        <path
          d={path("without")}
          fill="none"
          stroke="rgb(255 255 255 / 0.45)"
          strokeWidth="1.5"
          strokeDasharray="5 5"
          vectorEffect="non-scaling-stroke"
        />
        <path
          d={path("actual")}
          fill="none"
          stroke="#fff"
          strokeWidth="2"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <figcaption className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-[13px] text-slate-400">
        <span className="flex items-center gap-2">
          <span aria-hidden className="h-0.5 w-5 bg-white" />
          {c.curveActual}
        </span>
        <span className="flex items-center gap-2">
          <span aria-hidden className="w-5 border-t border-dashed border-white/60" />
          {c.curveWithout}
        </span>
        <span className="basis-full sm:basis-auto">{c.curveNote}</span>
      </figcaption>
    </figure>
  );
}

function PatternRow({ c, p, money }: { c: ToolCopy; p: Pattern; money: Money }) {
  const text = c.patterns[p.id];
  const threshold =
    p.id === "oversizedLoss" || p.id === "riskUpAfterLoss"
      ? money.plain(p.threshold ?? 0)
      : String(p.threshold ?? "");
  const measured = p.status === "measured";
  const note =
    p.status === "missing"
      ? c.missing[p.missing ?? "time"]
      : p.n === 0
        ? c.none
        : !measured
          ? c.notEnough
          : p.clear === null
            ? null
            : p.clear
              ? c.isClear
              : c.mayBeChance;
  return (
    <li className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2 border-t border-white/[0.07] py-4 first:border-t-0">
      <div className="min-w-0 flex-1 basis-64">
        <h3 className={cn("text-[15px] font-semibold", measured ? "text-white" : "text-slate-400")}>
          {text.name}
        </h3>
        {p.status !== "missing" && (
          <p className="mt-1 text-[14px] leading-6 text-slate-400">
            {fill(text.rule, { t: threshold })}
          </p>
        )}
      </div>
      <div className="text-left sm:text-right">
        {measured && (
          <p
            className={cn(
              "tv-figure text-[20px] font-semibold",
              p.pnl < 0 ? "text-red-300" : p.pnl > 0 ? "text-emerald-300" : "text-white",
            )}
          >
            {money.signed(p.pnl)}
          </p>
        )}
        <p className="text-[13px] leading-6 text-slate-400">
          {[p.n > 0 ? fill(c.cases, { n: p.n }) : null, note].filter(Boolean).join(" · ")}
        </p>
      </div>
    </li>
  );
}

function Result({
  c,
  lang,
  cost,
  currency,
  example,
  onBack,
  onSignup,
}: {
  c: ToolCopy;
  lang: "en" | "fr";
  cost: MistakeCost;
  currency: Currency;
  example: boolean;
  onBack: () => void;
  onSignup: () => void;
}) {
  const money = useMoney(lang, currency);
  const [hidden, setHidden] = useState(false);
  const [failed, setFailed] = useState(false);
  const percent = (x: number) =>
    new Intl.NumberFormat(lang === "fr" ? "fr-FR" : "en-US", {
      style: "percent",
      maximumFractionDigits: 0,
    }).format(x);
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  if (!cost.enough)
    return (
      <Panel>
        <h2 className="text-[20px] font-semibold text-white">
          {fill(c.tooFewTitle, { n: cost.trades })}
        </h2>
        <p className="mt-2 text-[15px] leading-7 text-slate-400">
          {fill(c.tooFewBody, { min: MIN_FILE_TRADES })}
        </p>
        <LiquidCta className="mt-6" onClick={onBack}>
          {c.otherFile}
        </LiquidCta>
      </Panel>
    );

  const costs = cost.total < 0;
  const lossShare = costs && cost.grossLoss > 0 ? -cost.total / cost.grossLoss : null;
  const title = cost.flagged === 0 ? c.resultNone : costs ? c.resultCost : c.resultGain;
  const amount = costs ? money.plain(cost.total) : money.signed(cost.total);
  const line = fill(c.resultLine, { n: cost.flagged, total: cost.trades });
  const headline = hidden ? (lossShare !== null ? percent(lossShare) : "–") : amount;

  const image = () =>
    drawShareCard({
      title: !costs ? c.imageGain : hidden ? c.imageShare : c.imageCost,
      headline,
      tone: costs ? "cost" : "neutral",
      line: `${cost.flagged} / ${cost.trades} ${c.trades.toLowerCase()}${example ? ` · ${c.exampleBadge}` : ""}`,
      legend: [c.curveActual, c.curveWithout],
      curve: cost.curve,
      footer: `${SITE_DOMAIN}${MISTAKE_COST_PATHS[lang]}`,
    });
  const save = async () => {
    try {
      setFailed(false);
      const url = URL.createObjectURL(await image());
      const a = document.createElement("a");
      a.href = url;
      a.download = "lunea.png";
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch {
      setFailed(true);
    }
  };
  const share = async () => {
    try {
      setFailed(false);
      const file = new File([await image()], "lunea.png", { type: "image/png" });
      const url = `https://${SITE_DOMAIN}${MISTAKE_COST_PATHS[lang]}`;
      const data = navigator.canShare?.({ files: [file] })
        ? { files: [file], title: c.shareTitle, url }
        : { title: c.shareTitle, url };
      await navigator.share(data);
    } catch (e) {
      // Fermer la feuille de partage n'est pas une panne.
      if ((e as Error)?.name !== "AbortError") setFailed(true);
    }
  };

  return (
    <div className="space-y-5">
      <Panel className="sm:p-10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-[17px] font-medium text-slate-300">{title}</h2>
          {example && (
            <span className="rounded-full border border-white/15 px-3 py-1 text-[12px] text-slate-300">
              {c.exampleBadge}
            </span>
          )}
        </div>
        {cost.flagged === 0 ? (
          <p className="mt-3 text-[15px] leading-7 text-slate-400">
            {fill(c.resultNoneBody, { min: MIN_BUCKET_SAMPLE })}
          </p>
        ) : (
          <>
            <p
              data-testid="cost-amount"
              className={cn(
                "tv-figure mt-2 text-[clamp(3rem,11vw,6.5rem)] font-semibold leading-none tracking-[-0.045em]",
                costs ? "text-red-300" : "text-white",
              )}
            >
              {headline}
            </p>
            {lossShare !== null && !hidden && (
              <p className="mt-4 text-[17px] text-white">
                {fill(c.share, { pct: percent(lossShare) })}
              </p>
            )}
            <p className="mt-2 max-w-[620px] text-[14px] leading-6 text-slate-400">{line}</p>
            <Curve c={c} cost={cost} />
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <LiquidCta size="sm" onClick={() => void save()}>
                <Download aria-hidden className="h-4 w-4" />
                {c.save}
              </LiquidCta>
              {canShare && (
                <LiquidCta size="sm" variant="quiet" onClick={() => void share()}>
                  <Share2 aria-hidden className="h-4 w-4" />
                  {c.shareCta}
                </LiquidCta>
              )}
              {lossShare !== null && (
                <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 text-[14px] text-slate-300">
                  <input
                    type="checkbox"
                    checked={hidden}
                    onChange={(e) => setHidden(e.target.checked)}
                    className="h-4 w-4 accent-white"
                  />
                  {c.hideAmounts}
                </label>
              )}
            </div>
            {failed && (
              <p role="alert" className="mt-3 text-[14px] text-amber-200">
                {c.imageFailed}
              </p>
            )}
          </>
        )}
      </Panel>

      <Panel>
        <h2 className="text-[17px] font-semibold text-white">{c.patternsTitle}</h2>
        <ul className="mt-3">
          {cost.patterns.map((p) => (
            <PatternRow key={p.id} c={c} p={p} money={money} />
          ))}
        </ul>
      </Panel>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel>
          <h2 className="text-[17px] font-semibold text-white">{c.file}</h2>
          <dl className="mt-4 grid grid-cols-2 gap-4">
            {[
              [c.net, money.signed(cost.netPnl)],
              [c.winRate, cost.winRate === null ? "–" : percent(cost.winRate)],
              [c.trades, String(cost.trades)],
              [c.daysTraded, String(cost.days)],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="text-[13px] text-slate-400">{k}</dt>
                <dd className="tv-figure mt-1 text-[20px] font-semibold text-white">{v}</dd>
              </div>
            ))}
          </dl>
        </Panel>
        <Panel>
          <h2 className="text-[17px] font-semibold text-white">{c.limitsTitle}</h2>
          <ul className="mt-4 space-y-2.5 text-[14px] leading-6 text-slate-400">
            {c.limits.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        </Panel>
      </div>

      <Panel className="text-center sm:p-12">
        <h2 className="font-display text-[clamp(1.6rem,3vw,2.2rem)] font-semibold tracking-[-0.03em] text-white">
          {c.ctaTitle}
        </h2>
        <p className="mx-auto mt-3 max-w-[520px] text-[15px] leading-7 text-slate-400">
          {c.ctaBody}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <LiquidCta arrow onClick={onSignup}>
            {c.cta}
          </LiquidCta>
          <LiquidCta variant="quiet" onClick={onBack}>
            <RotateCcw aria-hidden className="h-4 w-4" />
            {c.otherFile}
          </LiquidCta>
        </div>
      </Panel>
    </div>
  );
}

/* ── La page ─────────────────────────────────────────────────────────────── */

type Step =
  | { at: "file" }
  | { at: "preview"; table: FileTable; example: boolean }
  | {
      at: "result";
      cost: MistakeCost;
      currency: Currency;
      example: boolean;
    };

function Tool({ lang }: { lang: "en" | "fr" }) {
  const { t } = useLandingT();
  const c = COPY[lang];
  usePrechargeAuthModal();
  const [auth, setAuth] = useState<null | "login" | "signup">(null);
  const [step, setStep] = useState<Step>({ at: "file" });
  const [error, setError] = useState<string | null>(null);
  const work = useRef<HTMLDivElement>(null);

  const go = (next: Step) => {
    setStep(next);
    setError(null);
    requestAnimationFrame(() => {
      const top = (work.current?.getBoundingClientRect().top ?? 0) + window.scrollY - 88;
      if (next.at !== "file") window.scrollTo({ top });
      work.current?.focus({ preventScroll: true });
    });
  };
  const open = (buffer: ArrayBuffer, example: boolean) => {
    const table = readTable(buffer, lang);
    if (typeof table === "string") setError(c.errors[table]);
    else go({ at: "preview", table, example });
  };
  const onFile = async (file: File) => {
    const refused = rejectFile(file, { reports: true });
    if (refused) return setError(c.errors[refused]);
    try {
      open(await file.arrayBuffer(), false);
    } catch {
      setError(c.errors.unreadable);
    }
  };

  return (
    <div className="landing-root relative min-h-dvh overflow-x-clip">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: breadcrumbJsonLd(c.h1, MISTAKE_COST_PATHS[lang]) }}
      />
      <PublicHeader
        current={null}
        onLogin={() => setAuth("login")}
        onSignup={() => setAuth("signup")}
      />

      <main className="lp-container relative z-10 pb-20 pt-12 md:pt-16">
        <header className="mx-auto max-w-[760px] text-center">
          <p className="tv-label text-[var(--tv-highlight)]">{c.tag}</p>
          <h1 className="mt-4 text-balance font-display text-[clamp(2.1rem,4.8vw,3.5rem)] font-semibold leading-[1.07] tracking-[-0.03em] text-white">
            {c.h1}
          </h1>
          <p className="mx-auto mt-5 max-w-[580px] text-[17px] leading-7 text-slate-400">{c.sub}</p>
        </header>

        <div ref={work} tabIndex={-1} className="mx-auto mt-10 max-w-[960px] outline-none">
          {step.at === "file" && (
            <Drop
              c={c}
              error={error}
              onFile={(f) => void onFile(f)}
              onExample={() => open(new TextEncoder().encode(exampleCsv()).buffer, true)}
            />
          )}
          {step.at === "preview" && (
            <Preview
              c={c}
              lang={lang}
              table={step.table}
              example={step.example}
              onBack={() => go({ at: "file" })}
              onAnalyse={(cost, currency) =>
                go({ at: "result", cost, currency, example: step.example })
              }
            />
          )}
          {step.at === "result" && (
            <Result
              c={c}
              lang={lang}
              cost={step.cost}
              currency={step.currency}
              example={step.example}
              onBack={() => go({ at: "file" })}
              onSignup={() => setAuth("signup")}
            />
          )}
        </div>

        {step.at === "file" && (
          <section className="mx-auto mt-16 grid max-w-[960px] gap-5 md:grid-cols-2">
            <Panel>
              <h2 className="text-[17px] font-semibold text-white">{c.faqHow}</h2>
              <p className="mt-3 text-[14px] leading-6 text-slate-400">{c.faqHowBody}</p>
            </Panel>
            <Panel>
              <h2 className="text-[17px] font-semibold text-white">{c.limitsTitle}</h2>
              <p className="mt-3 text-[14px] leading-6 text-slate-400">
                {c.limits.slice(0, 2).join(" ")}
              </p>
            </Panel>
          </section>
        )}

        <footer className="mt-20 border-t border-white/[.06] pt-8">
          <div className="flex flex-col items-center justify-between gap-6 sm:flex-row">
            <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-[13px]">
              {[
                [lang === "fr" ? "/fr" : "/", c.home],
                ["/pricing", t("footer.f4")],
                ["/contact", t("footer.r4")],
                ["/privacy", t("footer.privacy")],
                ["/terms", t("footer.terms")],
              ].map(([href, label]) => (
                <a
                  key={href}
                  href={href}
                  className="-my-2 inline-flex min-h-[40px] items-center text-slate-500 transition-colors hover:text-white"
                >
                  {label}
                </a>
              ))}
            </div>
            <LangMenuPied />
          </div>
        </footer>
      </main>

      {auth && (
        <Suspense fallback={null}>
          <AuthModal initialMode={auth} plan={t("nav.cta.plan")} onClose={() => setAuth(null)} />
        </Suspense>
      )}
    </div>
  );
}

export default function MistakeCostPage({ lang }: { lang: "en" | "fr" }) {
  return (
    <LandingLangProvider pinned={lang} paths={MISTAKE_COST_PATHS}>
      <Tool lang={lang} />
    </LandingLangProvider>
  );
}
