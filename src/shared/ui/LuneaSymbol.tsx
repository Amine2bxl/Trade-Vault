import { useId } from "react";
import { cn } from "./cn";

/**
 * LUNEA — LE SYMBOLE DE LA MARQUE (organisme de métal liquide).
 *
 * Un noyau d'argent irisé, tenu par des anneaux orbitaux chromés, et quelques
 * gouttes en suspension : « A Living Intelligence ». Dessiné en SVG, sans
 * image bitmap, pour rester net à toutes les tailles (26 px dans la barre,
 * 128 px sur un écran de chargement, favicon).
 *
 * Les dégradés sont en `silver` (blanc ↔ acier) et `ice` (cyan glacé #9CE1FF)
 * avec UNIQUEMENT ces teintes : pas de vert (celui de la carte neuronale de
 * Jarvis reste à Jarvis). Les identifiants de dégradés sont uniques par
 * instance (`useId`) pour que plusieurs symboles coexistent sur un écran.
 */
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
  const chrome = `lunea-chrome-${uid}`;
  const core = `lunea-core-${uid}`;
  const ice = `lunea-ice-${uid}`;
  const halo = `lunea-halo-${uid}`;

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
        <radialGradient id={core} cx="0.38" cy="0.32" r="0.75">
          <stop stopColor="#ffffff" />
          <stop offset="0.45" stopColor="#e7e9ed" />
          <stop offset="0.8" stopColor="#aeb5ba" />
          <stop offset="1" stopColor="#6f767d" />
        </radialGradient>
        <radialGradient id={ice} cx="0.5" cy="0.5" r="0.5">
          <stop stopColor="#9ce1ff" stopOpacity="0.85" />
          <stop offset="0.6" stopColor="#9ce1ff" stopOpacity="0.28" />
          <stop offset="1" stopColor="#9ce1ff" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={halo} cx="0.5" cy="0.5" r="0.5">
          <stop stopColor="#ffffff" stopOpacity="0.35" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Lueur glacée derrière l'organisme. */}
      <circle cx="32" cy="32" r="30" fill={`url(#${ice})`} opacity="0.55" />
      <circle cx="32" cy="32" r="22" fill={`url(#${halo})`} />

      {/* Anneau orbital extérieur, incliné. */}
      <g transform="rotate(-28 32 32)">
        <ellipse cx="32" cy="32" rx="24" ry="10.5" stroke={`url(#${chrome})`} strokeWidth="3" />
        <ellipse
          cx="32"
          cy="32"
          rx="24"
          ry="10.5"
          stroke="#ffffff"
          strokeOpacity="0.5"
          strokeWidth="0.9"
          transform="translate(0 -1.4)"
        />
      </g>

      {/* Anneau orbital intérieur, dans l'autre sens. */}
      <g transform="rotate(42 32 32)">
        <ellipse
          cx="32"
          cy="32"
          rx="22"
          ry="13"
          stroke={`url(#${chrome})`}
          strokeWidth="2.6"
          strokeOpacity="0.92"
        />
        <ellipse
          cx="32"
          cy="32"
          rx="22"
          ry="13"
          stroke="#9ce1ff"
          strokeOpacity="0.35"
          strokeWidth="0.8"
        />
      </g>

      {/* Le noyau : sphère d'argent irisée. */}
      <circle cx="32" cy="32" r="9.5" fill={`url(#${core})`} />
      <circle cx="32" cy="32" r="9.5" stroke="#ffffff" strokeOpacity="0.55" strokeWidth="0.8" />
      <ellipse cx="28.6" cy="28.2" rx="3.2" ry="2.1" fill="#ffffff" fillOpacity="0.8" />
      <circle cx="35.6" cy="35.2" r="1.6" fill="#9ce1ff" fillOpacity="0.55" />

      {/* Gouttes en suspension. */}
      <circle cx="52.5" cy="17.5" r="1.9" fill="#e7e9ed" />
      <circle cx="12" cy="45" r="1.6" fill="#aeb5ba" />
      <circle cx="48" cy="49.5" r="1.2" fill="#9ce1ff" fillOpacity="0.85" />
    </svg>
  );
}
