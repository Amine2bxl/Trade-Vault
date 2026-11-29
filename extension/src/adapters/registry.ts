import type { AdapterId, PlatformAdapter } from "./types";

/**
 * LES ADAPTATEURS, et le choix de celui d'un site.
 *
 * ÉTAT HONNÊTE : aucun n'a pu être éprouvé sur la vraie plateforme depuis
 * l'environnement de développement (comptes connectés indisponibles ; voir
 * `docs/BACKTEST_SYNC.md` §0). `verified: false` le dit au trader dans le
 * panneau. Ils lisent tous les tableaux d'ordres par colonnes nommées
 * (`shared/columns.ts`) puis le texte des notifications ; chacun ajoute ce
 * qu'on sait de SA plateforme.
 */

/** Résultats d'une stratégie testée : des simulations, jamais des fills — sur aucune plateforme. */
const isStrategyReport = (headers: readonly string[]) =>
  headers.some((h) => STRATEGY_REPORT.test(h.trim()));

const STRATEGY_REPORT =
  /^(signal|trade #|trade no\.?|run-?up|drawdown|cumulative p&l|net profit)$/i;

const tradingview: PlatformAdapter = {
  id: "tradingview",
  label: "TradingView",
  hosts: ["tradingview.com"],
  verified: false,
  reads:
    "Paper Trading / Bar Replay : tableaux du gestionnaire de compte (ordres, historique) par colonnes, notifications d'exécution. Les résultats du Strategy Tester sont ignorés : ce sont des simulations de stratégie, pas des fills.",
  // « List of trades » du Strategy Tester : jamais une exécution du trader.
  acceptsTable: (headers) => !isStrategyReport(headers),
};

const alltra: PlatformAdapter = {
  id: "alltra",
  label: "Alltra Optimizer",
  hosts: ["alltra.app"],
  verified: false,
  reads:
    "Tableaux d'ordres et d'exécutions par colonnes nommées, notifications d'exécution, horloge du rejeu désignée par le trader.",
  acceptsTable: (headers) => !isStrategyReport(headers),
};

const generic: PlatformAdapter = {
  id: "generic",
  label: "Other backtest site",
  hosts: [],
  verified: false,
  reads: "Tableaux d'ordres par colonnes nommées et texte des notifications.",
  acceptsTable: (headers) => !isStrategyReport(headers),
};

export const ADAPTERS: readonly PlatformAdapter[] = [alltra, tradingview];

const servedBy = (host: string, h: string) => host === h || host.endsWith(`.${h}`);

/** L'adaptateur d'un nom d'hôte ; le générique pour tout autre site. */
export function adapterForHost(host: string): PlatformAdapter {
  return ADAPTERS.find((a) => a.hosts.some((h) => servedBy(host, h))) ?? generic;
}

export function adapterById(id: AdapterId): PlatformAdapter {
  return [...ADAPTERS, generic].find((a) => a.id === id) ?? generic;
}
