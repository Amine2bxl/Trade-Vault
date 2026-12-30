import { useCallback } from "react";
import { useT } from "@/app/i18n/LanguageContext";
import type { Lang } from "@/app/i18n/translations";
import { MAP_STRINGS_A, fillMapText, type MapKey, type MapStrings } from "./mistakeMapStrings";
import { MAP_STRINGS_B } from "./mistakeMapStringsMore";

/** Les 12 langues de l'app, sans exception. */
export const MISTAKE_MAP_STRINGS: Record<Lang, MapStrings> = {
  ...MAP_STRINGS_A,
  ...MAP_STRINGS_B,
};

/**
 * Le `t()` de la Mistake Map : suit la langue choisie dans l'app et retombe
 * sur l'anglais seulement si une clé manquait (ce que le typage interdit).
 */
export function useMistakeMapT(): (key: MapKey, vars?: Record<string, string | number>) => string {
  const { lang } = useT();
  return useCallback(
    (key, vars) => {
      const dict = MISTAKE_MAP_STRINGS[lang] ?? MISTAKE_MAP_STRINGS.en;
      return fillMapText(dict[key] ?? MISTAKE_MAP_STRINGS.en[key], vars);
    },
    [lang],
  );
}
