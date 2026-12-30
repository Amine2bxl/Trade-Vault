import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { CRON_EFFECTS, CRON_TASK_IDS, cronMode, effectAllowed } from "../src/backend/cron-tasks";
import { runCronTask, safeError, type CronRunRow } from "../src/backend/cron-runner.server";
import { lifecyclePass } from "../src/backend/lifecycle-emails.server";
import {
  firstTradeEmail,
  trialEndingEmail,
  welcomeEmail,
  winbackEmail,
} from "../src/backend/email-templates.server";
import { LIFETIME_EUR, MONTHLY_EUR } from "../src/domain/plans";

/**
 * LE PREMIER PASSAGE DES TÂCHES PLANIFIÉES.
 *
 * Elles n'ont jamais tourné en production. Le jour où `CRON_SECRET` est posée,
 * rien ne doit partir vers un utilisateur sans un second geste explicite.
 */

const KEYS = ["CRON_TASKS", "CRON_ALLOW", "RESEND_API_KEY", "EMAIL_FROM"] as const;
const saved: Record<string, string | undefined> = {};
const realFetch = globalThis.fetch;
const realError = console.error;
let logs: string[] = [];

beforeEach(() => {
  for (const k of KEYS) {
    saved[k] = process.env[k];
    delete process.env[k];
  }
  logs = [];
  console.error = (...args: unknown[]) => void logs.push(args.map(String).join(" "));
});
afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  globalThis.fetch = realFetch;
  console.error = realError;
});

describe("les interrupteurs", () => {
  test("sans réglage, tout tourne à blanc et aucun envoi n'est permis", () => {
    for (const id of CRON_TASK_IDS) expect(cronMode(id, undefined)).toBe("dry");
    for (const e of CRON_EFFECTS) expect(effectAllowed(e, undefined)).toBe(false);
  });
  test("chaque tâche se règle seule, une faute de frappe reste à blanc", () => {
    const raw = "economic-calendar:on, Broker-Sync:OFF, maintenance:oui";
    expect(cronMode("economic-calendar", raw)).toBe("on");
    expect(cronMode("broker-sync", raw)).toBe("off");
    expect(cronMode("maintenance", raw)).toBe("dry");
    expect(cronMode("monthly-reports", raw)).toBe("dry");
  });
  test("un effet s'autorise par son nom exact", () => {
    expect(effectAllowed("welcome-email", "welcome-email, report-push")).toBe(true);
    expect(effectAllowed("goal-push", "welcome-email, report-push")).toBe(false);
  });
});

describe("la trace de chaque passage", () => {
  const collect = () => {
    const rows: CronRunRow[] = [];
    return { rows, save: async (r: CronRunRow) => void rows.push(r) };
  };
  test("réussite : mode, durée, compteurs, sans curseur de compte", async () => {
    const { rows, save } = collect();
    const res = await runCronTask(
      "pattern-scan",
      async ({ dry }) => ({ dry, accounts: 3, resumeAfter: "u-1" }),
      save,
    );
    expect(res.status).toBe(200);
    expect(rows[0]).toMatchObject({
      mode: "dry",
      status: "ok",
      result: { dry: true, accounts: 3 },
    });
    expect(Object.keys(rows[0].result)).not.toContain("resumeAfter");
    expect(rows[0].duration_ms).toBeGreaterThanOrEqual(0);
  });
  test("échec : l'erreur est notée sans adresse ni identifiant", async () => {
    const { rows, save } = collect();
    const res = await runCronTask(
      "maintenance",
      async () => {
        throw new Error("échec pour lea@exemple.fr 0f8fad5b-d9cb-469f-a165-70867728950e");
      },
      save,
    );
    expect(res.status).toBe(500);
    expect(rows[0]).toMatchObject({ status: "error", error: "échec pour [adresse] [id]" });
  });
  test("coupée : le travail n'est pas appelé", async () => {
    process.env.CRON_TASKS = "maintenance:off";
    const { rows, save } = collect();
    let called = false;
    await runCronTask("maintenance", async () => ((called = true), {}), save);
    expect(called).toBe(false);
    expect(rows[0]).toMatchObject({ mode: "off", status: "skipped" });
  });
  test("une erreur rendue sans être levée compte comme un échec", async () => {
    const { rows, save } = collect();
    await runCronTask("market-history", async () => ({ error: "no series" }), save);
    expect(rows[0]).toMatchObject({ status: "error", error: "no series" });
  });
  test("safeError accepte n'importe quoi", () => {
    expect(safeError({ message: "to: a.b+c@d.io, refusé" })).toBe("to: [adresse], refusé");
    expect(safeError(undefined)).toBe("undefined");
  });
});

