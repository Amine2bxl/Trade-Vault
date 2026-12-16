import { SymbolLogo } from "@/app/trading/SymbolLogo";
import { openTrades } from "@/app/utils/navigate";
import {
  X,
  Trash2,
  ArrowUpRight,
  ArrowDownRight,
  Minus,
  Target,
  ChevronLeft,
  ChevronRight,
  Star,
} from "@/shared/ui/icons";
import { Trade, MissedOpportunity, isBreakEven } from "@/app/types";
import { formatPnl, directionLabel, directionBadgeClass } from "@/domain/tradeCalcs";
import { getSessionForTrade, getMacroEvents } from "@/domain/quantStats";
import { useEconomicHistory } from "@/app/features/news/useTradeNews";
import { cn } from "@/shared/ui/cn";
import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { useT } from "@/app/i18n/LanguageContext";
import { useAuth } from "@/app/contexts/AuthContext";
import {
  loadTradeIntents,
  loadTradeReflections,
  type TradeIntent,
  type TradeReflection,
} from "@/app/store/tradeIntel";
import { useScreenshotUrls } from "@/app/hooks/useScreenshotUrls";
import { ScreenshotImage } from "@/app/components/ScreenshotImage";
import Lightbox from "@/app/components/Lightbox";
import { Modal } from "@/shared/ui";
import { useLiveTable } from "@/app/hooks/useLiveTable";
import { useIsNarrowNow } from "@/app/hooks/useIsNarrow";
import TradeDetailSheet from "./TradeDetailSheet";
import { TradeExecution } from "./TradeExecution";
import { loadTodaySession } from "@/app/store/sessions";
import { sessionFromSnapshot } from "@/app/features/checklist/sessionPlan";
import {
  assessTrade,
  type SessionContext,
  type TradeAssessment,
} from "@/app/features/checklist/executionReview";
import { loadTradingPlan } from "@/app/trading/tradingPlan";
import {
  TradeConfidence,
  TradeConfluences,
  TradeIntentFlow,
  TradeMetrics,
  TradeMistakes,
  TradeNotes,
  TradeRisk,
} from "./TradeDetailParts";

interface TradeDetailModalProps {
  trades: Trade[];
  date: string;
  onClose: () => void;
  missed?: MissedOpportunity[];
  onOpenMissed?: (m: MissedOpportunity) => void;
  /** Swipe (mobile) / arrow-key navigation between trades in a list */
  onNavigate?: (dir: 1 | -1) => void;
  hasPrev?: boolean;
  hasNext?: boolean;
  positionLabel?: string;
  /** Deletes one of the shown trades (confirm handled by the caller). */
  onDelete?: (id: string) => void;
  /** Journée favorite (calendrier) : l'étoile est optionnelle. */
  favorite?: boolean;
  onToggleFavorite?: () => void;
}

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

