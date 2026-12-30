/**
 * TEST DE PIPELINE DE L'EXTENSION — vrai Chromium, extension chargée, source
 * SYNTHÉTIQUE. `bun run ext:e2e` (Playwright et Chromium requis).
 *
 * CE QUE CE TEST PROUVE : la mécanique MV3 de l'extension, de bout en bout —
 * relais d'un content script, registre durable, révisions, capture réelle de
 * l'onglet (`captureVisibleTab`), file d'envoi, recul après panne, reprise
 * après arrêt du service worker, rechargement de page, onglet masqué, jeton
 * révoqué puis réappairage, fenêtre.
 *
 * CE QU'IL NE PROUVE PAS : la lecture d'Alltra Optimizer (aucun adaptateur
 * n'est livré, voir `docs/BACKTEST_SYNC.md`) ni l'écriture en base. Le serveur
 * est un BOUCHON en mémoire qui applique les VRAIES fonctions du contrat
 * (`validateSnapshot`, `positionToTradeRows`) ; la base réelle est éprouvée par
 * `tests/sql/platforms.sql`, le serveur par `tests/platformIngest.test.ts`.
 */
import { createRequire } from "node:module";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import {
  positionToTradeRows,
  tradeExternalId,
  validateSnapshot,
} from "../../../src/modules/platforms";

const require = createRequire(import.meta.url);
const pwPath = require.resolve("playwright", {
  paths: [process.env.NODE_PATH ?? "", "/opt/node-tools/node_modules"].filter(Boolean),
});
const { chromium } = require(pwPath) as typeof import("playwright");

const PORT = 4173; // une origine de l'app acceptée par le build de développement
const ORIGIN = `http://localhost:${PORT}`;
const ROOT = resolve(import.meta.dir, "../..");
const OUT = resolve(process.env.E2E_OUT ?? mkdtempSync(join(tmpdir(), "tv-ext-e2e-")));
mkdirSync(OUT, { recursive: true });
const EXT_DIR = join(OUT, "extension");

// ── Bouchon du serveur ───────────────────────────────────────────────────
const stub = {
  codes: new Set<string>(),
  tokens: new Map<string, { revoked: boolean }>(),
  positions: new Map<string, { revision: number; status: string; symbol?: string }>(),
  trades: new Map<string, Record<string, unknown>>(),
  tradeWrites: 0,
  shots: [] as { key: string; kind: string; bytes: number; jpeg: boolean }[],
  eventsFailWith: 0,
  reviews: new Map<string, Record<string, unknown>>(),
  eventRequests: 0,
  /** Trade → position, et captures reçues par position (servies sous /shots/). */
  tradeKeys: new Map<string, string>(),
  /** Compte de la connexion (choisi dans l'extension). */
  account: "acc-bt",
  /** Panne simulée de la route de revue (0 = répond). */
  reviewFailWith: 0,
  deleted: new Set<string>(),
  shotFiles: new Map<string, string[]>(),
};
const STUB_ACCOUNTS = [
  { id: "acc-bt", name: "Backtests", type: "backtest" },
  { id: "acc-prop", name: "Apex 50K", type: "prop" },
];
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json" } });
const authed = (req: Request) => {
  const t = (req.headers.get("authorization") ?? "").replace("Bearer ", "");
  const rec = stub.tokens.get(t);
  return rec && !rec.revoked;
};

const SITE_PORT = 5179; // une AUTRE origine : le « site de backtest » de test
const siteServer = Bun.serve({
  port: SITE_PORT,
  fetch: (req) =>
    new Response(
      readFileSync(
        join(import.meta.dir, new URL(req.url).pathname === "/tv.html" ? "tv.html" : "site.html"),
      ),
      { headers: { "content-type": "text/html" } },
    ),
});

