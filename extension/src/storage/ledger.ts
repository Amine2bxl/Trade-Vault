import {
  capturesFor,
  diffPosition,
  sameExecution,
  type LifecycleKind,
} from "../../../src/modules/platforms/lifecycle";
import { validateSnapshot } from "../../../src/modules/platforms/snapshot";
import type { IngestResult, PositionSnapshot } from "../../../src/modules/platforms/types";
import type { Observation } from "../shared/messages";

/**
 * LE REGISTRE DES POSITIONS — logique PURE, sans IndexedDB ni Chrome.
 *
 * Une entrée par position (séance + identifiant) : le dernier relevé accepté,
 * sa révision, et son état de synchronisation. La file d'envoi n'est pas une
 * liste à part : c'est l'ensemble des entrées dont la révision n'a pas encore
 * été accusée par le serveur. Rejouer la file (redémarrage du service worker,
 * coupure réseau, rechargement d'Alltra) renvoie donc le DERNIER état de
 * chaque position, une fois, et le serveur écarte tout ce qui est périmé.
 */

export type SyncState = "pending" | "synced" | "error";

export interface LedgerEntry {
  key: string;
  snapshot: PositionSnapshot;
  sync: SyncState;
  /** Dernière révision accusée par le serveur (−1 : aucune). */
  ackedRevision: number;
  attempts: number;
  /** Prochain essai (ms) ; `null` = attend une action (relecture, offre…). */
  nextAttemptAt: number | null;
  error: string | null;
  tradeId: string | null;
  lastEvent: LifecycleKind | null;
  updatedAt: number;
  /** Onglet du site : la confirmation « trade enregistré » s'y affiche. */
  tabId?: number | null;
}

export const entryKey = (sessionId: string, externalId: string) =>
  `${sessionId}\u0000${externalId}`;

/** Après autant d'échecs transitoires, plus de nouvel essai automatique. */
export const MAX_ATTEMPTS = 8;

/** 30 s, 1 min, 2 min… plafonné à 30 min. Déterministe : testable. */
export function backoffMs(attempts: number): number {
  return Math.min(30 * 60_000, 30_000 * 2 ** Math.max(0, attempts - 1));
}

export type ObserveOutcome =
  | { kind: "unchanged" }
  | { kind: "invalid"; error: string }
  | {
      kind: "accepted";
      entry: LedgerEntry;
      events: LifecycleKind[];
      captures: ("entry" | "exit")[];
    };

/**
 * Une observation de l'adaptateur → nouvelle révision, événements, captures.
 *
 * Le stop et l'objectif INITIAUX déjà connus restent ceux de l'ouverture : un
 * adaptateur rechargé en cours de trade peut prendre le stop courant pour
 * l'initial, et c'est l'initial qui mesure le risque.
 */
export function observe(
  prev: LedgerEntry | undefined,
  obs: Observation,
  now: number,
): ObserveOutcome {
  const candidate: PositionSnapshot = {
    ...obs,
    revision: (prev?.snapshot.revision ?? 0) + 1,
    initialStopLoss: prev?.snapshot.initialStopLoss ?? obs.initialStopLoss ?? null,
    initialTakeProfit: prev?.snapshot.initialTakeProfit ?? obs.initialTakeProfit ?? null,
  };
  if (prev && sameExecution(prev.snapshot, candidate)) return { kind: "unchanged" };
  const checked = validateSnapshot(candidate);
  if (!checked.ok) return { kind: "invalid", error: checked.error };
  const events = diffPosition(prev?.snapshot ?? null, checked.value);
  return {
    kind: "accepted",
    events,
    captures: capturesFor(events, checked.value),
    entry: {
      key: entryKey(checked.value.sessionId, checked.value.externalId),
      snapshot: checked.value,
      sync: "pending",
      ackedRevision: prev?.ackedRevision ?? -1,
      attempts: 0,
      nextAttemptAt: now,
      error: null,
      tradeId: prev?.tradeId ?? null,
      lastEvent: events[events.length - 1] ?? prev?.lastEvent ?? null,
      updatedAt: now,
    },
  };
}

/** Les positions à envoyer maintenant, les plus anciennes d'abord. */
export function dueEntries(
  entries: readonly LedgerEntry[],
  now: number,
  max: number,
): LedgerEntry[] {
  return entries
    .filter((e) => e.sync === "pending" && e.nextAttemptAt !== null && e.nextAttemptAt <= now)
    .sort((a, b) => a.updatedAt - b.updatedAt)
    .slice(0, max);
}

