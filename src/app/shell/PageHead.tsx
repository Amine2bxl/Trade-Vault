import type { ReactNode } from "react";
import type { Page } from "../types";
import { cn } from "@/shared/ui/cn";
import { PAGE_WIDTH } from "@/shared/ui/tokens";
import MobileActions from "./MobileActions";
import { AmbientField } from "@/shared/ui/AmbientField";
import { PAGE_META, SECTION_META, pagesOfSection, sectionForPage } from "./navigation";
import { preloadPage } from "./pageModules";
import type { TKey } from "../i18n/translations";
import { useT } from "../i18n/LanguageContext";

/**
 * L'EN-TÊTE DE PAGE — une barre d'application, pas un titre de site.
 *
 * Le grand titre (« Analysis ») a disparu : il répétait l'onglet actif du
 * rail, le sélecteur de vue (« Analysis ▾ ») et parfois le titre de la carte
 * juste dessous — trois fois le même mot avant le premier chiffre. Le nom de
 * la page reste dans le document pour les lecteurs d'écran (`sr-only`).
 *
 *   • téléphone — une barre d'app : le compte actif à gauche, Jarvis, la
 *     cloche et les réglages à droite ; dessous, le sélecteur de vue et les
 *     actions de la page ;
 *   • bureau — une seule rangée : les onglets de la section (ou la ligne
 *     d'état de la page) à gauche, les actions à droite. Le rail porte déjà
 *     le compte, la cloche et les réglages.
 *
 * ══ LA COUPE ORBITA (2026-12-20) ══
 * Le titre revient, visible, à la manière d'Orbita : le nom de la page en
 * 26 px demi-gras serré, une phrase qui dit ce que la page donne au trader,
 * les actions à droite. La barre du haut n'affiche plus que des icônes et le
 * nom de la page active : le titre ne répète donc plus rien. Le tableau de
 * bord garde son chiffre héros pour titre (le nom reste lu par les lecteurs
 * d'écran).
 */

/** La phrase de chaque page : ce qu'elle donne, jamais comment. */
const PAGE_DESC: Partial<Record<Page, TKey>> = {
  inbox: "page.desc.inbox",
  journal: "page.desc.journal",
  checklist: "page.desc.checklist",
  calendar: "page.desc.calendar",
  library: "page.desc.library",
  analytics: "page.desc.analytics",
  mistakes: "page.desc.mistakes",
  missed: "page.desc.missed",
  insights: "page.desc.insights",
  profile: "page.desc.profile",
  news: "page.desc.news",
  seasonality: "page.desc.seasonality",
  calculator: "page.desc.calculator",
  settings: "page.desc.settings",
  reports: "page.desc.reports",
  goals: "page.desc.goals",
  tradingplan: "page.desc.tradingplan",
  appearance: "page.desc.appearance",
  subscription: "page.desc.subscription",
  montecarlo: "page.desc.montecarlo",
  brokers: "page.desc.brokers",
};

/** Le nom court de chaque vue, dans les onglets d'un espace. */
const TAB_LABEL: Partial<Record<Page, TKey>> = {
  checklist: "space.tab.checklist",
  tradingplan: "space.tab.tradingplan",
  goals: "space.tab.goals",
  news: "space.tab.news",
  seasonality: "space.tab.seasonality",
  calculator: "space.tab.calculator",
  journal: "space.tab.journal",
  calendar: "space.tab.calendar",
  library: "space.tab.library",
  missed: "space.tab.missed",
  analytics: "space.tab.analytics",
  mistakes: "space.tab.mistakes",
  reports: "space.tab.reports",
  montecarlo: "space.tab.montecarlo",
  settings: "space.tab.settings",
  profile: "space.tab.profile",
  appearance: "space.tab.appearance",
  subscription: "space.tab.subscription",
};

/**
 * LES VUES D'UN ESPACE — une piste en pilule, comme les sélecteurs d'Orbita
 * (« Liste · Jours · Mois »). Ce sont des liens entre pages (chaque vue garde
 * son adresse) : `aria-current`, pas un `tablist`. Sur téléphone la piste
 * défile à l'horizontale ; c'est la seule porte vers ces vues sur mobile.
 */
function SpaceTabs({
  page,
  pages,
  label,
  setPage,
}: {
  page: Page;
  pages: readonly Page[];
  label: string;
  setPage: (page: Page) => void;
}) {
  const { t } = useT();
  return (
    <nav className="space-tabs" aria-label={label}>
      {pages.map((view) => {
        const active = view === page;
        const key = TAB_LABEL[view] ?? PAGE_META[view].labelKey;
        return (
          <button
            key={view}
            type="button"
            className={cn("space-tab", active && "space-tab-on")}
            aria-current={active ? "page" : undefined}
            onPointerEnter={() => preloadPage(view)}
            onFocus={() => preloadPage(view)}
            onClick={() => setPage(view)}
          >
            {t(key)}
          </button>
        );
      })}
    </nav>
  );
}

/** Pages dont le titre reste réservé aux lecteurs d'écran. */
const QUIET_TITLE = new Set<Page>(["dashboard"]);
export default function PageHead({
  page,
  setPage,
  actions,
  lead,
}: {
  page: Page;
  setPage: (page: Page) => void;
  actions: ReactNode;
  lead: ReactNode;
}) {
  const { t } = useT();
  const section = sectionForPage(page);
  const views = section ? pagesOfSection(section) : [];
  const multi = section !== null && views.length > 1;
  // Un espace à plusieurs vues porte le nom de l'espace ; la phrase dit ce
  // que la vue ouverte donne.
  const title = t(multi ? SECTION_META[section].labelKey : PAGE_META[page].labelKey);
  const descKey = PAGE_DESC[page];
  const quiet = QUIET_TITLE.has(page);

  return (
    <>
      {/* Le champ d'ambiance est un frère de l'en-tête, donc un enfant direct
          de <main> (contexte d'empilement z-0) : il se peint derrière tout le
          contenu — poussière d'argent et lumière. */}
      <AmbientField />
      <div className={cn("app-page-head mx-auto w-full px-4 pt-3 md:px-6 md:pt-5", PAGE_WIDTH)}>
        <MobileActions page={page} setPage={setPage} />
        <div className="app-page-titlebar">
          <div className="min-w-0 flex-1">
            <h1 className={quiet ? "sr-only" : "app-page-title"}>{title}</h1>
            {!quiet && descKey && <p className="app-page-desc">{t(descKey)}</p>}
          </div>
          {actions && <div className="app-page-actions">{actions}</div>}
        </div>
        {multi && <SpaceTabs page={page} pages={views} label={title} setPage={setPage} />}
        {lead && <div className="app-page-lead">{lead}</div>}
      </div>
    </>
  );
}
