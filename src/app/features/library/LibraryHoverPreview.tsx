import { useMemo } from "react";
import { createPortal } from "react-dom";
import { isBreakEven, type Trade } from "@/app/types";
import { measuredR } from "@/domain/trade";
import { formatPnl, directionLabel, directionBadgeClass } from "@/domain/tradeCalcs";
import { SymbolLogo } from "@/app/trading/SymbolLogo";
import { useScreenshotUrls } from "@/app/hooks/useScreenshotUrls";
import { ScreenshotImage } from "@/app/components/ScreenshotImage";
import { Images } from "@/shared/ui/icons";
import { cn } from "@/shared/ui/cn";
import { useT } from "@/app/i18n/LanguageContext";
import { stripRichText } from "@/shared/richText";
import { intlLocale } from "@/app/i18n/locale";

/**
 * L'APERÇU AU SURVOL D'UNE CARTE DE LA BIBLIOTHÈQUE.
 *
 * Un panneau flottant, posé à côté de la carte survolée, montre la capture
 * en grand et le résumé du trade — sans clic. Il ne capte aucun événement
 * (`pointer-events-none`) : la carte reste la seule cible. Sur téléphone il
 * n'apparaît jamais (le survol n'existe pas), le toucher ouvre directement la
 * fiche du trade.
 */

const WIDTH = 400;
const GAP = 14;
const MARGIN = 8;
const ESTIMATED_HEIGHT = 440;

export interface HoverAnchor {
  left: number;
  right: number;
  top: number;
}

function placePreview(anchor: HoverAnchor): { left: number; top: number; width: number } {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const width = Math.min(WIDTH, vw - MARGIN * 2);
  const fitsRight = anchor.right + GAP + width <= vw - MARGIN;
  const left = fitsRight
    ? anchor.right + GAP
    : Math.max(MARGIN, Math.min(vw - width - MARGIN, anchor.left - width - GAP));
  const top = Math.max(MARGIN, Math.min(vh - ESTIMATED_HEIGHT - MARGIN, anchor.top));
  return { left, top, width };
}

export default function LibraryHoverPreview({
  trade,
  anchor,
}: {
  trade: Trade;
  anchor: HoverAnchor;
}) {
  const { t, lang } = useT();
  const firstShot = trade.screenshots[0] ?? "";
  const paths = useMemo(() => (firstShot ? [firstShot] : []), [firstShot]);
  const urls = useScreenshotUrls(paths);
  if (typeof document === "undefined") return null;

  const { left, top, width } = placePreview(anchor);
  const be = isBreakEven(trade);
  const r = measuredR(trade);
  const notes = stripRichText(trade.notes).trim();
  const dayLabel = new Intl.DateTimeFormat(intlLocale(lang), {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(`${trade.date}T12:00:00`));

  return createPortal(
    <div
      role="tooltip"
      className="tv-pop pointer-events-none fixed z-[var(--tv-z-fab)] overflow-hidden p-0 animate-fade-in"
      style={{ left, top, width }}
    >
      <div className="relative aspect-[16/10] w-full overflow-hidden bg-black/50">
        {firstShot ? (
          <ScreenshotImage
            path={firstShot}
            url={urls[firstShot] ?? ""}
            alt={`${trade.symbol} · ${t("tradeDetail.chartScreenshots")}`}
            boxClassName="absolute inset-0 h-full w-full"
            className="h-full w-full object-contain"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-slate-500">
            <SymbolLogo symbol={trade.symbol} size="lg" />
            <span className="text-xs">{t("library.noScreenshot")}</span>
          </div>
        )}
        {trade.screenshots.length > 1 && (
          <span className="tv-figure tv-figure-secondary absolute right-2 top-2 inline-flex items-center gap-1 rounded-lg border border-white/10 bg-black/60 px-1.5 py-0.5 text-[10px] text-slate-200">
            <Images className="h-3 w-3" />
            {trade.screenshots.length}
          </span>
        )}
      </div>

      <div className="space-y-2 p-3.5">
        <div className="flex items-center gap-2">
          <SymbolLogo symbol={trade.symbol} size="sm" />
          <span className="truncate text-sm font-bold text-white">{trade.symbol}</span>
          <span
            className={cn(
              "shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-bold",
              directionBadgeClass(trade.direction),
            )}
          >
            {directionLabel(trade.direction)}
          </span>
          <span
            className={cn(
              "tv-figure ml-auto shrink-0 text-lg",
              be
                ? "text-slate-300"
                : trade.pnl >= 0
                  ? "text-[var(--tv-chart-green)]"
                  : "text-[var(--tv-chart-red)]",
            )}
          >
            {formatPnl(trade.pnl)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-400">
          <span className="tv-num">{dayLabel}</span>
          {trade.entryTime && <span className="tv-num">{trade.entryTime}</span>}
          {trade.strategy && <span className="truncate">{trade.strategy}</span>}
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
          <span className="tv-figure">
            {r === null ? "—" : `${r > 0 ? "+" : ""}${r.toFixed(1)}R`}
          </span>
          {trade.setupQuality > 0 && (
            <span>
              {t("library.quality")} · <span className="tv-num">{trade.setupQuality}/5</span>
            </span>
          )}
          {trade.screenshots.length > 0 && (
            <span>{t("library.screenshots").replace("{n}", String(trade.screenshots.length))}</span>
          )}
        </div>

        {notes && <p className="line-clamp-2 text-xs leading-relaxed text-slate-400">{notes}</p>}

        <div className="flex items-center justify-end text-[11px] font-semibold text-[var(--tv-highlight)]">
          {t("library.clickToOpen")}
        </div>
      </div>
    </div>,
    document.body,
  );
}
