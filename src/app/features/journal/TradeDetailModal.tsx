import { SymbolLogo } from "@/app/trading/SymbolLogo";
import {
  X,
  Trash2,
  Target,
  ChevronLeft,
  ChevronRight,
  Star,
  Images,
  Pencil,
  Share2,
  FileText,
} from "@/shared/ui/icons";
import { Trade, MissedOpportunity, isBreakEven } from "@/app/types";
import { measuredR, normalizeAttachments } from "@/domain/trade";
import { formatPnl, directionLabel, directionBadgeClass } from "@/domain/tradeCalcs";
import { getSessionForTrade, getMacroEvents } from "@/domain/quantStats";
import { FavoriteButton } from "@/app/features/favorites/FavoriteButton";
import { useFavoriteIds } from "@/app/features/favorites/useFavoriteIds";
import { TRADE_FAVORITES_PREF } from "@/app/features/favorites/favoriteIds";
import { useEconomicHistory } from "@/app/features/news/useTradeNews";
import { cn } from "@/shared/ui/cn";
import { Suspense, useEffect, useMemo, useReducer, useRef, useState } from "react";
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
import { DownloadButton } from "@/shared/ui/DownloadButton";
import { downloadUrlWithProgress } from "@/app/utils/download";
import { useLiveTable } from "@/app/hooks/useLiveTable";
import { lazyPage } from "@/shared/lazy-page";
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
  TradeNotesEditor,
  TradeRisk,
} from "./TradeDetailParts";

