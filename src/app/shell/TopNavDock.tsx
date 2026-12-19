import { useCallback, useEffect, useRef, useState } from "react";
import { Bot, MoreHorizontal, Pencil, TvCalendar } from "@/shared/ui/icons";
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

/* Les pages secondaires, rangées dans le menu « … » comme chez Orbita : le
   dock reste court (sections + actions clés), et aucune page n'est perdue. */
const MORE_GROUPS: { id: SectionId; pages: readonly Page[] }[] = [
  { id: "preparation", pages: ["calculator", "news", "tradingplan", "goals"] },
  { id: "journal", pages: ["library", "mistakes", "missed"] },
  { id: "analysis", pages: ["seasonality", "reports", "montecarlo"] },
];

/**
 * LE DOCK DE LA BARRE DU HAUT — la rangée d'icônes d'Orbita, adaptée aux
 * sections de TradeVault : l'élément actif déplie son libellé, les autres
 * restent des icônes. Survoler une section ouvre ses sous-pages ; « … » donne
 * le reste du plan (calculateur, plan, objectifs, bibliothèque, rapports…).
 */
export default function TopNavDock({ page, setPage }: { page: Page; setPage: (p: Page) => void }) {
  const { t } = useT();
  const activeSection = sectionForPage(page);
  const [openSec, setOpenSec] = useState<SectionId | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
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
    if (!moreOpen) return;
    const onDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setMoreOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMoreOpen(false);
        setOpenSec(null);
      }
    };
    document.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [moreOpen]);

  const go = useCallback(
    (target: Page) => {
      preloadPage(target);
      setPage(target);
      setOpenSec(null);
      setMoreOpen(false);
    },
    [setPage],
  );

  const openMenu = useCallback((id: SectionId) => {
    if (closeTimer.current) window.clearTimeout(closeTimer.current);
    if (pagesOfSection(id).length > 1) {
      setMoreOpen(false);
      setOpenSec(id);
    }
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
            {active && <span className="top-nav-dock-label">{label}</span>}
            {active && <span className="top-nav-dock-dot" aria-hidden />}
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

      <span className="top-nav-dock-sep top-nav-dock-qsep" aria-hidden="true" />
      <button
        type="button"
        className="top-nav-dock-item top-nav-dock-quick"
        aria-label={t("common.addTrade")}
        title={t("common.addTrade")}
        onClick={() => window.dispatchEvent(new CustomEvent("tv:new-trade"))}
      >
        <Pencil className="h-[16px] w-[16px]" strokeWidth={1.8} aria-hidden />
      </button>
      <button
        type="button"
        className="top-nav-dock-item top-nav-dock-quick"
        aria-label={t(PAGE_META.calendar.labelKey)}
        title={t(PAGE_META.calendar.labelKey)}
        onPointerEnter={() => {
          if (closeTimer.current) window.clearTimeout(closeTimer.current);
          setOpenSec(null);
        }}
        onClick={() => go("calendar")}
      >
        <TvCalendar className="h-[17px] w-[17px]" strokeWidth={1.8} aria-hidden />
      </button>
      <button
        type="button"
        className={cn(
          "top-nav-dock-item top-nav-dock-quick",
          page === "insights" && "top-nav-dock-item-on",
        )}
        aria-label={t(PAGE_META.insights.labelKey)}
        title={t(PAGE_META.insights.labelKey)}
        onPointerEnter={() => {
          if (closeTimer.current) window.clearTimeout(closeTimer.current);
          setOpenSec(null);
        }}
        onClick={() => go("insights")}
      >
        <Bot className="h-[17px] w-[17px]" strokeWidth={1.8} aria-hidden />
      </button>

      <button
        type="button"
        className="top-nav-dock-item top-nav-dock-more"
        aria-label={t("nav.more")}
        title={t("nav.more")}
        aria-haspopup="menu"
        aria-expanded={moreOpen}
        onClick={() => {
          setMoreOpen((v) => !v);
          setOpenSec(null);
        }}
      >
        <MoreHorizontal className="h-[17px] w-[17px]" strokeWidth={1.8} aria-hidden />
      </button>

      {moreOpen && (
        <div className="top-nav-menu top-nav-dock-moremenu" role="menu" aria-label={t("nav.more")}>
          {MORE_GROUPS.map((group) => (
            <div key={group.id} className="top-nav-moregroup">
              <div className="top-nav-menu-head">{t(SECTION_META[group.id].labelKey)}</div>
              {group.pages.map((child) => {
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
                    {t(PAGE_META[child].labelKey)}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </nav>
  );
}
