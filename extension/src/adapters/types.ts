import type { OrderEvent } from "../detector/parse";

/**
 * LE CONTRAT D'UN ADAPTATEUR DE PLATEFORME.
 *
 * Un adaptateur lit la page d'UNE plateforme et rend des événements d'ordre
 * (`OrderEvent`) aussi structurés que la source le permet. Ordre de confiance
 * des sources : données natives de l'application > tableaux du DOM lus par
 * colonnes nommées > texte visible > OCR. Un adaptateur n'est « vérifié » que
 * s'il a été éprouvé sur la VRAIE plateforme — des pages de test ne suffisent
 * pas, et le panneau le dit.
 */

export type AdapterId = "alltra" | "tradingview" | "generic";

export interface AdapterContext {
  /** Fuseau d'affichage des heures de la plateforme. */
  timeZone: string;
}

export interface PlatformAdapter {
  id: AdapterId;
  label: string;
  /** Hôtes servis (le site ou un de ses sous-domaines). */
  hosts: readonly string[];
  /** Éprouvé sur la vraie plateforme ? (jamais vrai sur la foi de fixtures). */
  verified: boolean;
  /** Ce que l'adaptateur sait lire, pour le diagnostic. */
  reads: string;
  /**
   * Un tableau de la page est-il un relevé d'EXÉCUTIONS ? (refuse par exemple
   * les résultats d'une stratégie testée, qui ne sont pas des fills).
   */
  acceptsTable(headers: readonly string[]): boolean;
  /** Unité de temps du graphique, si l'adaptateur sait la lire. */
  timeframe?(doc: Document): string | null;
}

/** Ce que le content script remonte pour le diagnostic de la plateforme. */
export interface AdapterHealth {
  adapter: AdapterId;
  label: string;
  verified: boolean;
  /** Tableaux reconnus (colonnes nommées) sur la page. */
  tables: number;
  /** Tableaux écartés (ex. résultats de stratégie). */
  ignoredTables: number;
  rowEvents: number;
  textEvents: number;
  lastEventAt: number | null;
  clock: "set" | "unreadable" | "unset";
  /** Page principale ou iframe (le graphique d'une plateforme y vit souvent). */
  frame: "top" | "child";
  /** Racines fantômes ouvertes suivies (notifications rendues dans un Shadow DOM). */
  shadowRoots: number;
  /** Derniers textes VUS mais non reconnus : ce que la page affiche vraiment. */
  samples: string[];
}

export type AdapterEvent = OrderEvent;
