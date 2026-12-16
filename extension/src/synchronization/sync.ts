import type { IngestResult } from "../../../src/modules/platforms/types";
import { LIMITS } from "../../../src/modules/platforms/types";
import type { PairingInfo } from "../shared/messages";
import type { LogEvent, PendingReview, PendingShot } from "../storage/db";
import {
  applyResult,
  applyTransportFailure,
  backoffMs,
  dueEntries,
  nextWakeAt,
  type LedgerEntry,
} from "../storage/ledger";

/**
 * LA SYNCHRONISATION — vide la file vers TradeVault, puis envoie les captures.
 *
 * Déclenchée par un événement (observation, démarrage, alarme de nouvel
 * essai, « Réessayer ») : aucune boucle ne tourne en permanence. Chaque échec
 * recule l'essai suivant (`backoffMs`, plafonné à 30 min) : aucune boucle
 * serrée, et aucun abandon — un trade, une capture ou une revue reste dans
 * la file jusqu'à l'accusé de TradeVault. Seul un REFUS définitif (relevé
 * invalide, image refusée) attend un geste du trader (« Retry »). Un 401
 * arrête tout : le jeton est expiré ou révoqué, il faut réappairer.
 *
 * Dépendances injectées : la même fonction tourne dans le service worker et
 * dans les tests, sans Chrome ni réseau.
 */
export interface SyncDeps {
  now(): number;
  fetch(input: string, init: RequestInit): Promise<Response>;
  pairing(): Promise<PairingInfo | null>;
  setAuthError(code: string | null): Promise<void>;
  positions: {
    all(): Promise<LedgerEntry[]>;
    /** Atomique : appliquée à l'entrée COURANTE, pas à une copie lue avant l'envoi. */
    update(
      key: string,
      fn: (cur: LedgerEntry | undefined) => LedgerEntry | undefined,
    ): Promise<LedgerEntry | undefined>;
  };
  shots: {
    all(): Promise<PendingShot[]>;
    put(s: PendingShot): Promise<unknown>;
    delete(key: string): Promise<unknown>;
  };
  reviews?: {
    all(): Promise<PendingReview[]>;
    put(r: PendingReview): Promise<unknown>;
  };
  log(e: LogEvent): Promise<void>;
  /** Un trade clos vient d'entrer au journal (confirmation à l'écran). */
  onTradeLogged?(e: LedgerEntry): void;
  extensionVersion: string;
}

export interface FlushReport {
  sent: number;
  synced: number;
  shotsUploaded: number;
  reviewsSynced: number;
  authError: string | null;
  /** Prochain réveil utile (ms), `null` si rien n'attend. */
  nextWakeAt: number | null;
}

const MAX_BATCHES_PER_FLUSH = 5;

async function authFailure(deps: SyncDeps, res: Response): Promise<string> {
  const body = (await res.json().catch(() => null)) as { error?: string } | null;
  const code = body?.error === "token_expired" ? "token_expired" : "unauthorized";
  await deps.setAuthError(code);
  await deps.log({ at: deps.now(), symbol: "", kind: "auth_required", detail: code });
  return code;
}

const retryAfterMs = (res: Response) => {
  const s = Number(res.headers.get("retry-after"));
  return Number.isFinite(s) && s > 0 ? s * 1000 : undefined;
};

