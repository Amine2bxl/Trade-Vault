import type { PositionSnapshot } from "../../../src/modules/platforms/types";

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
}
