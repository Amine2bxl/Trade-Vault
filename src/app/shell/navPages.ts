import { PAGES, type Page } from "../types";

/**
 * Les pages de la barre du haut de l'app.
 *
 * Par défaut : TOUTES les pages de TradeVault, dans l'ordre de `PAGES`. La
 * sélection de l'utilisateur (ajouts et retraits) vit dans le stockage local,
 * filtrée et remise dans l'ordre de `PAGES` à la lecture : une page inconnue
 * ou supprimée du produit ne peut pas laisser un trou dans la barre.
 */
export const NAV_PAGES_KEY = "tv:nav-pages";

/** Toutes les pages de TradeVault, dans l'ordre de `PAGES`. */
export const ALL_NAV_PAGES: readonly Page[] = PAGES;

const isPage = (value: unknown): value is Page =>
  typeof value === "string" && (PAGES as readonly string[]).includes(value);

/** La sélection enregistrée, ou toutes les pages s'il n'y en a pas. */
export function readNavPages(): Page[] {
  if (typeof window === "undefined") return [...ALL_NAV_PAGES];
  try {
    const raw = window.localStorage.getItem(NAV_PAGES_KEY);
    if (!raw) return [...ALL_NAV_PAGES];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...ALL_NAV_PAGES];
    const chosen = new Set(parsed.filter(isPage));
    if (chosen.size === 0) return [...ALL_NAV_PAGES];
    return ALL_NAV_PAGES.filter((page) => chosen.has(page));
  } catch {
    return [...ALL_NAV_PAGES];
  }
}

/** Enregistre la sélection, dans l'ordre de `PAGES`. */
export function writeNavPages(pages: readonly Page[]): void {
  if (typeof window === "undefined") return;
  try {
    const chosen = new Set(pages);
    window.localStorage.setItem(
      NAV_PAGES_KEY,
      JSON.stringify(ALL_NAV_PAGES.filter((page) => chosen.has(page))),
    );
  } catch {
    /* stockage indisponible : la sélection reste en mémoire */
  }
}
