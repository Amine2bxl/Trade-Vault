import { forwardRef, type ReactNode, type SVGProps } from "react";
import { cn } from "./cn";
import { JarvisMark } from "./JarvisMark";

/**
 * LES PICTOGRAMMES MÉTIER DE TRADEVAULT.
 *
 * Les icônes génériques (flèches, croix, réglages) viennent de Phosphor. Les
 * écrans qui font le produit ont leur propre dessin, tiré de ce que le trader
 * regarde toute la journée : bougies, ligne de stop, courbe d'equity, éventail
 * de trajectoires. Une icône de bibliothèque dit « une app » ; celles-ci disent
 * « un journal de trading ».
 *
 * Même grille que Phosphor « regular » pour vivre à côté d'elle : 24 × 24,
 * trait 1,5, extrémités et jonctions arrondies, `currentColor` seulement — la
 * couleur vient de la surface, jamais du dessin.
 */

export interface IconProps extends Omit<SVGProps<SVGSVGElement>, "ref"> {
  size?: number | string;
  /** Accepté pour la compatibilité des points d'appel : le trait est fixe. */
  strokeWidth?: number | string;
  absoluteStrokeWidth?: boolean;
}

function glyph(name: string, body: ReactNode) {
  const Glyph = forwardRef<SVGSVGElement, IconProps>(function Glyph(
    { size = 24, className, strokeWidth: _stroke, absoluteStrokeWidth: _absolute, ...rest },
    ref,
  ) {
    const labelled = rest["aria-label"] != null || rest["aria-labelledby"] != null;
    return (
      <svg
        ref={ref}
        xmlns="http://www.w3.org/2000/svg"
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden={labelled ? undefined : true}
        className={cn("tv-icon", className)}
        {...rest}
      >
        {body}
      </svg>
    );
  });
  Glyph.displayName = name;
  return Glyph;
}

/** Tableau de bord : un cadre, et la courbe du compte qui le traverse. */
export const TvDashboard = glyph(
  "TvDashboard",
  <>
    <rect x="3" y="4" width="18" height="16" rx="3" />
    <path d="M6.5 15.5 10 12l3 2 4.5-5.5" />
  </>,
);

/** Journal : un carnet relié, une bougie sur la page. */
export const TvJournal = glyph(
  "TvJournal",
  <>
    <rect x="4" y="3" width="16" height="18" rx="2.5" />
    <path d="M8 3v18" />
    <path d="M14.25 6v2.5m0 7V18" />
    <rect x="12.5" y="8.5" width="3.5" height="7" rx="0.9" />
  </>,
);

/** Checklist d'avant-séance : la planchette, une coche, une règle à venir. */
export const TvChecklist = glyph(
  "TvChecklist",
  <>
    <path d="M9 4.5H7a2.5 2.5 0 0 0-2.5 2.5v11.5A2.5 2.5 0 0 0 7 21h10a2.5 2.5 0 0 0 2.5-2.5V7A2.5 2.5 0 0 0 17 4.5h-2" />
    <rect x="9" y="3" width="6" height="3" rx="1" />
    <path d="m8.5 12 2 2 4-4" />
    <path d="M8.5 17.5h7" />
  </>,
);

/** Calendrier : une journée de P&L marquée dans la grille. */
export const TvCalendar = glyph(
  "TvCalendar",
  <>
    <rect x="3.5" y="5" width="17" height="15.5" rx="3" />
    <path d="M8 3v3.5M16 3v3.5M3.5 9.5h17" />
    <rect x="13" y="13" width="4" height="4" rx="1" fill="currentColor" stroke="none" />
  </>,
);

/** Analyses : trois bougies qui montent. */
export const TvAnalytics = glyph(
  "TvAnalytics",
  <>
    <path d="M5 9.5V12m0 6v2.5" />
    <rect x="3" y="12" width="4" height="6" rx="1" />
    <path d="M12 5.5V8m0 7v2.5" />
    <rect x="10" y="8" width="4" height="7" rx="1" />
    <path d="M19 3v1.5m0 6.5v2.5" />
    <rect x="17" y="4.5" width="4" height="6.5" rx="1" />
  </>,
);

/** Deux bougies, une haussière et une baissière : le marché lui-même. */
export const TvCandles = glyph(
  "TvCandles",
  <>
    <path d="M8 3.5V6m0 9v5.5" />
    <rect x="6" y="6" width="4" height="9" rx="1" />
    <path d="M16 6v3.5m0 7V19" />
    <rect x="14" y="9.5" width="4" height="7" rx="1" fill="currentColor" />
  </>,
);

