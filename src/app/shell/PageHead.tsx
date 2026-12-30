import { type ReactNode } from "react";
import type { Page } from "../types";
import { cn } from "@/shared/ui/cn";
import { PAGE_WIDTH } from "@/shared/ui/tokens";
import { AmbientField } from "@/shared/ui/AmbientField";
import { PAGE_META } from "./navigation";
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
        {lead && <div className="app-page-lead">{lead}</div>}
      </div>
    </>
  );
}

