import { memo, useEffect, useState } from "react";
import { Bell, Eye, Palette, PanelLeft, Plus, Search, Newspaper } from "@/shared/ui/icons";
import { cn } from "@/shared/ui/cn";
import logoSrc from "@/assets/tradevault-logo-128.png";
import type { Page } from "../types";
import { PAGE_META } from "./navigation";
import { preloadPage } from "./pageModules";
import { useAuth } from "../contexts/AuthContext";
import { useT } from "../i18n/LanguageContext";
import { useUnreadCount } from "../features/inbox/useUnreadCount";
import { badgeLabel } from "@/modules/notifications";
import {
  currencySymbol,
  setMoneyUnit,
  useCurrency,
  useMoneyUnit,
  type MoneyUnit,
} from "@/shared/currency";
import TopAccount from "./TopAccount";
import TopNavDock from "./TopNavDock";
import "./TopAccount.css";

interface TopNavProps {
  page: Page;
  setPage: (p: Page) => void;
}

/* Les pages du panneau « Séance » (préparation) et du panneau « Marché
   aujourd'hui ». Les libellés et icônes viennent de `PAGE_META`, source unique. */
const SESSION_PAGES: readonly Page[] = ["checklist", "calculator", "news", "tradingplan", "goals"];
const MARKET_PAGES: readonly Page[] = ["news", "calendar", "seasonality"];

function PanelLinks({
  pages,
  page,
  onPick,
}: {
  pages: readonly Page[];
  page: Page;
  onPick: (p: Page) => void;
}) {
  const { t } = useT();
  return (
    <div className="top-nav-pop-list">
      {pages.map((p) => {
        const Icon = PAGE_META[p].icon;
        const active = page === p;
        return (
          <button
            key={p}
            type="button"
            className={cn("top-nav-menu-item", active && "top-nav-menu-item-on")}
            aria-current={active ? "page" : undefined}
            onPointerEnter={() => preloadPage(p)}
            onFocus={() => preloadPage(p)}
            onClick={() => onPick(p)}
          >
            <Icon className="h-4 w-4" strokeWidth={1.75} aria-hidden />
            <span className="truncate">{t(PAGE_META[p].labelKey)}</span>
          </button>
        );
      })}
    </div>
  );
}

const HIDE_KEY = "tv.hide-figures";

/* LA BARRE DU HAUT — la structure d'Orbita : à gauche la marque et la bascule
   % / devise ; au centre la pastille « Séance », le dock d'icônes (la section
   active déplie son libellé, les sous-pages s'ouvrent au survol) et la
   pastille « Marché » ; à droite les outils (recherche, chiffres masqués,
   thèmes, boîte de réception), le CTA fin et le compte. */
