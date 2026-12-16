import { describe, expect, test } from "bun:test";
import {
  applyResult,
  applyTransportFailure,
  backoffMs,
  deletionsFor,
  dueEntries,
  MAX_ATTEMPTS,
  nextWakeAt,
  observe,
  phasesOf,
  rearm,
  type LedgerEntry,
} from "../src/storage/ledger";
import type { Observation } from "../src/shared/messages";

const T0 = Date.parse("2026-11-29T10:00:00Z");

function obs(over: Partial<Observation> = {}): Observation {
  return {
    platform: "alltra_optimizer",
    externalId: "t-1",
    sessionId: "s-1",
    status: "open",
    symbol: "NQ",
    direction: "long",
    sourceTimezone: "America/New_York",
    legs: [{ side: "buy", quantity: 1, price: 12000, at: "2023-03-14T13:31:00.000Z" }],
    initialStopLoss: 11990,
    currentStopLoss: 11990,
    replayAt: "2023-03-14T13:31:00.000Z",
    observedAt: "2026-11-29T10:00:00.000Z",
    ...over,
  };
}

function accept(prev: LedgerEntry | undefined, o: Observation, now = T0): LedgerEntry {
  const r = observe(prev, o, now);
  if (r.kind !== "accepted") throw new Error(`expected accepted, got ${r.kind}`);
  return r.entry;
}

describe("registre : observations", () => {
  test("première observation : révision 1, ouverte, capture d'entrée demandée", () => {
    const r = observe(undefined, obs(), T0);
    expect(r.kind).toBe("accepted");
    if (r.kind !== "accepted") return;
    expect(r.entry.snapshot.revision).toBe(1);
    expect(r.entry.sync).toBe("pending");
    expect(r.events).toEqual(["detected", "opened"]);
    expect(r.captures).toEqual(["entry"]);
  });

  test("même exécution réobservée (rechargement d'Alltra, doublon) : aucune nouvelle révision", () => {
    const e = accept(undefined, obs());
    expect(
      observe(
        e,
        obs({ observedAt: "2026-11-29T10:05:00.000Z", replayAt: "2023-03-14T13:32:00.000Z" }),
        T0,
      ).kind,
    ).toBe("unchanged");
  });

  test("le stop INITIAL survit à un adaptateur rechargé qui ne le connaît plus", () => {
    const e = accept(undefined, obs());
    const moved = accept(e, obs({ initialStopLoss: 12005, currentStopLoss: 12005 }));
    expect(moved.snapshot.revision).toBe(2);
    expect(moved.snapshot.initialStopLoss).toBe(11990);
    expect(moved.snapshot.currentStopLoss).toBe(12005);
  });

  test("observation invalide : refusée, rien n'entre dans la file", () => {
    expect(observe(undefined, obs({ legs: [] }), T0)).toEqual({ kind: "invalid", error: "legs" });
  });

  test("clôture puis réouverture d'une même position : refus, l'adaptateur doit découper", () => {
    const legs = [
      ...obs().legs,
      { side: "sell" as const, quantity: 1, price: 12010, at: "2023-03-14T13:40:00.000Z" },
      { side: "buy" as const, quantity: 1, price: 12011, at: "2023-03-14T13:41:00.000Z" },
    ];
    expect(observe(accept(undefined, obs()), obs({ legs }), T0)).toEqual({
      kind: "invalid",
      error: "reopens_after_flat",
    });
  });

  test("phases affichées : position et synchro, distinctes", () => {
    const e = accept(undefined, obs());
    expect(phasesOf(e)).toEqual({ position: "OPEN", sync: "SYNC_PENDING" });
    const partial = accept(
      e,
      obs({
        legs: [
          { side: "buy", quantity: 2, price: 12000, at: "2023-03-14T13:31:00.000Z" },
          { side: "sell", quantity: 1, price: 12010, at: "2023-03-14T13:40:00.000Z" },
        ],
      }),
    );
    expect(phasesOf(partial).position).toBe("PARTIALLY_CLOSED");
    const stopMoved = accept(e, obs({ currentStopLoss: 12001 }));
    expect(phasesOf(stopMoved).position).toBe("UPDATED");
    const closed = accept(
      e,
      obs({
        status: "closed",
        legs: [
          ...obs().legs,
          { side: "sell", quantity: 1, price: 12010, at: "2023-03-14T13:40:00.000Z" },
        ],
      }),
    );
    expect(phasesOf({ ...closed, sync: "synced" })).toEqual({ position: "CLOSED", sync: "SYNCED" });
  });
});

