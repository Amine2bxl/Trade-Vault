/**
 * Les langues de l'application, SANS le dictionnaire : une page publique qui
 * valide `tv.lang` n'a pas à télécharger 140 Ko de textes.
 */
export type Lang =
  | "en"
  | "es"
  | "pt"
  | "fr"
  | "de"
  | "it"
  | "nl"
  | "ru"
  | "zh"
  | "ja"
  | "ar"
  | "hi";

export const LANG_NAMES: Record<Lang, string> = {
  en: "English",
  es: "Español",
  pt: "Português",
  fr: "Français",
  de: "Deutsch",
  it: "Italiano",
  nl: "Nederlands",
  ru: "Русский",
  zh: "中文",
  ja: "日本語",
  ar: "العربية",
  hi: "हिन्दी",
};

/** Les langues traduites en entier. Les autres dictionnaires couvrent un
 *  douzième des textes : l'écran y mélangerait deux langues. */
const COMPLETE_LANGS: readonly Lang[] = ["en", "fr"];

/**
 * Les langues proposées : les complètes, plus celle déjà choisie par le trader
 * — son réglage n'est jamais changé à sa place.
 */
export function offeredLanguages(current: Lang): { value: Lang; label: string }[] {
  return (Object.keys(LANG_NAMES) as Lang[])
    .filter((code) => COMPLETE_LANGS.includes(code) || code === current)
    .map((code) => ({ value: code, label: LANG_NAMES[code] }));
}
