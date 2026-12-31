import type { CSSProperties } from "react";

/**
 * Teinte graphite des pilules de navigation (PillNav), alignée sur
 * l'obsidienne de TradeVault : les valeurs par défaut du thème sombre de React Bits
 * tirent vers le violet, celles-ci restent neutres comme le reste de la page.
 */
export const PILL_NAV_STYLE = {
  "--pn-tile": "linear-gradient(180deg, #24262b 0%, #15161a 100%)",
  "--pn-tile-rim":
    "inset 0 0 0 1px rgba(255, 255, 255, 0.08), inset 0 1px 0 rgba(255, 255, 255, 0.13), 0 4px 10px -4px rgba(0, 0, 0, 0.7)",
} as CSSProperties;
