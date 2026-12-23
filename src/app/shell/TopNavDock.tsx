import { Fragment, useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { cn } from "@/shared/ui/cn";
import type { Page } from "../types";
import { DOCK_PAGES, PAGE_KEYS, PAGE_META, sectionForPage } from "./navigation";
import { preloadPage } from "./pageModules";
import { useT } from "../i18n/LanguageContext";

const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

/**
 * LE DOCK DE LA BARRE DU HAUT — toutes les pages, à un clic (D-030).
 *
 * Une icône par page, groupées par moment de la séance (un filet entre deux
 * groupes) ; la page ouverte affiche son nom sur une pastille qui GLISSE d'une
 * entrée à l'autre. Au survol, l'infobulle donne le nom et le raccourci
 * (G puis une lettre). Rien n'est rangé ailleurs : ni menu « Plus », ni rang
 * d'onglets dans la page.
 */
export default function TopNavDock({ page, setPage }: { page: Page; setPage: (p: Page) => void }) {
  const { t } = useT();
  const active = DOCK_PAGES.includes(page) ? page : null;
  const dockRef = useRef<HTMLElement>(null);
  const indRef = useRef<HTMLSpanElement>(null);
  const items = useRef(new Map<Page, HTMLButtonElement>());

  /* LA PASTILLE QUI GLISSE. Mesurée après la mise en page (le libellé de la
     page ouverte élargit son entrée), posée en `transform` + `width` : la
     première fois sans transition, ensuite elle glisse. */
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
      {DOCK_PAGES.map((id, i) => {
        const meta = PAGE_META[id];
        const Icon = meta.icon;
        const label = t(meta.labelKey);
        const key = PAGE_KEYS[id];
        const on = active === id;
        const newGroup = i > 0 && sectionForPage(DOCK_PAGES[i - 1]) !== sectionForPage(id);
        return (
          <Fragment key={id}>
            {newGroup && <span className="top-nav-dock-sep" aria-hidden="true" />}
            <button
              ref={(el) => {
                if (el) items.current.set(id, el);
                else items.current.delete(id);
              }}
              type="button"
              className={cn("top-nav-dock-item", on && "top-nav-dock-item-on")}
              aria-label={label}
              data-tip={on ? undefined : key ? `${label} · G ${key}` : label}
              aria-current={on ? "page" : undefined}
              onPointerEnter={() => preloadPage(id)}
              onFocus={() => preloadPage(id)}
              onClick={() => {
                preloadPage(id);
                setPage(id);
              }}
            >
              <Icon className="h-[16px] w-[16px]" strokeWidth={1.8} aria-hidden />
              <span className="top-nav-dock-label">{label}</span>
            </button>
          </Fragment>
        );
      })}
    </nav>
  );
}
