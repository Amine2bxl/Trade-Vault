import { useEffect } from "react";
import { SITE_NAME } from "@/shared/seo";
import type { Page } from "../types";
import type { TKey } from "../i18n/translations";
import { PAGE_META } from "./navigation";

/** Le titre de l'onglet : « Journal · LUNEA ». */
export function pageTitle(page: Page, dict: Readonly<Record<TKey, string>>): string {
  return `${dict[PAGE_META[page].labelKey]} · ${SITE_NAME}`;
}

/**
 * Tient le titre de l'onglet à jour. La navigation interne ne repasse pas par
 * le routeur, et quand le routeur réécrit l'en-tête il ne connaît ni la page
 * affichée ni la langue du trader : on repose donc le titre s'il change.
 */
export function usePageTitle(page: Page, t: (k: TKey) => string): void {
  const title = `${t(PAGE_META[page].labelKey)} · ${SITE_NAME}`;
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
