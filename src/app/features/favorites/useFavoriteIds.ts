import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/app/contexts/AuthContext";
import { useAccounts } from "@/app/contexts/AccountContext";
import { loadUserPref, saveUserPref, USER_PREFS_EVENT } from "@/app/utils/userPrefs";
import {
  favoriteAccountKey,
  favoriteIdsFor,
  parseFavoriteIdsStore,
  toggleFavoriteId,
  type FavoriteIdsStore,
} from "./favoriteIds";

const FAVORITES_EVENT = "tv:favorites";
const EMPTY: FavoriteIdsStore = {};

/**
 * LES FAVORIS D'UN TYPE D'ÉLÉMENT (trades, setups manqués).
 *
 * Une seule source de vérité par compte dans `user_preferences` : chaque
 * instance du hook relit sa clé au montage, quand un autre appareil la modifie
 * (`USER_PREFS_EVENT`) et quand une autre instance de l'app la modifie sur cet
 * appareil (`tv:favorites`). Ainsi l'étoile d'une ligne du journal et celle de
 * la fiche ouverte ne peuvent pas diverger. Le ref porte la dernière valeur
 * pour que deux clics rapides ne s'écrasent pas avant le rendu suivant.
 */
export function useFavoriteIds(prefKey: string) {
  const { user } = useAuth();
  const { activeId } = useAccounts();
  const userId = user?.id;
  const accountKey = favoriteAccountKey(activeId);
  const [store, setStore] = useState<FavoriteIdsStore>(EMPTY);
  const storeRef = useRef<FavoriteIdsStore>(EMPTY);

  useEffect(() => {
    if (!userId) {
      storeRef.current = EMPTY;
      setStore(EMPTY);
      return;
    }
    let active = true;
    const apply = () =>
      loadUserPref<unknown>(userId, prefKey)
        .then((raw) => {
          if (!active) return;
          const next = parseFavoriteIdsStore(raw);
          storeRef.current = next;
          setStore(next);
        })
        .catch(() => {});
    void apply();
    const onRemote = (e: Event) => {
      if ((e as CustomEvent<{ userId?: string }>).detail?.userId === userId) void apply();
    };
    const onLocal = (e: Event) => {
      const detail = (
        e as CustomEvent<{ userId?: string; prefKey?: string; store?: FavoriteIdsStore }>
      ).detail;
      if (!detail || detail.userId !== userId || detail.prefKey !== prefKey || !detail.store)
        return;
      storeRef.current = detail.store;
      setStore(detail.store);
    };
    window.addEventListener(USER_PREFS_EVENT, onRemote);
    window.addEventListener(FAVORITES_EVENT, onLocal);
    return () => {
      active = false;
      window.removeEventListener(USER_PREFS_EVENT, onRemote);
      window.removeEventListener(FAVORITES_EVENT, onLocal);
    };
  }, [userId, prefKey]);

  const ids = useMemo(() => new Set(favoriteIdsFor(store, accountKey)), [store, accountKey]);

  const toggleFavorite = useCallback(
    (id: string) => {
      const next = toggleFavoriteId(storeRef.current, accountKey, id);
      if (next === storeRef.current) return;
      storeRef.current = next;
      setStore(next);
      if (userId) {
        saveUserPref(userId, prefKey, next);
        window.dispatchEvent(
          new CustomEvent(FAVORITES_EVENT, {
            detail: { userId, prefKey, store: next },
          }),
        );
      }
    },
    [accountKey, prefKey, userId],
  );

  const isFavorite = useCallback((id: string) => ids.has(id), [ids]);

  return { ids, isFavorite, toggleFavorite };
}
