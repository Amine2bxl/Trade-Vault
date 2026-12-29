import { afterEach, beforeEach, describe, expect, test } from "bun:test";

/**
 * LES WEBHOOKS DE PAIEMENT FACE AUX INCIDENTS — sans réseau.
 *
 * Les vrais gestionnaires tournent avec le vrai client Supabase ; seul `fetch`
 * est simulé. Ce qui est vérifié : un paiement ne se perd pas quand le serveur
 * s'arrête en plein traitement, un événement rejoué ne compte pas deux fois,
 * la rotation du secret Stripe ne refuse rien, et une réduction recréée
 * s'applique au bon pourcentage.
 */

const SUPABASE = "http://supabase.test";
const ENV = {
  SUPABASE_URL: SUPABASE,
  SUPABASE_SERVICE_ROLE_KEY: "service",
  STRIPE_SECRET_KEY: "sk_test_doublure",
  STRIPE_WEBHOOK_SECRET: "whsec_nouveau",
  COINBASE_COMMERCE_WEBHOOK_SECRET: "cc_doublure",
};

const { handleStripeWebhook } = await import("../src/backend/billing.server");
const { handleCryptoWebhook } = await import("../src/backend/crypto-pay.server");
const { ensureDiscountStripeCoupon } = await import("../src/backend/promo.server");

const traites = new Set<string>();
const journal: string[] = [];
const projections: Record<string, unknown>[] = [];
const coupons = new Map<string, string>();
let abonnement: Record<string, unknown> | null = null;
/** Ce que fait la projection : réussir, échouer, ou ne jamais répondre. */
let projection: "ok" | "erreur" | "coupure" = "ok";
let lectureEnPanne = false;
const coupures: string[] = [];

const json = (body: unknown, status = 200) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

async function reseau(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const r = new Request(input, init);
  const url = new URL(r.url);
  if (url.origin === SUPABASE) {
    if (url.pathname === "/rest/v1/processed_webhook_events") {
      if (r.method === "GET") {
        const id = url.searchParams.get("event_id")?.replace(/^eq\./, "") ?? "";
        const lignes = traites.has(id) ? [{ event_id: id }] : [];
        const un = (r.headers.get("accept") ?? "").includes("pgrst.object");
        return json(un ? (lignes[0] ?? null) : lignes);
      }
      if (r.method === "DELETE") {
        traites.delete(url.searchParams.get("event_id")?.replace(/^eq\./, "") ?? "");
        return json(undefined, 204);
      }
      const { event_id } = (await r.json()) as { event_id: string };
      if (traites.has(event_id)) return json({ code: "23505", message: "duplicate" }, 409);
      traites.add(event_id);
      journal.push("marque");
      return json(undefined, 201);
    }
    if (url.pathname === "/rest/v1/rpc/apply_subscription_event") {
      if (projection === "coupure") return new Promise<Response>(() => {});
      if (projection === "erreur") return json({ message: "indisponible" }, 500);
      const args = (await r.json()) as Record<string, unknown>;
      projections.push(args);
      journal.push("projection");
      abonnement = {
        current_period_end: args.p_current_period_end,
        crypto_charge_id: args.p_crypto_charge_id,
      };
      return json("applied");
    }
    if (url.pathname === "/rest/v1/subscriptions") {
      if (lectureEnPanne) return json({ message: "indisponible" }, 500);
      const un = (r.headers.get("accept") ?? "").includes("pgrst.object");
      return json(un ? abonnement : abonnement ? [abonnement] : []);
    }
    return json([]);
  }
  if (url.pathname.startsWith("/v1/subscriptions/")) {
    coupures.push(url.pathname.split("/")[3]);
    return json({});
  }
  if (url.pathname === "/v1/coupons") {
    const p = new URLSearchParams(await r.text());
    const id = p.get("id") ?? "";
    if (coupons.has(id)) return json({ error: { message: "Coupon already exists." } }, 400);
    coupons.set(id, p.get("percent_off") ?? "");
    return json({ id });
  }
  return json({ error: { message: `route inconnue ${url.pathname}` } }, 404);
}

const fetchOriginal = globalThis.fetch;
const envOriginal: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const [cle, valeur] of Object.entries(ENV)) {
    envOriginal[cle] = process.env[cle];
    process.env[cle] = valeur;
  }
  globalThis.fetch = reseau as typeof fetch;
  traites.clear();
  coupons.clear();
  journal.length = 0;
  projections.length = 0;
  abonnement = null;
  projection = "ok";
  lectureEnPanne = false;
  coupures.length = 0;
});

afterEach(() => {
  globalThis.fetch = fetchOriginal;
  for (const [cle, valeur] of Object.entries(envOriginal)) {
    if (valeur === undefined) delete process.env[cle];
    else process.env[cle] = valeur;
  }
});

