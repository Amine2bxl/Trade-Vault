/**
 * RENDRE UN VRAI ÉCRAN SUR LES DONNÉES DE `seed.mjs`.
 *
 * 2 437 tests passaient pendant que la Saisonnalité affichait le mardi sous
 * « mercredi » et que l'objectif de 5 % valait 136 100 $ : ils vérifiaient les
 * calculs, jamais le texte lu par le trader. Ces outils rendent les composants
 * de l'application avec les vingt trades de la vérification L0, dont les
 * chiffres se recalculent à la main.
 */
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AuthContext } from "../../src/app/contexts/AuthContext";
import { LanguageCtx } from "../../src/app/i18n/LanguageContext";
import { en, type Lang } from "../../src/app/i18n/translations";
import fr from "../../src/app/i18n/locales/fr";
import { rowToTrade } from "../../src/app/store/trades";
import type { Trade } from "../../src/domain/trade";
import { seed } from "../../scripts/l0-ui-check/seed.mjs";

export const seedTrades: Trade[] = (seed.tables.trades as unknown[]).map((row) =>
  rowToTrade(row as Parameters<typeof rowToTrade>[0]),
);
export const seedProfile = seed.tables.profiles[0];

/** Le HTML d'un écran, dans la langue demandée. */
export function rendre(node: ReactNode, lang: "fr" | "en" = "en"): string {
  const dict = lang === "fr" ? (fr as Partial<typeof en>) : en;
  return renderToStaticMarkup(
    <LanguageCtx.Provider
      value={{
        lang: lang as Lang,
        setLang: () => {},
        t: (k) => dict[k] ?? en[k],
        langName: lang,
      }}
    >
      {/* Personne de connecté : l'écran ne lit que ce qu'on lui donne. */}
      <AuthContext.Provider value={{ user: null } as never}>{node}</AuthContext.Provider>
    </LanguageCtx.Provider>,
  );
}

/** Le texte seul, espaces ramenés à un seul : ce que le trader lit. */
export function texte(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#x27;/g, "'")
    .replace(/[\s\u00a0\u202f]+/g, " ")
    .trim();
}
