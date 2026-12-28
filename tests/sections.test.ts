import { expect, test } from "bun:test";
import {
  HIDDEN_PAGES,
  PAGES,
  SECTIONS,
  UNSECTIONED_PAGES,
  canonicalPage,
  type Page,
} from "../src/app/types";
import {
  DOCK_PAGES,
  DOCK_SECTIONS,
  MOBILE_PAGES,
  PAGE_KEYS,
  PAGE_META,
  SECTION_META,
  defaultPageOfSection,
  pagesOfSection,
  sectionForPage,
} from "../src/app/shell/navigation";

// Le regroupement en sections est une couche de PRÉSENTATION au-dessus de
// `PAGES`. Rien ne l'oblige, à l'exécution, à rester complet : ajouter une page
// à `PAGES` sans l'assigner produirait une page vivante mais inatteignable
// depuis la navigation — exactement le défaut silencieux que le commentaire de
// `types.ts` décrit déjà pour la recopie manuelle. D'où ces tests.

test("every page belongs to exactly one section", () => {
  const assigned = SECTIONS.flatMap((s) => [...s.pages]) as Page[];
  const expected = PAGES.filter((p) => !UNSECTIONED_PAGES.includes(p));
  expect([...assigned].sort()).toEqual([...expected].sort());
});

test("no page is assigned twice", () => {
  const assigned = SECTIONS.flatMap((s) => [...s.pages]);
  expect(new Set(assigned).size).toBe(assigned.length);
});

test("sectionForPage finds a section for every page except the unsectioned ones", () => {
  for (const page of PAGES) {
    const section = sectionForPage(page);
    if (UNSECTIONED_PAGES.includes(page)) expect(section).toBeNull();
    else expect(section).not.toBeNull();
  }
});

test("the default page of a section is its first page", () => {
  for (const section of SECTIONS) {
    expect(defaultPageOfSection(section.id)).toBe(section.pages[0]);
  }
});

test("every page and every section has a label and an icon", () => {
  for (const page of PAGES) {
    expect(PAGE_META[page].labelKey.length).toBeGreaterThan(0);
    expect(PAGE_META[page].icon).toBeDefined();
  }
  for (const section of SECTIONS) {
    expect(SECTION_META[section.id].labelKey.length).toBeGreaterThan(0);
    expect(SECTION_META[section.id].icon).toBeDefined();
  }
});

// D-036 — cinq entrées nommées ; chaque page est derrière l'une d'elles.
test("the bar has five entries, settings excluded", () => {
  expect([...DOCK_SECTIONS]).toEqual(["dashboard", "preparation", "journal", "analysis", "jarvis"]);
});

test("every visible page has a door in the bar", () => {
  const inAccountMenu: readonly Page[] = pagesOfSection("settings");
  for (const page of PAGES.filter((p) => !HIDDEN_PAGES.includes(p) && p !== "inbox")) {
    const section = sectionForPage(page);
    const inBar = section !== null && DOCK_SECTIONS.includes(section);
    expect(inBar || inAccountMenu.includes(page)).toBe(true);
  }
});

test("a merged page opens its host, at a real anchor", () => {
  expect(canonicalPage("seasonality")).toEqual({ page: "analytics", anchor: "seasonality" });
  for (const page of HIDDEN_PAGES) {
    const { page: host } = canonicalPage(page);
    if (host !== page) expect(HIDDEN_PAGES).not.toContain(host);
  }
});

test("each dock page has its own shortcut letter, never G", () => {
  const keys = DOCK_PAGES.map((p) => PAGE_KEYS[p]);
  for (const key of keys) expect(key).toMatch(/^[A-FH-Z]$/);
  expect(new Set(keys).size).toBe(keys.length);
});

test("phone shortcuts are dock pages", () => {
  for (const page of MOBILE_PAGES) expect(DOCK_PAGES).toContain(page);
});