async function hmac(secret: string, message: string): Promise<string> {
  const cle = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", cle, new TextEncoder().encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const maintenant = () => Math.floor(Date.now() / 1000);

const mensuel = (id: string) =>
  JSON.stringify({
    id,
    type: "customer.subscription.updated",
    created: maintenant(),
    data: {
      object: {
        id: "sub_1",
        customer: "cus_1",
        status: "active",
        metadata: { user_id: "u1", plan: "elite_monthly", offer: "monthly-2026-11" },
      },
    },
  });

/** Livraison Stripe signée avec chacun des secrets donnés, dans cet ordre. */
async function stripe(payload: string, secrets = ["whsec_nouveau"]) {
  const t = maintenant();
  const v1 = await Promise.all(secrets.map((s) => hmac(s, `${t}.${payload}`)));
  return handleStripeWebhook(
    new Request("https://tradevault.test/api/stripe/webhook", {
      method: "POST",
      headers: { "stripe-signature": [`t=${t}`, ...v1.map((v) => `v1=${v}`)].join(",") },
      body: payload,
    }),
  );
}

async function coinbase(id: string, chargeId: string) {
  const payload = JSON.stringify({
    event: {
      id,
      type: "charge:confirmed",
      data: { id: chargeId, metadata: { user_id: "u1", plan: "elite_monthly" } },
    },
  });
  return handleCryptoWebhook(
    new Request("https://tradevault.test/api/crypto/webhook", {
      method: "POST",
      headers: { "x-cc-webhook-signature": await hmac("cc_doublure", payload) },
      body: payload,
    }),
  );
}

/** Le serveur est arrêté pendant l'écriture : la réponse ne vient jamais. */
async function coupe(livraison: Promise<Response>) {
  const fin = await Promise.race([
    livraison.then(() => "répondu"),
    new Promise((ok) => setTimeout(() => ok("coupé"), 50)),
  ]);
  expect(fin).toBe("coupé");
}

for (const [nom, livrer] of [
  ["Stripe", () => stripe(mensuel("evt_1"))],
  ["Coinbase", () => coinbase("evt_1", "ch_1")],
] as const) {
  describe(`webhook ${nom} : reprise`, () => {
    test("serveur arrêté en plein traitement : la livraison suivante est traitée", async () => {
      projection = "coupure";
      await coupe(livrer());
      projection = "ok";
      const res = await livrer();
      expect(res.status).toBe(200);
      expect(projections).toHaveLength(1);
    });

    test("échec de l'écriture : 500, puis la livraison suivante est traitée", async () => {
      projection = "erreur";
      expect((await livrer()).status).toBe(500);
      expect(traites.size).toBe(0);
      projection = "ok";
      expect((await livrer()).status).toBe(200);
      expect(projections).toHaveLength(1);
    });

    test("événement marqué APRÈS l'écriture, et traité une seule fois", async () => {
      expect((await livrer()).status).toBe(200);
      expect(journal).toEqual(["projection", "marque"]);
      const rejeu = await livrer();
      expect(await rejeu.json()).toMatchObject({ received: true, deduped: true });
      expect(projections).toHaveLength(1);
    });
  });
}

describe("abonnement illisible au moment du paiement", () => {
  test("crypto : 500, puis le renouvellement garde les jours restants", async () => {
    const fin = Date.now() + 10 * 86_400_000;
    abonnement = { current_period_end: new Date(fin).toISOString(), crypto_charge_id: "ch_0" };
    lectureEnPanne = true;
    expect((await coinbase("evt_1", "ch_1")).status).toBe(500);
    expect(projections).toHaveLength(0);
    lectureEnPanne = false;
    expect((await coinbase("evt_1", "ch_1")).status).toBe(200);
    expect(Date.parse(String(projections[0].p_current_period_end))).toBeGreaterThan(
      fin + 25 * 86_400_000,
    );
  });

  test("licence : 500, puis le mensuel en cours est bien coupé", async () => {
    abonnement = { stripe_subscription_id: "sub_1", plan: "elite_monthly" };
    const achat = JSON.stringify({
      id: "evt_1",
      type: "checkout.session.completed",
      created: maintenant(),
      data: {
        object: {
          mode: "payment",
          payment_status: "paid",
          customer: "cus_1",
          metadata: { user_id: "u1", plan: "lifetime" },
        },
      },
    });
    lectureEnPanne = true;
    expect((await stripe(achat)).status).toBe(500);
    expect(projections).toHaveLength(0);
    lectureEnPanne = false;
    expect((await stripe(achat)).status).toBe(200);
    expect(coupures).toEqual(["sub_1"]);
  });
});

describe("webhook Coinbase : période payée", () => {
  test("écriture faite mais marque perdue : le rejeu n'ajoute pas une seconde période", async () => {
    await coinbase("evt_1", "ch_1");
    traites.clear();
    const rejeu = await coinbase("evt_1", "ch_1");
    expect(rejeu.status).toBe(200);
    expect(projections).toHaveLength(1);
  });
});

describe("signature Stripe pendant la rotation du secret", () => {
  test("une des signatures suffit, quel que soit l'ordre", async () => {
    expect((await stripe(mensuel("evt_1"), ["whsec_nouveau", "whsec_ancien"])).status).toBe(200);
    expect((await stripe(mensuel("evt_2"), ["whsec_ancien", "whsec_nouveau"])).status).toBe(200);
    expect(projections).toHaveLength(2);
  });

  test("aucune signature valable : refusé, rien d'écrit", async () => {
    expect((await stripe(mensuel("evt_1"), ["whsec_ancien", "whsec_autre"])).status).toBe(400);
    expect((await stripe(mensuel("evt_1"), [])).status).toBe(400);
    expect(journal).toEqual([]);
  });
});

describe("coupon d'un code de réduction", () => {
  test("code recréé avec un autre pourcentage : le client reçoit le nouveau", async () => {
    const avant = await ensureDiscountStripeCoupon("PARTNER", 20);
    const apres = await ensureDiscountStripeCoupon("PARTNER", 30);
    expect(coupons.get(avant)).toBe("20");
    expect(coupons.get(apres)).toBe("30");
  });

  test("même code, même pourcentage : un seul coupon, réutilisé", async () => {
    const un = await ensureDiscountStripeCoupon("PARTNER", 20);
    expect(await ensureDiscountStripeCoupon("PARTNER", 20)).toBe(un);
    expect(coupons.size).toBe(1);
  });
});
