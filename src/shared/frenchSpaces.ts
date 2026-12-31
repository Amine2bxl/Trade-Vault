/**
 * LES ESPACES INSÉCABLES DU FRANÇAIS : « 1,8 % » ou « Pourquoi ? » ne se
 * coupent jamais en fin de ligne. Posées une fois, au chargement des textes,
 * pour que les dictionnaires restent tapés avec des espaces ordinaires.
 */
export function frenchSpaces(text: string): string {
  return text.replace(/ (?=[?!:;%€»](?:[\s.,)]|$))/g, "\u00a0").replace(/« /g, "«\u00a0");
}