/** Le prochain réveil utile : le plus proche essai programmé. */
export function nextWakeAt(entries: readonly LedgerEntry[]): number | null {
  let next: number | null = null;
  for (const e of entries) {
    if (e.sync === "pending" && e.nextAttemptAt !== null) {
      next = next === null ? e.nextAttemptAt : Math.min(next, e.nextAttemptAt);
    }
  }
  return next;
}

/**
 * La réponse du serveur pour une position. Une réponse sur une révision plus
 * ANCIENNE que celle du registre (le trader a continué pendant l'envoi) n'en
 * accuse que cette révision : l'entrée reste à envoyer.
 */
export function applyResult(entry: LedgerEntry, r: IngestResult, now: number): LedgerEntry {
  const current = r.revision === entry.snapshot.revision;
  const tradeId = r.tradeId ?? entry.tradeId;
  switch (r.status) {
    case "synced":
    case "stale":
    case "trade_dismissed":
      return current
        ? {
            ...entry,
            sync: "synced",
            ackedRevision: r.revision,
            attempts: 0,
            nextAttemptAt: null,
            error: null,
            tradeId,
          }
        : { ...entry, ackedRevision: Math.max(entry.ackedRevision, r.revision), tradeId };
    case "plan_limit":
    case "rejected":
      // Rien ne changera en réessayant la même révision : on attend un
      // nouveau relevé ou un geste du trader (« Réessayer »).
      return current
        ? { ...entry, sync: "error", nextAttemptAt: null, error: r.error ?? r.status, tradeId }
        : entry;
    default: {
      const attempts = entry.attempts + 1;
      return attempts >= MAX_ATTEMPTS
        ? { ...entry, sync: "error", attempts, nextAttemptAt: null, error: "retry_exhausted" }
        : {
            ...entry,
            attempts,
            nextAttemptAt: now + backoffMs(attempts),
            error: r.error ?? "error",
          };
    }
  }
}

/** Échec de TOUT l'envoi (réseau, 5xx, 429) : chaque position recule d'un cran. */
export function applyTransportFailure(
  entry: LedgerEntry,
  now: number,
  retryAfterMs?: number,
): LedgerEntry {
  const attempts = entry.attempts + 1;
  if (attempts >= MAX_ATTEMPTS) {
    return { ...entry, sync: "error", attempts, nextAttemptAt: null, error: "retry_exhausted" };
  }
  return {
    ...entry,
    attempts,
    nextAttemptAt: now + Math.max(retryAfterMs ?? 0, backoffMs(attempts)),
    error: "network",
  };
}

/** « Réessayer » : tout ce qui attendait une action repart maintenant. */
export function rearm(entry: LedgerEntry, now: number): LedgerEntry {
  if (entry.sync === "synced") return entry;
  return { ...entry, sync: "pending", attempts: 0, nextAttemptAt: now, error: null };
}

/**
 * Les phases que la fenêtre affiche : celle de la POSITION (sur la
 * plateforme) et celle de la SYNCHRO (vers TradeVault).
 */
export type PositionPhase = "DETECTED" | "OPEN" | "PARTIALLY_CLOSED" | "UPDATED" | "CLOSED";
export type SyncPhase = "SYNC_PENDING" | "SYNCED" | "ERROR";

export function phasesOf(e: LedgerEntry): { position: PositionPhase; sync: SyncPhase } {
  const sync: SyncPhase =
    e.sync === "synced" ? "SYNCED" : e.sync === "error" ? "ERROR" : "SYNC_PENDING";
  if (e.snapshot.status !== "open") return { position: "CLOSED", sync };
  const position: PositionPhase =
    e.lastEvent === "partially_closed"
      ? "PARTIALLY_CLOSED"
      : e.lastEvent === "stops_updated" || e.lastEvent === "scaled_in"
        ? "UPDATED"
        : e.lastEvent === "detected"
          ? "DETECTED"
          : "OPEN";
  return { position, sync };
}

/**
 * Suppression à la source : un relevé « deleted » de révision suivante pour
 * chaque position close absente de la liste complète de sa séance.
 */
export function deletionsFor(
  entries: readonly LedgerEntry[],
  sessionId: string,
  listed: ReadonlySet<string>,
  observedAt: string,
): Observation[] {
  return entries
    .filter(
      (e) =>
        e.snapshot.sessionId === sessionId &&
        e.snapshot.status === "closed" &&
        !listed.has(e.snapshot.externalId),
    )
    .map((e) => {
      const { revision: _revision, ...rest } = e.snapshot;
      return { ...rest, status: "deleted" as const, observedAt };
    });
}
