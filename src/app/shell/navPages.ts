import { HIDDEN_PAGES, SECTIONS, type Page } from "../types";

/**
 * Les pages de la barre du haut de l'app.
 *
 * Seulement les pages d'app : les espaces de travail de la journée
 * (`SECTIONS` sans « Réglages »). Les réglages, le profil, l'apparence,
 * l'abonnement et les pages masquées (dont Brokers) vivent déjà dans le dock
 * et le menu du compte, en haut à droite : la barre ne les répète pas.
 *
 * Par défaut : toutes les pages d'app, dans leur ordre d'affichage. La
 * sélection de l'utilisateur (ajouts et retraits) vit dans le stockage local,
 * filtrée et remise dans cet ordre à la lecture : une page inconnue, une page
 * de réglages ou une page supprimée du produit ne peut pas laisser un trou
 * dans la barre ni en sortir.
 */
export const NAV_PAGES_KEY = "tv:nav-pages";

/** Les pages d'app, dans l'ordre d'affichage des espaces. */
export const ALL_NAV_PAGES: readonly Page[] = SECTIONS.filter((s) => s.id !== "settings")
  .flatMap((s) => s.pages as readonly Page[])
  .filter((page) => !HIDDEN_PAGES.includes(page));

const isAppPage = (value: unknown): value is Page =>
  typeof value === "string" && (ALL_NAV_PAGES as readonly string[]).includes(value);

/** La sélection enregistrée, ou toutes les pages d'app s'il n'y en a pas. */
export function readNavPages(): Page[] {
  const all = [...ALL_NAV_PAGES];
  if (typeof window === "undefined") return all;
  try {
    const raw = window.localStorage.getItem(NAV_PAGES_KEY);
    if (!raw) return all;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return all;
    const chosen = new Set(parsed.filter(isAppPage));
    if (chosen.size === 0) return all;
    const selected = ALL_NAV_PAGES.filter((page) => chosen.has(page));
    return selected.length > 0 ? selected : all;
  } catch {
    return all;
  }
}

/** Enregistre la sélection, dans l'ordre des pages d'app. */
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
