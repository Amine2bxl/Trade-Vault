import { useCallback, useState } from "react";
import { LayoutGrid, Plus } from "@/shared/ui/icons";
import { Sheet } from "@/shared/ui/Sheet";
import { SECTIONS, type Page } from "../types";
import { preloadPage } from "./pageModules";
import { MOBILE_PAGES, PAGE_META, SECTION_META } from "./navigation";
import { cn } from "@/shared/ui/cn";
import { useT } from "../i18n/LanguageContext";
import { useAuth } from "../contexts/AuthContext";
import { useHasTradeDraft } from "../utils/persistence";

interface MobileNavProps {
  page: Page;
  setPage: (p: Page) => void;
  onAddTrade: () => void;
}

/**
 * LA BARRE DU BAS — Accueil · Journal · [+] · Statistiques · Menu.
 *
 * « Menu » ouvre toutes les pages, groupées par moment de la séance : aucune
 * page n'est cachée derrière un onglet. Il s'allume quand la page ouverte n'a
 * pas son raccourci dans la barre.
 *
 * LIQUID — une barre SOLIDE (verre presque opaque) : l'onglet actif est une
 * tuile sombre, icône à l'accent ; l'ajout est un carré adouci plein, au
 * centre exact, icône blanche. Styles : `.bottom-nav*` dans styles.css.
 */
export default function MobileNav({ page, setPage, onAddTrade }: MobileNavProps) {
  const { t } = useT();
  const { user } = useAuth();
  const hasDraft = useHasTradeDraft(user?.id);

  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = useCallback(() => setMenuOpen(false), []);

  const tab = (id: Page) => {
    const { labelKey, icon: Icon } = PAGE_META[id];
    const active = page === id;
    return (
      <button
        key={id}
        type="button"
        onClick={() => setPage(id)}
        // Le doigt touche l'écran avant que le clic ne se déclenche : le chunk
        // part dès ce premier contact.
        onTouchStart={() => preloadPage(id)}
        aria-current={active ? "page" : undefined}
        className={cn("bottom-nav-item", active && "bottom-nav-item-on")}
      >
        <Icon className="h-[22px] w-[22px]" strokeWidth={active ? 2.1 : 1.8} aria-hidden />
        {/* Le tableau de bord lit « Accueil » ici — plus court. */}
        <span className="text-[11px] font-semibold leading-none">
          {id === "dashboard" ? t("nav.home") : t(labelKey)}
        </span>
      </button>
    );
  };
  const inMenu = !MOBILE_PAGES.includes(page);

  return (
    <nav className="bottom-nav fixed bottom-0 left-0 right-0 z-[var(--tv-z-float)] lg:hidden">
      <div className="bottom-nav-shell">
        {/* 2 + bouton d'ajout + 2 = cinq colonnes. */}
        <div className="grid grid-cols-5 items-center gap-1 px-1.5 py-1.5">
          {MOBILE_PAGES.slice(0, 2).map(tab)}
          {/* L'AJOUT — le seul aplat d'accent de la barre, à la même hauteur
              que les onglets (pas surélevé, pas d'anneau ni de lueur). Sans
              libellé visible : le « + » plein se suffit, et `aria-label` le
              nomme pour les lecteurs d'écran. */}
          <button
            type="button"
            onClick={onAddTrade}
            aria-label={hasDraft ? t("trade.draftBadge") : t("common.addTrade")}
            className="flex min-h-[54px] items-center justify-center rounded-2xl"
          >
            <span className="bottom-nav-add relative">
              <Plus className="h-[22px] w-[22px]" strokeWidth={2.5} aria-hidden />
              {hasDraft && (
                <span className="absolute -right-1 -top-1 h-3 w-3 rounded-full border-2 border-[var(--tv-plate-1)] bg-amber-400" />
              )}
            </span>
          </button>
          {MOBILE_PAGES.slice(2).map(tab)}
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={menuOpen}
            className={cn("bottom-nav-item", (inMenu || menuOpen) && "bottom-nav-item-on")}
          >
            <LayoutGrid className="h-[22px] w-[22px]" strokeWidth={1.8} aria-hidden />
            <span className="text-[11px] font-semibold leading-none">{t("nav.menu")}</span>
          </button>
        </div>
      </div>
      <Sheet open={menuOpen} onClose={closeMenu} title={t("nav.menu")}>
        <div className="nav-menu">
          {SECTIONS.map((section) => (
            <section key={section.id} className="nav-menu-group">
              {section.pages.length > 1 && (
                <h3 className="nav-menu-title">{t(SECTION_META[section.id].labelKey)}</h3>
              )}
              <div className="nav-menu-grid">
                {section.pages.map((id) => {
                  const { labelKey, icon: Icon } = PAGE_META[id];
                  return (
                    <button
                      key={id}
                      type="button"
                      className="nav-menu-item"
                      aria-current={page === id ? "page" : undefined}
                      onTouchStart={() => preloadPage(id)}
                      onClick={() => {
                        closeMenu();
                        setPage(id);
                      }}
                    >
                      <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={1.8} aria-hidden />
                      <span className="min-w-0 truncate">{t(labelKey)}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      </Sheet>
    </nav>
  );
}
