import { describe, expect, test } from "bun:test";
import { sha256Hex } from "../src/domain/importKey";
import {
  ingestOne,
  platformFromRequest,
  randomSecret,
  screenshotPath,
  TOKEN_TTL_MS,
  type PlatformCaller,
} from "../src/backend/platform-ingest.server";
import type { PositionSnapshot } from "../src/modules/platforms";

/**
 * Le garde et l'écriture de l'ingestion, contre un client Supabase FACTICE qui
 * enregistre les appels. Ce qui est vérifié ici : la forme du contrat (qui est
 * l'appelant, quels arguments partent vers la fonction SQL). Le comportement
 * de la fonction SQL elle-même — révisions, clôture unique, jugement intact —
 * est vérifié contre un vrai Postgres par `tests/sql/platforms.sql`.
 */

interface Call {
  table?: string;
  rpc?: string;
  op: string;
  args: unknown[];
}

function fakeClient(
  rows: Record<string, unknown> | null,
  rpcResult: unknown = { status: "synced", trade_id: "tr-1" },
) {
  const calls: Call[] = [];
  const builder = (table: string) => {
    const chain: Record<string, unknown> = {};
    for (const op of ["select", "eq", "is", "gte", "in", "neq", "update", "delete"]) {
      chain[op] = (...args: unknown[]) => {
        calls.push({ table, op, args });
        return chain;
      };
    }
    chain.maybeSingle = async () => ({ data: rows, error: null });
    chain.then = (resolve: (v: unknown) => void) => resolve({ data: [], error: null });
    return chain;
  };
  return {
    calls,
    from: (table: string) => builder(table),
    rpc: async (name: string, args: unknown) => {
      calls.push({ rpc: name, op: "rpc", args: [args] });
      return { data: rpcResult, error: null };
    },
  };
}

const TOKEN = `tvx_${"a".repeat(43)}`;
const req = (auth?: string) =>
  new Request("https://tradevault.be/api/platforms/status", {
    headers: auth ? { authorization: auth } : {},
  });

describe("garde de l'extension", () => {
  test("refuse sans jeton, ou un jeton mal formé, sans interroger la base", async () => {
    for (const auth of [undefined, "Bearer nope", `Basic ${TOKEN}`, `Bearer ${TOKEN}x`]) {
      const sb = fakeClient(null);
      const res = await platformFromRequest(req(auth), sb);
      expect(res instanceof Response && res.status).toBe(401);
      expect(sb.calls).toEqual([]);
    }
  });

  test("cherche par EMPREINTE, jamais par jeton en clair", async () => {
    const sb = fakeClient(null);
    const res = await platformFromRequest(req(`Bearer ${TOKEN}`), sb);
    expect(res instanceof Response && res.status).toBe(401);
    const lookup = sb.calls.find((c) => c.op === "eq");
    expect(lookup?.args).toEqual(["token_hash", await sha256Hex(TOKEN)]);
    expect(JSON.stringify(sb.calls)).not.toContain(TOKEN);
  });

  test("jeton expiré : 401 token_expired", async () => {
    const now = Date.parse("2026-11-29T10:00:00Z");
    const sb = fakeClient({
      id: "c1",
      user_id: "u1",
      account_id: "a1",
      platform: "alltra_optimizer",
      token_expires_at: "2026-11-29T09:59:59Z",
      last_seen_at: null,
    });
    const res = await platformFromRequest(req(`Bearer ${TOKEN}`), sb, now);
    expect(res instanceof Response && res.status).toBe(401);
    expect(res instanceof Response && (await res.json())).toEqual({ error: "token_expired" });
  });

  test("jeton valide : l'appelant vient de la BASE, et l'usage prolonge le jeton", async () => {
    const now = Date.parse("2026-11-29T10:00:00Z");
    const sb = fakeClient({
      id: "c1",
      user_id: "u1",
      account_id: "a1",
      platform: "alltra_optimizer",
      token_expires_at: "2026-12-10T00:00:00Z",
      last_seen_at: "2026-11-20T00:00:00Z",
    });
    const caller = await platformFromRequest(req(`Bearer ${TOKEN}`), sb, now);
    expect(caller).toEqual({
      connectionId: "c1",
      userId: "u1",
      accountId: "a1",
      platform: "alltra_optimizer",
      tokenExpiresAt: new Date(now + TOKEN_TTL_MS).toISOString(),
    });
    expect(sb.calls.some((c) => c.op === "update")).toBe(true);
  });
});

