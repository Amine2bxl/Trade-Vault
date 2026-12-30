import { useEffect, useRef, type ReactNode } from "react";
import type { Page } from "../types";
import { cn } from "@/shared/ui/cn";
import { PAGE_WIDTH } from "@/shared/ui/tokens";
import { AmbientField } from "@/shared/ui/AmbientField";
import { PAGE_META, SECTION_META, pagesOfSection, sectionForPage } from "./navigation";
import { preloadPage } from "./pageModules";
import { useT } from "../i18n/LanguageContext";

/**
 * L'EN-TÊTE DE PAGE - le nom de la page, ses actions, et les pages de son
 * espace (D-036).
 *
 * La barre du haut ouvre un espace ; cette rangée passe d'une de ses pages à
 * l'autre, sur bureau comme sur téléphone. Un espace d'une seule page n'en a
 * pas. Aucune phrase sous le titre. Le tableau de bord garde son chiffre héros
 * pour titre ; son nom reste lu par les lecteurs d'écran.
 */

/** Pages dont le titre reste réservé aux lecteurs d'écran. */
const QUIET_TITLE = new Set<Page>(["dashboard", "insights"]);
export default function PageHead({
  page,
  setPage,
  actions,
  lead,
}: {
  page: Page;
  setPage: (p: Page) => void;
  actions: ReactNode;
  lead: ReactNode;
}) {
  const { t } = useT();
  const title = t(PAGE_META[page].labelKey);
  const quiet = QUIET_TITLE.has(page);

  return (
    <>
      {/* Le champ d'ambiance est un frère de l'en-tête, donc un enfant direct
          de <main> (contexte d'empilement z-0) : il se peint derrière tout le
          contenu - poussière d'argent et lumière. */}
      <AmbientField />
      <div className={cn("app-page-head w-full pt-3 md:pt-5", PAGE_WIDTH)}>
        <div className="app-page-titlebar">
          <div className="min-w-0 flex-1">
            <h1 className={quiet ? "sr-only" : "app-page-title"}>{title}</h1>
          </div>
          {actions && <div className="app-page-actions">{actions}</div>}
        </div>
        <SectionPages page={page} setPage={setPage} />
        {lead && <div className="app-page-lead">{lead}</div>}
      </div>
    </>
  );
}

/** Les pages de l'espace ouvert. Des liens de navigation, pas des onglets. */
function SectionPages({ page, setPage }: { page: Page; setPage: (p: Page) => void }) {
  const { t } = useT();
  const section = sectionForPage(page);
  const pages = section ? pagesOfSection(section) : [];
  const rowRef = useRef<HTMLElement>(null);

  // Sur téléphone la rangée défile : la page ouverte reste visible.
  useEffect(() => {
    const row = rowRef.current;
    const on = row?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!row || !on) return;
    row.scrollLeft = on.offsetLeft - (row.clientWidth - on.offsetWidth) / 2;
  }, [page]);

  if (!section || pages.length < 2) return null;
  return (
    <nav
      ref={rowRef}
      className="tv-subnav app-section-pages"
      aria-label={t(SECTION_META[section].labelKey)}
    >
      {pages.map((id) => (
        <button
          key={id}
          type="button"
          aria-current={id === page ? "page" : undefined}
          className={cn("tv-subnav-item", id === page && "tv-subnav-item-active")}
          onPointerEnter={() => preloadPage(id)}
          onFocus={() => preloadPage(id)}
          onClick={() => setPage(id)}
        >
          {t(PAGE_META[id].labelKey)}
        </button>
      ))}
    </nav>
  );
}
