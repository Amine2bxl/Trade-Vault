import type { Page } from "@/app/types";
import { pathForPage } from "@/app/utils/pageUrl";
import { decodeFilter, encodeFilter, type UnifiedFilter } from "@/app/trading/tradeFilter";

/**
 * Deep-links TradeVault — le pont entre « un insight » et « la page filtrée ».
 *
 * Le filtre unifié (`tradeFilter`) est sérialisé dans un query param `?f=…`,
 * compatible avec le routing existant `/journal`, `/analytics`… (`pageUrl.ts`).
 * Aucun nouveau routing : on réutilise `pathForPage` + `URLSearchParams`.
 */

/** La partie `f=…` prête à être concaténée après le chemin. */
export function filterParam(filter: UnifiedFilter): string {
  const f = encodeFilter(filter);
  return f ? `f=${encodeURIComponent(f)}` : "";
}

/** Lit et décode le filtre depuis un `location.search` (tolérant). */
export function readFilterParam(search: string): UnifiedFilter {
  try {
    return decodeFilter(new URLSearchParams(search).get("f"));
  } catch {
    return {};
  }
}

/**
 * Deep-link d'un insight vers une page, filtrée sur les trades concernés.
 * Exemple : `insightDeepLink(["#182", "#185"], "journal")` → `/journal?f=trades%3D…`.
 */
export function insightDeepLink(affectedTrades: string[], page: Page): string {
  const f = affectedTrades.length ? filterParam({ trades: affectedTrades }) : "";
  return f ? `${pathForPage(page)}?${f}` : pathForPage(page);
}

/**
 * Deep-link générique vers une page, filtrée sur une dimension quelconque du
 * filtre unifié (jour de semaine, setup, erreur, session…). C'est ce qui permet
 * à Jarvis d'envoyer « voir tes trades du jeudi » ou « voir tes setups SMT ».
 */
export function filterDeepLink(page: Page, filter: UnifiedFilter): string {
  const f = filterParam(filter);
  return f ? `${pathForPage(page)}?${f}` : pathForPage(page);
}

/**
 * Lien vers UN trade (extension → app) : `?trade=<id>&account=<id>`. Le compte
 * est facultatif ; un identifiant vide ou démesuré n'ouvre rien.
 */
export function readTradeLink(search: string): { trade: string; account: string | null } | null {
  const q = new URLSearchParams(search);
  const trade = q.get("trade");
  if (!trade || trade.length > 64) return null;
  const account = q.get("account");
  return { trade, account: account && account.length <= 64 ? account : null };
}
