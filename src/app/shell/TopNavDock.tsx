import { useCallback } from "react";
import { cn } from "@/shared/ui/cn";
import { SECTIONS, type Page } from "../types";
import { SECTION_META, defaultPageOfSection, sectionForPage } from "./navigation";
import { preloadPage } from "./pageModules";
import { useT } from "../i18n/LanguageContext";

const DOCK_SECTIONS = SECTIONS.filter((s) => s.id !== "settings");

/**
 * LE DOCK DE LA BARRE DU HAUT — cinq espaces, cinq portes (modèle Orbita).
 *
 * Une icône par espace ; l'espace actif affiche son nom. Plus de menu au
 * survol : il ouvrait des listes par accident et cachait dix-huit pages
 * derrière quatre boutons — sur mobile, ces pages n'avaient même plus de
 * porte. Les vues d'un espace sont maintenant des onglets en pilule sous le
 * titre de la page (`PageHead` → `SpaceTabs`) : une destination, une porte,
 * et tout ce qui la concerne au même endroit.
 */
export default function TopNavDock({ page, setPage }: { page: Page; setPage: (p: Page) => void }) {
  const { t } = useT();
  const activeSection = sectionForPage(page);

  const go = useCallback(
    (target: Page) => {
      preloadPage(target);
      setPage(target);
    },
    [setPage],
  );

  return (
    <nav className="top-nav-dock" aria-label={t("nav.groupNavigate")}>
      {DOCK_SECTIONS.map((section) => {
        const meta = SECTION_META[section.id];
        const Icon = meta.icon;
        const label = t(meta.labelKey);
        const active = activeSection === section.id;
        const target = defaultPageOfSection(section.id);
        return (
          <button
            key={section.id}
            type="button"
            className={cn("top-nav-dock-item", active && "top-nav-dock-item-on")}
            aria-label={label}
            title={label}
            aria-current={active ? "page" : undefined}
            onPointerEnter={() => preloadPage(target)}
            onFocus={() => preloadPage(target)}
            onClick={() => go(target)}
          >
            <Icon className="h-[17px] w-[17px]" strokeWidth={1.8} aria-hidden />
            {/* Libellé toujours rendu : la feuille le masque pour les espaces
                inactifs (`liquid-glass.css`). */}
            <span className="top-nav-dock-label">{label}</span>
          </button>
        );
      })}
    </nav>
  );
}
