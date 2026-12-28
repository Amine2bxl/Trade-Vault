/**
 * LES NOMS DE JOURS — une seule fonction pour toute l'application.
 *
 * Chaque page refaisait sa semaine de référence (« le 2 janvier 2023 est un
 * lundi »). La Saisonnalité partait d'un lundi en comptant comme `getDay()`,
 * qui part du dimanche : les résultats du mardi s'affichaient sous
 * « mercredi ». Ici l'indice est celui de `Date.getDay()` — 0 = dimanche — et
 * le calcul se fait en UTC, donc le fuseau du trader ne peut pas le décaler.
 */
export type WeekdayStyle = "long" | "short" | "narrow";

/** Le 1er janvier 2023 est un dimanche. */
const REFERENCE_SUNDAY = Date.UTC(2023, 0, 1);
const DAY_MS = 86_400_000;

/** Les sept noms, indexés comme `Date.getDay()` : `[0]` est le dimanche. */
export function weekdayNames(locale: string, style: WeekdayStyle = "short"): string[] {
  const fmt = new Intl.DateTimeFormat(locale, { weekday: style, timeZone: "UTC" });
  return Array.from({ length: 7 }, (_, i) => fmt.format(new Date(REFERENCE_SUNDAY + i * DAY_MS)));
}

/** Les mêmes noms, du lundi au dimanche — pour une grille de calendrier. */
export function weekdayNamesFromMonday(locale: string, style: WeekdayStyle = "short"): string[] {
  const [sunday, ...rest] = weekdayNames(locale, style);
  return [...rest, sunday];
}

/** Le nom complet d'un jour ISO (« 1 » = lundi … « 7 » = dimanche), avec sa
 *  majuscule : la clé des regroupements par jour (`analyticsInsights`). */
export function isoDayName(locale: string, key: string): string {
  const name = weekdayNames(locale, "long")[Number(key) % 7];
  return name.charAt(0).toUpperCase() + name.slice(1);
}
