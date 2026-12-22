import { Easing } from "remotion";
import { loadFont } from "@remotion/fonts";
import geist500 from "@fontsource/geist-sans/files/geist-sans-latin-500-normal.woff2";
import geist600 from "@fontsource/geist-sans/files/geist-sans-latin-600-normal.woff2";
import geist700 from "@fontsource/geist-sans/files/geist-sans-latin-700-normal.woff2";
import geist800 from "@fontsource/geist-sans/files/geist-sans-latin-800-normal.woff2";
import mono500 from "@fontsource/roboto-mono/files/roboto-mono-latin-500-normal.woff2";

/* Les jetons de la LANDING, recopiés de `.landing-root` (src/styles.css) et
   de `landing.css` : la pub doit être la vitrine en mouvement, pas une
   cousine. Changer une couleur de la LP → la changer ici aussi. */
export const C = {
  bg: "#010102",
  plate: "#0c0d0f",
  text: "#f4f5f6",
  muted: "#8b9098",
  accent: "#ffffff",
  accent2: "#aeb5ba",
  highlight: "#ffffff",
  red: "#f87171",
};
/** Composantes RGB pour les `rgb(… / alpha)`. */
export const RGB = {
  accent: "214 219 226",
  green: "52 211 153",
  indigo: "120 126 136",
  red: "248 113 113",
};

/* Geist et Roboto Mono, comme la LP — mais EMBARQUÉES, pas chargées depuis
   Google Fonts : le rendu ne dépend d'aucun réseau et sort identique partout. */
Object.entries({ 500: geist500, 600: geist600, 700: geist700, 800: geist800 }).forEach(
  ([weight, url]) => loadFont({ family: "Geist", url, weight }),
);
loadFont({ family: "Roboto Mono", url: mono500, weight: "500" });
export const FONT = "Geist, sans-serif";
export const MONO = "'Roboto Mono', monospace";

/* Les courbes. `expo` est `--lp-expo`, la courbe de toute la vitrine. */
export const EASE = {
  expo: Easing.bezier(0.19, 1, 0.22, 1),
  expoIn: Easing.bezier(0.95, 0.05, 0.795, 0.035),
  inOut: Easing.bezier(0.65, 0, 0.35, 1),
  back: Easing.out(Easing.back(1.7)),
  bounce: Easing.bounce,
  linear: Easing.linear,
};
export type EaseName = keyof typeof EASE;