describe("registre : réponses du serveur", () => {
  const e = accept(undefined, obs());

  test("synchronisée : accusée, plus rien à envoyer", () => {
    const next = applyResult(
      e,
      { externalId: "t-1", revision: 1, status: "synced", tradeId: null },
      T0,
    );
    expect(next.sync).toBe("synced");
    expect(next.ackedRevision).toBe(1);
    expect(dueEntries([next], T0, 20)).toEqual([]);
  });

  test("réponse sur une révision dépassée : l'entrée reste à envoyer", () => {
    const newer = accept(e, obs({ currentStopLoss: 11995 }));
    const next = applyResult(newer, { externalId: "t-1", revision: 1, status: "synced" }, T0);
    expect(next.sync).toBe("pending");
    expect(next.ackedRevision).toBe(1);
  });

  test("limite d'offre ou refus : attend un geste, pas de nouvel essai automatique", () => {
    for (const status of ["plan_limit", "rejected"] as const) {
      const next = applyResult(e, { externalId: "t-1", revision: 1, status, error: "x" }, T0);
      expect(next.sync).toBe("error");
      expect(next.nextAttemptAt).toBeNull();
      expect(nextWakeAt([next])).toBeNull();
      expect(rearm(next, T0 + 1).sync).toBe("pending");
    }
  });

  test("erreur transitoire : recul exponentiel plafonné, JAMAIS d'abandon ni de boucle serrée", () => {
    expect(backoffMs(1)).toBe(30_000);
    expect(backoffMs(2)).toBe(60_000);
    expect(backoffMs(20)).toBe(30 * 60_000);
    let cur = e;
    // Bien au-delà de l'ancienne limite : le trade reste dans la file.
    for (let i = 1; i <= MAX_ATTEMPTS * 3; i++) {
      cur = applyTransportFailure(cur, T0);
      expect(cur.sync).toBe("pending");
      expect(cur.nextAttemptAt).toBe(T0 + backoffMs(i));
      expect(cur.nextAttemptAt! - T0).toBeLessThanOrEqual(30 * 60_000);
    }
    expect(cur.error).toBe("network");
    // Réponse serveur en erreur, même règle.
    const r = applyResult(cur, { externalId: "t-1", revision: 1, status: "error" }, T0);
    expect(r.sync).toBe("pending");
    expect(r.nextAttemptAt).toBe(T0 + 30 * 60_000);
  });

  test("429 : on attend au moins le délai demandé par le serveur", () => {
    expect(applyTransportFailure(e, T0, 120_000).nextAttemptAt).toBe(T0 + 120_000);
  });
});

describe("registre : suppression à la source", () => {
  test("seules les positions closes absentes de la liste de LEUR séance", () => {
    const closedLegs = [
      ...obs().legs,
      { side: "sell" as const, quantity: 1, price: 12010, at: "2023-03-14T13:40:00.000Z" },
    ];
    const a = accept(undefined, obs({ status: "closed", legs: closedLegs }));
    const b = accept(undefined, obs({ externalId: "t-2" }));
    const c = accept(
      undefined,
      obs({ externalId: "t-3", sessionId: "s-2", status: "closed", legs: closedLegs }),
    );
    const gone = deletionsFor([a, b, c], "s-1", new Set(["t-9"]), "2026-11-29T11:00:00.000Z");
    expect(gone.map((g) => [g.externalId, g.status])).toEqual([["t-1", "deleted"]]);
    const del = observe(a, gone[0], T0);
    expect(del.kind === "accepted" && del.events).toEqual(["deleted"]);
  });
});

import { isUniform } from "../src/screenshots/capture";

describe("capture : une image vide n'est pas une preuve", () => {
  const frame = (w: number, h: number, px: (x: number, y: number) => number) => ({
    getImageData: () => {
      const data = new Uint8ClampedArray(w * h * 4);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) data.fill(px(x, y), (y * w + x) * 4, (y * w + x) * 4 + 3);
      return { data };
    },
  });
  test("cadre uniforme (fenêtre masquée) : refusé ; graphique : accepté", () => {
    expect(
      isUniform(
        frame(80, 40, () => 18),
        80,
        40,
      ),
    ).toBe(true);
    expect(
      isUniform(
        frame(80, 40, (x) => (x > 40 ? 200 : 18)),
        80,
        40,
      ),
    ).toBe(false);
  });
});
