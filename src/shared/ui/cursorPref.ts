/**
 * LE CURSEUR PERSONNEL — choix de style, gardé sur l'appareil.
 *
 * Quatre styles : la sphère 3D (défaut — elle remplace le pointeur système),
 * la traînée de mercure, le halo lumineux, ou aucun (pointeur système seul).
 * C'est une préférence d'affichage : `localStorage`, comme les thèmes et la
 * scène. Changer le style dans Apparence prévient tout de suite la couche de
 * curseur montée dans l'app (événement `tv:cursor-style`).
 */
export const CURSOR_STYLES = ["trail", "orb3d", "glow", "off"] as const;
export type CursorStyle = (typeof CURSOR_STYLES)[number];
export const DEFAULT_CURSOR_STYLE: CursorStyle = "orb3d";

/* v2 : la sphère 3D devient le défaut ; les anciens choix « trail » du banc
   ne doivent pas garder le pointeur natif sur les appareils de test. */
export const CURSOR_STYLE_KEY = "tv-cursor-style-v2";
export const CURSOR_STYLE_EVENT = "tv:cursor-style";

const isCursorStyle = (v: unknown): v is CursorStyle =>
  typeof v === "string" && (CURSOR_STYLES as readonly string[]).includes(v);

export function readCursorStyle(): CursorStyle {
  if (typeof localStorage === "undefined") return DEFAULT_CURSOR_STYLE;
  try {
    const raw = localStorage.getItem(CURSOR_STYLE_KEY);
    return isCursorStyle(raw) ? raw : DEFAULT_CURSOR_STYLE;
  } catch {
    return DEFAULT_CURSOR_STYLE;
  }
}

export function writeCursorStyle(style: CursorStyle): void {
  try {
    localStorage.setItem(CURSOR_STYLE_KEY, style);
  } catch {
    /* mode privé : le style s'applique quand même pour la session */
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(CURSOR_STYLE_EVENT, { detail: style }));
  }
}

/** S'abonne aux changements de style (même onglet et autres onglets). */
export function subscribeCursorStyle(onChange: (style: CursorStyle) => void): () => void {
  const onEvent = (e: Event) => {
    const detail = (e as CustomEvent<CursorStyle>).detail;
    onChange(isCursorStyle(detail) ? detail : readCursorStyle());
  };
  const onStorage = (e: StorageEvent) => {
    if (e.key === CURSOR_STYLE_KEY) onChange(readCursorStyle());
  };
  window.addEventListener(CURSOR_STYLE_EVENT, onEvent);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(CURSOR_STYLE_EVENT, onEvent);
    window.removeEventListener("storage", onStorage);
  };
}
