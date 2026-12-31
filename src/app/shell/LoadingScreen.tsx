import { useMemo } from "react";
import { BrandWord } from "@/shared/ui";
import { useT } from "../i18n/LanguageContext";
import { IntroLiquidMark } from "./IntroLiquidMark";
import "./intro.css";

/**
 * L'ÉCRAN D'ENTRÉE DE L'APPLICATION — l'intro TradeVault.
 *
 * Le sigle (le T, le V, les trois barres) se forme en métal liquide en 3D,
 * sur place, puis se pose net : `IntroLiquidMark` dessine la matière et
 * s'efface pendant que le SVG vectoriel ci-dessous apparaît au même endroit.
 * Le SVG vient de la même géométrie que le logo de l'app (aucun redessin).
 *
 * La barre n'est pas décorative : `progress` est la part réelle du
 * préchargement (toutes les pages + session et données) calculée par `App`.
 * Le mot « TradeVault » porte la marque, comme le rail et la vitrine.
 */

/** Géométrie du sigle TradeVault (boîte 64 × 64 de la marque). */
const MARK_PATH =
  "M13.5 18.2H35.2L38 23H27.5L36.3 35.2L45.4 18.2H51.8L36.4 46.4H35L21.6 23H13.5ZM14.1 43.4L17.6 41.4V46.2H14.1ZM18.8 39.8L22.7 37.6V46.2H18.8ZM23.9 35.4L28.6 32.6V46.2H23.9Z";

type LoadingScreenProps = {
  message?: string;
  /** Avancement réel, de 0 à 1. */
  progress?: number;
  /** L'écran s'efface sur l'application. */
  leaving?: boolean;
  /** Horloge absolue du début de l'intro (ms) : un remontage ne la redémarre pas. */
  startedAt?: number;
};

export default function LoadingScreen({
  message,
  progress = 0,
  leaving = false,
  startedAt,
}: LoadingScreenProps) {
  const { t } = useT();
  // Valeurs figées au montage : l'animation reprend à l'instant écoulé.
  const { start, elapsed, reduce } = useMemo(() => {
    const now = typeof performance !== "undefined" ? performance.now() : 0;
    const from = startedAt ?? now;
    return {
      start: from,
      elapsed: Math.max(0, now - from),
      reduce:
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const p = Math.min(1, Math.max(0, progress));
  const pct = Math.round(p * 100);

  return (
    <div
      className={`tv-intro${leaving ? " tv-intro--leaving" : ""}`}
      role="status"
      aria-live="polite"
      aria-label={message ?? t("common.loading")}
    >
      <div className="tv-intro__glow" aria-hidden />
      <div className="tv-intro__stage">
        <div className="tv-intro__mark" aria-hidden>
          {!reduce && <IntroLiquidMark startedAt={start} />}
          <svg
            className="tv-intro__logo"
            viewBox="8 8 48 48"
            style={
              reduce
                ? undefined
                : { animationDelay: `-${elapsed}ms`, opacity: elapsed >= 1800 ? 1 : undefined }
            }
            focusable="false"
          >
            <defs>
              <linearGradient
                id="tv-intro-mark"
                x1="14"
                y1="18"
                x2="50"
                y2="47"
                gradientUnits="userSpaceOnUse"
              >
                <stop stopColor="#7ffdd4" />
                <stop offset="0.5" stopColor="#4dfbb4" />
                <stop offset="1" stopColor="#22c98a" />
              </linearGradient>
            </defs>
            <path d={MARK_PATH} fill="url(#tv-intro-mark)" />
          </svg>
        </div>
        <BrandWord className="tv-intro__word" />
        <div className="tv-intro__progress">
          <span className="tv-intro__track" aria-hidden>
            <span className="tv-intro__fill" style={{ transform: `scaleX(${p})` }} />
          </span>
          <span className="tv-intro__pct">{pct} %</span>
        </div>
        <p className="tv-intro__msg">{message ?? t("common.loading")}</p>
      </div>
    </div>
  );
}
