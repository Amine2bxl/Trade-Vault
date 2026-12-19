import { memo, useCallback, useEffect, useRef, useState } from "react";
import { Bell, Plus, Search, Settings as SettingsIcon } from "@/shared/ui/icons";
import { GlassPillNav, type GlassPillItem } from "@/shared/ui/GlassPillNav";
import { JarvisMark } from "@/shared/ui/JarvisMark";
import { cn } from "@/shared/ui/cn";
import logoSrc from "@/assets/tradevault-logo-128.png";
import { SECTIONS, type Page, type SectionId } from "../types";
import {
  PAGE_META,
  SECTION_META,
  defaultPageOfSection,
  pagesOfSection,
  sectionForPage,
} from "./navigation";
import { preloadPage } from "./pageModules";
import { useAuth } from "../contexts/AuthContext";
import { useT } from "../i18n/LanguageContext";
import { useUnreadCount } from "../features/inbox/useUnreadCount";
import { badgeLabel } from "@/modules/notifications";
import AccountSwitcher from "./AccountSwitcher";

interface TopNavProps {
  page: Page;
  setPage: (p: Page) => void;
}

const MAIN_SECTIONS = SECTIONS.filter((s) => s.id !== "settings");

/* LA BARRE DU HAUT — petite, calme, comme celle d'Orbita : le logo à
   gauche, la capsule de verre des sections au centre, les actions à droite.
   Les sous-pages d'une section s'ouvrent au survol (ou au focus clavier) :
   aucune destination n'est cachée derrière un menu. */
export default memo(function TopNav({ page, setPage }: TopNavProps) {
  const { t } = useT();
  const { user } = useAuth();
  const unread = useUnreadCount(user?.id);
  const activeSection = sectionForPage(page);
  const [openSec, setOpenSec] = useState<SectionId | null>(null);
  const closeTimer = useRef<number | null>(null);

  useEffect(() => {
    setOpenSec(null);
  }, [page]);

  useEffect(
    () => () => {
      if (closeTimer.current) window.clearTimeout(closeTimer.current);
    },
    [],
  );

  const openMenu = useCallback((id: SectionId) => {
    if (closeTimer.current) window.clearTimeout(closeTimer.current);
    if (pagesOfSection(id).length > 1) setOpenSec(id);
  }, []);

  const scheduleClose = useCallback(() => {
    if (closeTimer.current) window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => setOpenSec(null), 140);
  }, []);

  const items: GlassPillItem[] = MAIN_SECTIONS.map((section) => {
    const target = defaultPageOfSection(section.id);
    return {
      id: section.id,
      label: t(SECTION_META[section.id].labelKey),
      active: activeSection === section.id,
      onSelect: () => {
        preloadPage(target);
        setPage(target);
      },
      onPointerEnter: () => openMenu(section.id),
      onPointerLeave: scheduleClose,
      onFocus: () => openMenu(section.id),
    };
  });

  const menuSection = openSec ? MAIN_SECTIONS.find((s) => s.id === openSec) : undefined;
  const menuPages = menuSection ? pagesOfSection(menuSection.id) : [];

  return (
    <header className="top-nav relative z-[var(--tv-z-nav)] shrink-0">
      <div className="top-nav-wrap mx-auto flex h-[54px] max-w-[1440px] items-center gap-3 px-3 md:h-[58px] md:px-5">
        <button
          type="button"
          onClick={() => setPage("dashboard")}
          aria-label="TradeVault"
          className="flex shrink-0 items-center gap-2 lg:justify-self-start"
        >
          <img src={logoSrc} alt="" width={28} height={28} className="h-7 w-7 object-contain" />
          <span className="hidden text-[16px] font-semibold tracking-[-0.03em] text-white sm:block">
            TradeVault
          </span>
        </button>

        <div className="relative hidden min-w-0 lg:flex">
          {/* Le menu des sous-pages se pose sous la capsule, centré. */}
          <GlassPillNav items={items} ariaLabel={t("nav.groupNavigate")} className="top-nav-pill" />
          {menuPages.length > 1 && (
            <div
              className="top-nav-menu"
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
                    onPointerEnter={() => preloadPage(child)}
                    onFocus={() => preloadPage(child)}
                    onClick={() => {
                      preloadPage(child);
                      setPage(child);
                    }}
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
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-1 md:gap-1.5 lg:ml-0 lg:justify-self-end">
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent("tv:open-palette"))}
            aria-label={t("nav.search")}
            className="top-nav-search top-nav-on-xl"
          >
            <Search className="h-3.5 w-3.5" aria-hidden />
            <span>{t("common.search")}</span>
            <kbd>⌘K</kbd>
          </button>
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent("tv:open-palette"))}
            aria-label={t("nav.search")}
            className="top-nav-icon top-nav-off-xl"
          >
            <Search className="h-[17px] w-[17px]" strokeWidth={1.9} aria-hidden />
          </button>
          {page !== "insights" && (
            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent("tv:open-jarvis"))}
              aria-label={t("assistant.open")}
              className="top-nav-icon top-nav-on-sm"
            >
              <JarvisMark className="h-[17px] w-[17px]" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setPage("inbox")}
            aria-label={t("nav.inbox")}
            aria-current={page === "inbox" ? "page" : undefined}
            className={cn("top-nav-icon relative", page === "inbox" && "top-nav-icon-on")}
          >
            <Bell className="h-[17px] w-[17px]" strokeWidth={1.9} aria-hidden />
            {unread > 0 && (
              <span className="top-nav-badge tv-num" role="status">
                {badgeLabel(unread)}
              </span>
            )}
          </button>
          <div className="top-nav-account">
            <AccountSwitcher variant="pill" compact />
          </div>
          <button
            type="button"
            onClick={() => setPage("settings")}
            aria-label={t("nav.settings")}
            aria-current={activeSection === "settings" ? "page" : undefined}
            className={cn(
              "top-nav-icon top-nav-on-lg",
              activeSection === "settings" && "top-nav-icon-on",
            )}
          >
            <SettingsIcon className="h-[17px] w-[17px]" strokeWidth={1.9} aria-hidden />
          </button>
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent("tv:new-trade"))}
            className="btn-primary btn-sm tv-topbar-add ml-1"
            aria-label={t("common.addTrade")}
          >
            <Plus className="h-4 w-4" strokeWidth={2.2} aria-hidden />
            <span className="top-nav-add-label">{t("common.addTrade")}</span>
          </button>
        </div>
      </div>
    </header>
  );
});
