import { X, Target } from "@/shared/ui/icons";
import { MissedOpportunity } from "@/app/types";
import { cn } from "@/shared/ui/cn";
import { CLASS_KEYS, OUTCOME_KEYS, REASON_KEYS, ScreenshotsView } from "./MissedOpportunities";
import { missedR, missedReason } from "./missedModel";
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
 * LA FICHE D'UN SETUP MANQUÉ — même grammaire que la fiche d'un trade (D-062).
 *
 * Deux colonnes égales, à plat, sans panneau encadré ni filet entre sections :
 * à gauche la preuve visuelle puis les niveaux et la raison ; à droite
 * l'histoire en trois temps (ce qui s'est passé, la leçon, le plan A+).
 * Aucun lien de redirection : la fiche se lit, elle ne renvoie pas ailleurs.
 */
export default function MissedSetupDetailModal({ missed, onClose }: MissedSetupDetailModalProps) {
  const { t, lang } = useT();
  const { isFavorite, toggleFavorite } = useFavoriteIds(MISSED_FAVORITES_PREF);
  const locale = LOCALE_MAP[lang] || "en-US";
  const d = new Date(missed.date + "T12:00:00");
  const dateStr = `${d.toLocaleDateString(locale, { weekday: "long", month: "long", day: "numeric" })}, '${String(d.getFullYear()).slice(-2)}`;
  const shots = missed.screenshots ?? [];
  const r = missedR(missed);
  const shownR = r ?? (missed.estimatedR > 0 ? missed.estimatedR : null);

  const text = (value: string, className?: string) =>
    value ? (
      <p
        className={cn("whitespace-pre-wrap text-[13px] leading-relaxed text-slate-200", className)}
      >
        {value}
      </p>
    ) : (
      <span className="text-[13px] italic text-slate-600">{t("missed.nothingNoted")}</span>
    );

  const num = (n: number | null | undefined) =>
    n == null ? "—" : n.toLocaleString("en-US", { maximumFractionDigits: 6 });
  const levels: { label: string; value: number | null | undefined }[] = [
    { label: t("missed.field.entry"), value: missed.entryPrice },
    { label: t("missed.field.stop"), value: missed.stopPrice },
    { label: t("missed.field.target"), value: missed.targetPrice },
  ];
  const reason = missedReason(missed);
  const hasLevels =
    missed.entryPrice != null || missed.stopPrice != null || missed.targetPrice != null;

  return (
    <Modal
      open
      onClose={onClose}
      className="tv-tdetail-dialog max-h-[96vh] overflow-hidden md:h-[min(86dvh,780px)] md:max-w-[1200px] md:max-h-[92vh]"
    >
      <div className="flex h-full min-h-0 flex-col">
        {/* ── EN-TÊTE : identité, R manqué, favori, fermeture ── */}
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-white/[0.055] px-4 pb-4 pt-4 md:px-7 md:pb-5 md:pt-5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
              <Target className="h-4 w-4 shrink-0 text-slate-500" aria-hidden />
              <h2 className="tv-title truncate leading-none">
                {missed.symbol || t("tradeDetail.missedSetup")}
              </h2>
              {missed.direction && (
                <span
                  className={cn(
                    "rounded-md px-1.5 py-0.5 text-[10px] font-bold",
                    directionBadgeClass(missed.direction),
                  )}
                >
                  {directionLabel(missed.direction)}
                </span>
              )}
              {missed.classification && (
                <span className="tv-tdetail-chip">{t(CLASS_KEYS[missed.classification])}</span>
              )}
              {missed.outcome && (
                <span className="tv-tdetail-chip">{t(OUTCOME_KEYS[missed.outcome])}</span>
              )}
            </div>
            <p className="tv-num mt-1.5 text-xs text-slate-500">{dateStr}</p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <FavoriteButton
              active={isFavorite(missed.id)}
              onToggle={() => toggleFavorite(missed.id)}
              size="md"
            />
            {shownR !== null && (
              <div className="text-right">
                <div
                  className={cn(
                    "tv-figure text-2xl leading-none md:text-[27px]",
                    shownR >= 0 ? "text-emerald-400" : "text-red-400",
                  )}
                >
                  {shownR >= 0 ? "+" : ""}
                  {shownR.toFixed(1)}
                  <span className="ml-0.5 text-sm">R</span>
                </div>
                <div className="mt-1.5 text-[10px] font-semibold tracking-wide text-slate-500 uppercase">
                  {t("missed.rMissed")}
                </div>
              </div>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={t("common.close")}
              className="grid h-9 w-9 place-items-center rounded-full text-slate-400 transition-colors hover:bg-white/5 hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </header>

        {/* ── CORPS : deux colonnes égales, à plat ── */}
        <div className="grid min-h-0 flex-1 overflow-y-auto md:grid-cols-2 md:overflow-hidden">
          {/* COLONNE GAUCHE — la preuve visuelle puis les niveaux. */}
          <div className="tv-tdetail-left flex min-h-0 min-w-0 flex-col px-4 py-5 md:overflow-y-auto md:px-7 md:py-6">
            {shots.length > 0 && (
              <section aria-label={t("tradeDetail.chartScreenshots")} className="min-w-0">
                <ScreenshotsView paths={shots} size="lg" />
              </section>
            )}

            {hasLevels && (
              <section className={cn("min-w-0", shots.length > 0 && "tv-tdetail-block")}>
                <span className="tv-label mb-2 block text-slate-500">{t("missed.secSetup")}</span>
                <div className="tv-tdetail-metrics tv-tdetail-metrics-3 tv-tdetail-metrics-quiet">
                  {levels.map((lv) => (
                    <div key={lv.label} className="tv-tdetail-metric">
                      <div className="tv-label text-slate-500">{lv.label}</div>
                      <div className="tv-figure mt-1 text-sm text-white">{num(lv.value)}</div>
                    </div>
                  ))}
                </div>
                {reason && (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <span className="tv-label text-slate-500">{t("missed.filterReason")}</span>
                    <span className="tv-tdetail-chip">{t(REASON_KEYS[reason])}</span>
                  </div>
                )}
              </section>
            )}

            {reason && !hasLevels && (
              <section className={cn("min-w-0", shots.length > 0 && "tv-tdetail-block")}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="tv-label text-slate-500">{t("missed.filterReason")}</span>
                  <span className="tv-tdetail-chip">{t(REASON_KEYS[reason])}</span>
                </div>
              </section>
            )}

            <section
              className={cn(
                "min-w-0",
                (shots.length > 0 || hasLevels || !!reason) && "tv-tdetail-block",
              )}
            >
              <span className="tv-label mb-2 block text-slate-500">{t("missed.card.why")}</span>
              {text(missed.reasonNotTaken)}
            </section>
          </div>

          {/* COLONNE DROITE — l'histoire en trois temps, à plat. */}
          <div className="tv-tdetail-right flex min-h-0 min-w-0 flex-col border-t border-white/[0.055] px-4 py-5 md:overflow-y-auto md:border-l md:border-t-0 md:px-7 md:py-6">
            <section className="min-w-0">
              <span className="tv-label mb-2 block text-slate-500">{t("missed.card.what")}</span>
              {text(missed.whatHappened)}
            </section>

            <section className="tv-tdetail-block min-w-0">
              <span className="tv-label mb-2 block text-[var(--tv-highlight)]/80">
                {t("missed.card.lesson")}
              </span>
              {missed.lessonLearned ? (
                <p className="whitespace-pre-wrap text-[13.5px] leading-relaxed font-medium text-slate-100">
                  {missed.lessonLearned}
                </p>
              ) : (
                <span className="text-[13px] italic text-slate-600">
                  {t("missed.nothingNoted")}
                </span>
              )}
            </section>

            <section className="tv-tdetail-block min-w-0">
              <span className="tv-label mb-2 block text-slate-500">{t("missed.card.next")}</span>
              {text(missed.nextTimePlan)}
            </section>
          </div>
        </div>
      </div>
    </Modal>
  );
}
