import type { ReactNode } from "react";
import { navigateTo, openTrades } from "@/app/utils/navigate";
import {
  X,
  Target,
  Quote,
  Activity,
  Lightbulb,
  Compass,
  Image as ImageIcon,
  Layers,
} from "@/shared/ui/icons";
import { MissedOpportunity } from "@/app/types";
import { cn } from "@/shared/ui/cn";
import { CLASS_KEYS, OUTCOME_KEYS, REASON_KEYS, ScreenshotsView } from "./MissedOpportunities";
import { missedR } from "./missedModel";
import { directionBadgeClass, directionLabel } from "@/domain/tradeCalcs";
import { useT } from "@/app/i18n/LanguageContext";
import { Modal } from "@/shared/ui";
import { FavoriteButton } from "@/app/features/favorites/FavoriteButton";
import { useFavoriteIds } from "@/app/features/favorites/useFavoriteIds";
import { MISSED_FAVORITES_PREF } from "@/app/features/favorites/favoriteIds";

interface MissedSetupDetailModalProps {
  missed: MissedOpportunity;
  onClose: () => void;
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

/**
 * LA FICHE D'UN SETUP MANQUÉ — même grammaire que la fiche d'un trade.
 *
 * Une fenêtre à hauteur fixe, deux colonnes symétriques, aucun défilement
 * général : à gauche le setup (niveaux, raison, captures, liens), à droite
 * l'histoire en trois temps (ce qui s'est passé, la leçon mise en avant, le
 * plan A+). Les textes très longs défilent DANS leur panneau, jamais la fiche.
 */
function Panel({
  icon: Icon,
  label,
  children,
  tone = "neutral",
  empty,
  className,
}: {
  icon: ReactNode;
  label: string;
  children: ReactNode;
  tone?: "neutral" | "accent";
  empty?: boolean;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "tv-tdetail-panel flex min-h-0 flex-col",
        tone === "accent" && "tv-missed-lesson",
        className,
      )}
    >
      <div className="mb-2 flex shrink-0 items-center gap-2">
        <span
          className={cn(
            "grid h-6 w-6 shrink-0 place-items-center rounded-lg",
            tone === "accent"
              ? "bg-[rgb(var(--tv-accent-rgb)/0.16)] text-[var(--tv-highlight)]"
              : "bg-white/[0.05] text-slate-400",
          )}
          aria-hidden
        >
          {Icon}
        </span>
        <span className="tv-label text-slate-400">{label}</span>
      </div>
      <div
        className={cn(
          "min-h-0 flex-1 overflow-y-auto pr-0.5 text-[13px] leading-relaxed text-slate-200",
          empty && "italic text-slate-600",
        )}
      >
        {children}
      </div>
    </section>
  );
}