const caller: PlatformCaller = {
  connectionId: "c1",
  userId: "u1",
  accountId: "a1",
  platform: "alltra_optimizer",
  tokenExpiresAt: "2026-12-29T00:00:00Z",
};

const closed: PositionSnapshot = {
  platform: "alltra_optimizer",
  externalId: "t-1",
  sessionId: "s-1",
  revision: 3,
  status: "closed",
  symbol: "NQ",
  direction: "long",
  sourceTimezone: "America/New_York",
  legs: [
    { side: "buy", quantity: 1, price: 12000, at: "2023-03-14T13:31:00.000Z" },
    { side: "sell", quantity: 1, price: 12020, at: "2023-03-14T13:45:00.000Z" },
  ],
  netPnl: 395.5,
  initialStopLoss: 11990,
  observedAt: "2026-11-29T10:00:00.000Z",
};

describe("écriture d'un relevé", () => {
  test("position close : utilisateur et compte du JETON, ligne de journal et mise à jour", async () => {
    const sb = fakeClient(null);
    const r = await ingestOne(sb, caller, closed);
    expect(r).toEqual({ externalId: "t-1", revision: 3, status: "synced", tradeId: "tr-1" });
    const call = sb.calls.find((c) => c.rpc === "platform_ingest_position");
    const args = call?.args[0] as Record<string, Record<string, unknown> | string>;
    expect(args.p_user).toBe("u1");
    expect(args.p_account).toBe("a1");
    expect((args.p_trade_insert as Record<string, unknown>).source).toBe("backtest");
    expect((args.p_trade_update as Record<string, unknown>).strategy).toBeUndefined();
    expect((args.p_position as Record<string, unknown>).revision).toBe(3);
    expect(args.p_payload_sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  test("position ouverte : le miroir seul, aucune ligne de journal", async () => {
    const sb = fakeClient(null, { status: "synced", trade_id: null });
    await ingestOne(sb, caller, { ...closed, status: "open", legs: [closed.legs[0]] });
    const args = sb.calls[0].args[0] as Record<string, unknown>;
    expect(args.p_trade_insert).toBeNull();
    expect(args.p_trade_update).toBeNull();
  });

  test("close sans P&L établissable : miroir écrit, trade refusé et dit", async () => {
    const sb = fakeClient(null);
    const r = await ingestOne(sb, caller, { ...closed, symbol: "ZZZ", netPnl: null });
    expect(r.status).toBe("rejected");
    expect(r.error).toBe("pnl_unknown");
    expect(sb.calls[0].rpc).toBe("platform_ingest_position");
  });

  test("statut inattendu de la base : erreur, jamais un « synchronisé »", async () => {
    const sb = fakeClient(null, { status: "weird" });
    expect((await ingestOne(sb, caller, closed)).status).toBe("error");
  });
});

describe("secrets et chemins", () => {
  test("un secret fait 43 caractères base64url, jamais deux fois le même", () => {
    const a = randomSecret();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(randomSecret()).not.toBe(a);
  });

  test("chemin de capture déterministe, dans le dossier du trader, sans l'identifiant en clair", async () => {
    const p = await screenshotPath("u1", "alltra_optimizer", "s-1", "t-1", "entry");
    expect(p).toBe(await screenshotPath("u1", "alltra_optimizer", "s-1", "t-1", "entry"));
    expect(p).toMatch(/^u1\/platforms\/[0-9a-f]{32}-entry\.jpg$/);
    expect(p).not.toContain("t-1");
    expect(p).not.toBe(await screenshotPath("u1", "alltra_optimizer", "s-2", "t-1", "entry"));
  });
});

import { platformAllowed } from "../src/backend/platform-ingest.server";
import { isPlatformId } from "../src/modules/platforms/types";

describe("n'importe quel site de backtest", () => {
  test("un nom d'hôte est une plateforme ; un nom arbitraire non", () => {
    for (const ok of [
      "app.example.com",
      "replay.trading-site.io",
      "localhost",
      "alltra_optimizer",
    ]) {
      expect(isPlatformId(ok)).toBe(true);
    }
    for (const bad of [
      "web",
      "tradovate",
      "Bad Site",
      "evil.com/../x",
      "a..b",
      "x".repeat(70) + ".com",
      "",
    ]) {
      expect(isPlatformId(bad)).toBe(false);
    }
  });

  test("connexion générique : tout site valide ; connexion nommée : sa seule plateforme", () => {
    expect(platformAllowed({ platform: "web" }, "app.example.com")).toBe(true);
    expect(platformAllowed({ platform: "web" }, "not a host")).toBe(false);
    expect(platformAllowed({ platform: "alltra_optimizer" }, "app.example.com")).toBe(false);
    expect(platformAllowed({ platform: "alltra_optimizer" }, "alltra_optimizer")).toBe(true);
  });

  test("relevé d'un site : écrit sous le nom du site, compte de la connexion", async () => {
    const sb = fakeClient(null);
    await ingestOne(sb, { ...caller, platform: "web" }, { ...closed, platform: "app.example.com" });
    const args = sb.calls.find((c) => c.rpc === "platform_ingest_position")?.args[0] as Record<
      string,
      unknown
    >;
    expect(args.p_platform).toBe("app.example.com");
    expect(args.p_account).toBe("a1");
    expect((args.p_trade_insert as Record<string, unknown>).platform).toBe("app.example.com");
  });
});

import { PLAN_REASONS, PLAN_RESPECTED } from "../src/modules/platforms/types";
import { REFLECTION_REASONS } from "../src/app/store/tradeIntel";

describe("contrôle du plan depuis l'extension", () => {
  test("mêmes valeurs que la réflexion de l'app (une seule liste de vérité)", () => {
    expect([...PLAN_REASONS]).toEqual([...REFLECTION_REASONS]);
    expect([...PLAN_RESPECTED]).toEqual(["yes", "partial", "no"]);
  });
});

import { MAX_REVIEW_RISK, reviewRiskColumns } from "../src/backend/platform-ingest.server";

describe("risque saisi à la relecture (stop non lu sur la page)", () => {
  test("devient la mesure du trade et fixe son R sur le P&L enregistré", () => {
    expect(reviewRiskColumns(200, 395.5)).toEqual({
      risk_amount: 200,
      r_multiple: 1.9775,
      risk_source: "user",
    });
    expect(reviewRiskColumns(150.456, -150.46)?.risk_amount).toBe(150.46);
  });
  test("montant refusé : absent, nul, négatif, démesuré, pas un nombre", () => {
    for (const bad of [null, 0, 0.001, -50, MAX_REVIEW_RISK + 1, Number.NaN, "200"]) {
      expect(reviewRiskColumns(bad, 100)).toBeNull();
    }
  });
});

import { monthRange } from "../src/backend/platform-ingest.server";

describe("calendrier de l'extension : un mois", () => {
  test("premier et dernier jour, années bissextiles comprises", () => {
    expect(monthRange("2023-03")).toEqual({ from: "2023-03-01", to: "2023-03-31" });
    expect(monthRange("2024-02")).toEqual({ from: "2024-02-01", to: "2024-02-29" });
    expect(monthRange("2023-02")).toEqual({ from: "2023-02-01", to: "2023-02-28" });
  });
  test("mois mal formé : refusé", () => {
    for (const bad of ["2023-13", "2023-3", "23-03", "2023-03-01", "", "2023-00"]) {
      expect(monthRange(bad)).toBeNull();
    }
  });
});

import { parseReview } from "../src/backend/platform-ingest.server";

describe("revue depuis l'extension : seuls les champs du trader, rien d'effacé", () => {
  const position = {
    platform: "app.example.com",
    sessionId: "app.example.com:2023-03-14",
    externalId: "A1",
  };

  test("fenêtre de revue : qualité, plan, notes — setup, erreurs et confiance ne sont PAS écrits", () => {
    const r = parseReview({
      position,
      setupQuality: 4,
      planRespected: "no",
      notes: "Early.",
      expectPending: true,
    });
    expect(r).toMatchObject({
      id: null,
      position,
      setupQuality: 4,
      planRespected: "no",
      notes: "Early.",
      strategy: null,
      mistakes: null,
      confidence: null,
      expectPending: true,
    });
  });

  test("un trade OU une position, jamais les deux ni aucun", () => {
    expect(parseReview({ setupQuality: 3 })).toBeNull();
    expect(parseReview({ id: "t1", position, setupQuality: 3 })).toBeNull();
    expect(parseReview({ id: "t1", setupQuality: 3 })?.id).toBe("t1");
  });

  test("valeurs hors contrat : refusées", () => {
    for (const bad of [
      { position, setupQuality: 0 },
      { position, setupQuality: 6 },
      { position, setupQuality: 3, planRespected: "maybe" },
      { position: { ...position, platform: "not a host" }, setupQuality: 3 },
      { position: { ...position, externalId: "x/../y" }, setupQuality: 3 },
      { position, setupQuality: 3, notes: "x".repeat(5001) },
      { position, setupQuality: 3, strategy: "x".repeat(51) },
      { position, setupQuality: 3, mistakes: Array(13).fill("m") },
    ]) {
      expect(parseReview(bad as never)).toBeNull();
    }
  });

  test("une raison n'accompagne qu'un plan non respecté", () => {
    expect(
      parseReview({ position, setupQuality: 3, planRespected: "yes", reason: "fomo" })?.reason,
    ).toBeNull();
    expect(
      parseReview({ position, setupQuality: 3, planRespected: "no", reason: "fomo" })?.reason,
    ).toBe("fomo");
  });
});

import { handlePlatformDelete, handlePlatformTrades } from "../src/backend/platform-ingest.server";

/**
 * Les vrais gestionnaires, avec le vrai client Supabase et un réseau simulé :
 * ce qui compte est ce qui PART vers le stockage.
 */
describe("captures : seulement celles du dossier du trader", () => {
  const U1 = "22222222-2222-4222-8222-222222222222";
  const U2 = "11111111-1111-4111-8111-111111111111";
  const mine = `${U1}/mine.jpg`;
  const others = [`${U2}/a.jpg`, `${U1}/../${U2}/a.jpg`, `${U1}0/a.jpg`, `/${U2}/a.jpg`];

  async function withServer(run: (sent: string[]) => Promise<void>) {
    const sent: string[] = [];
    const realFetch = globalThis.fetch;
    const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
    process.env.SUPABASE_URL = "http://supabase.test";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "test";
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const r = new Request(input, init);
      const { pathname } = new URL(r.url);
      const one = (r.headers.get("accept") ?? "").includes("pgrst.object");
      const rows = (row: unknown) => Response.json(one ? row : [row]);
      if (pathname === "/rest/v1/platform_connections") {
        return rows({
          id: "c1",
          user_id: U1,
          account_id: "a1",
          platform: "web",
          token_expires_at: new Date(Date.now() + 86_400_000).toISOString(),
          last_seen_at: new Date().toISOString(),
        });
      }
      if (pathname === "/rest/v1/trades") {
        return rows({ id: "t1", screenshots: [...others, mine, "data:image/png;base64,AA"] });
      }
      if (pathname.startsWith("/storage/v1/object/")) {
        const body = (await r.json()) as { paths?: string[]; prefixes?: string[] };
        const paths = body.paths ?? body.prefixes ?? [];
        sent.push(...paths);
        return Response.json(
          paths.map((path) => ({ path, signedURL: `/signed/${path}`, error: null })),
        );
      }
      return Response.json([]);
    }) as typeof fetch;
    try {
      await run(sent);
    } finally {
      globalThis.fetch = realFetch;
      if (SUPABASE_URL === undefined) delete process.env.SUPABASE_URL;
      else process.env.SUPABASE_URL = SUPABASE_URL;
      if (SUPABASE_SERVICE_ROLE_KEY === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
      else process.env.SUPABASE_SERVICE_ROLE_KEY = SUPABASE_SERVICE_ROLE_KEY;
    }
  }

  const headers = { authorization: `Bearer ${TOKEN}` };

  test("journal : un seul lien, celui de sa propre capture", async () => {
    await withServer(async (sent) => {
      const res = await handlePlatformTrades(
        new Request("https://tradevault.be/api/platforms/trades", { headers }),
      );
      expect(res.status).toBe(200);
      expect(sent).toEqual([mine]);
      const { trades } = (await res.json()) as { trades: { screenshots: string[] }[] };
      expect(trades[0].screenshots).toHaveLength(1);
      expect(trades[0].screenshots[0].endsWith(`/signed/${mine}`)).toBe(true);
    });
  });

  test("suppression : n'efface que sa propre capture", async () => {
    await withServer(async (sent) => {
      const res = await handlePlatformDelete(
        new Request("https://tradevault.be/api/platforms/delete", {
          method: "POST",
          headers,
          body: JSON.stringify({ id: "t1" }),
        }),
      );
      expect(res.status).toBe(200);
      expect(sent).toEqual([mine]);
    });
  });
});
