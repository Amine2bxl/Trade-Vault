import { memo, useEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import {
  Bell,
  PanelLeftClose,
  PanelLeftOpen,
  LogOut,
  MoreHorizontal,
  Settings as SettingsIcon,
} from "@/shared/ui/icons";
import { Page, SECTIONS } from "../types";
import {
  PAGE_META,
  SECTION_META,
  defaultPageOfSection,
  pagesOfSection,
  sectionForPage,
} from "./navigation";
import { preloadPage } from "./pageModules";
import { useAuth } from "../contexts/AuthContext";
import { useAccounts } from "../contexts/AccountContext";
import { useSidebarCollapsed } from "./useSidebarCollapsed";
import { cn } from "@/shared/ui/cn";
import { useT } from "../i18n/LanguageContext";
import { useUnreadCount } from "../features/inbox/useUnreadCount";
import { badgeLabel } from "@/modules/notifications";
import logoSrc from "@/assets/tradevault-logo-128.png";
import { Modal, BrandWord } from "@/shared/ui";
import AccountSwitcher from "./AccountSwitcher";

interface SidebarProps {
  page: Page;
  setPage: (p: Page) => void;
  totalPnl: number;
}

const MAIN_SECTIONS = SECTIONS.filter((section) => section.id !== "settings");

/* MÉMOÏSÉE. La barre est rendue par `App`, qui se re-rend à chaque toast,
   modale ou frappe dans un formulaire. Ses trois props sont stables — `setPage`
   est un `useCallback` sans dépendance — donc le rail ne se redessine que
   lorsque la page, le P&L ou son propre état changent. */
export default memo(function Sidebar({ page, setPage, totalPnl }: SidebarProps) {
  const { user, logout } = useAuth();
  const { t } = useT();
  const { activeAccount } = useAccounts();
  const unread = useUnreadCount(user?.id);
  const [collapsed, toggleCollapsed] = useSidebarCollapsed();
  const [menuOpen, setMenuOpen] = useState(false);
  const treeRef = useRef<HTMLDivElement>(null);

  // Flou de mouvement : quand l'index défile à la vertical, les libellés
  // s'étirent selon la vitesse puis reviennent nets. Coupé si l'utilisateur
  // demande moins de mouvement.
  useEffect(() => {
    const el = treeRef.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let last = el.scrollTop;
    let raf = 0;
    let blur = 0;
    const tick = () => {
      const delta = el.scrollTop - last;
      last = el.scrollTop;
      const target = Math.min(Math.abs(delta) * 0.38, 5);
      blur = target > blur ? target : blur * 0.8;
      if (blur < 0.05) {
        el.classList.remove("rail-blurring");
        el.style.removeProperty("--rail-blur");
        raf = 0;
        return;
      }
      el.classList.add("rail-blurring");
      el.style.setProperty("--rail-blur", `${blur.toFixed(2)}px`);
      raf = requestAnimationFrame(tick);
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(tick);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      el.removeEventListener("scroll", onScroll);
      if (raf) cancelAnimationFrame(raf);
      el.classList.remove("rail-blurring");
      el.style.removeProperty("--rail-blur");
    };
  }, []);

  const activeSection = sectionForPage(page);

  // Repli animé : la sous-liste de la section quittée reste montée le temps
  // de se refermer à la vertical, pendant que la nouvelle se déploie.
  const [closing, setClosing] = useState<{
    id: string;
    children: readonly Page[];
    nonce: number;
  } | null>(null);
  const prevSectionRef = useRef<ReturnType<typeof sectionForPage>>(activeSection);
  const closeSeq = useRef(0);
  useEffect(() => {
    const prev = prevSectionRef.current;
    prevSectionRef.current = activeSection;
    if (!prev || prev === activeSection) return;
    const prevChildren = pagesOfSection(prev);
    if (prev === "settings" || prevChildren.length < 2) return;
    const nonce = ++closeSeq.current;
    setClosing({ id: prev, children: prevChildren, nonce });
    const timer = window.setTimeout(() => {
      setClosing((c) => (c?.nonce === nonce ? null : c));
    }, 340);
    return () => window.clearTimeout(timer);
  }, [activeSection]);

  const settingsSection = SECTION_META.settings;
  const settingsTarget = defaultPageOfSection("settings");

  // Infobulle de la barre repliée, rendue en PORTAL (position fixe) pour ne
  // jamais être rognée par les bords du rail.
  const [tip, setTip] = useState<{ text: string; top: number; left: number } | null>(null);
  const showTip = (e: React.MouseEvent<HTMLElement>, text: string) => {
    const r = e.currentTarget.getBoundingClientRect();
    setTip({ text, top: r.top + r.height / 2, left: r.right + 10 });
  };
  const hideTip = () => setTip(null);

  const tipHandlers = (label: string) =>
    collapsed
      ? {
          onMouseEnter: (e: React.MouseEvent<HTMLElement>) => showTip(e, label),
          onMouseLeave: hideTip,
        }
      : {};

  const renderEntry = ({
    key,
    label,
    icon,
    active,
    target,
    onActivate,
    index,
    badge,
  }: {
    key: string;
    label: string;
    icon: React.ReactNode;
    active: boolean;
    target: Page;
    onActivate: () => void;
    index?: string;
    badge?: React.ReactNode;
  }) => (
    <button
      key={key}
      type="button"
      onClick={onActivate}
      onPointerEnter={() => preloadPage(target)}
      onFocus={() => preloadPage(target)}
      {...tipHandlers(label)}
      aria-label={label}
      aria-current={page === target ? "page" : undefined}
      className={cn("rail-entry", active && "rail-entry-active")}
    >
      {icon}
      <span className="rail-entry-label">{label}</span>
      {badge}
      {index && (
        <span className="rail-entry-index tv-num" aria-hidden="true">
          {index}
        </span>
      )}
    </button>
  );

  return (
    <aside
      className={cn(
        "rail relative z-[var(--tv-z-rail)] hidden shrink-0 flex-col md:flex",
        "sticky top-3 my-3 ml-3 h-[calc(100dvh-1.5rem)]",
        collapsed ? "rail-collapsed w-[72px]" : "w-[232px]",
      )}
    >
      <div className="rail-shell flex h-full min-h-0 flex-col">
        {/* ── MARQUE + PLI ── Le sigle est posé librement sur le rail, sans
            tuile ni bordure. Plié, il reste seul et centré. */}
        <header className="rail-head flex shrink-0 items-center justify-between gap-2">
          <div className="rail-brand flex min-w-0 items-center gap-2.5">
            <img
              className="rail-brand-mark"
              src={logoSrc}
              alt="TradeVault"
              width={36}
              height={36}
            />
            <span className="rail-label rail-wordmark min-w-0" aria-hidden={collapsed || undefined}>
              <BrandWord className="truncate text-[16px] text-white" />
            </span>
          </div>
          {!collapsed && (
            <button
              type="button"
              onClick={toggleCollapsed}
              aria-expanded="true"
              aria-label={t("nav.collapseSidebar")}
              title={t("nav.collapseSidebar")}
              className="rail-toggle"
            >
              <PanelLeftClose className="rail-toggle-icon h-4 w-4" strokeWidth={1.75} />
            </button>
          )}
        </header>

        {/* ── L'INDEX ── Les sections sont numérotées comme un sommaire de
            terminal. La section active déploie ses pages : on voit toujours
            où l'on est et ce qui se trouve juste à côté. */}
        <nav className="rail-nav flex min-h-0 flex-1 flex-col" aria-label={t("nav.groupNavigate")}>
          <div className="rail-tree" ref={treeRef}>
            {MAIN_SECTIONS.map((section, i) => {
              const { labelKey, icon: Icon } = SECTION_META[section.id];
              const label = t(labelKey);
              const target = defaultPageOfSection(section.id);
              const isActive = activeSection === section.id;
              const children = pagesOfSection(section.id);
              const openSubnav = isActive && !collapsed && children.length > 1;
              const closingSubnav =
                !openSubnav && !collapsed && closing?.id === section.id ? closing : null;
              return (
                <div
                  key={section.id}
                  className="rail-section"
                  style={{ "--i": i } as CSSProperties}
                >
                  {renderEntry({
                    key: section.id,
                    label,
                    active: isActive,
                    target,
                    onActivate: () => setPage(target),
                    index: String(i + 1).padStart(2, "0"),
                    icon: <Icon className="rail-entry-icon" strokeWidth={1.75} />,
                  })}
                  {openSubnav && (
                    <div
                      key="rail-subnav-open"
                      className="rail-subnav"
                      role="group"
                      aria-label={label}
                    >
                      {children.map((child, j) => {
                        const childLabel = t(PAGE_META[child].labelKey);
                        const childActive = page === child;
                        return (
                          <button
                            key={child}
                            type="button"
                            onClick={() => setPage(child)}
                            onPointerEnter={() => preloadPage(child)}
                            onFocus={() => preloadPage(child)}
                            aria-current={childActive ? "page" : undefined}
                            className={cn("rail-subentry", childActive && "rail-subentry-active")}
                            style={{ "--j": j } as CSSProperties}
                          >
                            <span className="rail-subentry-dot" aria-hidden="true" />
                            <span className="rail-subentry-label truncate">{childLabel}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                  {closingSubnav && (
                    <div
                      key={`rail-subnav-close-${closingSubnav.nonce}`}
                      className="rail-subnav rail-subnav-closing"
                      aria-hidden="true"
                    >
                      {closingSubnav.children.map((child) => (
                        <div key={child} className="rail-subentry">
                          <span className="rail-subentry-dot" />
                          <span className="rail-subentry-label truncate">
                            {t(PAGE_META[child].labelKey)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* ── UTILITAIRES ── Boîte de réception et réglages restent en bas
              de l'index, derrière un filet, comme les commandes système. */}
          <div className="rail-utility mt-auto">
            {renderEntry({
              key: "inbox",
              label: t("nav.inbox"),
              active: page === "inbox",
              target: "inbox",
              onActivate: () => setPage("inbox"),
              icon: <Bell className="rail-entry-icon" strokeWidth={1.75} />,
              badge:
                unread > 0 ? (
                  <span className="rail-entry-badge tv-num" role="status">
                    {badgeLabel(unread)}
                  </span>
                ) : undefined,
            })}
            {renderEntry({
              key: "settings",
              label: t(settingsSection.labelKey),
              active: activeSection === "settings",
              target: settingsTarget,
              onActivate: () => setPage(settingsTarget),
              icon: <SettingsIcon className="rail-entry-icon" strokeWidth={1.75} />,
            })}
          </div>
        </nav>

        {/* ── LE PIED ── Compte et profil sur deux lignes sobres, sans cartes
            emboîtées. Plié, chaque ligne se réduit à son disque. */}
        {user && (
          <footer className={cn("rail-foot shrink-0", collapsed && "rail-foot-compact")}>
            <AccountSwitcher
              variant="card"
              compact={collapsed}
              balance={(activeAccount?.startingBalance ?? 0) + totalPnl}
            />
            {collapsed ? (
              <>
                <button
                  type="button"
                  onClick={() => setMenuOpen(true)}
                  aria-label={t("nav.myAccount")}
                  title={t("nav.myAccount")}
                  className="rail-me-disc"
                >
                  {user.name.charAt(0).toUpperCase()}
                </button>
                <button
                  type="button"
                  onClick={toggleCollapsed}
                  aria-expanded="false"
                  aria-label={t("nav.expandSidebar")}
                  title={t("nav.expandSidebar")}
                  className="rail-collapse"
                >
                  <PanelLeftOpen className="rail-collapse-icon h-4 w-4" strokeWidth={1.75} />
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setMenuOpen(true)}
                aria-label={t("nav.myAccount")}
                className="rail-me"
              >
                <span className="rail-me-disc" aria-hidden="true">
                  {user.name.charAt(0).toUpperCase()}
                </span>
                <span className="min-w-0 flex-1 text-left">
                  <span className="block truncate text-[13px] font-medium leading-tight text-white">
                    {user.name}
                  </span>
                  <span className="mt-0.5 block truncate text-[11px] leading-tight text-slate-500">
                    {user.email}
                  </span>
                </span>
                <MoreHorizontal className="h-4 w-4 shrink-0 text-slate-600" aria-hidden="true" />
              </button>
            )}
          </footer>
        )}
      </div>

      {/* ── Menu compact : compte + déconnexion ── */}
      {user && (
        <Modal
          open={menuOpen}
          onClose={() => setMenuOpen(false)}
          wrapperClassName="z-[var(--tv-z-modal)] md:items-center md:justify-center"
          className="md:max-w-xs"
        >
          <div className="flex items-center gap-3 border-b border-white/[0.06] px-5 py-4">
            <div className="grid h-10 w-10 place-items-center rounded-2xl bg-[rgb(var(--tv-accent-rgb)/0.14)] text-sm font-bold text-[var(--tv-highlight)]">
              {user.name.charAt(0).toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-bold text-white">{user.name}</div>
              <div className="truncate text-[11px] text-slate-500">{user.email}</div>
            </div>
          </div>
          <div className="space-y-1 p-3">
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setPage(settingsTarget);
              }}
              className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-slate-300 transition-colors hover:bg-white/[0.06]"
            >
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/[0.04]">
                <SettingsIcon className="h-3.5 w-3.5 text-slate-400" />
              </span>
              <span className="text-[13px] font-medium">{t("nav.settings")}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                logout();
              }}
              className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-red-400 transition-colors hover:bg-red-500/10"
            >
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-red-500/10">
                <LogOut className="h-3.5 w-3.5" />
              </span>
              <span className="text-[13px] font-medium">{t("common.signOut")}</span>
            </button>
          </div>
        </Modal>
      )}

      {typeof document !== "undefined" &&
        tip &&
        createPortal(
          <div
            className="rail-tip"
            style={{
              position: "fixed",
              top: tip.top,
              left: tip.left,
              transform: "translateY(-50%)",
              opacity: 1,
              zIndex: 100,
            }}
          >
            {tip.text}
          </div>,
          document.body,
        )}
    </aside>
  );
});