export default memo(function TopNav({ page, setPage }: TopNavProps) {
  const { t } = useT();
  const { user } = useAuth();
  const unread = useUnreadCount(user?.id);
  const unit = useMoneyUnit();
  useCurrency();
  const symbol = currencySymbol();
  const [panel, setPanel] = useState<"session" | "market" | null>(null);
  const [hideFigures, setHideFigures] = useState(() => {
    if (typeof window === "undefined") return false;
    try {
      return window.localStorage.getItem(HIDE_KEY) === "1";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    document.documentElement.dataset.hideFigures = hideFigures ? "true" : "";
  }, [hideFigures]);

  useEffect(() => {
    if (!panel) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      if (!target) return;
      if (target.closest(".top-nav-pop")) return;
      if (target.closest(`[data-top-panel="${panel}"]`)) return;
      setPanel(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPanel(null);
    };
    document.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [panel]);

  const pick = (p: Page) => {
    preloadPage(p);
    setPage(p);
    setPanel(null);
  };

  const changeUnit = (next: MoneyUnit) => {
    if (next === unit) return;
    setMoneyUnit(next);
    // Tous les écrans lisent `formatMoney` : on recharge pour qu'ils passent
    // à la nouvelle unité d'un seul geste, sans état intermédiaire.
    window.location.reload();
  };

  const toggleFigures = () => {
    setHideFigures((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(HIDE_KEY, next ? "1" : "0");
      } catch {
        /* stockage indisponible : le masquage reste actif pour la session */
      }
      return next;
    });
  };

  return (
    <header className="top-nav relative z-[var(--tv-z-nav)] shrink-0">
      <div className="top-nav-wrap mx-auto flex h-[50px] max-w-[1440px] items-center gap-3 px-3 md:h-[54px] md:px-5">
        <div className="top-nav-start">
          <button
            type="button"
            onClick={() => setPage("dashboard")}
            aria-label="TradeVault"
            className="top-nav-brand"
          >
            <img
              src={logoSrc}
              alt=""
              width={26}
              height={26}
              className="h-[26px] w-[26px] object-contain"
            />
            <span className="top-nav-wordmark">TradeVault</span>
          </button>
          <div
            className="top-nav-scope"
            role="radiogroup"
            aria-label={t("common.viewMode")}
            title={t("common.viewMode")}
          >
            <button
              type="button"
              role="radio"
              aria-checked={unit === "percent"}
              tabIndex={unit === "percent" ? 0 : -1}
              className="top-nav-scope-btn"
              onClick={() => changeUnit("percent")}
            >
              %
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={unit === "money"}
              tabIndex={unit === "money" ? 0 : -1}
              className="top-nav-scope-btn"
              onClick={() => changeUnit("money")}
            >
              {symbol}
            </button>
          </div>
        </div>

        <div className="top-nav-center">
          <div className="top-nav-panel-wrap">
            <button
              type="button"
              data-top-panel="session"
              className="top-nav-panel-btn"
              aria-haspopup="dialog"
              aria-expanded={panel === "session"}
              aria-label={t("chk.planTitle")}
              onClick={() => setPanel((p) => (p === "session" ? null : "session"))}
            >
              <PanelLeft className="h-[15px] w-[15px]" strokeWidth={1.9} aria-hidden />
              <span>{t("chk.phaseLive")}</span>
              <span className="top-nav-panel-dot" aria-hidden="true" />
            </button>
            {panel === "session" && (
              <div
                className="top-nav-pop top-nav-pop-session"
                role="dialog"
                aria-label={t("chk.planTitle")}
              >
                <div className="top-nav-pop-head">
                  <span className="top-nav-pop-title">{t("chk.planTitle")}</span>
                  <span className="top-nav-pop-meta">{t("common.today")}</span>
                </div>
                <PanelLinks pages={SESSION_PAGES} page={page} onPick={pick} />
              </div>
            )}
          </div>

          <TopNavDock page={page} setPage={setPage} />

          <div className="top-nav-panel-wrap">
            <button
              type="button"
              data-top-panel="market"
              className="top-nav-panel-btn"
              aria-haspopup="dialog"
              aria-expanded={panel === "market"}
              aria-label={`${t("calc.market")} · ${t("news.today")}`}
              onClick={() => setPanel((p) => (p === "market" ? null : "market"))}
            >
              <Newspaper className="h-[15px] w-[15px]" strokeWidth={1.9} aria-hidden />
              <span>
                {t("calc.market")} · {t("news.today")}
              </span>
              <span className="top-nav-panel-dot" aria-hidden="true" />
            </button>
            {panel === "market" && (
              <div
                className="top-nav-pop top-nav-pop-market"
                role="dialog"
                aria-label={`${t("calc.market")} · ${t("news.today")}`}
              >
                <div className="top-nav-pop-head">
                  <span className="top-nav-pop-title">{t("calc.market")}</span>
                  <span className="top-nav-pop-meta">{t("news.today")}</span>
                </div>
                <PanelLinks pages={MARKET_PAGES} page={page} onPick={pick} />
              </div>
            )}
          </div>
        </div>

        <div className="top-nav-right">
          <div className="top-nav-tools">
            <button
              type="button"
              className="top-nav-tool"
              aria-label={t("nav.search")}
              title={t("nav.search")}
              onClick={() => window.dispatchEvent(new CustomEvent("tv:open-palette"))}
            >
              <Search className="h-[16px] w-[16px]" strokeWidth={1.9} aria-hidden />
            </button>
            <button
              type="button"
              className={cn("top-nav-tool top-nav-tool-opt", hideFigures && "top-nav-tool-on")}
              aria-label={t("common.viewMode")}
              title={t("common.viewMode")}
              aria-pressed={hideFigures}
              onClick={toggleFigures}
            >
              <Eye className="h-[16px] w-[16px]" strokeWidth={1.9} aria-hidden />
            </button>
            <button
              type="button"
              className={cn(
                "top-nav-tool top-nav-tool-opt",
                page === "appearance" && "top-nav-tool-on",
              )}
              aria-label={t("appearance.title")}
              title={t("appearance.title")}
              aria-current={page === "appearance" ? "page" : undefined}
              onClick={() => setPage("appearance")}
            >
              <Palette className="h-[16px] w-[16px]" strokeWidth={1.9} aria-hidden />
            </button>
            <button
              type="button"
              className={cn("top-nav-tool", page === "inbox" && "top-nav-tool-on")}
              aria-label={t("nav.inbox")}
              title={t("nav.inbox")}
              aria-current={page === "inbox" ? "page" : undefined}
              onClick={() => setPage("inbox")}
            >
              <Bell className="h-[16px] w-[16px]" strokeWidth={1.9} aria-hidden />
              {unread > 0 && (
                <span className="top-nav-badge tv-num" role="status">
                  {badgeLabel(unread)}
                </span>
              )}
            </button>
          </div>

          <button
            type="button"
            className="btn-primary top-nav-cta"
            aria-label={t("common.addTrade")}
            onClick={() => window.dispatchEvent(new CustomEvent("tv:new-trade"))}
          >
            <Plus className="h-4 w-4" strokeWidth={2.1} aria-hidden />
            <span className="top-nav-cta-label">{t("common.addTrade")}</span>
          </button>

          <div className="top-nav-account">
            <TopAccount
              onNavigate={(p) => {
                setPanel(null);
                setPage(p);
              }}
            />
          </div>
        </div>
      </div>
    </header>
  );
});