export default function TradeDetailModal({
  trades,
  date,
  onClose,
  missed = [],
  onOpenMissed,
  onNavigate,
  hasPrev,
  hasNext,
  positionLabel,
  onDelete,
  favorite = false,
  onToggleFavorite,
}: TradeDetailModalProps) {
  const { t, lang } = useT();
  const { user } = useAuth();
  // Téléphone : une feuille plein écran simple (`TradeDetailSheet`) ; le
  // bureau garde la modale.
  const narrow = useIsNarrowNow();
  const userId = user?.id;
  const locale = LOCALE_MAP[lang] || "en-US";
  const [lightbox, setLightbox] = useState<{ paths: string[]; index: number } | null>(null);
  // Intentions + réflexions des trades affichés (6I) — chargées en BULK quand le
  // modal s'ouvre. Absentes si aucune capture : on n'invente jamais un « avant ».
  const [intents, setIntents] = useState<Record<string, TradeIntent>>({});
  const [reflections, setReflections] = useState<Record<string, TradeReflection>>({});
  // Intention ou réflexion complétées sur un autre appareil : affichées ici.
  const [liveRev, bumpLive] = useReducer((n: number) => n + 1, 0);
  useLiveTable("trade_intent", bumpLive);
  useLiveTable("trade_reflection", bumpLive);
  useEffect(() => {
    if (!userId || trades.length === 0) return;
    let active = true;
    const ids = trades.map((t) => t.id);
    void Promise.all([loadTradeIntents(userId, ids), loadTradeReflections(userId, ids)]).then(
      ([i, r]) => {
        if (!active) return;
        setIntents(i);
        setReflections(r);
      },
    );
    return () => {
      active = false;
    };
  }, [userId, trades, liveRev]);
  // Le plan verrouillé ce jour-là : la référence du verdict d'exécution.
  // `undefined` pendant le chargement — aucun verdict ne s'affiche avant.
  const [session, setSession] = useState<SessionContext | null | undefined>(undefined);
  useEffect(() => {
    if (!userId) return;
    let active = true;
    void loadTodaySession(userId, date).then((s) => {
      if (active) setSession(s ? sessionFromSnapshot(date, s.checklistSnapshot) : null);
    });
    return () => {
      active = false;
    };
  }, [userId, date]);
  // Les règles écrites de chaque setup du plan : les confluences qu'il exige.
  const [setupRules, setSetupRules] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!userId) return;
    let active = true;
    void loadTradingPlan(userId)
      .then((p) => {
        if (active)
          setSetupRules(
            Object.fromEntries(p.setups.map((s) => [s.name.trim().toLowerCase(), s.rules])),
          );
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [userId]);
  const assessments = useMemo(() => {
    const out: Record<string, TradeAssessment> = {};
    if (session === undefined) return out;
    for (const trade of trades) {
      out[trade.id] = assessTrade({
        trade,
        dayTrades: trades,
        session,
        intent: intents[trade.id],
        reflection: reflections[trade.id],
        setupRules: setupRules[trade.strategy.trim().toLowerCase()] ?? null,
      });
    }
    return out;
  }, [trades, session, intents, reflections, setupRules]);
  // Screenshots are stored as storage paths (or legacy data: URLs) — resolve
  // them all in one batched signed-URL request.
  const screenshotUrls = useScreenshotUrls(trades.flatMap((tr) => tr.screenshots));
  const dayPnl = trades.reduce((s, t) => s + t.pnl, 0);
  const d = new Date(date + "T12:00:00");
  const dateStr = `${d.toLocaleDateString(locale, { weekday: "long", month: "long", day: "numeric" })}, '${String(d.getFullYear()).slice(-2)}`;
  const daysForHistory = useMemo(() => [date], [date]);
  const economicHistory = useEconomicHistory(daysForHistory);
  const macro = getMacroEvents(date, economicHistory.events);

  // Arrow keys navigate when a list context is provided
  useEffect(() => {
    if (!onNavigate) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft" && hasPrev) onNavigate(-1);
      else if (e.key === "ArrowRight" && hasNext) onNavigate(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onNavigate, hasPrev, hasNext]);

  // Horizontal swipe on mobile
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const onTouchStart = (e: React.TouchEvent) => {
    touchStart.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    if (!onNavigate || !touchStart.current) return;
    const dx = e.changedTouches[0].clientX - touchStart.current.x;
    const dy = e.changedTouches[0].clientY - touchStart.current.y;
    touchStart.current = null;
    if (Math.abs(dx) < 64 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    if (dx > 0 && hasPrev) onNavigate(-1);
    else if (dx < 0 && hasNext) onNavigate(1);
  };

  // La visionneuse plein écran, commune aux deux formes.
  const lightboxEl = lightbox && (
    <Lightbox
      paths={lightbox.paths}
      index={lightbox.index}
      onClose={() => setLightbox(null)}
      onIndexChange={(i) => setLightbox((prev) => (prev ? { ...prev, index: i } : prev))}
    />
  );

  if (narrow) {
    return (
      <TradeDetailSheet
        trades={trades}
        dateStr={dateStr}
        dayPnl={dayPnl}
        macro={macro}
        missed={missed}
        onOpenMissed={onOpenMissed}
        onClose={onClose}
        onNavigate={onNavigate}
        hasPrev={hasPrev}
        hasNext={hasNext}
        positionLabel={positionLabel}
        onDelete={onDelete}
        intents={intents}
        reflections={reflections}
        assessments={assessments}
        screenshotUrls={screenshotUrls}
        onOpenShot={(paths, index) => setLightbox({ paths, index })}
        favorite={favorite}
        onToggleFavorite={onToggleFavorite}
      >
        {lightboxEl}
      </TradeDetailSheet>
    );
  }

  return (
    <Modal
      open
      onClose={onClose}
      className="md:max-w-3xl max-h-[96vh] md:max-h-[88vh] overflow-hidden"
      backdropClassName="bg-black/70 backdrop-blur-md"
    >
      <div className="h-full" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        <div className="w-10 h-1 rounded-full bg-slate-700 mx-auto mt-2 md:hidden" />
        <div className="px-4 md:px-6 pt-2 md:p-6 pb-3 md:pb-6 border-b border-white/[0.06]">
          <div className="flex items-start justify-between">
            <div>
              <div className="flex items-center gap-1.5">
                <h2 className="tv-num tv-title">{dateStr}</h2>
                {onToggleFavorite && (
                  <button
                    type="button"
                    onClick={onToggleFavorite}
                    aria-pressed={favorite}
                    aria-label={favorite ? t("calendar.favoriteRemove") : t("calendar.favoriteAdd")}
                    title={favorite ? t("calendar.favoriteRemove") : t("calendar.favoriteAdd")}
                    className={cn(
                      "flex h-8 w-8 items-center justify-center rounded-xl transition-colors",
                      favorite
                        ? "text-amber-300 hover:bg-amber-400/10"
                        : "text-slate-500 hover:bg-white/5 hover:text-amber-200",
                    )}
                  >
                    <Star className={cn("h-4 w-4", favorite && "fill-current")} />
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2 mt-1">
                <p className="tv-num text-sm text-slate-400">
                  {trades.length}{" "}
                  {trades.length !== 1
                    ? t("tradeDetail.tradesCountSuffix")
                    : t("tradeDetail.tradeCountSuffix")}
                </p>
                {macro.map((ev) => (
                  <span
                    key={ev}
                    className="px-2 py-0.5 rounded-lg bg-amber-500/10 border border-amber-500/25 text-amber-300 text-[11px] font-bold"
                    title={t("tradeDetail.macroHint")}
                  >
                    {ev}
                  </span>
                ))}
              </div>
            </div>
            <div className="flex items-center gap-2 md:gap-4">
              {onNavigate && (
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => onNavigate(-1)}
                    disabled={!hasPrev}
                    aria-label={t("common.previous")}
                    className={cn(
                      "w-8 h-8 rounded-xl flex items-center justify-center transition-colors",
                      hasPrev
                        ? "text-slate-400 hover:text-white hover:bg-white/5"
                        : "text-slate-700 cursor-not-allowed",
                    )}
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  {positionLabel && (
                    <span className="tv-figure tv-figure-secondary text-[10px] text-slate-500 min-w-[36px] text-center">
                      {positionLabel}
                    </span>
                  )}
                  <button
                    onClick={() => onNavigate(1)}
                    disabled={!hasNext}
                    aria-label={t("common.next")}
                    className={cn(
                      "w-8 h-8 rounded-xl flex items-center justify-center transition-colors",
                      hasNext
                        ? "text-slate-400 hover:text-white hover:bg-white/5"
                        : "text-slate-700 cursor-not-allowed",
                    )}
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              )}
              <div
                className={cn(
                  "tv-figure text-2xl",
                  dayPnl >= 0 ? "text-emerald-400" : "text-red-400",
                )}
              >
                {formatPnl(dayPnl)}
              </div>
              {onDelete && trades.length === 1 && (
                <button
                  onClick={() => onDelete(trades[0].id)}
                  aria-label={t("common.delete")}
                  title={t("common.delete")}
                  className="w-11 h-11 md:w-9 md:h-9 rounded-xl flex items-center justify-center text-slate-500 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                >
                  <Trash2 className="w-4.5 h-4.5" />
                </button>
              )}
              <button
                onClick={onClose}
                aria-label={t("common.close")}
                className="w-11 h-11 md:w-9 md:h-9 rounded-xl flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/5 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>
        </div>

        <div className="overflow-y-auto max-h-[calc(96vh-100px)] md:max-h-[calc(88vh-90px)] p-3 md:p-4 space-y-3 md:space-y-4">
          {missed.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {missed.map((m) => (
                <button
                  key={m.id}
                  onClick={() => onOpenMissed?.(m)}
                  className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-300 text-xs font-bold hover:bg-amber-500/20 transition"
                >
                  <Target className="w-3.5 h-3.5" />
                  {t("tradeDetail.missedSetup")}
                  {m.symbol ? `: ${m.symbol}` : ""}
                </button>
              ))}
            </div>
          )}
          {trades.map((trade) => {
            const be = isBreakEven(trade);
            const intent = intents[trade.id] ?? null;
            const reflection = reflections[trade.id] ?? null;
            return (
              <div key={trade.id} className="glass rounded-2xl p-5 space-y-4 card-premium">
                {/* Header */}
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div
                      className={cn(
                        "w-10 h-10 rounded-xl flex items-center justify-center",
                        be
                          ? "bg-slate-500/15"
                          : trade.pnl >= 0
                            ? "bg-emerald-500/15"
                            : "bg-red-500/15",
                      )}
                    >
                      {be ? (
                        <Minus className="w-5 h-5 text-slate-300" />
                      ) : trade.pnl >= 0 ? (
                        <ArrowUpRight className="w-5 h-5 text-emerald-400" />
                      ) : (
                        <ArrowDownRight className="w-5 h-5 text-red-400" />
                      )}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <SymbolLogo symbol={trade.symbol} size="xs" />
                        <span className="text-sm font-bold text-white">{trade.symbol}</span>
                        <span
                          className={cn(
                            "text-[10px] font-bold px-2 py-0.5 rounded-md",
                            directionBadgeClass(trade.direction),
                          )}
                        >
                          {directionLabel(trade.direction)}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {trade.strategy && (
                          <button
                            type="button"
                            onClick={() => openTrades({ strategy: trade.strategy })}
                            title={t("links.tradesWith").replace("{v}", trade.strategy)}
                            className="text-xs text-slate-500 underline-offset-2 hover:text-white hover:underline"
                          >
                            {trade.strategy}
                          </button>
                        )}
                        {getSessionForTrade(trade) && (
                          <span className="tv-label px-1.5 py-0.5 rounded bg-cyan-500/10 text-cyan-400">
                            {t(`session.${getSessionForTrade(trade)}` as never)}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="text-right">
                    <div
                      className={cn(
                        "tv-figure text-xl",
                        be
                          ? "text-slate-300"
                          : trade.pnl >= 0
                            ? "text-emerald-400"
                            : "text-red-400",
                      )}
                    >
                      {formatPnl(trade.pnl)}
                    </div>
                  </div>
                </div>

                <TradeMetrics trade={trade} />

                <TradeRisk trade={trade} />

                <TradeConfidence trade={trade} />

                <TradeConfluences trade={trade} />

                <TradeMistakes trade={trade} />

                <TradeExecution tradeId={trade.id} assessment={assessments[trade.id] ?? null} />

                <TradeIntentFlow trade={trade} intent={intent} reflection={reflection} />

                {/* Screenshots */}
                {trade.screenshots.length > 0 && (
                  <div>
                    <span className="tv-label text-slate-500 block mb-2">
                      {t("tradeDetail.chartScreenshots")}
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {trade.screenshots.map((shot, i) => (
                        <button
                          key={i}
                          onClick={() => setLightbox({ paths: trade.screenshots, index: i })}
                          className="relative rounded-xl overflow-hidden border border-white/[0.06] hover:border-cyan-500/30 transition group bg-black/40"
                        >
                          <ScreenshotImage
                            path={shot}
                            url={screenshotUrls[shot] ?? ""}
                            alt={`Chart ${i + 1}`}
                            boxClassName="w-full h-32"
                            className="w-full max-h-[420px] object-contain"
                          />
                          <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-colors flex items-center justify-center">
                            <span className="opacity-0 group-hover:opacity-100 transition-opacity text-xs text-white font-medium bg-black/40 px-2 py-1 rounded-md">
                              {t("common.view")}
                            </span>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <TradeNotes trade={trade} />
              </div>
            );
          })}
        </div>
      </div>

      {lightboxEl}
    </Modal>
  );
}
