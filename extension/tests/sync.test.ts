import { describe, expect, test } from "bun:test";
import { flush, type SyncDeps } from "../src/synchronization/sync";
import { observe, type LedgerEntry } from "../src/storage/ledger";
import type { LogEvent, PendingShot } from "../src/storage/db";
import type { PairingInfo } from "../src/shared/messages";

/**
 * La synchronisation contre un serveur FACTICE (réponses HTTP écrites à la
 * main) : on vérifie ce que l'extension FAIT de chaque réponse. Le serveur
 * réel est vérifié par `tests/platformIngest.test.ts` et `tests/sql/platforms.sql`.
 */

const T0 = Date.parse("2026-11-29T10:00:00Z");
const PAIRING: PairingInfo = {
  token: `tvx_${"b".repeat(43)}`,
  tokenExpiresAt: "2026-12-29T00:00:00Z",
  apiBase: "https://tradevault.be",
  platform: "alltra_optimizer",
  account: { id: "a1", name: "Alltra backtests", type: "backtest" },
  pairedAt: "2026-11-29T09:00:00Z",
};

function entry(externalId = "t-1"): LedgerEntry {
  const r = observe(
    undefined,
    {
      platform: "alltra_optimizer",
      externalId,
      sessionId: "s-1",
      status: "open",
      symbol: "NQ",
      direction: "long",
      sourceTimezone: "America/New_York",
      legs: [{ side: "buy", quantity: 1, price: 12000, at: "2023-03-14T13:31:00.000Z" }],
      observedAt: "2026-11-29T10:00:00.000Z",
    },
    T0,
  );
  if (r.kind !== "accepted") throw new Error("fixture");
  return r.entry;
}

function harness(
  responder: (url: string, init: RequestInit) => Response | Promise<Response>,
  opts: { paired?: boolean } = {},
) {
  const positions = new Map<string, LedgerEntry>();
  const shots = new Map<string, PendingShot>();
  const logs: LogEvent[] = [];
  const requests: { url: string; init: RequestInit }[] = [];
  let authError: string | null = null;
  const deps: SyncDeps = {
    now: () => T0,
    fetch: async (url, init) => {
      requests.push({ url, init });
      return responder(url, init);
    },
    pairing: async () => (opts.paired === false ? null : PAIRING),
    setAuthError: async (c) => {
      authError = c;
    },
    positions: {
      all: async () => [...positions.values()],
      update: async (key, fn) => {
        const next = fn(positions.get(key));
        if (next) positions.set(key, next);
        return next;
      },
    },
    shots: {
      all: async () => [...shots.values()],
      put: async (s) => shots.set(s.key, s),
      delete: async (k) => shots.delete(k),
    },
    log: async (e) => {
      logs.push(e);
    },
    extensionVersion: "0.1.0",
  };
  return { deps, positions, shots, logs, requests, authError: () => authError };
}

const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

describe("synchronisation", () => {
  test("non appairée : rien n'est envoyé, la file reste intacte", async () => {
    const h = harness(() => ok({}), { paired: false });
    h.positions.set(entry().key, entry());
    const r = await flush(h.deps);
    expect(h.requests).toEqual([]);
    expect(r.sent).toBe(0);
    expect([...h.positions.values()][0].sync).toBe("pending");
  });

  test("envoi : jeton en en-tête, relevé complet, accusé par position", async () => {
    const h = harness(() =>
      ok({ results: [{ externalId: "t-1", revision: 1, status: "synced", tradeId: null }] }),
    );
    h.positions.set(entry().key, entry());
    const r = await flush(h.deps);
    expect(r.sent).toBe(1);
    const req = h.requests[0];
    expect(req.url).toBe("https://tradevault.be/api/platforms/events");
    expect((req.init.headers as Record<string, string>).authorization).toBe(
      `Bearer ${PAIRING.token}`,
    );
    const body = JSON.parse(req.init.body as string);
    expect(body.positions[0].revision).toBe(1);
    expect([...h.positions.values()][0].sync).toBe("synced");
    expect(r.nextWakeAt).toBeNull();
  });

  test("401 : tout s'arrête, l'état d'authentification est posé pour la fenêtre", async () => {
    const h = harness(
      () => new Response(JSON.stringify({ error: "token_expired" }), { status: 401 }),
    );
    h.positions.set(entry().key, entry());
    const r = await flush(h.deps);
    expect(r.authError).toBe("token_expired");
    expect(h.authError()).toBe("token_expired");
    expect([...h.positions.values()][0].sync).toBe("pending");
    expect(h.requests).toHaveLength(1);
  });

  test("coupure réseau puis 429 : nouvel essai programmé, jamais immédiat", async () => {
    const h = harness(() => {
      throw new TypeError("Failed to fetch");
    });
    h.positions.set(entry().key, entry());
    const r = await flush(h.deps);
    expect(r.nextWakeAt).toBe(T0 + 30_000);
    expect(h.requests).toHaveLength(1);

    const limited = harness(
      () => new Response("Too many requests", { status: 429, headers: { "retry-after": "90" } }),
    );
    limited.positions.set(entry().key, entry());
    expect((await flush(limited.deps)).nextWakeAt).toBe(T0 + 90_000);
  });

  test("une position absente de la réponse n'est pas tenue pour synchronisée", async () => {
    const h = harness(() =>
      ok({ results: [{ externalId: "t-1", revision: 1, status: "synced" }] }),
    );
    h.positions.set(entry("t-1").key, entry("t-1"));
    h.positions.set(entry("t-2").key, entry("t-2"));
    await flush(h.deps);
    const byId = Object.fromEntries(
      [...h.positions.values()].map((e) => [e.snapshot.externalId, e.sync]),
    );
    expect(byId).toEqual({ "t-1": "synced", "t-2": "pending" });
  });

  test("capture : envoyée après l'accusé de sa position, en JPEG brut ; 409 → nouvel essai, 413 → abandonnée", async () => {
    let shotStatus = 409;
    const h = harness((url) =>
      url.includes("/screenshot")
        ? new Response("{}", { status: shotStatus })
        : ok({ results: [{ externalId: "t-1", revision: 1, status: "synced" }] }),
    );
    h.positions.set(entry().key, entry());
    h.shots.set("k", {
      key: "k",
      sessionId: "s-1",
      externalId: "t-1",
      kind: "entry",
      blob: new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: "image/jpeg" }),
      capturedAt: T0,
      attempts: 0,
      nextAttemptAt: null,
      error: null,
    });
    await flush(h.deps);
    const shotReq = h.requests.find((r) => r.url.includes("/screenshot"));
    expect(shotReq?.url).toContain("sessionId=s-1");
    expect((shotReq?.init.headers as Record<string, string>)["content-type"]).toBe("image/jpeg");
    expect(h.shots.get("k")?.attempts).toBe(1);
    expect(h.shots.get("k")?.nextAttemptAt).toBe(T0 + 30_000);

    shotStatus = 413;
    h.shots.set("k", { ...h.shots.get("k")!, nextAttemptAt: null });
    await flush(h.deps);
    expect(h.shots.has("k")).toBe(false);
    expect(h.logs.some((l) => l.kind === "screenshot_entry_failed")).toBe(true);
  });
});
