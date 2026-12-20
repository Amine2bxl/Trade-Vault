import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "@/shared/ui/cn";
import { SECTIONS, type Page, type SectionId } from "../types";
import {
  PAGE_META,
  SECTION_META,
  defaultPageOfSection,
  pagesOfSection,
  sectionForPage,
} from "./navigation";
import { preloadPage } from "./pageModules";
import { useT } from "../i18n/LanguageContext";

const DOCK_SECTIONS = SECTIONS.filter((s) => s.id !== "settings");

/**
 * LE DOCK DE LA BARRE DU HAUT — quatre espaces, rien de plus.
 *
 * Chaque espace ouvre au survol (ou au focus clavier) la liste de SES pages :
 * c'est le seul menu de navigation de l'application. Un clic sur l'espace va
 * directement à sa page d'accueil, où les onglets de section reprennent la
 * même liste. Les raccourcis Calendar / Jarvis et le menu « … » qui
 * recopiaient ces pages ont été retirés : une destination, une porte.
 */
export default function TopNavDock({ page, setPage }: { page: Page; setPage: (p: Page) => void }) {
  const { t } = useT();
  const activeSection = sectionForPage(page);
  const [openSec, setOpenSec] = useState<SectionId | null>(null);
  const closeTimer = useRef<number | null>(null);
  const rootRef = useRef<HTMLElement>(null);

  useEffect(() => {
    setOpenSec(null);
  }, [page]);

  useEffect(
    () => () => {
      if (closeTimer.current) window.clearTimeout(closeTimer.current);
    },
    [],
  );

  useEffect(() => {
    if (!openSec) return;
    const onDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpenSec(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenSec(null);
    };
    document.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [openSec]);

  const go = useCallback(
    (target: Page) => {
      preloadPage(target);
      setPage(target);
      setOpenSec(null);
    },
    [setPage],
  );

  const openMenu = useCallback((id: SectionId) => {
    if (closeTimer.current) window.clearTimeout(closeTimer.current);
    if (pagesOfSection(id).length > 1) setOpenSec(id);
  }, []);

  const scheduleClose = useCallback(() => {
    if (closeTimer.current) window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => setOpenSec(null), 140);
  }, []);

  const menuSection = openSec ? DOCK_SECTIONS.find((s) => s.id === openSec) : undefined;
  const menuPages = menuSection ? pagesOfSection(menuSection.id) : [];

  return (
    <nav className="top-nav-dock" ref={rootRef} aria-label={t("nav.groupNavigate")}>
      {DOCK_SECTIONS.map((section) => {
        const meta = SECTION_META[section.id];
        const Icon = meta.icon;
        const label = t(meta.labelKey);
        const active = activeSection === section.id;
        const hasMenu = pagesOfSection(section.id).length > 1;
        return (
          <button
            key={section.id}
            type="button"
            data-dock={section.id}
            className={cn("top-nav-dock-item", active && "top-nav-dock-item-on")}
            aria-label={label}
            title={label}
            aria-current={active ? "page" : undefined}
            aria-haspopup={hasMenu ? "menu" : undefined}
            aria-expanded={hasMenu ? openSec === section.id : undefined}
            onPointerEnter={() => openMenu(section.id)}
            onPointerLeave={scheduleClose}
            onFocus={() => openMenu(section.id)}
            onClick={() => go(defaultPageOfSection(section.id))}
          >
            <Icon className="h-[17px] w-[17px]" strokeWidth={1.8} aria-hidden />
            {/* Libellé toujours rendu : la feuille le masque pour les espaces
                inactifs sur écran étroit (`liquid-glass.css`). */}
            <span className="top-nav-dock-label">{label}</span>
          </button>
        );
      })}

      {menuPages.length > 1 && (
        <div
          className="top-nav-menu top-nav-dock-menu"
          role="menu"
          aria-label={menuSection ? t(SECTION_META[menuSection.id].labelKey) : undefined}
          onPointerEnter={() => menuSection && openMenu(menuSection.id)}
          onPointerLeave={scheduleClose}
        >
          {menuPages.map((child) => {
            const childLabel = t(PAGE_META[child].labelKey);
            const Icon = PAGE_META[child].icon;
            const active = page === child;
            return (
              <button
                key={child}
                type="button"
                role="menuitem"
                onPointerEnter={() => preloadPage(child)}
                onFocus={() => preloadPage(child)}
                onClick={() => go(child)}
                aria-current={active ? "page" : undefined}
                className={cn("top-nav-menu-item", active && "top-nav-menu-item-on")}
              >
                <Icon className="h-4 w-4" strokeWidth={1.75} aria-hidden />
                {childLabel}
              </button>
            );
          })}
        </div>
      )}
    </nav>
  );
}
