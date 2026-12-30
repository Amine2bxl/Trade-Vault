import { memo, useEffect, useMemo, useState } from "react";
import { radioKeys } from "@/shared/ui/radioKeys";
import { Bell, Eye, EyeOff, Plus } from "@/shared/ui/icons";
import { ExpandingSearch } from "@/shared/ui/ExpandingSearch";
import { cn } from "@/shared/ui/cn";
import { Button } from "@/shared/ui/Button";
import { TradeVaultSymbol } from "@/shared/ui/TradeVaultSymbol";
import "@/shared/ui/liquid-glass.css";
import type { Page } from "../types";
import { HIDDEN_PAGES, PAGES, SECTIONS } from "../types";
import { PAGE_META, SECTION_META } from "./navigation";
import { preloadPage } from "./pageModules";
import { useAuth } from "../contexts/AuthContext";
import { useT } from "../i18n/LanguageContext";
import { useUnreadCount } from "../features/inbox/useUnreadCount";
import { badgeLabel } from "@/modules/notifications";
import {
  currencySymbol,
  setFiguresHidden,
  setMoneyUnit,
  useCurrency,
  useFiguresHidden,
  useMoneyUnit,
  type MoneyUnit,
} from "@/shared/currency";
import { JarvisMark } from "@/shared/ui/JarvisMark";
import AccountSwitcher from "./AccountSwitcher";
import TopAccount from "./TopAccount";
import TopNavDock from "./TopNavDock";
import ScenePicker from "./ScenePicker";
import "./TopAccount.css";

interface TopNavProps {
  page: Page;
  setPage: (p: Page) => void;
}

/** Bascule SANS rechargement : la page se redessine d'un coup (l'App la
 *  remonte sur la nouvelle clé), sans rejouer ses entrées animées. */
function swapInstantly(apply: () => void) {
  const root = document.documentElement;
  root.classList.add("tv-swap");
  apply();
  window.setTimeout(() => root.classList.remove("tv-swap"), 420);
}

/* LA BARRE DU HAUT - dépouillée.
   Gauche : la marque et la bascule % / devise. Centre : le dock de toutes
   les pages (D-030). Droite :
   recherche, chiffres masqués, boîte de réception, l'action unique et le
   compte (qui porte Réglages, Apparence et Profil).

   Téléphone : la même barre, et la SEULE. Le compte actif prend la place du
   mot TradeVault et de la bascule, Jarvis rejoint les outils ; Réglages, Apparence
   et Profil sont dans le menu de l'avatar. Deux barres se superposaient,
   chacune avec sa cloche.

   Retirés : les deux panneaux « Séance » et « Marché » (leurs pages vivent
   déjà dans les espaces Préparation et Analyse), le bouton Apparence (dans le
   menu du compte) et les raccourcis en double. Moins de portes, toutes les
   pages restent à un survol ou un ⌘K. */
