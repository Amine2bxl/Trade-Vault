/**
 * LES JOURS FAVORIS DU CALENDRIER — une étoile par journée tradée.
 *
 * Les favoris vivent dans `user_preferences` (clé `calendar.favorites.v1`),
 * par compte de trading : le même trader sur deux appareils retrouve ses
 * journées marquées, et deux sous-comptes ne mélangent pas leurs étoiles.
 * Ce module est PUR (lecture/écriture du magasin et bascule d'un jour) : la
 * persistance passe par `loadUserPref` / `saveUserPref` dans l'écran calendrier.
 */

export const CALENDAR_FAVORITES_PREF = "calendar.favorites.v1";

/** Clé de compte dans le magasin : `"none"` quand aucun sous-compte n'est actif. */
export type FavoriteDaysStore = Record<string, string[]>;

/** Le jour civil (`YYYY-MM-DD`) est-il une date valide ? */
export function isFavoriteDay(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(y, m - 1, d, 12);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
}

export function favoriteAccountKey(accountId: string | null | undefined): string {
  return accountId ?? "none";
}

/** Déduplique, trie et écarte tout ce qui n'est pas une date civile valide. */
export function normalizeFavoriteDays(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const days = new Set<string>();
  for (const value of raw) if (isFavoriteDay(value)) days.add(value);
  return [...days].sort();
}

/** Relit le magasin complet en tolérant un contenu ancien ou corrompu. */
export function parseFavoriteStore(raw: unknown): FavoriteDaysStore {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const store: FavoriteDaysStore = {};
  for (const [accountKey, value] of Object.entries(raw as Record<string, unknown>)) {
    const days = normalizeFavoriteDays(value);
    if (days.length > 0) store[accountKey] = days;
  }
  return store;
}

export function favoriteDaysFor(store: FavoriteDaysStore, accountKey: string): string[] {
  return store[accountKey] ?? [];
}

/** Ajoute ou retire un jour pour UN compte, sans toucher aux autres comptes. */
export function setFavoriteDay(
  store: FavoriteDaysStore,
  accountKey: string,
  date: string,
  favorite: boolean,
): FavoriteDaysStore {
  if (!isFavoriteDay(date)) return store;
  const days = new Set(store[accountKey] ?? []);
  if (favorite) days.add(date);
  else days.delete(date);
  const next = [...days].sort();
  const out: FavoriteDaysStore = { ...store };
  if (next.length > 0) out[accountKey] = next;
  else delete out[accountKey];
  return out;
}

export function toggleFavoriteDay(
  store: FavoriteDaysStore,
  accountKey: string,
  date: string,
): FavoriteDaysStore {
  const has = (store[accountKey] ?? []).includes(date);
  return setFavoriteDay(store, accountKey, date, !has);
}
