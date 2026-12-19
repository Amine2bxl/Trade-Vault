import { memo, useEffect, useState } from "react";
import { Bell, Eye, Plus, Search } from "@/shared/ui/icons";
import { cn } from "@/shared/ui/cn";
import { Button } from "@/shared/ui/Button";
import { LuneaSymbol } from "@/shared/ui/LuneaSymbol";
import { useGlassFx } from "@/shared/ui/glassFx";
import "@/shared/ui/liquid-glass.css";
import type { Page } from "../types";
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

const HIDE_KEY = "tv.hide-figures";

/* LA BARRE DU HAUT — dépouillée.
   Gauche : la marque et la bascule % / devise. Centre : le dock des quatre
   espaces (survol = sous-pages, clic = page d'accueil de l'espace). Droite :
   recherche, chiffres masqués, boîte de réception, l'action unique et le
   compte (qui porte Réglages, Apparence et Profil).

   Retirés : les deux panneaux « Séance » et « Marché » (leurs pages vivent
   déjà dans les espaces Préparation et Analyse), le bouton Apparence (dans le
   menu du compte) et les raccourcis en double. Moins de portes, toutes les
   pages restent à un survol ou un ⌘K. */
export default memo(function TopNav({ page, setPage }: TopNavProps) {
  const { t } = useT();
  useGlassFx();
  const { user } = useAuth();
  const unread = useUnreadCount(user?.id);
  const unit = useMoneyUnit();
  useCurrency();
  const symbol = currencySymbol();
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

  const pick = (p: Page) => {
    preloadPage(p);
    setPage(p);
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
            onClick={() => pick("dashboard")}
            aria-label="LUNEA"
            className="top-nav-brand"
          >
            <LuneaSymbol className="h-[26px] w-[26px]" />
            <span className="top-nav-wordmark">LUNEA</span>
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
          <TopNavDock page={page} setPage={setPage} />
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
              className={cn("top-nav-tool", page === "inbox" && "top-nav-tool-on")}
              aria-label={t("nav.inbox")}
              title={t("nav.inbox")}
              aria-current={page === "inbox" ? "page" : undefined}
              onClick={() => pick("inbox")}
            >
              <Bell className="h-[16px] w-[16px]" strokeWidth={1.9} aria-hidden />
              {unread > 0 && (
                <span className="top-nav-badge tv-num" role="status">
                  {badgeLabel(unread)}
                </span>
              )}
            </button>
          </div>

          <Button
            variant="subtle"
            size="sm"
            className="top-nav-cta"
            aria-label={t("common.addTrade")}
            onClick={() => window.dispatchEvent(new CustomEvent("tv:new-trade"))}
          >
            <Plus className="h-4 w-4" strokeWidth={2.1} aria-hidden />
            <span className="top-nav-cta-label">{t("common.addTrade")}</span>
          </Button>

          <div className="top-nav-account">
            <TopAccount
              onNavigate={(p) => {
                pick(p);
              }}
            />
          </div>
        </div>
      </div>
    </header>
  );
});
