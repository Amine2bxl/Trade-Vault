import { useEffect } from "react";

/**
 * Tient le titre de l'onglet à jour, dans la langue affichée. Le routeur écrit
 * l'en-tête dans la langue SERVIE et le réécrit quand il navigue : on repose
 * donc le titre à chaque changement, et on rend l'ancien en partant.
 */
export function useDocumentTitle(title: string): void {
  useEffect(() => {
    const before = document.title;
    const apply = () => {
      if (document.title !== title) document.title = title;
    };
    apply();
    const watch = new MutationObserver(apply);
    watch.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => {
      watch.disconnect();
      document.title = before;
    };
  }, [title]);
}
