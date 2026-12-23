import { useDocumentTitle } from "@/shared/documentTitle";
import { SITE_NAME } from "@/shared/seo";
import type { Page } from "../types";
import type { TKey } from "../i18n/translations";
import { PAGE_META } from "./navigation";

/** Le titre de l'onglet : « Journal · LUNEA ». */
export function pageTitle(page: Page, dict: Readonly<Record<TKey, string>>): string {
  return `${dict[PAGE_META[page].labelKey]} · ${SITE_NAME}`;
}

/** Le titre de l'onglet suit la page affichée et la langue du trader. */
export function usePageTitle(page: Page, t: (k: TKey) => string): void {
  useDocumentTitle(`${t(PAGE_META[page].labelKey)} · ${SITE_NAME}`);
}