/** Une base en mémoire, juste assez large pour `lifecyclePass`. */
type Row = Record<string, unknown>;
function memoryDb(tables: Record<string, Row[]>) {
  const writes: string[] = [];
  const from = (name: string) => {
    const table = (tables[name] ??= []);
    const filters: ((r: Row) => boolean)[] = [];
    let action: "select" | "update" | "delete" = "select";
    let patch: Row = {};
    let window: [number, number] | null = null;
    const cmp = (f: (a: string, b: string) => boolean) => (c: string, v: unknown) => {
      filters.push((r) => r[c] != null && f(String(r[c]), String(v)));
      return q;
    };
    const run = () => {
      const hit = table.filter((r) => filters.every((f) => f(r)));
      if (action === "select") return window ? hit.slice(window[0], window[1] + 1) : hit;
      writes.push(`${action} ${name}`);
      if (action === "update") hit.forEach((r) => Object.assign(r, patch));
      else tables[name] = table.filter((r) => !hit.includes(r));
      return hit;
    };
    const q = {
      select: () => q,
      update: (p: Row) => ((action = "update"), (patch = p), q),
      delete: () => ((action = "delete"), q),
      insert: async (r: Row) => {
        const twice = table.some((x) => x.user_id === r.user_id && x.email_key === r.email_key);
        if (twice) return { error: { message: "duplicate key" } };
        writes.push(`insert ${name}`);
        table.push(r);
        return { error: null };
      },
      eq: cmp((a, b) => a === b),
      gt: cmp((a, b) => a > b),
      gte: cmp((a, b) => a >= b),
      lt: cmp((a, b) => a < b),
      lte: cmp((a, b) => a <= b),
      in: (c: string, v: unknown[]) => (filters.push((r) => v.includes(r[c])), q),
      not: (c: string, _op: string, v: unknown) => (
        filters.push((r) => (v === null ? r[c] != null : r[c] !== v)),
        q
      ),
      order: () => q,
      limit: () => q,
      range: (a: number, b: number) => ((window = [a, b]), q),
      maybeSingle: async () => ({ data: run()[0] ?? null, error: null }),
      then: (ok: (v: { data: Row[]; error: null }) => unknown) => ok({ data: run(), error: null }),
    };
    return q;
  };
  return { from, tables, writes };
}

const days = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
const fixture = () =>
  memoryDb({
    profiles: [
      { id: "u1", email: "lea@exemple.fr", name: "Léa", language: "fr", onboarded_at: days(-1) },
      { id: "u2", email: "sam@example.com", name: "Sam", language: "en", onboarded_at: days(-60) },
    ],
    subscriptions: [
      { user_id: "u2", status: "trialing", source: "trial", trial_ends_at: days(-20) },
      {
        user_id: "u3",
        status: "active",
        source: "comp",
        plan: "lifetime",
        current_period_end: days(-1),
      },
      { user_id: "u4", status: "active", source: "stripe", current_period_end: days(-1) },
    ],
    email_log: [],
  });