export async function flush(deps: SyncDeps): Promise<FlushReport> {
  const report: FlushReport = {
    sent: 0,
    synced: 0,
    shotsUploaded: 0,
    reviewsSynced: 0,
    authError: null,
    nextWakeAt: null,
  };
  const pairing = await deps.pairing();
  if (!pairing) return report;

  // Un échec d'envoi recule l'entrée COURANTE — jamais une copie périmée.
  const failAll = (e: LedgerEntry, wait?: number) =>
    deps.positions.update(e.key, (cur) =>
      cur && cur.sync === "pending" ? applyTransportFailure(cur, deps.now(), wait) : cur,
    );

  // 1. Les relevés, par lots.
  for (let batch = 0; batch < MAX_BATCHES_PER_FLUSH; batch++) {
    const due = dueEntries(await deps.positions.all(), deps.now(), LIMITS.maxPositionsPerBatch);
    if (due.length === 0) break;
    let res: Response;
    try {
      res = await deps.fetch(`${pairing.apiBase}/api/platforms/events`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${pairing.token}` },
        body: JSON.stringify({
          extensionVersion: deps.extensionVersion,
          positions: due.map((e) => e.snapshot),
        }),
      });
    } catch {
      for (const e of due) await failAll(e);
      break;
    }
    if (res.status === 401) {
      report.authError = await authFailure(deps, res);
      return report;
    }
    if (!res.ok) {
      const wait = res.status === 429 ? retryAfterMs(res) : undefined;
      for (const e of due) await failAll(e, wait);
      break;
    }
    await deps.setAuthError(null);
    const body = (await res.json().catch(() => null)) as { results?: IngestResult[] } | null;
    const results = body?.results ?? [];
    report.sent += due.length;
    for (const e of due) {
      const r = results.find(
        (x) => x.externalId === e.snapshot.externalId && x.revision === e.snapshot.revision,
      );
      const next =
        (await deps.positions.update(e.key, (cur) =>
          !cur ? cur : r ? applyResult(cur, r, deps.now()) : applyTransportFailure(cur, deps.now()),
        )) ?? e;
      if (next.sync === "synced" && e.sync !== "synced") {
        report.synced++;
        if (e.snapshot.status === "closed" && r?.status === "synced") {
          await deps.log({ at: deps.now(), symbol: e.snapshot.symbol, kind: "trade_synced" });
          deps.onTradeLogged?.(next);
        }
      }
      if (next.sync === "error" && e.sync !== "error") {
        await deps.log({
          at: deps.now(),
          symbol: e.snapshot.symbol,
          kind: "sync_error",
          detail: next.error ?? "",
        });
      }
    }
  }

  // 2. Les captures — seulement pour une position que le serveur connaît.
  const entries = await deps.positions.all();
  const known = new Map(entries.map((e) => [e.key, e]));
  let wake: number | null = null;
  const later = (at: number) => (wake = wake === null ? at : Math.min(wake, at));
  const shots = await deps.shots.all();
  for (const shot of shots) {
    // Déjà envoyée, impossible à l'événement, ou refusée en attente d'un geste.
    if (!shot.blob || shot.uploadedAt || shot.held) continue;
    if (shot.nextAttemptAt !== null && shot.nextAttemptAt > deps.now()) {
      later(shot.nextAttemptAt);
      continue;
    }
    const entry = known.get(`${shot.sessionId}\u0000${shot.externalId}`);
    if (!entry || entry.ackedRevision < 1) continue;
    const query = new URLSearchParams({
      sessionId: shot.sessionId,
      externalId: shot.externalId,
      kind: shot.kind,
    });
    let res: Response | null = null;
    try {
      res = await deps.fetch(`${pairing.apiBase}/api/platforms/screenshot?${query}`, {
        method: "POST",
        headers: { "content-type": "image/jpeg", authorization: `Bearer ${pairing.token}` },
        body: shot.blob,
      });
    } catch {
      res = null;
    }
    if (res?.status === 401) {
      report.authError = await authFailure(deps, res);
      return report;
    }
    if (res?.ok) {
      // L'image reste ici (la fenêtre de revue la montre) ; elle n'est plus à envoyer.
      await deps.shots.put({ ...shot, uploadedAt: deps.now(), attempts: 0, error: null });
      report.shotsUploaded++;
      await deps.log({
        at: deps.now(),
        symbol: entry.snapshot.symbol,
        kind: `screenshot_${shot.kind}_uploaded`,
      });
      continue;
    }
    // 413 / 415 : l'image elle-même est refusée — gardée, en attente d'un geste.
    const permanent = res !== null && (res.status === 413 || res.status === 415);
    const attempts = shot.attempts + 1;
    const at = permanent ? null : deps.now() + backoffMs(attempts);
    await deps.shots.put({
      ...shot,
      attempts,
      nextAttemptAt: at,
      held: permanent,
      error: res ? String(res.status) : "network",
    });
    if (permanent) {
      await deps.log({
        at: deps.now(),
        symbol: entry.snapshot.symbol,
        kind: `screenshot_${shot.kind}_failed`,
        detail: String(res?.status),
      });
    } else if (at !== null) later(at);
  }

  // 3. Les revues du trader — une fois le trade connu du serveur.
  for (const review of (await deps.reviews?.all()) ?? []) {
    if (review.sync !== "pending" || review.nextAttemptAt === null) continue;
    if (review.nextAttemptAt > deps.now()) {
      later(review.nextAttemptAt);
      continue;
    }
    let res: Response | null = null;
    try {
      res = await deps.fetch(`${pairing.apiBase}/api/platforms/review`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${pairing.token}` },
        body: JSON.stringify({
          position: {
            platform: review.platform,
            sessionId: review.sessionId,
            externalId: review.externalId,
          },
          setupQuality: review.quality,
          planRespected: review.plan,
          notes: review.notes,
          expectPending: review.expectPending,
        }),
      });
    } catch {
      res = null;
    }
    if (res?.status === 401) {
      report.authError = await authFailure(deps, res);
      return report;
    }
    const body = res ? ((await res.json().catch(() => null)) as { error?: string } | null) : null;
    if (res?.ok) {
      await deps.reviews?.put({
        ...review,
        sync: "synced",
        attempts: 0,
        nextAttemptAt: null,
        error: null,
      });
      report.reviewsSynced++;
      continue;
    }
    if (res?.status === 409 && body?.error === "conflict") {
      // Relu entre-temps dans TradeVault : sa version fait foi, la nôtre est gardée.
      await deps.reviews?.put({
        ...review,
        sync: "conflict",
        nextAttemptAt: null,
        error: "conflict",
      });
      continue;
    }
    // 409 « trade pas encore écrit », réseau, 5xx, 429 : on réessaie, sans fin.
    // 400 / 404 : refus net — gardé, en attente d'un geste.
    const permanent = res !== null && (res.status === 400 || res.status === 404);
    const attempts = review.attempts + 1;
    const at = permanent ? null : deps.now() + backoffMs(attempts);
    await deps.reviews?.put({
      ...review,
      sync: permanent ? "error" : "pending",
      attempts,
      nextAttemptAt: at,
      error: body?.error ?? (res ? String(res.status) : "network"),
    });
    if (at !== null) later(at);
  }

  // Les images déjà envoyées : on garde les 40 plus récentes, 3 jours au plus.
  const uploaded = (await deps.shots.all())
    .filter((x) => x.uploadedAt)
    .sort((a, b) => (b.uploadedAt as number) - (a.uploadedAt as number));
  for (const [i, x] of uploaded.entries()) {
    if (i >= 40 || deps.now() - (x.uploadedAt as number) > 3 * 86_400_000)
      await deps.shots.delete(x.key);
  }

  const next = nextWakeAt(await deps.positions.all());
  report.nextWakeAt = next === null ? wake : wake === null ? next : Math.min(next, wake);
  return report;
}
