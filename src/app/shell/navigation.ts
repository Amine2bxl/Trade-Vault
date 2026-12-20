import {
  BarChart3,
  Bell,
  BookOpen,
  Bot,
  CalendarRange,
  ClipboardCheck,
  CreditCard,
  Images,
  LayoutDashboard,
  Map,
  Newspaper,
  Palette,
  Calculator,
  Settings as SettingsIcon,
  User,
  Shuffle,
  Cable,
  TvCalendar,
  TvGoals,
  TvMissed,
  TvMistakes,
  TvReports,
} from "@/shared/ui/icons";
import { HIDDEN_PAGES, PAGES, SECTIONS, type Page, type SectionId } from "../types";
import type { TKey } from "../i18n/translations";

/**
 * Navigation — la seule source de vérité de toutes les surfaces de navigation.
 *
 * Barre latérale (desktop), barre du bas + en-tête (mobile), barre d'onglets de
 * section et palette de commandes dérivent TOUTES d'ici, donc elles ne peuvent
 * pas diverger.
 *
 * Deux niveaux, deux tables :
 *
 * - `PAGE_META` — un libellé et une icône par page. Le clé/valeur couvre
 *   `PAGES` en entier (`Record<Page, …>` : oublier une page ne compile pas).
 * - `SECTION_META` — idem pour les six sections déclarées dans `types.ts`.
 *
 * Les LIBELLÉS DE SECTION réutilisent les clés i18n des anciens groupes
 * (`nav.groupPreparation`, `nav.groupJournal`, `nav.groupAnalysis`) : ce sont
 * exactement les mêmes mots, et dix locales sur douze sont à 26 % de
 * couverture (`docs/ROADMAP.md` (traductions)) — inventer des clés neuves aurait ajouté du
 * texte non traduit là où du texte traduit existait déjà.
 */

export interface NavItem {
  id: Page;
  labelKey: TKey;
  icon: typeof LayoutDashboard;
}

/** Libellé + icône de CHAQUE page. `Record<Page, …>` = exhaustif à la compilation. */
export const PAGE_META: Record<Page, { labelKey: TKey; icon: typeof LayoutDashboard }> = {
  dashboard: { labelKey: "nav.dashboard", icon: LayoutDashboard },
  inbox: { labelKey: "nav.inbox", icon: Bell },
  journal: { labelKey: "nav.journal", icon: BookOpen },
  checklist: { labelKey: "nav.checklist", icon: ClipboardCheck },
  calendar: { labelKey: "nav.calendar", icon: TvCalendar },
  library: { labelKey: "nav.library", icon: Images },
  analytics: { labelKey: "nav.analytics", icon: BarChart3 },
  mistakes: { labelKey: "nav.mistakes", icon: TvMistakes },
  missed: { labelKey: "nav.missed", icon: TvMissed },
  insights: { labelKey: "nav.jarvis", icon: Bot },
  profile: { labelKey: "nav.profile", icon: User },
  news: { labelKey: "nav.news", icon: Newspaper },
  seasonality: { labelKey: "nav.seasonality", icon: CalendarRange },
  calculator: { labelKey: "nav.calculator", icon: Calculator },
  settings: { labelKey: "nav.settings", icon: SettingsIcon },
  reports: { labelKey: "nav.reports", icon: TvReports },
  goals: { labelKey: "nav.goals", icon: TvGoals },
  tradingplan: { labelKey: "nav.tradingPlan", icon: Map },
  appearance: { labelKey: "nav.appearance", icon: Palette },
  subscription: { labelKey: "nav.subscription", icon: CreditCard },
  // Monte-Carlo portait `BarChart3`, la MÊME icône que « Analyse » et que la
  // section entière : trois entrées identiques dans une rangée de quatre. Le
  // tirage aléatoire de trajectoires se lit mieux en brassage.
  montecarlo: { labelKey: "nav.montecarlo", icon: Shuffle },
  brokers: { labelKey: "nav.brokers", icon: Cable },
};

/** La phrase de chaque page : ce qu'elle donne, jamais comment. */
export const PAGE_DESC: Partial<Record<Page, TKey>> = {
  dashboard: "page.desc.dashboard",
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

/**
 * Les raccourcis « G puis une lettre » (modèle Orbita) : une lettre par page
 * de la barre, lue dans le menu « Plus » et dans l'infobulle du dock.
 * `useGoShortcuts` les écoute ; une lettre ne sert qu'une fois (test).
 */
export const PAGE_KEYS: Partial<Record<Page, string>> = {
  dashboard: "D",
  checklist: "K",
  tradingplan: "P",
  goals: "O",
  news: "N",
  seasonality: "S",
  calculator: "U",
  journal: "J",
  calendar: "C",
  library: "B",
  missed: "M",
  analytics: "A",
  mistakes: "E",
  reports: "R",
  montecarlo: "T",
  insights: "I",
};

/** Libellé + icône de chaque section. */
export const SECTION_META: Record<SectionId, { labelKey: TKey; icon: typeof LayoutDashboard }> = {
  dashboard: { labelKey: "nav.dashboard", icon: LayoutDashboard },
  preparation: { labelKey: "nav.groupPreparation", icon: ClipboardCheck },
  journal: { labelKey: "nav.groupJournal", icon: BookOpen },
  analysis: { labelKey: "nav.groupAnalysis", icon: BarChart3 },
  jarvis: { labelKey: "nav.jarvis", icon: Bot },
  settings: { labelKey: "nav.settings", icon: SettingsIcon },
};

/** Un item de navigation complet pour une page. */
export function navItem(id: Page): NavItem {
  return { id, ...PAGE_META[id] };
}

/** La section qui contient cette page — `null` pour `inbox`, qui n'en a pas. */
export function sectionForPage(page: Page): SectionId | null {
  const found = SECTIONS.find((s) => (s.pages as readonly Page[]).includes(page));
  return found ? found.id : null;
}

/** Les pages d'une section, dans l'ordre d'affichage des onglets. */
export function pagesOfSection(id: SectionId): readonly Page[] {
  return SECTIONS.find((s) => s.id === id)!.pages;
}

/** La page d'accueil d'une section — `pages[0]`, jamais un second champ. */
export function defaultPageOfSection(id: SectionId): Page {
  return pagesOfSection(id)[0];
}

/**
 * Sections de la barre du bas mobile, autour du bouton d'ajout :
 * Accueil · Préparation · [+] · Journal · Analyse. Pas de menu « Plus » : les
 * sous-pages d'une section se parcourent par ses onglets, dans la page.
 */
export const MOBILE_SECTIONS: SectionId[] = ["dashboard", "preparation", "journal", "analysis"];

/** Liste plate (ordre produit) — utilisée par la palette de commandes. */
export const NAV_ITEMS: NavItem[] = PAGES.filter((p) => !HIDDEN_PAGES.includes(p)).map(navItem);