describe("le passage quotidien", () => {
  test("à blanc : il compte, n'écrit rien, n'envoie rien", async () => {
    process.env.CRON_ALLOW = CRON_EFFECTS.join(",");
    process.env.RESEND_API_KEY = "x";
    let calls = 0;
    globalThis.fetch = (async () => (calls++, new Response("{}"))) as unknown as typeof fetch;
    const db = fixture();
    const r = await lifecyclePass(db, "https://x.test", true);
    expect(r).toMatchObject({ expiredTrials: 1, expiredPaid: 1, welcomeWaiting: 1 });
    expect(db.writes).toEqual([]);
    expect(calls).toBe(0);
  });

  test("réel sans autorisation : les échéances tombent, aucun e-mail n'est réservé", async () => {
    const db = fixture();
    const r = await lifecyclePass(db, "https://x.test", false);
    expect(r).toMatchObject({ expiredTrials: 1, expiredPaid: 1, welcomeWaiting: 1 });
    expect(db.tables.email_log).toEqual([]);
    const status = Object.fromEntries(db.tables.subscriptions.map((s) => [s.user_id, s.status]));
    // Stripe pilote ses propres échéances : on n'y touche pas.
    expect(status).toEqual({ u2: "expired", u3: "expired", u4: "active" });
  });

  test("1 200 accès échus tombent tous en un seul passage", async () => {
    const db = memoryDb({
      subscriptions: Array.from({ length: 1200 }, (_, i) => ({
        user_id: `u${i}`,
        status: "active",
        source: "comp",
        plan: "lifetime",
        current_period_end: days(-1),
      })),
    });
    expect(await lifecyclePass(db, "https://x.test", false)).toMatchObject({ expiredPaid: 1200 });
    expect(db.tables.subscriptions.every((s) => s.status === "expired")).toBe(true);
  });

  test("réel et autorisé : la bienvenue manquée part une fois, en français", async () => {
    process.env.CRON_ALLOW = "welcome-email";
    process.env.RESEND_API_KEY = "x";
    const sent: { to: string; subject: string }[] = [];
    globalThis.fetch = (async (_u: string, init: RequestInit) => {
      sent.push(JSON.parse(String(init.body)));
      return new Response("{}");
    }) as unknown as typeof fetch;
    const db = fixture();
    expect(await lifecyclePass(db, "https://x.test", false)).toMatchObject({ welcomeSent: 1 });
    await lifecyclePass(db, "https://x.test", false);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: "lea@exemple.fr", subject: "Léa, ton journal est prêt" });
  });

  test("premier trade : un seul rappel, et seulement à qui n'en a noté aucun", async () => {
    process.env.CRON_ALLOW = "first-trade-email";
    process.env.RESEND_API_KEY = "x";
    const sent: { to: string }[] = [];
    globalThis.fetch = (async (_u: string, init: RequestInit) => {
      sent.push(JSON.parse(String(init.body)));
      return new Response("{}");
    }) as unknown as typeof fetch;
    const person = (id: string, since: number) => ({
      id,
      email: `${id}@example.com`,
      name: "",
      language: "en",
      onboarded_at: days(-since),
    });
    const db = memoryDb({
      profiles: [
        person("trop-tot", 1),
        person("vide", 3),
        person("exemples", 3),
        person("actif", 3),
        person("trop-tard", 9),
      ],
      trades: [
        { user_id: "exemples", is_example: true },
        { user_id: "actif", is_example: false },
      ],
      subscriptions: [],
      email_log: [],
    });
    expect(await lifecyclePass(db, "https://x.test", false)).toMatchObject({ firstTradeSent: 2 });
    await lifecyclePass(db, "https://x.test", false);
    expect(sent.map((m) => m.to).sort()).toEqual(["exemples@example.com", "vide@example.com"]);
  });

  test("un envoi raté rend sa réservation, et le journal ne nomme personne", async () => {
    process.env.CRON_ALLOW = "welcome-email";
    process.env.RESEND_API_KEY = "x";
    globalThis.fetch = (async () =>
      new Response('{"message":"lea@exemple.fr is not verified"}', {
        status: 403,
      })) as unknown as typeof fetch;
    const db = fixture();
    expect(await lifecyclePass(db, "https://x.test", false)).toMatchObject({ welcomeFailed: 1 });
    expect(db.tables.email_log).toEqual([]);
    expect(logs.length).toBeGreaterThan(0);
    expect(logs.join("\n")).not.toMatch(/Léa|lea@|exemple/);
  });

  test("sans clé d'envoi, le journal ne contient pas le prénom", async () => {
    process.env.CRON_ALLOW = "welcome-email";
    await lifecyclePass(fixture(), "https://x.test", false);
    expect(logs.join("\n")).toContain("RESEND_API_KEY");
    expect(logs.join("\n")).not.toMatch(/Léa|lea@/);
  });
});

describe("les e-mails", () => {
  const builders = { welcomeEmail, firstTradeEmail, trialEndingEmail, winbackEmail };
  for (const [name, build] of Object.entries(builders)) {
    test(`${name} suit la langue du compte`, () => {
      const base = { name: "Léa Martin", pain: "overtrading", goal: "discipline" };
      const fr = build({ ...base, language: "fr" }, "https://x.test");
      const en = build({ ...base, language: "en" }, "https://x.test");
      expect(fr.html).toContain('lang="fr"');
      expect(en.html).toContain('lang="en"');
      expect(fr.subject).not.toBe(en.subject);
      // Une langue sans traduction reçoit l'anglais.
      expect(build({ ...base, language: "de" }, "https://x.test")).toEqual(en);
      for (const { html } of [fr, en]) {
        expect(html).toContain("TradeVault");
        expect(html).not.toContain("TradeVault");
        expect(html).not.toContain("undefined");
      }
    });
  }
  test("la bienvenue ne promet plus un essai qui n'existe pas", () => {
    for (const language of ["fr", "en"])
      expect(welcomeEmail({ name: "", language }, "https://x.test").html).not.toMatch(
        /14 (jours|days)|essai|trial/i,
      );
  });
  test("les prix viennent du catalogue", () => {
    const { html } = trialEndingEmail({ name: "", language: "fr" }, "https://x.test");
    expect(html).toContain(`${MONTHLY_EUR} € par mois`);
    expect(html).toContain(`${LIFETIME_EUR} € une seule fois`);
  });
  test("un prénom ne peut pas injecter de HTML", () => {
    const { html } = welcomeEmail({ name: "<img/src=x>", language: "en" }, "https://x.test");
    expect(html).not.toContain("<img/src=x>");
  });
});