const server = Bun.serve({
  port: PORT,
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === "/fixture.html") {
      return new Response(readFileSync(join(import.meta.dir, "fixture.html")), {
        headers: { "content-type": "text/html" },
      });
    }
    if (url.pathname === "/api/platforms/pair") {
      const { code } = (await req.json()) as { code: string };
      if (!stub.codes.delete(code)) return json({ error: "pairing_invalid" }, 404);
      const token = `tvx_${crypto.randomUUID().replaceAll("-", "").padEnd(43, "x").slice(0, 43)}`;
      stub.tokens.set(token, { revoked: false });
      return json({
        token,
        tokenExpiresAt: new Date(Date.now() + 30 * 864e5).toISOString(),
        platform: "alltra_optimizer",
        account: { id: "acc-bt", name: "Backtests", type: "backtest" },
      });
    }
    if (url.pathname === "/api/platforms/events") {
      stub.eventRequests++;
      if (!authed(req)) return json({ error: "token_expired" }, 401);
      if (stub.eventsFailWith) return new Response("down", { status: stub.eventsFailWith });
      const body = (await req.json()) as { positions: unknown[] };
      const results = body.positions.map((raw) => {
        const v = validateSnapshot(raw);
        if (!v.ok) return { externalId: "", revision: -1, status: "rejected", error: v.error };
        const s = v.value;
        const key = `${s.sessionId}:${s.externalId}`;
        const known = stub.positions.get(key);
        if (known && known.revision >= s.revision)
          return { externalId: s.externalId, revision: s.revision, status: "stale" };
        stub.positions.set(key, { revision: s.revision, status: s.status, symbol: s.symbol });
        if (s.status === "closed") {
          const rows = positionToTradeRows(s);
          if (rows.ok) {
            const id = tradeExternalId(s);
            if (!stub.trades.has(id)) stub.tradeWrites++;
            stub.trades.set(id, {
              account: stub.account,
              ...(stub.trades.get(id) ?? rows.insert),
              ...rows.update,
            });
            stub.tradeKeys.set(id, key);
            return {
              externalId: s.externalId,
              revision: s.revision,
              status: "synced",
              tradeId: id,
            };
          }
        }
        return { externalId: s.externalId, revision: s.revision, status: "synced", tradeId: null };
      });
      return json({ results });
    }
    if (url.pathname === "/api/platforms/screenshot") {
      if (!authed(req)) return json({ error: "unauthorized" }, 401);
      const key = `${url.searchParams.get("sessionId")}:${url.searchParams.get("externalId")}`;
      if (!stub.positions.has(key)) return json({ error: "unknown_position" }, 409);
      const bytes = new Uint8Array(await req.arrayBuffer());
      const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
      stub.shots.push({ key, kind: url.searchParams.get("kind") ?? "", bytes: bytes.length, jpeg });
      const file = `capture-${stub.shots.length}-${url.searchParams.get("kind")}.jpg`;
      writeFileSync(join(OUT, file), bytes);
      stub.shotFiles.set(key, [...(stub.shotFiles.get(key) ?? []), file]);
      return json({ status: "synced" });
    }
    if (url.pathname.startsWith("/shots/")) {
      return new Response(readFileSync(join(OUT, url.pathname.slice(7).replace(/[^\w.-]/g, ""))), {
        headers: { "content-type": "image/jpeg" },
      });
    }
    if (url.pathname === "/api/platforms/trades") {
      if (!authed(req)) return json({ error: "unauthorized" }, 401);
      const one = url.searchParams.get("id");
      const month = url.searchParams.get("month");
      return json({
        trades: [...stub.trades.entries()]
          .filter(([id]) => !one || id === one)
          .filter(([, t]) => (t.account ?? "acc-bt") === stub.account)
          .filter(([, t]) => !month || String(t.trade_date).startsWith(month))
          .reverse()
          .map(([id, t]) => ({
            ...t,
            id,
            screenshots: (stub.shotFiles.get(stub.tradeKeys.get(id) ?? "") ?? []).map(
              (f) => `http://localhost:${PORT}/shots/${f}`,
            ),
            review_pending: !stub.reviews.has(id),
            plan_respected: (stub.reviews.get(id)?.planRespected as string | undefined) ?? null,
            setup_quality:
              (stub.reviews.get(id)?.setupQuality as number | undefined) ?? t.setup_quality,
            reason: null,
          })),
      });
    }
    if (url.pathname === "/api/platforms/review") {
      if (!authed(req)) return json({ error: "unauthorized" }, 401);
      if (stub.reviewFailWith) return json({ error: "down" }, stub.reviewFailWith);
      const body = (await req.json()) as Record<string, unknown>;
      // Revue par POSITION : le trade qu'elle est devenue, s'il existe déjà.
      const pos = body.position as { sessionId: string; externalId: string } | undefined;
      const id = pos
        ? [...stub.tradeKeys.entries()].find(
            ([, k]) => k === `${pos.sessionId}:${pos.externalId}`,
          )?.[0]
        : (body.id as string);
      if (!id) return json({ error: "trade_not_ready" }, 409);
      if (!stub.trades.has(id)) return json({ error: "not_found" }, 404);
      if (body.expectPending === true && stub.reviews.has(id))
        return json({ error: "conflict" }, 409);
      stub.reviews.set(id, body);
      return json({ ok: true, id });
    }
    if (url.pathname === "/api/platforms/delete") {
      if (!authed(req)) return json({ error: "unauthorized" }, 401);
      const { id } = (await req.json()) as { id: string };
      if (!stub.trades.has(id)) return json({ error: "not_found" }, 404);
      stub.trades.delete(id);
      stub.deleted.add(id);
      return json({ ok: true });
    }
    if (url.pathname === "/api/platforms/accounts") {
      if (!authed(req)) return json({ error: "unauthorized" }, 401);
      return json({ accounts: STUB_ACCOUNTS, current: stub.account });
    }
    if (url.pathname === "/api/platforms/account") {
      if (!authed(req)) return json({ error: "unauthorized" }, 401);
      const { accountId } = (await req.json()) as { accountId: string };
      const account = STUB_ACCOUNTS.find((a) => a.id === accountId);
      if (!account) return json({ error: "not_found" }, 404);
      stub.account = account.id;
      return json({ account });
    }
    if (url.pathname === "/api/platforms/disconnect") return json({ ok: true });
    return new Response("not found", { status: 404 });
  },
});

// ── Utilitaires du scénario ──────────────────────────────────────────────
const results: { step: string; ok: boolean; detail?: string }[] = [];
function check(step: string, ok: boolean, detail?: unknown) {
  results.push({ step, ok, detail: detail === undefined ? undefined : JSON.stringify(detail) });
  console.log(
    `${ok ? "PASS" : "FAIL"}  ${step}${ok || detail === undefined ? "" : `  ${JSON.stringify(detail)}`}`,
  );
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(fn: () => boolean | Promise<boolean>, ms = 8000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return true;
    await sleep(100);
  }
  return fn();
}

const leg = (side: "buy" | "sell", quantity: number, price: number, at: string) => ({
  side,
  quantity,
  price,
  at,
});
const base = {
  platform: "alltra_optimizer",
  sessionId: "s-e2e",
  symbol: "NQ",
  contract: "NQH3",
  direction: "long",
  timeframe: "1m",
  sourceTimezone: "America/New_York",
  initialStopLoss: 11990,
  currentStopLoss: 11990,
  initialTakeProfit: 12040,
  currentTakeProfit: 12040,
};
const observation = (over: Record<string, unknown>) => ({
  type: "observation",
  observation: { ...base, observedAt: new Date().toISOString(), ...over },
});

// ── Build de test, navigateur ────────────────────────────────────────────
const build = spawnSync(
  "bun",
  ["run", join(ROOT, "scripts/build.ts"), `--test-adapter=${ORIGIN}`, `--out=${EXT_DIR}`],
  {
    stdio: "inherit",
  },
);
if (build.status !== 0) throw new Error("extension build failed");

