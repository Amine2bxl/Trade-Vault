import { Component, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { lazyPage } from "@/shared/lazy-page";
import type { Trade } from "@/app/types";
import { navigateTo, openTrades } from "@/app/utils/navigate";
import { useAuth } from "@/app/contexts/AuthContext";
import { useT } from "@/app/i18n/LanguageContext";
import { formatMoney, useCurrency, useMoneyUnit } from "@/shared/currency";
import { loadTradeReflections, type TradeReflection } from "@/app/store/tradeIntel";
import type { MistakeClusterId } from "@/app/trading/mistakeClusters";
import { Button, EmptyState } from "@/shared/ui";
import { StaticBust } from "@/shared/ui/particle/StaticBust";
import type { ParticleState } from "@/shared/ui/particle/ParticleAgent";
import { cn } from "@/shared/ui/cn";
import {
  ArrowUpRight,
  Eye,
  Info,
  Lightbulb,
  Map as MapIcon,
  Minus,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from "@/shared/ui/icons";
import {
  buildMistakeMap,
  summarizeReflections,
  type MistakeMapDeclarations,
  type MistakeMapItem,
  type MistakeMapReport,
} from "./mistakeMapData";
import { useMistakeMapT } from "./mistakeMapI18n";
import type { MapKey } from "./mistakeMapStrings";
import "./mistake-map.css";

/** Le chunk WebGL n'est chargé que lorsque la carte doit s'afficher. */
const ParticleAgent = lazyPage(() => import("@/shared/ui/particle/ParticleAgent"));

type FamilyKey = MistakeClusterId | "other";

/**
 * Chaque famille allume un motif de particules — PUREMENT ILLUSTRATIF.
 * Aucun motif ne localise une erreur dans le corps.
 */
const FAMILY_STATE: Record<FamilyKey, ParticleState> = {
  fomo: "streaming",
  plan_violation: "thinking",
  risk: "error",
  exit: "analyse",
  other: "idle",
};

const FAMILY_LABEL: Record<FamilyKey, MapKey> = {
  fomo: "familyFomo",
  plan_violation: "familyPlan",
  risk: "familyRisk",
  exit: "familyExit",
  other: "familyOther",
};

const FAMILY_DOT: Record<FamilyKey, string> = {
  fomo: "bg-orange-400",
  plan_violation: "bg-amber-400",
  risk: "bg-red-400",
  exit: "bg-slate-400",
  other: "bg-slate-500",
};

const REASON_LABEL: Record<string, MapKey> = {
  fomo: "reasonFomo",
  revenge: "reasonRevenge",
  early_entry: "reasonEarly",
  late_entry: "reasonLate",
  wrong_setup: "reasonSetup",
  wrong_timing: "reasonTiming",
  wrong_risk: "reasonRisk",
  other: "reasonOther",
};

const SEVERITY_LABEL = {
  high: "severityHigh",
  medium: "severityMedium",
  low: "severityLow",
} as const satisfies Record<string, MapKey>;

const SEVERITY_TONE: Record<string, string> = {
  high: "text-red-400",
  medium: "text-amber-400",
  low: "text-slate-400",
};

const LOCALES: Record<string, string> = {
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

const CHUNK = 150;

export interface MistakeMapProps {
  trades: Trade[];
  report: MistakeMapReport;
  /** Consigne existante d'une erreur (clé `mistakes.tip*`). */
  tipDe: (mistake: string) => string;
}

/**
 * MISTAKE MAP — la carte interactive des erreurs.
 *
 * Gauche : les erreurs réellement présentes dans le journal, les plus
 * fréquentes d'abord. Centre : le mannequin en particules (illustratif).
 * Droite : faits calculés, déclarations du trader, conseil et hypothèses IA,
 * toujours séparés. Les métriques viennent de `computeBehavioral` ; rien n'est
 * recalculé ici, et rien n'est publié sous le seuil d'échantillonnage.
 */
export default function MistakeMap({ trades, report, tipDe }: MistakeMapProps) {
  const mt = useMistakeMapT();
  const { lang } = useT();
  const { user } = useAuth();
  // S'abonne à la devise et à l'unité d'affichage : les montants suivent le thème.
  useCurrency();
  useMoneyUnit();

  const data = useMemo(() => buildMistakeMap(trades, report), [trades, report]);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [hovered, setHovered] = useState<MistakeMapItem | null>(null);
  const selected = data.items.find((item) => item.mistake === selectedKey) ?? data.items[0] ?? null;

  const [reflections, setReflections] = useState<Record<string, TradeReflection>>({});
  const [loadingReflections, setLoadingReflections] = useState(false);
  const idsKey = selected ? selected.tradeIds.join(",") : "";

  useEffect(() => {
    if (!user?.id || !idsKey) {
      setReflections({});
      setLoadingReflections(false);
      return;
    }
    let active = true;
    setLoadingReflections(true);
    const ids = idsKey.split(",");
    void (async () => {
      const out: Record<string, TradeReflection> = {};
      for (let i = 0; i < ids.length; i += CHUNK) {
        Object.assign(out, await loadTradeReflections(user.id, ids.slice(i, i + CHUNK)));
      }
      if (active) {
        setReflections(out);
        setLoadingReflections(false);
      }
    })().catch(() => {
      if (active) {
        setReflections({});
        setLoadingReflections(false);
      }
    });
    return () => {
      active = false;
    };
  }, [user?.id, idsKey]);

  const declarations = useMemo(
    () => (selected ? summarizeReflections(selected.tradeIds, reflections) : null),
    [selected, reflections],
  );

  const recentTrades = useMemo(() => {
    if (!selected) return [];
    const ids = new Set(selected.tradeIds);
    return trades
      .filter((tr) => ids.has(tr.id))
      .sort(
        (a, b) =>
          b.date.localeCompare(a.date) || (b.entryTime || "").localeCompare(a.entryTime || ""),
      )
      .slice(0, 4);
  }, [trades, selected]);

  const weekDays = useMemo(
    () =>
      Array.from({ length: 7 }, (_, i) =>
        new Intl.DateTimeFormat(LOCALES[lang] || "en-US", { weekday: "long" }).format(
          new Date(2023, 0, 1 + i),
        ),
      ),
    [lang],
  );
  const dateFmt = useMemo(
    () =>
      new Intl.DateTimeFormat(LOCALES[lang] || "en-US", {
        day: "2-digit",
        month: "short",
      }),
    [lang],
  );

  const stageItem = hovered ?? selected;
  const particleState = stageItem ? FAMILY_STATE[stageItem.family ?? "other"] : "idle";

  return (
    <section className="glass animate-fade-in-up overflow-hidden rounded-3xl">
      <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 border-b border-white/[0.05] px-4 py-3.5 sm:px-5">
        <div className="min-w-0">
          <h2 className="tv-title flex items-center gap-2">
            <MapIcon aria-hidden className="h-4 w-4 text-[var(--tv-highlight)]" />
            {mt("title")}
          </h2>
          <p className="tv-row-label mt-1 max-w-2xl">{mt("subtitle")}</p>
        </div>
        <p className="tv-row-label inline-flex max-w-[270px] items-start gap-1.5">
          <Info aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{mt("illustrative")}</span>
        </p>
      </header>

      {data.items.length === 0 ? (
        <div className="p-4 sm:p-5">
          <EmptyState
            icon={<MapIcon className="h-6 w-6" />}
            title={mt("emptyTitle")}
            description={mt("emptyDesc")}
          />
        </div>
      ) : (
        <div className="grid gap-4 p-4 sm:p-5 lg:grid-cols-[minmax(0,235px)_minmax(0,1fr)_minmax(0,330px)] lg:gap-5">
          {/* ── 1 · LES ERREURS RÉELLES, LES PLUS FRÉQUENTES D'ABORD ── */}
          <div className="min-w-0">
            <div className="mb-2">
              <h3 className="tv-label text-slate-500">{mt("listTitle")}</h3>
              <p className="tv-row-label mt-0.5">{mt("listHint")}</p>
            </div>
            <div className="tv-mm-list grid max-h-[250px] grid-cols-1 gap-1 overflow-y-auto pr-0.5 sm:grid-cols-2 lg:max-h-[500px] lg:grid-cols-1">
              {data.items.map((item) => {
                const isSel = selected?.mistake === item.mistake;
                return (
                  <button
                    key={item.mistake}
                    type="button"
                    aria-pressed={isSel}
                    onClick={() => {
                      setSelectedKey(item.mistake);
                      setHovered(null);
                    }}
                    onPointerEnter={(event) => {
                      if (event.pointerType !== "touch") setHovered(item);
                    }}
                    onPointerLeave={() =>
                      setHovered((h) => (h?.mistake === item.mistake ? null : h))
                    }
                    onFocus={() => setHovered(item)}
                    onBlur={() => setHovered((h) => (h?.mistake === item.mistake ? null : h))}
                    className={cn(
                      "w-full rounded-xl border px-2.5 py-2 text-left transition-colors",
                      isSel
                        ? "border-[var(--tv-border-accent)] bg-[var(--tv-plate-2)]"
                        : "border-transparent hover:border-[var(--tv-border)] hover:bg-white/[0.03]",
                    )}
                  >
                    <span className="flex items-center gap-1.5">
                      <span
                        aria-hidden
                        className={cn(
                          "h-1.5 w-1.5 shrink-0 rounded-full",
                          FAMILY_DOT[item.family ?? "other"],
                        )}
                      />
                      <span className="min-w-0 flex-1 truncate text-xs font-semibold text-white">
                        {item.mistake}
                      </span>
                      <span className="tv-figure tv-figure-secondary shrink-0 text-xs text-slate-400">
                        {item.count}×
                      </span>
                    </span>
                    <span className="mt-1 flex items-center justify-between gap-2 pl-3">
                      <span className="tv-row-label truncate">
                        {mt(FAMILY_LABEL[item.family ?? "other"])}
                      </span>
                      {item.enoughSample && (
                        <span
                          className={cn(
                            "tv-figure tv-figure-secondary shrink-0 text-[11px]",
                            item.totalPnl >= 0 ? "rp-pos" : "rp-neg",
                          )}
                        >
                          {formatMoney(item.totalPnl, { signed: true, compact: true })}
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* ── 2 · LE MANNEQUIN, ILLUSTRATIF ── */}
          <div className="tv-mm-stage flex h-[320px] w-full min-w-0 flex-col self-start sm:h-[400px] lg:sticky lg:top-2 lg:h-[560px]">
            <div className="relative min-h-0 flex-1">
              <MistakeStage
                state={particleState}
                label={mt("stageLabel")}
                fallbackLabel={mt("webglFallback")}
              />
            </div>
            <div className="relative z-10 flex items-center justify-between gap-2 border-t border-white/[0.05] px-3 py-2">
              <span className="min-w-0 truncate text-xs font-semibold text-slate-200">
                {stageItem?.mistake ?? ""}
              </span>
              {stageItem && (
                <span className="tv-row-label shrink-0">
                  {mt(FAMILY_LABEL[stageItem.family ?? "other"])}
                </span>
              )}
            </div>
          </div>

          {/* ── 3 · LE DÉTAIL : FAITS, DÉCLARATIONS, CONSEIL, HYPOTHÈSES ── */}
          {selected && declarations && (
            <MistakeDetail
              item={selected}
              declarations={declarations}
              loadingReflections={loadingReflections}
              minSample={data.minSample}
              weekDays={weekDays}
              dateFmt={dateFmt}
              recentTrades={recentTrades}
              tip={tipDe(selected.mistake)}
            />
          )}
        </div>
      )}
    </section>
  );
}

/* ───────────────────────────── Le détail ───────────────────────────── */

function MistakeDetail({
  item,
  declarations,
  loadingReflections,
  minSample,
  weekDays,
  dateFmt,
  recentTrades,
  tip,
}: {
  item: MistakeMapItem;
  declarations: MistakeMapDeclarations;
  loadingReflections: boolean;
  minSample: number;
  weekDays: string[];
  dateFmt: Intl.DateTimeFormat;
  recentTrades: Trade[];
  tip: string;
}) {
  const mt = useMistakeMapT();
  const weekMax = Math.max(...item.weekly, 1);
  const sessionRows = (
    [
      ["london", "sessionLondon"],
      ["newyork", "sessionNewYork"],
      ["asia", "sessionAsia"],
    ] as const
  ).map(([id, key]) => ({ id, label: mt(key), count: item.context.sessions[id] }));
  const sessionMax = Math.max(...sessionRows.map((s) => s.count), 1);
  const dayMax = Math.max(...item.context.days, 0);
  const topDayIdx = dayMax > 0 ? item.context.days.indexOf(dayMax) : -1;

  const reasonMax = Math.max(...declarations.reasons.map((r) => r.count), 1);
  const planTotal =
    declarations.planRespected.yes +
    declarations.planRespected.partial +
    declarations.planRespected.no;

  const askJarvis = () => {
    if (typeof window === "undefined") return;
    window.dispatchEvent(
      new CustomEvent("tv:ask-coach", {
        detail: {
          prompt: mt("jarvisPrompt", { mistake: item.mistake, n: item.count }),
        },
      }),
    );
  };

  return (
    <div className="min-w-0 space-y-4">
      <div>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h3 className="text-base font-bold text-white">{item.mistake}</h3>
          <span
            className={cn(
              "tv-label rounded-full border border-white/[0.08] px-2 py-0.5",
              SEVERITY_TONE[item.severity],
            )}
          >
            {mt(SEVERITY_LABEL[item.severity])}
          </span>
        </div>
        <p className="tv-row-label mt-0.5">
          {mt(FAMILY_LABEL[item.family ?? "other"])} · {mt("occurrences", { n: item.count })}
        </p>
      </div>

      {!item.enoughSample && (
        <p className="tv-row-label flex items-start gap-1.5 text-slate-500">
          <Info aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{mt("minSample", { min: minSample, n: item.count })}</span>
        </p>
      )}

      {/* FAITS CALCULÉS — les seuls chiffres publiés, et seulement au-dessus du seuil. */}
      <section aria-label={mt("facts")} className="min-w-0">
        <h4 className="tv-label text-slate-500">{mt("facts")}</h4>
        {item.enoughSample && (
          <div className="mt-2 space-y-3">
            <div>
              <div className="tv-row-label">{mt("netPnl")}</div>
              <div
                className={cn(
                  "tv-figure mt-0.5 text-xl leading-none",
                  item.totalPnl >= 0 ? "rp-pos" : "rp-neg",
                )}
              >
                {formatMoney(item.totalPnl, { signed: true })}
              </div>
              <p className="tv-row-label mt-1">{mt("netPnlNote")}</p>
            </div>

            <div>
              <div className="tv-row-label">{mt("trend")}</div>
              {item.deltaPct === null ? (
                <p className="tv-row-label mt-0.5">{mt("trendNoBase")}</p>
              ) : (
                <>
                  <p
                    className={cn(
                      "mt-0.5 flex items-center gap-1 text-xs font-bold",
                      item.deltaPct < 0
                        ? "rp-pos"
                        : item.deltaPct > 0
                          ? "rp-neg"
                          : "text-slate-400",
                    )}
                  >
                    {item.deltaPct < 0 ? (
                      <TrendingDown aria-hidden className="h-3.5 w-3.5 shrink-0" />
                    ) : item.deltaPct > 0 ? (
                      <TrendingUp aria-hidden className="h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <Minus aria-hidden className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span>
                      {mt("trendVs", {
                        delta: `${item.deltaPct > 0 ? "+" : ""}${item.deltaPct}%`,
                      })}
                    </span>
                  </p>
                  {item.recent !== null && item.previous !== null && (
                    <p className="tv-row-label mt-0.5">
                      {mt("trendCounts", { recent: item.recent, previous: item.previous })}
                    </p>
                  )}
                </>
              )}
            </div>

            <div>
              <div className="flex items-baseline justify-between gap-2">
                <div className="tv-row-label">{mt("weekly")}</div>
                <div className="tv-figure tv-figure-secondary text-[10px] text-slate-500">
                  {item.weekly.join(" · ")}
                </div>
              </div>
              <div
                role="img"
                aria-label={mt("weeklyAria", { values: item.weekly.join(", ") })}
                className="mt-1.5 flex h-10 items-end gap-1"
              >
                {item.weekly.map((n, i) => (
                  <span key={i} aria-hidden className="flex h-full flex-1 items-end">
                    <span
                      className={cn("tv-mm-weekbar", n === 0 && "tv-mm-weekbar-empty")}
                      style={{ height: n === 0 ? "2px" : `${Math.max(8, (n / weekMax) * 100)}%` }}
                    />
                  </span>
                ))}
              </div>
            </div>

            <div>
              <div className="tv-row-label">{mt("context")}</div>
              <div className="mt-1 space-y-1.5">
                <div className="tv-label text-slate-500">{mt("sessions")}</div>
                {sessionRows.map((s) => (
                  <div key={s.id} className="flex items-center gap-2">
                    <span className="tv-row-label w-16 shrink-0 truncate">{s.label}</span>
                    <span className="tv-mm-meter flex-1">
                      <span style={{ width: `${(s.count / sessionMax) * 100}%` }} />
                    </span>
                    <span className="tv-figure tv-figure-secondary w-5 shrink-0 text-right text-[11px] text-slate-400">
                      {s.count}
                    </span>
                  </div>
                ))}
              </div>
              {topDayIdx >= 0 && (
                <p className="tv-row-label mt-1.5">
                  {mt("topDay", { day: weekDays[topDayIdx], n: dayMax })}
                </p>
              )}
            </div>
          </div>
        )}
      </section>

      {/* DÉCLARATIONS DU TRADER — séparées des faits. */}
      <section
        aria-label={mt("declarations")}
        className="min-w-0 border-t border-white/[0.05] pt-3"
      >
        <h4 className="tv-label text-slate-500">{mt("declarations")}</h4>
        {loadingReflections ? (
          <p className="tv-row-label mt-1">{mt("declarationsLoading")}</p>
        ) : declarations.declared === 0 ? (
          <p className="tv-row-label mt-1">{mt("declarationsNone")}</p>
        ) : (
          <div className="mt-1 space-y-2">
            <p className="tv-row-label">{mt("declarationsCount", { n: declarations.declared })}</p>
            {declarations.enoughSample ? (
              <>
                {declarations.reasons.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="tv-label text-slate-500">{mt("reasons")}</div>
                    {declarations.reasons.map((r) => (
                      <div key={r.reason} className="flex items-center gap-2">
                        <span className="tv-row-label min-w-0 flex-1 truncate">
                          {mt(REASON_LABEL[r.reason] ?? "reasonOther")}
                        </span>
                        <span className="tv-mm-meter tv-mm-meter-accent w-16 shrink-0">
                          <span style={{ width: `${(r.count / reasonMax) * 100}%` }} />
                        </span>
                        <span className="tv-figure tv-figure-secondary w-5 shrink-0 text-right text-[11px] text-slate-400">
                          {r.count}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
                {planTotal > 0 && (
                  <p className="tv-row-label">
                    {mt("planRespected")} : {mt("planYes")} {declarations.planRespected.yes} ·{" "}
                    {mt("planPartial")} {declarations.planRespected.partial} · {mt("planNo")}{" "}
                    {declarations.planRespected.no}
                  </p>
                )}
              </>
            ) : (
              <p className="tv-row-label text-slate-500">
                {mt("declarationsMin", { min: minSample })}
              </p>
            )}
          </div>
        )}
      </section>

      {/* CONSEIL — la consigne existante de la page, pas une hypothèse IA. */}
      <section className="min-w-0 border-t border-white/[0.05] pt-3">
        <h4 className="tv-label flex items-center gap-1.5 text-slate-500">
          <Lightbulb aria-hidden className="h-3.5 w-3.5" />
          {mt("tip")}
        </h4>
        <p className="tv-prose mt-1 text-slate-300">{tip}</p>
      </section>

      {/* HYPOTHÈSES IA — Jarvis les formule à la demande, clairement à part. */}
      <section className="min-w-0 border-t border-white/[0.05] pt-3">
        <h4 className="tv-label flex items-center gap-1.5 text-slate-500">
          <Sparkles aria-hidden className="h-3.5 w-3.5" />
          {mt("hypotheses")}
        </h4>
        <p className="tv-row-label mt-1">{mt("hypothesesNote")}</p>
        <Button variant="subtle" size="sm" className="mt-2" onClick={askJarvis}>
          <Sparkles aria-hidden className="h-3.5 w-3.5" />
          {mt("askJarvis")}
        </Button>
      </section>

      {/* TRADES CONCERNÉS — accès au journal filtré et au détail d'un trade. */}
      <section className="min-w-0 border-t border-white/[0.05] pt-3">
        <h4 className="tv-label text-slate-500">{mt("recentTrades")}</h4>
        <ul className="mt-1.5 space-y-1">
          {recentTrades.map((tr) => (
            <li key={tr.id} className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-xs text-slate-300">
                {tr.symbol} · {dateFmt.format(new Date(`${tr.date}T12:00:00`))}
              </span>
              <span
                className={cn(
                  "tv-figure tv-figure-secondary shrink-0 text-[11px]",
                  tr.pnl >= 0 ? "rp-pos" : "rp-neg",
                )}
              >
                {formatMoney(tr.pnl, { signed: true })}
              </span>
              <button
                type="button"
                onClick={() => navigateTo({ page: "journal", focus: { kind: "trade", id: tr.id } })}
                aria-label={`${mt("openTrade")} ${tr.symbol}`}
                title={mt("openTrade")}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-white/[0.06] hover:text-white"
              >
                <ArrowUpRight aria-hidden className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
        {item.tradeIds.length > recentTrades.length && (
          <p className="tv-row-label mt-1">
            {mt("moreTrades", { n: item.tradeIds.length - recentTrades.length })}
          </p>
        )}
        <Button
          variant="primary"
          size="sm"
          className="mt-2 w-full"
          onClick={() => openTrades({ mistake: item.mistake })}
        >
          <Eye aria-hidden className="h-3.5 w-3.5" />
          {mt("seeTrades")}
        </Button>
      </section>
    </div>
  );
}

/* ───────────────────────────── La scène en particules ───────────────────────────── */

/** Filet de sécurité si le chunk WebGL ne se charge pas. */
class StageErrorBoundary extends Component<
  { children: ReactNode; fallback: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

function StagePlaceholder({ note }: { note?: string }) {
  return (
    <div className="flex h-full w-full flex-col items-center justify-center">
      <StaticBust className="h-[80%] w-full" />
      {note && <p className="tv-row-label mt-2 max-w-[240px] text-center">{note}</p>}
    </div>
  );
}

function MistakeStage({
  state,
  label,
  fallbackLabel,
}: {
  state: ParticleState;
  label: string;
  fallbackLabel: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [show, setShow] = useState(false);

  // Le chunk WebGL n'est chargé qu'une fois la scène entrée dans la fenêtre.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") {
      setShow(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setShow(true);
          observer.disconnect();
        }
      },
      { rootMargin: "140px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={ref} role="img" aria-label={label} className="relative h-full min-h-[260px] w-full">
      {show ? (
        <StageErrorBoundary fallback={<StagePlaceholder note={fallbackLabel} />}>
          <Suspense fallback={<StagePlaceholder />}>
            <ParticleAgent state={state} fallbackLabel={fallbackLabel} className="h-full w-full" />
          </Suspense>
        </StageErrorBoundary>
      ) : (
        <StagePlaceholder />
      )}
    </div>
  );
}