const ShareTradeDialog = lazyPage(() => import("./ShareTradeDialog"));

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
  /** Ouvre le formulaire du trade affiché pour le corriger sur place. */
  onEdit?: (trade: Trade) => void;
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
  onEdit,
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
  // L'étoile de CHAQUE trade affiché (distincte de l'étoile de la journée,
  // portée par l'en-tête quand le calendrier ouvre cette fiche).
  const { isFavorite: isTradeFavorite, toggleFavorite: toggleTradeFavorite } =
    useFavoriteIds(TRADE_FAVORITES_PREF);
  const [lightbox, setLightbox] = useState<{ paths: string[]; index: number } | null>(null);
  const [sharing, setSharing] = useState<Trade | null>(null);
  // Plusieurs trades dans la même journée : on en montre UN à la fois, choisi
  // par les pastilles de l'en-tête - pas d'empilement qui force à défiler.
  const [activeIdx, setActiveIdx] = useState(0);
  useEffect(() => {
    setActiveIdx(0);
  }, [trades]);
  // Intentions + réflexions des trades affichés (6I) - chargées en BULK quand le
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
  // `undefined` pendant le chargement - aucun verdict ne s'affiche avant.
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
  // Screenshots are stored as storage paths (or legacy data: URLs) - resolve
  // them all in one batched signed-URL request.
  const screenshotUrls = useScreenshotUrls(trades.flatMap((tr) => tr.screenshots));
  const attachmentUrls = useScreenshotUrls(
    trades.flatMap((tr) => normalizeAttachments(tr.attachments).map((a) => a.path)),
  );
  const dayPnl = trades.reduce((s, t) => s + t.pnl, 0);
  const d = new Date(date + "T12:00:00");
  const dateStr = d.toLocaleDateString(locale, {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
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

  const shareEl = sharing && (
    <Suspense fallback={null}>
      <ShareTradeDialog trade={sharing} onClose={() => setSharing(null)} />
    </Suspense>
  );

  const activeTrade = trades[Math.min(activeIdx, Math.max(0, trades.length - 1))];
  const activeBe = activeTrade ? isBreakEven(activeTrade) : false;
  const activeR = activeTrade ? measuredR(activeTrade) : null;
  const activeTone = activeBe
    ? "text-slate-300"
    : (activeTrade?.pnl ?? 0) >= 0
      ? "text-emerald-400"
      : "text-red-400";
  const activeRTone =
    activeR === null ? "text-slate-500" : activeR >= 0 ? "text-emerald-400" : "text-red-400";
  const activeSession = activeTrade ? getSessionForTrade(activeTrade) : null;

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
        onEdit={onEdit}
        onShare={setSharing}
        intents={intents}
        reflections={reflections}
        assessments={assessments}
        screenshotUrls={screenshotUrls}
        onOpenShot={(paths, index) => setLightbox({ paths, index })}
        favorite={favorite}
        onToggleFavorite={onToggleFavorite}
        isTradeFavorite={isTradeFavorite}
        onToggleTradeFavorite={toggleTradeFavorite}
      >
        {lightboxEl}
        {shareEl}
      </TradeDetailSheet>
    );
  }

  return (
    <Modal
      open
      onClose={onClose}
      className="tv-tdetail-dialog max-h-[96vh] overflow-hidden md:h-[min(90dvh,860px)] md:max-w-[1200px] md:max-h-[92vh]"
      backdropClassName="bg-black/80"
    >
      <div
        className="flex h-full min-h-0 flex-col"
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
      >
        {/* ── LE HAUT : la journée, ses actions, puis le trade affiché ── */}
        <header className="shrink-0 border-b border-white/[0.055] px-4 pb-4 pt-4 md:px-7 md:pb-5 md:pt-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h2 className="tv-num tv-title truncate">{dateStr}</h2>
                {onToggleFavorite && (
                  <button
                    type="button"
                    onClick={onToggleFavorite}
                    aria-pressed={favorite}
                    aria-label={favorite ? t("calendar.favoriteRemove") : t("calendar.favoriteAdd")}
                    title={favorite ? t("calendar.favoriteRemove") : t("calendar.favoriteAdd")}
                    className={cn(
                      "flex h-8 w-8 shrink-0 items-center justify-center rounded-xl transition-colors",
                      favorite
                        ? "text-amber-300 hover:bg-amber-400/10"
                        : "text-slate-500 hover:bg-white/5 hover:text-amber-200",
                    )}
                  >
                    <Star className={cn("h-4 w-4", favorite && "fill-current")} />
                  </button>
                )}
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1.5">
                <p className="tv-num text-xs text-slate-500">
                  {trades.length}{" "}
                  {trades.length !== 1
                    ? t("tradeDetail.tradesCountSuffix")
                    : t("tradeDetail.tradeCountSuffix")}
                </p>
                {trades.length > 1 && (
                  <span
                    className={cn(
                      "tv-figure text-xs",
                      dayPnl >= 0 ? "text-emerald-400" : "text-red-400",
                    )}
                  >
                    {formatPnl(dayPnl)}
                  </span>
                )}
                {macro.map((ev) => (
                  <span
                    key={ev}
                    className="rounded-full border border-amber-500/25 bg-amber-500/10 px-2 py-0.5 text-[11px] font-semibold text-amber-300"
                    title={t("tradeDetail.macroHint")}
                  >
                    {ev}
                  </span>
                ))}
                {missed.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onOpenMissed?.(m)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/25 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-amber-300 transition hover:bg-amber-500/20"
                  >
                    <Target className="h-3 w-3" />
                    {t("tradeDetail.missedSetup")}
                    {m.symbol ? `: ${m.symbol}` : ""}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5 md:gap-2">
              {onNavigate && (
                <div className="flex items-center gap-0.5 rounded-full border border-[var(--tv-border)] p-0.5">
                  <button
                    type="button"
                    onClick={() => onNavigate(-1)}
                    disabled={!hasPrev}
                    aria-label={t("common.previous")}
                    className={cn(
                      "flex h-8 w-8 items-center justify-center rounded-full transition-colors",
                      hasPrev
                        ? "text-slate-400 hover:bg-white/5 hover:text-white"
                        : "cursor-not-allowed text-slate-700",
                    )}
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  {positionLabel && (
                    <span className="tv-figure tv-figure-secondary min-w-[36px] text-center text-[10px] text-slate-500">
                      {positionLabel}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => onNavigate(1)}
                    disabled={!hasNext}
                    aria-label={t("common.next")}
                    className={cn(
                      "flex h-8 w-8 items-center justify-center rounded-full transition-colors",
                      hasNext
                        ? "text-slate-400 hover:bg-white/5 hover:text-white"
                        : "cursor-not-allowed text-slate-700",
                    )}
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              )}
              {activeTrade && (
                <button
                  type="button"
                  onClick={() => setSharing(activeTrade)}
                  aria-label={t("shareTrade.title")}
                  title={t("shareTrade.title")}
                  className="flex h-9 w-9 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-white/5 hover:text-white"
                >
                  <Share2 className="h-4.5 w-4.5" aria-hidden />
                </button>
              )}
              {onEdit && activeTrade && (
                <button
                  type="button"
                  onClick={() => onEdit(activeTrade)}
                  aria-label={t("common.edit")}
                  title={t("common.edit")}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--tv-border)] px-3 text-xs font-semibold text-slate-200 transition-colors hover:border-[var(--tv-border-strong)] hover:bg-white/5 hover:text-white"
                >
                  <Pencil className="h-3.5 w-3.5" aria-hidden />
                  <span className="sr-only sm:not-sr-only sm:whitespace-nowrap">
                    {t("common.edit")}
                  </span>
                </button>
              )}
              {onDelete && trades.length === 1 && (
                <button
                  type="button"
                  onClick={() => onDelete(trades[0].id)}
                  aria-label={t("common.delete")}
                  title={t("common.delete")}
                  className="flex h-9 w-9 items-center justify-center rounded-full text-slate-500 transition-colors hover:bg-red-500/10 hover:text-red-400"
                >
                  <Trash2 className="h-4.5 w-4.5" />
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                aria-label={t("common.close")}
                className="flex h-9 w-9 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-white/5 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>

          {/* Plusieurs trades le même jour : une seule rangée de pastilles. */}
          {trades.length > 1 && (
            <div className="mt-3 flex gap-1.5 overflow-x-auto pb-0.5">
              {trades.map((tr, i) => (
                <button
                  key={tr.id}
                  type="button"
                  onClick={() => setActiveIdx(i)}
                  aria-pressed={i === activeIdx}
                  className={cn(
                    "inline-flex shrink-0 items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold transition-colors",
                    i === activeIdx
                      ? "border-[var(--tv-border-accent)] bg-white/[0.06] text-white"
                      : "border-white/[0.06] text-slate-400 hover:bg-white/[0.035] hover:text-slate-200",
                  )}
                >
                  <span className="tv-figure">{tr.symbol}</span>
                  <span
                    className={cn(
                      "tv-num text-[11px]",
                      isBreakEven(tr)
                        ? "text-slate-400"
                        : tr.pnl >= 0
                          ? "text-emerald-400"
                          : "text-red-400",
                    )}
                  >
                    {formatPnl(tr.pnl)}
                  </span>
                </button>
              ))}
            </div>
          )}

          {/* Le trade affiché : identité à gauche, résultat à droite. */}
          {activeTrade && (
            <div className="mt-4 flex flex-wrap items-end justify-between gap-3">
              <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1.5">
                <SymbolLogo symbol={activeTrade.symbol} size="sm" />
                <span className="text-[17px] leading-none font-bold tracking-tight text-white">
                  {activeTrade.symbol}
                </span>
                <span
                  className={cn(
                    "rounded-md px-1.5 py-0.5 text-[10px] font-bold",
                    directionBadgeClass(activeTrade.direction),
                  )}
                >
                  {directionLabel(activeTrade.direction)}
                </span>
                {activeSession && (
                  <span className="text-xs text-slate-400">
                    {t(`session.${activeSession}` as never)}
                  </span>
                )}
                {activeTrade.strategy && (
                  <span className="max-w-[220px] truncate text-xs text-slate-500">
                    {activeTrade.strategy}
                  </span>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-3">
                <FavoriteButton
                  active={isTradeFavorite(activeTrade.id)}
                  onToggle={() => toggleTradeFavorite(activeTrade.id)}
                  size="md"
                />
                <div className="text-right">
                  <div className={cn("tv-figure text-2xl leading-none md:text-[27px]", activeTone)}>
                    {formatPnl(activeTrade.pnl)}
                  </div>
                  {activeR !== null && (
                    <div
                      className={cn("tv-figure tv-figure-secondary mt-1.5 text-xs", activeRTone)}
                    >
                      {activeR.toFixed(2)}R
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </header>

        {/* ── LE CORPS : deux colonnes égales, à plat, sans cadres imbriqués ── */}
        <div className="min-h-0 flex-1 overflow-y-auto md:overflow-hidden">
          {activeTrade &&
            (() => {
              const trade = activeTrade;
              const intent = intents[trade.id] ?? null;
              const reflection = reflections[trade.id] ?? null;
              const hasShots = trade.screenshots.length > 0;
              const files = normalizeAttachments(trade.attachments);
              const hasConfluences = trade.confluences.length > 0;
              const hasMistakes = trade.mistakes.length > 0;
              const hasExec = !!assessments[trade.id];
              const hasFlow = !!intent || !!reflection;
              const hasRisk =
                trade.source === "backtest" ||
                trade.initialStopLoss != null ||
                trade.currentStopLoss != null ||
                trade.initialTakeProfit != null ||
                trade.currentTakeProfit != null ||
                trade.riskAmount > 0 ||
                trade.mae != null ||
                trade.mfe != null ||
                trade.slippage != null;
              const hasConfidence = !trade.reviewPending && trade.confidence != null;
              const hasNotesBlock = hasRisk || hasConfidence;
              const pairCols = (a: boolean, b: boolean) =>
                a && b ? "sm:grid-cols-2" : "grid-cols-1";
              return (
                <div
                  key={trade.id}
                  className="grid min-h-0 md:h-full md:grid-cols-2 md:overflow-hidden"
                >
                  {/* COLONNE GAUCHE - la preuve visuelle d'abord, puis les repères. */}
                  <div className="tv-tdetail-left flex min-h-0 min-w-0 flex-col px-4 py-5 md:overflow-y-auto md:px-7 md:py-6">
                    {hasShots ? (
                      <TradeGallery
                        trade={trade}
                        screenshotUrls={screenshotUrls}
                        onOpen={(paths, index) => setLightbox({ paths, index })}
                      />
                    ) : files.length === 0 ? (
                      <div className="tv-tdetail-empty flex min-h-[180px] flex-1 flex-col items-center justify-center gap-2 text-center">
                        <Images className="h-5 w-5" aria-hidden />
                        <span className="text-xs">{t("tradeDetail.noChart")}</span>
                      </div>
                    ) : null}

                    {files.length > 0 && (
                      <section className={cn("min-w-0", hasShots && "mt-5")}>
                        <span className="tv-label mb-1.5 flex items-center gap-1.5 text-slate-500">
                          <FileText className="h-3.5 w-3.5" aria-hidden />
                          {t("trade.files")}
                          <span className="tv-figure tv-figure-secondary text-[11px]">
                            {files.length}
                          </span>
                        </span>
                        <ul className="tv-tdetail-filelist">
                          {files.map((file) => (
                            <li key={file.path} className="tv-tdetail-file">
                              <FileText className="h-4 w-4 shrink-0 text-slate-500" aria-hidden />
                              <a
                                href={attachmentUrls[file.path] ?? undefined}
                                target="_blank"
                                rel="noreferrer"
                                title={file.name}
                                className="tv-tdetail-filename"
                              >
                                {file.name}
                              </a>
                              <DownloadButton
                                className="tv-tdetail-dl"
                                labels={{
                                  download: t("common.download"),
                                  downloading: t("common.downloading"),
                                  downloaded: t("common.downloaded"),
                                  progress: t("common.downloadProgress"),
                                }}
                                onDownload={async (report) => {
                                  const url = attachmentUrls[file.path];
                                  if (!url) throw new Error("missing attachment url");
                                  await downloadUrlWithProgress(url, file.name, report);
                                }}
                              />
                            </li>
                          ))}
                        </ul>
                      </section>
                    )}

                    {/* Les repères, discrets, sous la capture. */}
                    <section className={cn("min-w-0", (hasShots || files.length > 0) && "mt-6")}>
                      <TradeMetrics trade={trade} includeRR={false} quiet />
                    </section>
                  </div>

                  {/* COLONNE DROITE - les notes comme surface d'écriture, puis l'analyse à plat. */}
                  <div className="tv-tdetail-right flex min-h-0 min-w-0 flex-col border-t border-white/[0.055] px-4 py-5 md:overflow-y-auto md:border-l md:border-t-0 md:px-7 md:py-6">
                    <TradeNotesEditor trade={trade} />

                    {hasNotesBlock && (
                      <section className="tv-tdetail-block grid gap-x-8 gap-y-6 sm:grid-cols-2">
                        {hasRisk && (
                          <div className="min-w-0">
                            <span className="tv-label mb-2 block text-slate-500">
                              {t("tradeDetail.risk")}
                            </span>
                            <TradeRisk trade={trade} />
                          </div>
                        )}
                        {hasConfidence && (
                          <div className="min-w-0">
                            <TradeConfidence trade={trade} />
                          </div>
                        )}
                      </section>
                    )}

                    {(hasConfluences || hasMistakes) && (
                      <section
                        className={cn(
                          "tv-tdetail-block grid gap-x-8 gap-y-5",
                          pairCols(hasConfluences, hasMistakes),
                        )}
                      >
                        {hasConfluences && <TradeConfluences trade={trade} label={false} />}
                        {hasMistakes && <TradeMistakes trade={trade} label={false} />}
                      </section>
                    )}

                    {(hasExec || hasFlow) && (
                      <section className="tv-tdetail-block space-y-7">
                        {hasExec && (
                          <TradeExecution
                            tradeId={trade.id}
                            assessment={assessments[trade.id] ?? null}
                          />
                        )}
                        {hasFlow && (
                          <TradeIntentFlow
                            trade={trade}
                            intent={intent}
                            reflection={reflection}
                            showResult={false}
                          />
                        )}
                      </section>
                    )}
                  </div>
                </div>
              );
            })()}
        </div>
      </div>

      {lightboxEl}
      {shareEl}
    </Modal>
  );
}

/** La capture principale d'un trade, en grand, sans cadre autour ; vignettes
 *  discrètes et défilement quand il y a plusieurs captures. */
function TradeGallery({
  trade,
  screenshotUrls,
  onOpen,
}: {
  trade: Trade;
  screenshotUrls: Record<string, string>;
  onOpen: (paths: string[], index: number) => void;
}) {
  const { t } = useT();
  const paths = trade.screenshots;
  const count = paths.length;
  const [index, setIndex] = useState(0);
  useEffect(() => {
    setIndex(0);
  }, [trade.id]);
  const safeIndex = Math.min(index, count - 1);
  const current = paths[safeIndex];
  const go = (dir: 1 | -1) => setIndex((i) => (Math.min(i, count - 1) + dir + count) % count);
  return (
    <section aria-label={t("tradeDetail.chartScreenshots")} className="min-w-0">
      <div className="group relative overflow-hidden rounded-2xl bg-black/45">
        <button
          type="button"
          onClick={() => onOpen(paths, safeIndex)}
          aria-label={`${t("tradeDetail.chartScreenshots")} ${safeIndex + 1}/${count}`}
          className="block aspect-[16/10] w-full cursor-zoom-in outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--tv-border-accent)]"
        >
          <ScreenshotImage
            path={current}
            url={screenshotUrls[current] ?? ""}
            alt={`Chart ${safeIndex + 1}`}
            boxClassName="h-full w-full"
            className="h-full w-full object-contain"
          />
        </button>
        {count > 1 && (
          <>
            <button
              type="button"
              onClick={() => go(-1)}
              aria-label={t("common.previous")}
              className="absolute left-2.5 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-full bg-black/55 text-white/85 opacity-0 transition hover:bg-black/75 focus-visible:opacity-100 group-hover:opacity-100"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => go(1)}
              aria-label={t("common.next")}
              className="absolute right-2.5 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-full bg-black/55 text-white/85 opacity-0 transition hover:bg-black/75 focus-visible:opacity-100 group-hover:opacity-100"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
            <span className="pointer-events-none absolute bottom-3 left-3 rounded-full bg-black/55 px-2 py-0.5 text-[11px] font-medium text-white/80 tv-num">
              {safeIndex + 1}/{count}
            </span>
          </>
        )}
      </div>
      {count > 1 && (
        <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
          {paths.map((shot, i) => (
            <button
              key={shot || i}
              type="button"
              onClick={() => setIndex(i)}
              aria-label={`${t("tradeDetail.chartScreenshots")} ${i + 1}`}
              aria-current={i === safeIndex ? "true" : undefined}
              className={cn(
                "relative h-14 w-20 shrink-0 overflow-hidden rounded-lg bg-black/40 outline-none transition focus-visible:ring-2 focus-visible:ring-[var(--tv-border-accent)]",
                i === safeIndex ? "ring-1 ring-white/55" : "opacity-55 hover:opacity-90",
              )}
            >
              <ScreenshotImage
                path={shot}
                url={screenshotUrls[shot] ?? ""}
                alt={`Chart ${i + 1}`}
                boxClassName="h-full w-full"
                className="h-full w-full object-cover"
              />
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
