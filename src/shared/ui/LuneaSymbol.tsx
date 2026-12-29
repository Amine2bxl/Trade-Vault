import { useId } from "react";
import { cn } from "./cn";

/**
 * LA MARQUE — l'ancien logo TradeVault revient (D-046).
 *
 * Le T, le V et les trois barres montantes, dessinés en SVG : chrome blanc et
 * argent, semé de particules comme la marque de Jarvis, avec une lueur
 * d'hologramme. Plus de vert néon. Le fichier de référence pour les images
 * (icônes, carte sociale, écran de chargement) est
 * `public/branding/tradevault-mark.svg` ; ce composant en est la version
 * vivante, aux identifiants uniques par instance (`useId`).
 *
 * Le nom exporté `LuneaSymbol` reste pour ne pas toucher les appelants.
 */
const MARK =
  "M13.5 18.2H35.2L38 23H27.5L36.3 35.2L45.4 18.2H51.8L36.4 46.4H35L21.6 23H13.5Z" +
  "M14.1 43.4L17.6 41.4V46.2H14.1ZM18.8 39.8L22.7 37.6V46.2H18.8ZM23.9 35.4L28.6 32.6V46.2H23.9Z";

export function LuneaSymbol({
  className,
  size = 32,
  title,
}: {
  className?: string;
  size?: number | string;
  /** Nom accessible ; sinon le symbole est décoratif. */
  title?: string;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const chrome = `tv-chrome-${uid}`;
  const glow = `tv-glow-${uid}`;
  const dots = `tv-dots-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
      className={cn("shrink-0", className)}
    >
      <defs>
        <linearGradient id={chrome} x1="12" y1="8" x2="52" y2="58" gradientUnits="userSpaceOnUse">
          <stop stopColor="#ffffff" />
          <stop offset="0.32" stopColor="#c9cfd4" />
          <stop offset="0.55" stopColor="#7e868d" />
          <stop offset="0.78" stopColor="#e7e9ed" />
          <stop offset="1" stopColor="#9aa2a9" />
        </linearGradient>
        <radialGradient id={glow} cx="0.5" cy="0.5" r="0.5">
          <stop stopColor="#ffffff" stopOpacity="0.32" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
        </radialGradient>
        <pattern id={dots} width="2.4" height="2.4" patternUnits="userSpaceOnUse">
          <circle cx="0.7" cy="0.7" r="0.38" fill="#ffffff" fillOpacity="0.75" />
          <circle cx="1.9" cy="1.7" r="0.26" fill="#ffffff" fillOpacity="0.5" />
        </pattern>
      </defs>

      {/* La lueur d'hologramme derrière la marque. */}
      <circle cx="32" cy="32" r="29" fill={`url(#${glow})`} />

      {/* Le T, le V, les trois barres : chrome. */}
      <path
        d={MARK}
        fill={`url(#${chrome})`}
        stroke={`url(#${chrome})`}
        strokeWidth="0.5"
        strokeLinejoin="round"
      />
      {/* Le semis de particules, comme la marque de Jarvis. */}
      <path d={MARK} fill={`url(#${dots})`} opacity="0.45" />

      {/* Quelques grains en suspension autour de la marque. */}
      <circle cx="9" cy="13" r="0.7" fill="#ffffff" fillOpacity="0.7" />
      <circle cx="56" cy="51" r="0.6" fill="#ffffff" fillOpacity="0.55" />
      <circle cx="52.5" cy="10" r="0.5" fill="#ffffff" fillOpacity="0.5" />
    </svg>
  );
}
