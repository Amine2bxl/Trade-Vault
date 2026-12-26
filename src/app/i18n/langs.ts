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
