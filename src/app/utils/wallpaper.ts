/**
 * LE FOND D'ÉCRAN PERSONNEL — une photo choisie par le trader, posée derrière
 * toute l'application, assombrie par un voile réglable et mélangée aux étoiles
 * de TradeVault.
 *
 * Le réglage vit dans `localStorage` (comme les thèmes : c'est une préférence
 * d'affichage propre à l'appareil, l'image n'a rien à faire dans la base).
 * Le script de pré-peinture de `__root.tsx` relit cette clé avant le premier
 * rendu : la photo est déjà là quand l'application s'affiche, sans flash.
 */

import { compressImageToDataUrl } from "./image";

export interface WallpaperSettings {
  /** Image compressée en data URL, ou `null` pour le fond d'ambiance du thème. */
  image: string | null;
  /** Opacité du voile sombre posé sur la photo (0.25 clair → 0.92 opaque). */
  dim: number;
  /** Les étoiles de l'application par-dessus la photo. */
  stars: boolean;
}

export const WALLPAPER_KEY = "tv-wallpaper-v1";
export const DEFAULT_WALLPAPER_DIM = 0.62;
export const DEFAULT_WALLPAPER: WallpaperSettings = {
  image: null,
  dim: DEFAULT_WALLPAPER_DIM,
  stars: true,
};
/** Bornes du voile : en dessous la photo mange le texte, au-dessus elle disparaît. */
export const WALLPAPER_DIM_MIN = 0.25;
export const WALLPAPER_DIM_MAX = 0.92;

const WALLPAPER_DATA_URL = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

const clampDim = (v: unknown) => {
  const n = typeof v === "number" && Number.isFinite(v) ? v : DEFAULT_WALLPAPER_DIM;
  return Math.min(WALLPAPER_DIM_MAX, Math.max(WALLPAPER_DIM_MIN, n));
};

export function loadWallpaper(): WallpaperSettings {
  if (typeof localStorage === "undefined") return { ...DEFAULT_WALLPAPER };
  try {
    const raw = localStorage.getItem(WALLPAPER_KEY);
    if (!raw) return { ...DEFAULT_WALLPAPER };
    const parsed = JSON.parse(raw) as Partial<WallpaperSettings> | null;
    if (!parsed || typeof parsed !== "object") return { ...DEFAULT_WALLPAPER };
    const image =
      typeof parsed.image === "string" && WALLPAPER_DATA_URL.test(parsed.image)
        ? parsed.image
        : null;
    return {
      image,
      dim: clampDim(parsed.dim),
      stars: parsed.stars !== false,
    };
  } catch {
    return { ...DEFAULT_WALLPAPER };
  }
}

/** Returns false when the browser storage is full or unavailable. */
export function saveWallpaper(w: WallpaperSettings): boolean {
  if (typeof localStorage === "undefined") return true;
  try {
    if (!w.image) {
      localStorage.removeItem(WALLPAPER_KEY);
    } else {
      localStorage.setItem(WALLPAPER_KEY, JSON.stringify(w));
    }
    return true;
  } catch {
    return false;
  }
}

/** Applique le fond sur `<html>` : variables CSS + classes lues par `styles.css`. */
export function applyWallpaper(w: WallpaperSettings) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.classList.toggle("tv-wallpaper-on", !!w.image);
  root.classList.toggle("tv-wallpaper-stars", w.stars);
  if (w.image) {
    // Une data URL base64 ne contient ni guillemets ni retours à la ligne.
    root.style.setProperty("--tv-wallpaper-image", `url("${w.image}")`);
  } else {
    root.style.removeProperty("--tv-wallpaper-image");
  }
  root.style.setProperty("--tv-wallpaper-dim", String(clampDim(w.dim)));
}

/** Compresse la photo choisie pour tenir dans `localStorage` (1920 px, JPEG 82 %).
 *  Le repli plus léger sert aux photos qui dépassent le quota du navigateur. */
export async function prepareWallpaper(file: File, light = false): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("unsupported");
  const dataUrl = light
    ? await compressImageToDataUrl(file, 1280, 0.7)
    : await compressImageToDataUrl(file, 1920, 0.82);
  if (!dataUrl.startsWith("data:image/")) throw new Error("unsupported");
  return dataUrl;
}