/** Erreurs : l'alerte, avec une bougie à la place du point d'exclamation. */
export const TvMistakes = glyph(
  "TvMistakes",
  <>
    <path d="M10.3 4.4a2 2 0 0 1 3.4 0l7.1 12.3a2 2 0 0 1-1.7 3H4.9a2 2 0 0 1-1.7-3Z" />
    <path d="M12 9v1.5m0 4.5v1.5" />
    <rect x="10.75" y="10.5" width="2.5" height="4.5" rx="0.6" />
  </>,
);

/** Setups manqués : la mire, et l'impact à côté du centre. */
export const TvMissed = glyph(
  "TvMissed",
  <>
    <circle cx="12" cy="12" r="7.5" />
    <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3" />
    <circle cx="15" cy="9" r="1.5" fill="currentColor" stroke="none" />
  </>,
);

/** Calendrier économique : la page du jour, et l'éclair de l'annonce à fort impact. */
export const TvNews = glyph(
  "TvNews",
  <>
    <rect x="3.5" y="5" width="17" height="15.5" rx="3" />
    <path d="M8 3v3.5M16 3v3.5" />
    <path d="m12.75 9.5-3 4.25h3l-.75 3.75 3-4.25h-3Z" />
  </>,
);

/** Saisonnalité : une vague sur l'année. */
export const TvSeasonality = glyph(
  "TvSeasonality",
  <>
    <path d="M3 12c3-6.5 6-6.5 9 0s6 6.5 9 0" />
    <path d="M3 20.5h18" />
  </>,
);

/** Calculateur de taille de position : entrée, stop, et la distance de risque. */
export const TvCalculator = glyph(
  "TvCalculator",
  <>
    <path d="M3.5 7.5h10" />
    <path d="M3.5 16.5h10" strokeDasharray="2 2.5" />
    <path d="M18 5.5v13M16 7.5l2-2 2 2M16 16.5l2 2 2-2" />
  </>,
);

/** Rapports : un document, et ses barres. */
export const TvReports = glyph(
  "TvReports",
  <>
    <path d="M14 3.5H7.5A2.5 2.5 0 0 0 5 6v12a2.5 2.5 0 0 0 2.5 2.5h9A2.5 2.5 0 0 0 19 18V8.5Z" />
    <path d="M14 3.5v5h5" />
    <path d="M9 17v-2.5M12 17v-5M15 17v-2" />
  </>,
);

/** Objectifs : la courbe du compte qui atteint son drapeau. */
export const TvGoals = glyph(
  "TvGoals",
  <>
    <path d="M3 19.5 7.5 15l3 2 5-5.5" />
    <path d="M16 13.5V3.5h5.5l-1.5 2.5 1.5 2.5H16" />
  </>,
);

/** Plan de trading : le chemin si/alors, d'un point de départ à l'exécution. */
export const TvPlaybook = glyph(
  "TvPlaybook",
  <>
    <circle cx="5.5" cy="6" r="2" />
    <circle cx="18.5" cy="18" r="2" />
    <path d="M7.5 6H15a3 3 0 0 1 0 6H9a3 3 0 0 0 0 6h7.5" />
  </>,
);

/** Monte-Carlo : les trajectoires qui partent du même solde et finissent ailleurs. */
export const TvMonteCarlo = glyph(
  "TvMonteCarlo",
  <>
    <circle cx="4.5" cy="12" r="1.75" fill="currentColor" stroke="none" />
    <path d="M6.5 12c5 0 7-6.5 11.5-6.5" />
    <path d="M6.5 12h11.5" />
    <path d="M6.5 12c5 0 7 6.5 11.5 6.5" />
    <circle cx="19.5" cy="5.5" r="1.25" fill="currentColor" stroke="none" />
    <circle cx="19.5" cy="12" r="1.25" fill="currentColor" stroke="none" />
    <circle cx="19.5" cy="18.5" r="1.25" fill="currentColor" stroke="none" />
  </>,
);

/** Jarvis : son sigle (anneau, noyau, étincelle), aux props d'une icône. */
export const TvJarvis = forwardRef<SVGSVGElement, IconProps>(function TvJarvis(
  { size = 24, strokeWidth: _stroke, absoluteStrokeWidth: _absolute, className },
  _ref,
) {
  return <JarvisMark size={size} className={className} />;
});
TvJarvis.displayName = "TvJarvis";
