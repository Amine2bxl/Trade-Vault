import { useEffect } from "react";
import type { Page } from "../types";
import { PAGE_KEYS } from "./navigation";
import { preloadPage } from "./pageModules";

/** La lettre attendue après « G » : 1,2 s, comme sur Orbita et GitHub. */
const WINDOW_MS = 1200;

const BY_KEY = new Map<string, Page>(
  (Object.entries(PAGE_KEYS) as [Page, string][]).map(([page, key]) => [key.toLowerCase(), page]),
);

/** Une frappe destinée à un champ : jamais interceptée. */
function typing(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  return /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName);
}

/**
 * LES RACCOURCIS « G PUIS UNE LETTRE » — G J ouvre le journal, G A les
 * statistiques… (`PAGE_KEYS`). Ignorés dans un champ, avec une touche de
 * modification, ou quand une fenêtre modale est ouverte.
 */
export function useGoShortcuts(setPage: (page: Page) => void) {
  useEffect(() => {
    let armedAt = 0;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      if (typing(e.target) || document.querySelector('[aria-modal="true"]')) return;
      const key = e.key.toLowerCase();
      const now = performance.now();
      if (armedAt && now - armedAt < WINDOW_MS) {
        armedAt = 0;
        const page = BY_KEY.get(key);
        if (!page) return;
        e.preventDefault();
        preloadPage(page);
        setPage(page);
        return;
      }
      armedAt = key === "g" ? now : 0;
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setPage]);
}
