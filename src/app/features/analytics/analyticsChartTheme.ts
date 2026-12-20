import {
  CHART_GREEN,
  EQUITY_CURVE_TYPE,
  TREND_LINE,
  glowActiveDot,
} from "@/app/trading/chartTheme";

/**
 * LE STYLE DES GRAPHES D'ANALYSE — une seule main pour toute la page.
 *
 * Le P&L garde ses couleurs fixes (vert gain, rouge perte) ; le taux de
 * réussite prend le vert clair de la donnée, et tout le reste (R moyen, axes,
 * repères) reste gris. Les mêmes tracés, les mêmes points au survol et les
 * mêmes cookies d'axe servent à tous les graphes.
 */
export const WR_LINE = {
  type: EQUITY_CURVE_TYPE,
  ...TREND_LINE,
  stroke: CHART_GREEN,
  dot: false,
  activeDot: glowActiveDot(CHART_GREEN),
} as const;

export const RR_LINE = {
  type: EQUITY_CURVE_TYPE,
  ...TREND_LINE,
  strokeWidth: 1.5,
  strokeDasharray: "4 4",
  stroke: "var(--tv-text-secondary)",
  dot: false,
  activeDot: glowActiveDot("var(--tv-text-secondary)"),
} as const;

/** Barre neutre (effectifs, repères) : blanc très doux, jamais une couleur. */
export const NEUTRAL_BAR = "rgba(255,255,255,0.22)";
