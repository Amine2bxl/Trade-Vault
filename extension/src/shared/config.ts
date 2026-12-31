/**
 * Ce que l'extension a le droit de faire, et avec qui.
 *
 * Les ORIGINES de l'application TradeVault sont les seules à qui l'extension
 * parle (appairage, API). Celles de développement ne sont acceptées que dans
 * le build de développement (`--dev`), qui les ajoute aussi au manifeste.
 */
export const APP_ORIGINS = ["https://tradevault.be", "https://www.tradevault.be"] as const;
export const DEV_APP_ORIGINS = ["http://localhost:8080", "http://localhost:4173"] as const;

/** Remplacé à la compilation par `scripts/build.ts`. */
declare const __TV_DEV__: boolean;
export const IS_DEV: boolean = typeof __TV_DEV__ !== "undefined" && __TV_DEV__;

export function isAppOrigin(origin: string | undefined | null): boolean {
  if (!origin) return false;
  if ((APP_ORIGINS as readonly string[]).includes(origin)) return true;
  return IS_DEV && (DEV_APP_ORIGINS as readonly string[]).includes(origin);
}

/**
 * ADAPTATEURS DÉDIÉS — un content script écrit pour UNE plateforme, qui
 * envoie des `observation` déjà structurées. Aucun n'est livré : les sites de
 * backtest passent par le DÉTECTEUR GÉNÉRIQUE (`content/detector.ts`), activé
 * site par site par le trader. Le registre ne sert plus qu'au test de pipeline.
 */
export interface AdapterDescriptor {
  platform: string;
  /** Origines dont les observations sont acceptées. */
  origins: readonly string[];
}

export const ADAPTERS: readonly AdapterDescriptor[] = [];

/** Le build de test du pipeline ajoute une source synthétique locale. */
declare const __TV_TEST_ADAPTER_ORIGIN__: string;
export const TEST_ADAPTER_ORIGIN: string | null =
  typeof __TV_TEST_ADAPTER_ORIGIN__ !== "undefined" ? __TV_TEST_ADAPTER_ORIGIN__ : null;

export function adapterFor(origin: string | undefined | null): AdapterDescriptor | null {
  if (!origin) return null;
  if (TEST_ADAPTER_ORIGIN && origin === TEST_ADAPTER_ORIGIN) {
    return { platform: "alltra_optimizer", origins: [TEST_ADAPTER_ORIGIN] };
  }
  return ADAPTERS.find((a) => a.origins.includes(origin)) ?? null;
}