export default memo(function TopNav({ page, setPage }: TopNavProps) {
  const { t } = useT();
  const { user } = useAuth();
  const unread = useUnreadCount(user?.id);
  const unit = useMoneyUnit();
  useCurrency();
  const symbol = currencySymbol();
  const hideFigures = useFiguresHidden();
  // Loupe ouverte : le dock s'efface en douceur pour laisser le champ seul
  // (D-050) - plus de texte de navigation sous le champ.
  const [searchOpen, setSearchOpen] = useState(false);

  useEffect(() => {
    document.documentElement.dataset.hideFigures = hideFigures ? "true" : "";
  }, [hideFigures]);

  const pick = (p: Page) => {
    preloadPage(p);
    setPage(p);
  };

  // Les pages proposées par la loupe : toutes les destinations visibles,
  // rangées sous leur section (D-052).
  const searchItems = useMemo(
    () =>
      PAGES.filter((p) => !HIDDEN_PAGES.includes(p)).map((p) => {
        const Icon = PAGE_META[p].icon;
        const section = SECTIONS.find((s) => (s.pages as readonly Page[]).includes(p));
        return {
          id: p,
          title: t(PAGE_META[p].labelKey),
          group: section ? t(SECTION_META[section.id].labelKey) : undefined,
          keywords: [p],
          icon: <Icon className="h-[15px] w-[15px]" strokeWidth={1.8} aria-hidden />,
        };
      }),
    [t],
  );
  // Les six premières pages, à plat, montrées dès l'ouverture du champ.
  const suggestionItems = useMemo(
    () => searchItems.slice(0, 6).map((item) => ({ ...item, group: undefined })),
    [searchItems],
  );

  // Tous les écrans lisent `formatMoney` : la page est remontée sur la
  // nouvelle unité (ou le masque) d'un seul geste - plus de rechargement.
  const changeUnit = (next: MoneyUnit) => {
    if (next === unit) return;
    swapInstantly(() => setMoneyUnit(next));
  };

  const toggleFigures = () => swapInstantly(() => setFiguresHidden(!hideFigures));

  return (
    <header
      className={cn(
        "top-nav relative z-[var(--tv-z-nav)] shrink-0",
        searchOpen && "top-nav-searching",
      )}
    >
      <div className="top-nav-wrap tv-frame flex h-[50px] items-center gap-3 md:h-[54px]">
        <div className="top-nav-start">
          <button
            type="button"
            onClick={() => pick("dashboard")}
            aria-label="TradeVault"
            className="top-nav-brand"
          >
            <TradeVaultSymbol className="h-[30px] w-[30px]" />
            <span className="top-nav-wordmark">TradeVault</span>
          </button>
          <div className="top-nav-phone-account">
            <AccountSwitcher variant="pill" compact />
          </div>
          <div
            className="top-nav-scope"
            role="radiogroup"
            onKeyDown={radioKeys}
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
            {page !== "insights" && (
              <button
                type="button"
                className="top-nav-tool top-nav-tool-phone"
                aria-label={t("assistant.open")}
                title={t("assistant.open")}
                onClick={() => window.dispatchEvent(new CustomEvent("tv:open-jarvis"))}
              >
                <JarvisMark className="h-[17px] w-[17px]" />
              </button>
            )}
            <ExpandingSearch
              label={t("nav.search")}
              placeholder={t("nav.search")}
              anchor="end"
              expandedWidth={400}
              suggestions={suggestionItems}
              suggestionsLabel={t("nav.groupNavigate")}
              items={searchItems}
              onExpandedChange={setSearchOpen}
              onSelect={(item) => pick(item.id as Page)}
            />
            <button
              type="button"
              className={cn("top-nav-tool top-nav-tool-opt", hideFigures && "top-nav-tool-on")}
              aria-label={hideFigures ? t("nav.showFigures") : t("nav.hideFigures")}
              title={hideFigures ? t("nav.showFigures") : t("nav.hideFigures")}
              aria-pressed={hideFigures}
              onClick={toggleFigures}
            >
              {hideFigures ? (
                <EyeOff className="h-[16px] w-[16px]" strokeWidth={1.9} aria-hidden />
              ) : (
                <Eye className="h-[16px] w-[16px]" strokeWidth={1.9} aria-hidden />
              )}
            </button>
            <ScenePicker onNavigate={pick} />
            <button
              type="button"
              className={cn("top-nav-tool", page === "inbox" && "top-nav-tool-on")}
              aria-label={unread > 0 ? `${t("nav.inbox")} (${badgeLabel(unread)})` : t("nav.inbox")}
              title={t("nav.inbox")}
              aria-current={page === "inbox" ? "page" : undefined}
              onClick={() => pick("inbox")}
            >
              <Bell className="h-[16px] w-[16px]" strokeWidth={1.9} aria-hidden />
              {unread > 0 && (
                <span className="top-nav-badge tv-num" aria-hidden>
                  {badgeLabel(unread)}
                </span>
              )}
            </button>
          </div>

          <Button
            variant="primary"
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