// Profil neuf à chaque exécution : un état hérité fausserait le test.
const context = await chromium.launchPersistentContext(
  mkdtempSync(join(tmpdir(), "tv-ext-profile-")),
  {
    // L'obus « headless shell » ne charge pas d'extension : Chromium complet,
    // en mode sans affichage.
    channel: "chromium",
    headless: true,
    args: [`--disable-extensions-except=${EXT_DIR}`, `--load-extension=${EXT_DIR}`],
    viewport: { width: 1100, height: 600 },
  },
);
try {
  let [worker] = context.serviceWorkers();
  worker ??= await context.waitForEvent("serviceworker");
  const extensionId = new URL(worker.url()).host;
  check("service worker MV3 démarré", Boolean(extensionId), worker.url());

  const page = await context.newPage();
  await page.goto(`${ORIGIN}/fixture.html`);
  await page.bringToFront();
  const installed = await page.evaluate(
    () => document.documentElement.dataset.tvBacktestSync ?? null,
  );
  const version = JSON.parse(readFileSync(join(ROOT, "manifest.json"), "utf8")).version;
  check("le pont TradeVault signale l'extension installée", installed === version, installed);

  const ping = await page.evaluate(() =>
    (window as never as { appMessage: (p: unknown) => Promise<unknown> }).appMessage({
      type: "tv-ext-ping",
    }),
  );
  check(
    "non appairée au départ",
    (ping as { status?: { paired: boolean } }).status?.paired === false,
    ping,
  );

  const send = (msg: unknown) =>
    page.evaluate(
      (m) =>
        (window as never as { sendToExtension: (x: unknown) => Promise<unknown> }).sendToExtension(
          m,
        ),
      msg,
    );

  // Observation AVANT appairage : gardée en file, rien n'est envoyé.
  const first = (await send(
    observation({
      externalId: "t-1",
      status: "open",
      legs: [leg("buy", 1, 12000, "2023-03-14T13:31:00.000Z")],
      replayAt: "2023-03-14T13:31:00.000Z",
    }),
  )) as { ok: boolean; events: string[] };
  check(
    "ouverture détectée (detected, opened)",
    first.ok && first.events.join() === "detected,opened",
    first,
  );
  await sleep(800);
  check(
    "rien n'est envoyé tant que l'extension n'est pas appairée",
    stub.eventRequests === 0,
    stub.eventRequests,
  );

  // Appairage par code à usage unique.
  stub.codes.add("A".repeat(43));
  const pair = await page.evaluate(
    (code) =>
      (window as never as { appMessage: (p: unknown) => Promise<unknown> }).appMessage({
        type: "tv-ext-pair",
        code,
      }),
    "A".repeat(43),
  );
  check("appairage par code", (pair as { result?: { ok: boolean } }).result?.ok === true, pair);
  const reuse = await page.evaluate(
    (code) =>
      (window as never as { appMessage: (p: unknown) => Promise<unknown> }).appMessage({
        type: "tv-ext-pair",
        code,
      }),
    "A".repeat(43),
  );
  check(
    "un code ne sert qu'une fois",
    (reuse as { result?: { ok: boolean } }).result?.ok === false,
    reuse,
  );

  check(
    "la file en attente part après l'appairage",
    await until(() => stub.positions.get("s-e2e:t-1")?.revision === 1),
    [...stub.positions],
  );
  check(
    "capture d'ENTRÉE réelle de l'onglet, JPEG, envoyée",
    await until(() => stub.shots.some((s) => s.kind === "entry" && s.jpeg && s.bytes > 5000)),
    stub.shots,
  );

  // Vie de la position : ajout, sortie partielle, stop déplacé.
  await send(
    observation({
      externalId: "t-1",
      status: "open",
      legs: [
        leg("buy", 1, 12000, "2023-03-14T13:31:00.000Z"),
        leg("buy", 1, 12004, "2023-03-14T13:34:00.000Z"),
      ],
      replayAt: "2023-03-14T13:34:00.000Z",
    }),
  );
  await send(
    observation({
      externalId: "t-1",
      status: "open",
      legs: [
        leg("buy", 1, 12000, "2023-03-14T13:31:00.000Z"),
        leg("buy", 1, 12004, "2023-03-14T13:34:00.000Z"),
        leg("sell", 1, 12020, "2023-03-14T13:40:00.000Z"),
      ],
      replayAt: "2023-03-14T13:40:00.000Z",
    }),
  );
  const moved = (await send(
    observation({
      externalId: "t-1",
      status: "open",
      currentStopLoss: 12002,
      initialStopLoss: 12002,
      legs: [
        leg("buy", 1, 12000, "2023-03-14T13:31:00.000Z"),
        leg("buy", 1, 12004, "2023-03-14T13:34:00.000Z"),
        leg("sell", 1, 12020, "2023-03-14T13:40:00.000Z"),
      ],
      replayAt: "2023-03-14T13:41:00.000Z",
    }),
  )) as { events: string[] };
  check("stop déplacé : événement stops_updated", moved.events.join() === "stops_updated", moved);
  check(
    "révisions successives sur la MÊME position",
    await until(() => stub.positions.get("s-e2e:t-1")?.revision === 4),
    stub.positions.get("s-e2e:t-1"),
  );

  // Arrêt du service worker (Chrome le fait seul après 30 s d'inactivité).
  const cdp = await context.newCDPSession(page);
  await cdp.send("ServiceWorker.enable");
  await cdp.send("ServiceWorker.stopAllWorkers");
  await sleep(500);

  // Clôture : le service worker redémarre sur le message et reprend l'état durable.
  const closeLegs = [
    leg("buy", 1, 12000, "2023-03-14T13:31:00.000Z"),
    leg("buy", 1, 12004, "2023-03-14T13:34:00.000Z"),
    leg("sell", 1, 12020, "2023-03-14T13:40:00.000Z"),
    leg("sell", 1, 12030, "2023-03-14T13:45:00.000Z"),
  ];
  await page.evaluate(() =>
    (window as never as { drawChart: (l: string, e: number, s: number) => void }).drawChart(
      "09:45 NQ — exit",
      150,
      250,
    ),
  );
  const closed = (await send(
    observation({
      externalId: "t-1",
      status: "closed",
      legs: closeLegs,
      currentStopLoss: 12002,
      netPnl: 1196.5,
      fees: 3.5,
      replayAt: "2023-03-14T13:45:00.000Z",
    }),
  )) as { events: string[] };
  check(
    "clôture après redémarrage du service worker : révision 5, pas de retour à 1",
    closed.events.join() === "closed" &&
      (await until(() => stub.positions.get("s-e2e:t-1")?.revision === 5)),
    { closed, pos: stub.positions.get("s-e2e:t-1") },
  );
  const trade = stub.trades.get("alltra_optimizer:s-e2e:t-1");
  check(
    "une SEULE ligne de journal, stop INITIAL conservé (risque 200 $)",
    stub.tradeWrites === 1 &&
      trade?.risk_amount === 200 &&
      trade?.initial_stop_loss === 11990 &&
      trade?.current_stop_loss === 12002,
    trade,
  );
  check(
    "capture de SORTIE envoyée",
    await until(() => stub.shots.some((s) => s.kind === "exit" && s.jpeg)),
    stub.shots,
  );

  // Rechargement de la page source : la même clôture réobservée ne crée rien.
  const before = stub.eventRequests;
  await page.reload();
  const again = (await send(
    observation({
      externalId: "t-1",
      status: "closed",
      legs: closeLegs,
      currentStopLoss: 12002,
      netPnl: 1196.5,
      fees: 3.5,
      replayAt: "2023-03-14T13:46:00.000Z",
    }),
  )) as { events: string[] };
  await sleep(600);
  check(
    "rechargement : aucune nouvelle révision, aucun envoi",
    again.events.length === 0 && stub.eventRequests === before,
    { again, req: stub.eventRequests - before },
  );

  // Panne du serveur : recul, puis « Réessayer » depuis la fenêtre.
  stub.eventsFailWith = 503;
  await send(
    observation({
      externalId: "t-2",
      status: "open",
      legs: [leg("buy", 2, 12100, "2023-03-14T14:00:00.000Z")],
      replayAt: "2023-03-14T14:00:00.000Z",
    }),
  );
  await sleep(800);
  check("panne serveur : position gardée en file", !stub.positions.has("s-e2e:t-2"));
  stub.eventsFailWith = 0;
  const popup = await context.newPage();
  await popup.setViewportSize({ width: 360, height: 640 });
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await popup.waitForTimeout(500);
  await popup.locator("#open-settings").click();
  await popup.locator(".tv-advanced summary").click();
  await popup.locator("#retry").click();
  check(
    "« Réessayer » vide la file après la panne",
    await until(() => stub.positions.has("s-e2e:t-2")),
    [...stub.positions.keys()],
  );

  // Onglet masqué : pas de capture trompeuse, le trade est quand même synchronisé.
  const other = await context.newPage();
  await other.goto("about:blank");
  await other.bringToFront();
  const hiddenClose = (await send(
    observation({
      externalId: "t-2",
      status: "closed",
      legs: [
        leg("buy", 2, 12100, "2023-03-14T14:00:00.000Z"),
        leg("sell", 2, 12090, "2023-03-14T14:05:00.000Z"),
      ],
      netPnl: -407,
      fees: 7,
      replayAt: "2023-03-14T14:05:00.000Z",
    }),
  )) as { events: string[] };
  await until(() => stub.positions.get("s-e2e:t-2")?.status === "closed");
  await sleep(500);
  check(
    "onglet masqué : trade synchronisé, aucune capture de sortie pour t-2",
    hiddenClose.events.join() === "closed" &&
      stub.trades.has("alltra_optimizer:s-e2e:t-2") &&
      !stub.shots.some((s) => s.key === "s-e2e:t-2" && s.kind === "exit"),
    stub.shots,
  );

  // Jeton révoqué : l'extension s'arrête et le dit ; réappairage, reprise.
  for (const t of stub.tokens.values()) t.revoked = true;
  await page.bringToFront();
  await send(
    observation({
      externalId: "t-3",
      status: "open",
      legs: [leg("buy", 1, 12200, "2023-03-14T15:00:00.000Z")],
      replayAt: "2023-03-14T15:00:00.000Z",
    }),
  );
  await popup.reload();
  await popup.waitForTimeout(800);
  await popup.reload();
  const chip = await popup.locator("#state-chip").textContent();
  check("jeton révoqué : la fenêtre demande de se reconnecter", chip === "Reconnect", chip);
  stub.codes.add("B".repeat(43));
  await page.evaluate(
    (code) =>
      (window as never as { appMessage: (p: unknown) => Promise<unknown> }).appMessage({
        type: "tv-ext-pair",
        code,
      }),
    "B".repeat(43),
  );
  check("réappairage : la file reprend", await until(() => stub.positions.has("s-e2e:t-3")), [
    ...stub.positions.keys(),
  ]);

  // La fenêtre, état final, en 2x pour la revue visuelle.
  await popup.reload();
  await popup.waitForTimeout(600);
  const shotPage = await context.newPage();
  await shotPage.setViewportSize({ width: 360, height: 700 });
  await shotPage.goto(`chrome-extension://${extensionId}/popup.html`);
  await shotPage.waitForTimeout(600);
  await shotPage.screenshot({ path: join(OUT, "popup.png"), fullPage: true });
  const consoleErrors: string[] = [];
  shotPage.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text()));
  await shotPage.reload();
  await shotPage.waitForTimeout(400);
  check("fenêtre sans erreur console", consoleErrors.length === 0, consoleErrors);

  // ══ DÉTECTEUR GÉNÉRIQUE — un site de backtest quelconque ═══════════════
  // Page de test : notifications, tableau d'ordres, horloge du rejeu. Aucun
  // sélecteur propre à elle dans l'extension : seul son TEXTE est lu.
  const SITE = `http://localhost:${SITE_PORT}`;
  const ext = await context.newPage();
  await ext.goto(`chrome-extension://${extensionId}/popup.html`);
  const extMsg = (m: unknown) => ext.evaluate((x) => chrome.runtime.sendMessage(x), m);
  const site = await context.newPage();
  await site.goto(`${SITE}/site.html`);
  await site.bringToFront();
  const notDetected = await extMsg({ type: "site_config" });
  check(
    "site non activé : le détecteur ne tourne pas",
    notDetected === null || (notDetected as { ok?: boolean }).ok === false,
    notDetected,
  );

  await extMsg({ type: "activate_site", origin: SITE, timeZone: "America/New_York", tabId: null });
  await site.reload();
  await site.bringToFront();
  const tabs = (await ext.evaluate(() => chrome.tabs.query({}))) as { id: number; url?: string }[];
  const siteTab = tabs.find((t) => t.url?.startsWith(SITE));
  // Désigner l'horloge du rejeu : un clic sur l'élément dans la page.
  const picking = extMsg({ type: "pick_clock", origin: SITE, tabId: siteTab?.id });
  await sleep(300);
  await site.click("#replay-clock");
  const picked = (await picking) as { ok: boolean; sample?: string };
  check(
    "horloge du rejeu désignée par un clic",
    picked.ok === true && picked.sample?.includes("2023-03-14") === true,
    picked,
  );
  // Le détecteur relit sa configuration au chargement.
  await site.reload();
  await site.bringToFront();
  await sleep(400);

  const js = (code: string) => site.evaluate(code);
  const writesBefore = stub.tradeWrites;
  check(
    "l'historique déjà affiché n'est pas rejoué",
    stub.positions.size >= 0 &&
      !(await until(() => [...stub.positions.keys()].some((k) => k.startsWith("localhost:")), 800)),
  );

  // Long NQ avec bracket, par notifications.
  await js(
    `setClock("2023-03-14 09:31:05"); toast("Stop Loss 11990 NQ working"); toast("Take Profit 12040 NQ working")`,
  );
  await sleep(300);
  await js(`toast("Buy 1 NQ filled @ 12,000.25")`);
  const keyOf = (symbol: string) =>
    [...stub.positions.entries()].find(
      ([k, v]) => k.startsWith("localhost:2023-03-14") && v.symbol === symbol,
    )?.[0];
  const nqKey = () => keyOf("NQ");
  check(
    "entrée détectée sur le site : position ouverte, datée du REJEU",
    await until(() => Boolean(nqKey())),
    [...stub.positions.keys()],
  );
  check(
    "capture d'entrée prise à l'ouverture",
    await until(() => stub.shots.some((x) => x.key === nqKey() && x.kind === "entry" && x.jpeg)),
    stub.shots.slice(-3),
  );

  // Refus et ordre en attente : journalisés, aucune position.
  await js(
    `toast("Order rejected: Buy 5 ES — insufficient margin"); row(["NQH3","Buy","1","Limit","11950.00","Working"])`,
  );
  await sleep(500);
  const log = (await extMsg({ type: "popup_state" })) as { events: { kind: string }[] };
  check(
    "ordre refusé et ordre en attente captés, sans position",
    log.events.some((e) => e.kind === "order_rejected") &&
      log.events.some((e) => e.kind === "order_working") &&
      ![...stub.positions.values()].some((v) => v.symbol === "ES"),
    log.events.map((e) => e.kind),
  );

  // Sortie : capture instantanée, trade gagnant au journal.
  await js(
    `setClock("2023-03-14 09:45:10"); drawChart("NQ · exit 09:45"); toast("Sell 1 NQ filled @ 12,020.25 — P&L +$400.00")`,
  );
  const nqTrade = () =>
    [...stub.trades.values()].find((t) => t.platform === "localhost" && t.symbol === "NQ");
  check("sortie détectée : trade clos au journal", await until(() => Boolean(nqTrade())), [
    ...stub.trades.keys(),
  ]);
  check(
    "trade gagnant prérempli : date et heures du rejeu, P&L, risque du stop initial",
    nqTrade()?.trade_date === "2023-03-14" &&
      nqTrade()?.entry_time === "09:31" &&
      nqTrade()?.exit_time === "09:45" &&
      nqTrade()?.pnl === 400 &&
      nqTrade()?.risk_amount === 205 &&
      nqTrade()?.source === "backtest",
    nqTrade(),
  );
  check(
    "capture de sortie instantanée",
    await until(() => stub.shots.some((x) => x.key === nqKey() && x.kind === "exit" && x.jpeg)),
    stub.shots.slice(-3),
  );

  // ══ REVUE DANS LA PAGE : panneau de verre, racine fantôme, sur le graphique ══
  const host = site.locator('[data-tradevault="review"]');
  const ov = (sel: string) => host.locator(sel);
  check(
    "revue dans la page : ouverte seule à la clôture complète, dans une racine fantôme",
    await ov(".panel")
      .waitFor({ timeout: 8000 })
      .then(() => true)
      .catch(() => false),
  );
  await sleep(500);
  const nqCard = (await ov(".panel")
    .innerText()
    .catch(() => "")) as string;
  check(
    "revue : instrument, sens, quantité, P&L net, R, risque, heures d'entrée et de sortie",
    (await ov(".sym").textContent()) === "NQ" &&
      (await ov(".dir").textContent()) === "LONG" &&
      (await ov(".qty").textContent()) === "1 ct" &&
      (await ov(".pnl").textContent()) === "+$400.00" &&
      nqCard.includes("1.95 R") &&
      nqCard.includes("Risk $205.00") &&
      nqCard.includes("2023-03-14 09:31") &&
      nqCard.includes("2023-03-14 09:45"),
    nqCard,
  );
  check(
    "les deux preuves (avant / après) dessinées dans la revue",
    (await ov(".shot canvas").count()) === 2,
  );
  check("« Validate trade » attend les deux réponses du trader", await ov(".go").isDisabled());
  // Le trader commence sa revue… puis d'autres trades se ferment.
  await ov('.star[data-v="4"]').click();

  // Short ES perdant, uniquement par lignes de tableau (aucune notification).
  await js(`setClock("2023-03-14 10:02:00"); row(["ESH3","Sell","2","Market","4000.00","Filled"])`);
  await sleep(400);
  await js(`setClock("2023-03-14 10:07:00"); row(["ESH3","Buy","2","Market","4004.00","Filled"])`);
  const esTrade = () =>
    [...stub.trades.values()].find((t) => t.platform === "localhost" && t.symbol === "ES");
  check(
    "trade perdant lu dans un tableau : P&L calculé (valeur du point), short",
    (await until(() => Boolean(esTrade()))) &&
      esTrade()?.pnl === -400 &&
      esTrade()?.direction === "short",
    esTrade(),
  );
  check(
    "une revue commencée n'est jamais écrasée : la carte NQ reste en tête, ses 4 étoiles aussi",
    (await until(
      async () =>
        (await ov(".count")
          .textContent()
          .catch(() => "")) === "1 of 2",
    )) &&
      (await ov(".sym").textContent()) === "NQ" &&
      (await ov(".star[data-on]").count()) === 4,
    await ov(".count")
      .textContent()
      .catch(() => null),
  );

  // Rechargement de la page EN PLEINE POSITION : la clôture rejoint le même trade.
  await js(`setClock("2023-03-14 11:00:00"); toast("Buy 2 MNQ filled @ 12,100.00")`);
  await until(() => Boolean(keyOf("MNQ")));
  await site.reload();
  await site.bringToFront();
  await sleep(500);
  await js(`setClock("2023-03-14 11:20:00"); toast("Sell 2 MNQ filled @ 12,090.00")`);
  const mnq = () =>
    [...stub.trades.values()].filter((t) => t.platform === "localhost" && t.symbol === "MNQ");
  check(
    "rechargement en pleine position : UN seul trade, clos, P&L −40 $",
    (await until(() => mnq().length === 1)) && mnq()[0].pnl === -40 && mnq()[0].quantity === 2,
    mnq(),
  );
  check(
    "trois trades du site, aucun doublon",
    stub.tradeWrites - writesBefore === 3,
    stub.tradeWrites - writesBefore,
  );
  check(
    "file de revue : trois trades, rouverte après le rechargement de la page",
    await until(
      async () =>
        (await ov(".count")
          .textContent()
          .catch(() => "")) === "1 of 3",
      8000,
    ),
    await ov(".count")
      .textContent()
      .catch(() => null),
  );
  // Rechargée, la page repart : le brouillon de la page précédente n'existe plus (limite dite).
  await ov('.star[data-v="4"]').click();
  await ov('.seg button[data-v="no"]').click();
  await ov("textarea").fill("Entered before the candle closed.");
  await site.screenshot({ path: join(OUT, "review-overlay.png") });
  await ov(".go").click();
  const nqId = [...stub.trades.entries()].find(([, t]) => t === nqTrade())?.[0] ?? "";
  check(
    "validée dans la page : qualité 4/5, plan non respecté, notes — par l'identité de la position",
    await until(() => stub.reviews.has(nqId)),
    stub.reviews.get(nqId),
  );
  const nqReview = stub.reviews.get(nqId) ?? {};
  check(
    "la revue ne porte QUE les trois réponses du trader",
    nqReview.setupQuality === 4 &&
      nqReview.planRespected === "no" &&
      nqReview.notes === "Entered before the candle closed." &&
      nqReview.expectPending === true &&
      nqReview.strategy === undefined &&
      nqReview.mistakes === undefined &&
      (nqReview.position as { platform: string })?.platform === "localhost",
    nqReview,
  );

  // Hors ligne : la revue est gardée, puis envoyée au retour de TradeVault.
  check(
    "carte suivante après validation",
    await until(
      async () =>
        (await ov(".count")
          .textContent()
          .catch(() => "")) === "1 of 2",
    ),
  );
  const esId = [...stub.trades.entries()].find(([, t]) => t === esTrade())?.[0] ?? "";
  stub.reviewFailWith = 503;
  await ov('.star[data-v="2"]').click();
  await ov('.seg button[data-v="yes"]').click();
  await ov(".go").click();
  await sleep(1500);
  const offline = (await extMsg({ type: "popup_state" })) as { reviewsPending: number };
  check(
    "TradeVault injoignable : la revue est gardée localement, rien n'est perdu",
    !stub.reviews.has(esId) && offline.reviewsPending >= 1,
    offline.reviewsPending,
  );
  stub.reviewFailWith = 0;
  await extMsg({ type: "retry" });
  check(
    "retour de TradeVault : la revue gardée part",
    await until(() => stub.reviews.get(esId)?.setupQuality === 2),
  );

  // Le MNQ : aucun stop lu — risque inconnu, et AUCUN champ de saisie manuelle.
  await until(
    async () =>
      (await ov(".sym")
        .textContent()
        .catch(() => "")) === "MNQ",
  );
  check(
    "stop non lu : « Risk unknown », jamais un risque demandé au trader",
    (await ov(".rr").innerText()).includes("Risk unknown") && (await ov("input").count()) === 0,
  );
  await ov('.star[data-v="3"]').click();
  await ov('.seg button[data-v="yes"]').click();
  await ov(".go").click();
  check(
    "plus rien à valider : la revue quitte la page",
    await until(async () => (await host.count()) === 0),
  );

  // ══ UN TRADE PAR ORDRE D'ENTRÉE : deux entrées, une seule sortie ══
  const nqBefore = stub.tradeWrites;
  await js(`setClock("2023-03-14 13:00:00"); toast("Buy 1 NQ filled @ 12,050.00")`);
  await sleep(700);
  await js(`setClock("2023-03-14 13:01:00"); toast("Buy 1 NQ filled @ 12,060.00")`);
  await sleep(700);
  await js(`setClock("2023-03-14 13:10:00"); toast("Sell 2 NQ filled @ 12,070.00")`);
  const late = () =>
    [...stub.trades.entries()].filter(
      ([, t]) => t.platform === "localhost" && t.symbol === "NQ" && t.entry_time !== "09:31",
    );
  check(
    "deux ordres d'entrée, une sortie : DEUX trades indépendants, P&L chacun le sien",
    (await until(() => late().length === 2)) &&
      stub.tradeWrites - nqBefore === 2 &&
      late()
        .map(([, t]) => [t.entry_time, t.quantity, t.pnl])
        .sort()
        .join("|") === "13:00,1,400|13:01,1,200",
    late().map(([, t]) => [t.entry_time, t.quantity, t.pnl]),
  );
  const lateKeys = late().map(([id]) => stub.tradeKeys.get(id));
  check(
    "la sortie commune : UNE capture, attachée aux deux trades",
    await until(() => {
      const exits = stub.shots.filter((x) => lateKeys.includes(x.key) && x.kind === "exit");
      return exits.length === 2 && exits[0].bytes === exits[1].bytes;
    }),
    stub.shots.filter((x) => lateKeys.includes(x.key)),
  );
  check(
    "deux revues en file, une carte à la fois",
    await until(
      async () =>
        (await ov(".count")
          .textContent()
          .catch(() => "")) === "1 of 2",
    ),
  );
  // Fermées sans valider : elles restent « à valider » dans le panneau.
  await ov('button[aria-label^="Close"]').click();
  await sleep(300);
  await ov('button[aria-label^="Close"]').click();
  await until(async () => (await host.count()) === 0);

  // ══ IFRAME ET SHADOW DOM : là où les vraies plateformes rendent souvent leurs ordres ══
  await js(`setClock("2023-03-14 14:00:00"); frameToast("Long position opened: 1 ES @ 4,010.00")`);
  await sleep(700);
  await js(
    `setClock("2023-03-14 14:05:00"); shadowToast("Long position closed ES @ 4,012.00 — P&L +$100.00")`,
  );
  const esLate = () =>
    [...stub.trades.values()].find((t) => t.symbol === "ES" && t.entry_time === "14:00");
  check(
    "entrée lue dans une IFRAME du site, sortie dans un Shadow DOM : un trade, daté par l'horloge de la page",
    (await until(() => Boolean(esLate()))) &&
      esLate()?.pnl === 100 &&
      esLate()?.entry_price === 4010 &&
      esLate()?.exit_time === "14:05",
    esLate(),
  );
  await js(`shadowToast("Margin used 1,234 USD")`);
  check(
    "texte vu mais non reconnu : montré au trader, pour régler la lecture",
    await until(async () => {
      const st = (await extMsg({ type: "popup_state" })) as {
        platforms: { health: Record<string, { samples?: string[] }> | null }[];
      };
      return Object.values(st.platforms[0]?.health ?? {}).some((h) =>
        (h.samples ?? []).includes("Margin used 1,234 USD"),
      );
    }, 6000),
  );
  await ov('button[aria-label^="Close"]')
    .click()
    .catch(() => undefined);
  await until(async () => (await host.count()) === 0);

  // ══ TABLEAU PAR COLONNES (format courant d'un gestionnaire d'ordres) ══
  await site.goto(`${SITE}/tv.html`);
  await site.bringToFront();
  await sleep(800);
  const tvRow = (filled: string, avg: string, status: string, time: string) =>
    js(
      `upsert("O-71", ["CME_MINI:NQ1!","Buy","Limit","2","${filled}","12000","","${avg}","${status}","${time}"])`,
    );
  await tvRow("1", "12000", "Partially Filled", "2023-03-15 09:00:00");
  await sleep(500);
  await tvRow("2", "12001", "Filled", "2023-03-15 09:00:40");
  await sleep(500);
  await js(
    `upsert("O-72", ["CME_MINI:NQ1!","Sell","Market","2","2","","","12011","Filled","2023-03-15 09:20:00"])`,
  );
  await js(`strategyRow(["1","Exit Long","TP","2023-03-15 10:00","12050","2","1,000"])`);
  const tvTrade = () =>
    [...stub.trades.values()].find((t) => t.trade_date === "2023-03-15" && t.symbol === "NQ");
  check(
    "ordre lu par colonnes : fill partiel puis complet = UN trade de 2, prix moyen exact",
    (await until(() => Boolean(tvTrade()))) &&
      tvTrade()?.quantity === 2 &&
      tvTrade()?.entry_price === 12001 &&
      tvTrade()?.pnl === 400 &&
      tvTrade()?.entry_time === "09:00",
    tvTrade(),
  );
  await sleep(2000);
  const health = (await extMsg({ type: "popup_state" })) as {
    platforms: { health: Record<string, { tables: number; ignoredTables: number }> | null }[];
  };
  const frames = Object.values(health.platforms[0]?.health ?? {});
  const total = (k: "tables" | "ignoredTables") => frames.reduce((a, h) => a + h[k], 0);
  check(
    "résultats de stratégie ignorés (pas des fills), signalés au diagnostic",
    ![...stub.trades.values()].some((t) => t.trade_date === "2023-03-15" && t.pnl === 1000) &&
      total("ignoredTables") >= 1 &&
      total("tables") >= 1,
    health.platforms,
  );
  await ov(".panel")
    .waitFor({ timeout: 8000 })
    .catch(() => null);
  const go = ov(".go");
  check(
    "page aux styles agressifs : la revue garde les siens (racine fantôme)",
    (await go.evaluate((n) => getComputedStyle(n).color)) === "rgb(255, 255, 255)" &&
      !(await go.evaluate((n) => getComputedStyle(n).fontFamily)).includes("Georgia"),
    await go.evaluate((n) => [getComputedStyle(n).color, getComputedStyle(n).fontFamily]),
  );
  await site.screenshot({ path: join(OUT, "review-overlay-table.png") });
  await ov('.star[data-v="5"]').click();
  await ov('.seg button[data-v="yes"]').click();
  await ov(".go").click();
  await until(async () => (await host.count()) === 0);

  // ══ PANNEAU : vue d'ensemble, journal, revue modifiable, suppression ══
  const panel = await context.newPage();
  await panel.setViewportSize({ width: 380, height: 900 });
  panel.on("dialog", (d) => void d.accept());
  await panel.goto(`chrome-extension://${extensionId}/popup.html`);
  await panel.waitForSelector("#journal li", { timeout: 8000 }).catch(() => null);
  check(
    "des trades restent à valider : le panneau ouvre le journal",
    !(await panel.locator('[data-view="journal"]').isHidden()),
  );
  await panel.screenshot({ path: join(OUT, "panel-journal.png"), fullPage: true });
  await panel.locator('#tabs button[data-tab="overview"]').click();
  const overview = await panel.locator('[data-view="overview"]').innerText();
  check(
    "vue d'ensemble : compte, synchro, plateformes suivies et non vérifiées, dites",
    (await panel.locator("#account").inputValue()) === "acc-bt" &&
      overview.includes("localhost") &&
      overview.includes("TradingView") &&
      overview.includes("Alltra Optimizer") &&
      overview.includes("Adapter not yet verified on the live platform."),
    overview,
  );
  await panel.screenshot({ path: join(OUT, "panel-overview.png"), fullPage: true });
  await panel.locator('#tabs button[data-tab="journal"]').click();

  // Un des deux trades laissés « à valider » : validé depuis le panneau.
  const pendingRow = panel.locator("#journal li button", { hasText: "To validate" }).first();
  await pendingRow.click();
  await panel.locator('#r-quality button[data-v="3"]').click();
  await panel.locator('#r-plan button[data-v="yes"]').click();
  const reviewsBefore = stub.reviews.size;
  await panel.locator("#r-save").click();
  check(
    "panneau : un trade à valider, validé (même file hors ligne)",
    await until(() => stub.reviews.size === reviewsBefore + 1),
  );

  // Le NQ déjà validé : la revue se modifie (dernier mot au trader).
  await panel
    .locator("#journal li button")
    .filter({ hasText: /^NQ long/ })
    .filter({ hasText: "+$400.00" })
    .filter({ hasText: "09:31" })
    .click();
  await panel.waitForSelector("#r-shots img", { timeout: 6000 }).catch(() => null);
  check(
    "revue rouverte : préremplie, captures affichées",
    (await panel.locator("#r-quality button[data-on]").count()) === 4 &&
      (await panel.locator("#r-shots img").count()) === 2,
    await panel
      .locator('[data-view="trade"]')
      .innerText()
      .catch(() => "no trade view"),
  );
  await panel.screenshot({ path: join(OUT, "panel-review.png"), fullPage: true });
  await panel.locator('#r-quality button[data-v="5"]').click();
  await panel.locator("#r-save").click();
  check(
    "revue modifiée : envoyée, sans prétendre que le trade était encore à relire",
    await until(
      () =>
        stub.reviews.get(nqId)?.setupQuality === 5 &&
        stub.reviews.get(nqId)?.expectPending === false,
    ),
    stub.reviews.get(nqId),
  );

  // Supprimer un trade importé.
  await panel.locator("#journal li button", { hasText: /^ES short/ }).click();
  await panel.locator("#r-delete").click();
  check(
    "suppression depuis le panneau : le trade quitte TradeVault et le journal",
    (await until(() => stub.deleted.has(esId))) &&
      (await until(
        async () =>
          (await panel.locator("#journal li button", { hasText: /^ES short/ }).count()) === 0,
      )),
  );

  // ══ CALENDRIER : les mêmes sommes que le journal ══
  const ariaLabels = () =>
    panel
      .locator(".tv-day[aria-label]")
      .evaluateAll((n) => n.map((x) => x.getAttribute("aria-label")));
  await panel.locator('#tabs button[data-tab="calendar"]').click();
  await panel.waitForSelector(".tv-day[data-tone]", { timeout: 6000 }).catch(() => null);
  const day14 = [...stub.trades.values()].filter(
    (t) => t.trade_date === "2023-03-14" && (t.account ?? "acc-bt") === "acc-bt",
  );
  const net14 = day14.reduce((a, t) => a + Number(t.pnl), 0);
  const money = (n: number) => `${n >= 0 ? "+" : "−"}$${Math.abs(n).toFixed(2)}`;
  const label14 = `Mar 14: ${money(net14)}, ${day14.length} trade${day14.length > 1 ? "s" : ""}`;
  check(
    "calendrier : case du 14 = net et nombre de trades du journal (après suppression)",
    (await panel.locator("#cal-title").textContent()) === "March 2023" &&
      (await panel.locator(`.tv-day[aria-label="${label14}"]`).count()) === 1,
    { label14, cells: await ariaLabels() },
  );
  await panel.screenshot({ path: join(OUT, "panel-calendar.png"), fullPage: true });
  await panel.locator(`.tv-day[aria-label="${label14}"]`).click();
  check(
    "clic sur une case : le journal de ce jour",
    !(await panel.locator('[data-view="journal"]').isHidden()) &&
      (await panel.locator("#j-day").textContent()) === "Mar 14 ×" &&
      (await panel.locator("#journal li").count()) === day14.length,
  );
  await panel.locator("#j-day").click();

  // ══ COMPTE : n'importe lequel des comptes du trader ══
  const nq0931 = () =>
    panel
      .locator("#journal li button")
      .filter({ hasText: /^NQ long/ })
      .filter({ hasText: "+$400.00" })
      .filter({ hasText: "09:31" });
  await panel.locator('#tabs button[data-tab="overview"]').click();
  await panel.locator("#account").selectOption("acc-prop");
  check(
    "changer de compte : la connexion pointe sur lui ; les trades de l'ancien compte quittent le journal (les trades encore ouverts restent : ils entreront dans le compte choisi)",
    (await until(() => stub.account === "acc-prop")) &&
      (await panel
        .locator('#tabs button[data-tab="journal"]')
        .click()
        .then(() => true)) &&
      (await until(async () => (await nq0931().count()) === 0)),
  );

  await panel.locator('#tabs button[data-tab="overview"]').click();
  await panel.locator("#account").selectOption("acc-bt");
  check(
    "revenir au compte de backtest : ses trades reviennent",
    (await until(() => stub.account === "acc-bt")) &&
      (await panel
        .locator('#tabs button[data-tab="journal"]')
        .click()
        .then(() => true)) &&
      (await until(async () => (await nq0931().count()) === 1)),
  );
} finally {
  await context.close();
  server.stop(true);
  siteServer.stop(true);
}

writeFileSync(
  join(OUT, "report.json"),
  JSON.stringify({ at: new Date().toISOString(), results }, null, 2),
);
const failed = results.filter((r) => !r.ok);
console.log(
  `\n${results.length - failed.length}/${results.length} vérifications — preuves dans ${OUT}`,
);
if (failed.length) process.exit(1);
