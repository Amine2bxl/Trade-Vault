import type { PositionSnapshot } from "../../../src/modules/platforms/types";
import type { OrderEvent } from "../detector/parse";

/** Ce qu'un adaptateur observe : un relevé SANS révision (le registre la pose). */
export type Observation = Omit<PositionSnapshot, "revision">;

export type ExtensionMessage =
  /** Adaptateur → service worker : l'état d'une position. */
  | { type: "observation"; observation: Observation }
  /** Adaptateur → service worker : la liste COMPLÈTE des trades d'une séance. */
  | {
      type: "session_listing";
      platform: "alltra_optimizer";
      sessionId: string;
      externalIds: string[];
    }
  /** Pont TradeVault → service worker : échanger un code d'appairage. */
  | { type: "pair"; code: string }
  /** Pont TradeVault / fenêtre → service worker : l'état de l'appairage. */
  | { type: "status" }
  /** Fenêtre → service worker. */
  | { type: "popup_state" }
  /** Panneau → service worker : journal (50 derniers, un trade, ou un mois). */
  | { type: "journal"; id?: string; month?: string }
  /** Panneau → service worker : les comptes du trader, et le choix de l'un d'eux. */
  | { type: "accounts" }
  | { type: "set_account"; accountId: string }
  | {
      type: "review";
      review: {
        id: string;
        strategy: string;
        mistakes: string[];
        setupQuality: number;
        confidence: number;
        notes: string;
        planRespected: string | null;
        reason: string | null;
        /** Saisi seulement quand le stop n'a pas été lu sur la page. */
        risk?: number | null;
      };
    }
  /** Détecteur générique → service worker. */
  | { type: "order_event"; event: OrderEvent; clockAt: string | null }
  | { type: "site_config" }
  /** Fenêtre → service worker : sites de backtest activés. */
  | { type: "activate_site"; origin: string; timeZone: string; tabId: number | null }
  | { type: "deactivate_site"; origin: string }
  | { type: "set_site_timezone"; origin: string; timeZone: string }
  | { type: "pick_clock"; origin: string; tabId: number }
  | { type: "retry" }
  | { type: "disconnect" };

export interface PairingInfo {
  token: string;
  tokenExpiresAt: string;
  apiBase: string;
  platform: string;
  account: { id: string; name: string; type: string } | null;
  pairedAt: string;
}

/** L'état public de l'appairage — JAMAIS le jeton. */
export interface PairingStatus {
  paired: boolean;
  version: string;
  accountId: string | null;
  accountName: string | null;
  apiBase: string | null;
  authError: string | null;
  /** Sites de backtest activés (noms d'hôte) — jamais le jeton. */
  sites: string[];
}

/** Un site de backtest activé par le trader. */
export interface SiteConfig {
  timeZone: string;
  clockSelector: string | null;
  clockSample: string | null;
  activatedAt: string;
}
