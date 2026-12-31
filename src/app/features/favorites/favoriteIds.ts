/**
 * LES FAVORIS PAR IDENTIFIANT — trades et setups manqués.
 *
 * Même contrat que les jours favoris du calendrier (`calendar/favoriteDays.ts`) :
 * une étoile par élément, rangée par compte de trading dans
 * `user_preferences`, donc retrouvée sur un autre appareil et jamais mélangée
 * entre deux sous-comptes. Ce module est PUR ; l'écriture passe par
 * `useFavoriteIds`.
 */

export const TRADE_FAVORITES_PREF = "journal.favorites.v1";
export const MISSED_FAVORITES_PREF = "missed.favorites.v1";

/** Clé de compte dans le magasin : `"none"` quand aucun sous-compte n'est actif. */
export type FavoriteIdsStore = Record<string, string[]>;

/** Clé de compte commune aux favoris (jours, trades, setups manqués). */
export function favoriteAccountKey(accountId: string | null | undefined): string {
  return accountId ?? "none";
}

/** Un identifiant de favori est une chaîne non vide, bornée et sans espaces superflus. */
export function isFavoriteId(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 200;
}

/** Déduplique et trie, en écartant tout ce qui n'est pas un identifiant valide. */
export function normalizeFavoriteIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const ids = new Set<string>();
  for (const value of raw) {
    if (isFavoriteId(value)) ids.add(value.trim());
  }
  return [...ids].sort();
}

/** Relit le magasin complet en tolérant un contenu ancien ou corrompu. */
export function parseFavoriteIdsStore(raw: unknown): FavoriteIdsStore {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const store: FavoriteIdsStore = {};
  for (const [accountKey, value] of Object.entries(raw as Record<string, unknown>)) {
    const ids = normalizeFavoriteIds(value);
    if (ids.length > 0) store[accountKey] = ids;
  }
  return store;
}

export function favoriteIdsFor(store: FavoriteIdsStore, accountKey: string): string[] {
  return store[accountKey] ?? [];
}

/** Ajoute ou retire un identifiant pour UN compte, sans toucher aux autres comptes. */
export function setFavoriteId(
  store: FavoriteIdsStore,
  accountKey: string,
  id: string,
  favorite: boolean,
): FavoriteIdsStore {
  if (!isFavoriteId(id)) return store;
  const cleanId = id.trim();
  const ids = new Set(store[accountKey] ?? []);
  if (favorite) ids.add(cleanId);
  else ids.delete(cleanId);
  const next = [...ids].sort();
  const out: FavoriteIdsStore = { ...store };
  if (next.length > 0) out[accountKey] = next;
  else delete out[accountKey];
  return out;
}

export function toggleFavoriteId(
  store: FavoriteIdsStore,
  accountKey: string,
  id: string,
): FavoriteIdsStore {
  if (!isFavoriteId(id)) return store;
  const cleanId = id.trim();
  const has = (store[accountKey] ?? []).includes(cleanId);
  return setFavoriteId(store, accountKey, cleanId, !has);
}
