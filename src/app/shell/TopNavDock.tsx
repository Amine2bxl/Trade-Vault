import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { cn } from "@/shared/ui/cn";
import type { Page, SectionId } from "../types";
import {
  DOCK_SECTIONS,
  PAGE_KEYS,
  SECTION_META,
  defaultPageOfSection,
  sectionForPage,
} from "./navigation";
import { preloadPage } from "./pageModules";
import { useT } from "../i18n/LanguageContext";

const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

/**
 * LE DOCK DE LA BARRE DU HAUT — cinq entrées, chacune avec son nom (D-036).
 *
 * Accueil, Préparation, Journal, Analyse, Jarvis. L'entrée ouvre la première
 * page de son espace ; les autres sont une rangée de pilules sous le titre
 * (`PageHead`). L'espace ouvert est porté par une pastille qui GLISSE d'une
 * entrée à l'autre. Chaque page garde son raccourci (G puis une lettre).
 */
export default function TopNavDock({ page, setPage }: { page: Page; setPage: (p: Page) => void }) {
  const { t } = useT();
  const section = sectionForPage(page);
  const active = section && DOCK_SECTIONS.includes(section) ? section : null;
  const dockRef = useRef<HTMLElement>(null);
  const indRef = useRef<HTMLSpanElement>(null);
  const items = useRef(new Map<SectionId, HTMLButtonElement>());

  /* LA PASTILLE QUI GLISSE. Mesurée après la mise en page, posée en
     `transform` + `width` : la première fois sans transition, ensuite elle
     glisse. */
  const place = useCallback(() => {
    const ind = indRef.current;
    if (!ind) return;
    const btn = active ? items.current.get(active) : undefined;
    if (!btn) {
      ind.style.opacity = "0";
      return;
    }
    ind.style.opacity = "1";
    ind.style.width = `${btn.offsetWidth}px`;
    ind.style.transform = `translateX(${btn.offsetLeft}px)`;
  }, [active]);

  useIsoLayoutEffect(() => {
    place();
    const ind = indRef.current;
    if (ind && !ind.dataset.ready) {
      requestAnimationFrame(() => {
        ind.dataset.ready = "1";
      });
    }
  }, [place]);

  useEffect(() => {
    const dock = dockRef.current;
    if (!dock || typeof ResizeObserver === "undefined") return;
    // Polices chargées, fenêtre redimensionnée : la pastille suit.
    const ro = new ResizeObserver(() => place());
    ro.observe(dock);
    return () => ro.disconnect();
  }, [place]);

  return (
    <nav ref={dockRef} className="top-nav-dock" aria-label={t("nav.groupNavigate")}>
      <span ref={indRef} className="top-nav-dock-ind" aria-hidden="true" />
      {DOCK_SECTIONS.map((id) => {
        const { labelKey, icon: Icon } = SECTION_META[id];
        const home = defaultPageOfSection(id);
        const key = PAGE_KEYS[home];
        const on = active === id;
        return (
          <button
            key={id}
            ref={(el) => {
              if (el) items.current.set(id, el);
              else items.current.delete(id);
            }}
            type="button"
            className={cn("top-nav-dock-item", on && "top-nav-dock-item-on")}
            data-tip={key ? `G ${key}` : undefined}
            aria-current={page === home ? "page" : on ? "true" : undefined}
            onPointerEnter={() => preloadPage(home)}
            onFocus={() => preloadPage(home)}
            onClick={() => {
              preloadPage(home);
              setPage(home);
            }}
          >
            <Icon className="h-[16px] w-[16px]" strokeWidth={1.8} aria-hidden />
            <span className="top-nav-dock-label">{t(labelKey)}</span>
          </button>
        );
      })}
    </nav>
  );
}