export default function MissedSetupDetailModal({ missed, onClose }: MissedSetupDetailModalProps) {
  const { t, lang } = useT();
  const { isFavorite, toggleFavorite } = useFavoriteIds(MISSED_FAVORITES_PREF);
  const locale = LOCALE_MAP[lang] || "en-US";
  const d = new Date(missed.date + "T12:00:00");
  const dateStr = `${d.toLocaleDateString(locale, { weekday: "long", month: "long", day: "numeric" })}, '${String(d.getFullYear()).slice(-2)}`;
  const shots = missed.screenshots ?? [];
  const r = missedR(missed);
  const shownR = r ?? (missed.estimatedR > 0 ? missed.estimatedR : null);

  const text = (value: string) =>
    value ? (
      <p className="whitespace-pre-wrap">{value}</p>
    ) : (
      <span className="italic text-slate-600">{t("missed.nothingNoted")}</span>
    );

  const num = (n: number | null | undefined) =>
    n == null ? "—" : n.toLocaleString(undefined, { maximumFractionDigits: 6 });
  const levels: { label: string; value: number | null | undefined }[] = [
    { label: t("missed.field.entry"), value: missed.entryPrice },
    { label: t("missed.field.stop"), value: missed.stopPrice },
    { label: t("missed.field.target"), value: missed.targetPrice },
  ];
  const hasLevels =
    missed.entryPrice != null || missed.stopPrice != null || missed.targetPrice != null;

  return (
    <Modal
      open
      onClose={onClose}
      className="md:max-w-5xl md:max-h-[min(86dvh,680px)] max-h-[92dvh] overflow-hidden"
    >
      <div className="flex min-h-0 flex-col">
        {/* ── EN-TÊTE : identité, R manqué, actions ── */}
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--tv-border)] px-4 py-3 md:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-[var(--tv-border)] bg-[var(--tv-plate-2)]">
              <Target className="h-4.5 w-4.5 text-slate-400" aria-hidden />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="tv-title truncate leading-tight">
                  {missed.symbol || t("tradeDetail.missedSetup")}
                </h2>
                {missed.direction && (
                  <span
                    className={cn(
                      "rounded-md px-2 py-0.5 text-[10px] font-bold",
                      directionBadgeClass(missed.direction),
                    )}
                  >
                    {directionLabel(missed.direction)}
                  </span>
                )}
                {missed.classification && (
                  <span className="rounded-md border border-[var(--tv-border)] px-2 py-0.5 text-[10px] font-semibold text-slate-300">
                    {t(CLASS_KEYS[missed.classification])}
                  </span>
                )}
                {missed.outcome && (
                  <span className="rounded-md border border-[var(--tv-border)] px-2 py-0.5 text-[10px] font-semibold text-slate-300">
                    {t(OUTCOME_KEYS[missed.outcome])}
                  </span>
                )}
              </div>
              <p className="tv-num mt-0.5 truncate text-[11px] text-slate-500">{dateStr}</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2 md:gap-3">
            <FavoriteButton
              active={isFavorite(missed.id)}
              onToggle={() => toggleFavorite(missed.id)}
              size="md"
            />
            {shownR !== null && (
              <div className="text-right">
                <div
                  className={cn(
                    "tv-figure text-2xl leading-none",
                    shownR >= 0 ? "text-emerald-400" : "text-red-400",
                  )}
                >
                  {shownR >= 0 ? "+" : ""}
                  {shownR.toFixed(1)}
                  <span className="ml-0.5 text-sm">R</span>
                </div>
                <div className="mt-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  {t("missed.rMissed")}
                </div>
              </div>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={t("common.close")}
              className="grid h-9 w-9 place-items-center rounded-xl text-slate-400 transition-colors hover:bg-white/5 hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </header>

        {/* ── CORPS : deux colonnes, aucune barre de défilement générale ── */}
        <div className="grid min-h-0 flex-1 gap-3 overflow-hidden p-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.06fr)] md:gap-4 md:p-4">
          {/* Colonne gauche : le setup et sa preuve. */}
          <div className="flex min-h-0 min-w-0 flex-col gap-2.5 overflow-y-auto pr-0.5">
            {hasLevels && (
              <section className="tv-tdetail-panel shrink-0">
                <div className="mb-2 flex items-center gap-2">
                  <span
                    className="grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-white/[0.05] text-slate-400"
                    aria-hidden
                  >
                    <Layers className="h-3.5 w-3.5" />
                  </span>
                  <span className="tv-label text-slate-400">{t("missed.secSetup")}</span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {levels.map((lv) => (
                    <div key={lv.label} className="rounded-xl bg-white/[0.03] px-2.5 py-2">
                      <div className="tv-label text-slate-500">{lv.label}</div>
                      <div className="tv-num mt-0.5 text-[13px] font-semibold text-white">
                        {num(lv.value)}
                      </div>
                    </div>
                  ))}
                </div>
                {missed.reasonCode && (
                  <div className="mt-2.5 flex items-center gap-2 text-xs text-slate-400">
                    <span className="tv-label text-slate-500">{t("missed.filterReason")}</span>
                    <span className="rounded-lg border border-[var(--tv-border)] bg-white/[0.03] px-2 py-0.5 font-semibold text-slate-200">
                      {t(REASON_KEYS[missed.reasonCode])}
                    </span>
                  </div>
                )}
              </section>
            )}

            <Panel
              icon={<Quote className="h-3.5 w-3.5" />}
              label={t("missed.card.why")}
              empty={!missed.reasonNotTaken}
              className="shrink-0"
            >
              {text(missed.reasonNotTaken)}
            </Panel>

            {missed.reasonCode && !hasLevels && (
              <div className="flex shrink-0 items-center gap-2 text-xs text-slate-400">
                <span className="tv-label text-slate-500">{t("missed.filterReason")}</span>
                <span className="rounded-lg border border-[var(--tv-border)] bg-white/[0.03] px-2 py-0.5 font-semibold text-slate-200">
                  {t(REASON_KEYS[missed.reasonCode])}
                </span>
              </div>
            )}

            {shots.length > 0 && (
              <section className="tv-tdetail-panel min-h-0 shrink-0">
                <div className="mb-2 flex items-center gap-2">
                  <span
                    className="grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-white/[0.05] text-slate-400"
                    aria-hidden
                  >
                    <ImageIcon className="h-3.5 w-3.5" />
                  </span>
                  <span className="tv-label text-slate-400">
                    {t("tradeDetail.chartScreenshots")}
                  </span>
                  <span className="tv-num ml-auto text-[10px] font-semibold text-slate-600">
                    {shots.length}
                  </span>
                </div>
                <div className="max-h-[190px] overflow-y-auto">
                  <ScreenshotsView paths={shots} size="sm" />
                </div>
              </section>
            )}

            <nav
              className="mt-auto flex shrink-0 flex-wrap gap-x-4 gap-y-1 pt-1 text-[12px]"
              aria-label={t("links.related")}
            >
              <button
                type="button"
                onClick={() => {
                  onClose();
                  navigateTo({ page: "tradingplan" });
                }}
                className="inline-flex min-h-[30px] items-center font-semibold text-[var(--tv-highlight)] underline-offset-2 hover:underline"
              >
                {t("links.plan")}
              </button>
              {missed.symbol && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    openTrades({ symbol: missed.symbol });
                  }}
                  className="inline-flex min-h-[30px] items-center font-semibold text-[var(--tv-highlight)] underline-offset-2 hover:underline"
                >
                  {t("links.tradesWith").replace("{v}", missed.symbol)}
                </button>
              )}
            </nav>
          </div>

          {/* Colonne droite : l'histoire en trois temps, la leçon au centre. */}
          <div className="flex min-h-0 min-w-0 flex-col gap-2.5">
            <Panel
              icon={<Activity className="h-3.5 w-3.5" />}
              label={t("missed.card.what")}
              empty={!missed.whatHappened}
            >
              {text(missed.whatHappened)}
            </Panel>

            <Panel
              icon={<Lightbulb className="h-3.5 w-3.5" />}
              label={t("missed.card.lesson")}
              tone="accent"
              empty={!missed.lessonLearned}
            >
              <p className="whitespace-pre-wrap font-medium text-slate-100">
                {missed.lessonLearned || (
                  <span className="font-normal italic text-slate-600">
                    {t("missed.nothingNoted")}
                  </span>
                )}
              </p>
            </Panel>

            <Panel
              icon={<Compass className="h-3.5 w-3.5" />}
              label={t("missed.card.next")}
              empty={!missed.nextTimePlan}
            >
              {text(missed.nextTimePlan)}
            </Panel>
          </div>
        </div>
      </div>
    </Modal>
  );
}
