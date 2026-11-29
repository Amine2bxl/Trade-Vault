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
  positions: new Map<string, { revision: number; status: string }>(),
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
  fetch: () =>
    new Response(readFileSync(join(import.meta.dir, "site.html")), {
      headers: { "content-type": "text/html" },
    }),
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
        stub.positions.set(key, { revision: s.revision, status: s.status });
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
            reason: null,
          })),
      });
    }
    if (url.pathname === "/api/platforms/review") {
      if (!authed(req)) return json({ error: "unauthorized" }, 401);
      const body = (await req.json()) as Record<string, unknown>;
      if (!stub.trades.has(body.id as string)) return json({ error: "not_found" }, 404);
      stub.reviews.set(body.id as string, body);
      if (typeof body.risk === "number") {
        stub.trades.set(body.id as string, {
          ...stub.trades.get(body.id as string),
          risk_amount: body.risk,
        });
      }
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
async function until(fn: () => boolean, ms = 8000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (fn()) return true;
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
  const nqKey = () =>
    [...stub.positions.keys()].find((k) => k.startsWith("localhost:2023-03-14:NQ-"));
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
      ![...stub.positions.keys()].some((k) => k.includes(":ES-")),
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
  // ══ FENÊTRE DE VALIDATION : elle s'ouvre seule, sur le trade enregistré ══
  const idOf = (t?: Record<string, unknown>) =>
    [...stub.trades.entries()].find(([, x]) => x === t)?.[0] ?? "";
  const reviewWindows = () => context.pages().filter((p) => p.url().includes("popup.html?trade="));
  const windowFor = (id: string) =>
    reviewWindows().find((p) => p.url().includes(`trade=${encodeURIComponent(id)}`));
  const nqId = idOf(nqTrade());
  check(
    "fenêtre de validation ouverte seule à la clôture",
    await until(() => Boolean(windowFor(nqId))),
    reviewWindows().map((p) => p.url()),
  );
  const nqWin = windowFor(nqId)!;
  await nqWin.setViewportSize({ width: 420, height: 900 });
  await nqWin.waitForSelector("#r-shots img", { timeout: 6000 }).catch(() => null);
  await sleep(300);
  check(
    "fenêtre : confirmation, sens, risque, heure d'entrée et de sortie, R, deux captures",
    !(await nqWin.locator("#r-logged").isHidden()) &&
      (await nqWin.locator("#r-title").textContent()) === "NQ Long" &&
      (await nqWin.locator("#r-risk").textContent()) === "$205.00" &&
      (await nqWin.locator("#r-entry").textContent()) === "09:31" &&
      (await nqWin.locator("#r-exit").textContent()) === "09:45" &&
      (await nqWin.locator("#r-r").textContent()) === "1.95R" &&
      (await nqWin.locator("#r-shots img").count()) === 2 &&
      (await nqWin.locator("#tabs").isHidden()),
    await nqWin.locator("#review").innerText(),
  );
  await nqWin.screenshot({ path: join(OUT, "review-window.png"), fullPage: true });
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

  // Rechargement de la page EN PLEINE POSITION : la clôture rejoint la même position.
  await js(`setClock("2023-03-14 11:00:00"); toast("Buy 2 MNQ filled @ 12,100.00")`);
  await until(() => [...stub.positions.keys()].some((k) => k.includes(":MNQ-")));
  await site.reload();
  await site.bringToFront();
  await sleep(400);
  await js(`setClock("2023-03-14 11:20:00"); toast("Sell 2 MNQ filled @ 12,090.00")`);
  const mnq = () =>
    [...stub.trades.values()].filter((t) => t.platform === "localhost" && t.symbol === "MNQ");
  check(
    "rechargement en pleine position : UNE seule position, close, P&L −40 $",
    (await until(() => mnq().length === 1)) && mnq()[0].pnl === -40 && mnq()[0].quantity === 2,
    mnq(),
  );
  check(
    "trois trades du site, aucun doublon",
    stub.tradeWrites - writesBefore === 3,
    stub.tradeWrites - writesBefore,
  );

  // La fenêtre suit le dernier trade clos ; le stop du MNQ n'a jamais été lu.
  const mnqId = idOf(mnq()[0]);
  check(
    "une seule fenêtre, sur le DERNIER trade clos",
    (await until(() => Boolean(windowFor(mnqId)))) && reviewWindows().length === 1,
    reviewWindows().map((p) => p.url()),
  );
  const win = windowFor(mnqId)!;
  await win.setViewportSize({ width: 420, height: 900 });
  await win.waitForSelector("#review:not([hidden])", { timeout: 6000 });
  check(
    "stop non lu : risque inconnu, champ de saisie proposé",
    (await win.locator("#r-risk").textContent()) === "—" &&
      !(await win.locator("#r-risk-field").isHidden()),
  );
  await win.locator("#r-risk-input").fill("40");
  await win.locator('#r-plan button[data-v="no"]').click();
  await win.locator('#r-reason button[data-v="fomo"]').click();
  await win.locator('#r-quality button[data-v="4"]').click();
  await win.locator("#r-notes").fill("Entered before the candle closed.");
  check(
    "R recalculé dès la saisie du risque",
    (await win.locator("#r-r").textContent()) === "-1.00R",
  );
  await win.screenshot({ path: join(OUT, "review-window-risk.png"), fullPage: true });
  await win.locator("#r-save").click();
  const saved = await until(() => stub.reviews.has(mnqId));
  const review = stub.reviews.get(mnqId) ?? {};
  check(
    "validé : plan non respecté (FOMO), qualité 4/5, note, risque saisi ; setup et erreurs intacts",
    saved &&
      review.planRespected === "no" &&
      review.reason === "fomo" &&
      review.setupQuality === 4 &&
      review.risk === 40 &&
      review.strategy === "Other" &&
      Array.isArray(review.mistakes) &&
      review.notes === "Entered before the candle closed.",
    review,
  );
  check(
    "d'autres trades attendent : la fenêtre passe au suivant",
    await until(() => !win.isClosed() && stub.reviews.size === 1),
  );
  await sleep(400);
  const nextTitle = await win.locator("#r-title").textContent();
  check(
    "le suivant n'est pas le trade validé",
    Boolean(nextTitle) && nextTitle !== "MNQ Long",
    nextTitle,
  );
  // Tout le reste relu ailleurs : valider le dernier ferme la fenêtre.
  for (const id of stub.trades.keys()) if (!stub.reviews.has(id)) stub.reviews.set(id, {});
  await win.locator("#r-save").click();
  check("plus rien à valider : la fenêtre se ferme", await until(() => win.isClosed()));

  // ══ PANNEAU : le journal des imports ; un clic ouvre le trade ══
  const panel = await context.newPage();
  await panel.setViewportSize({ width: 380, height: 900 });
  await panel.goto(`chrome-extension://${extensionId}/popup.html`);
  await panel.waitForSelector("#journal li", { timeout: 6000 }).catch(() => null);
  check(
    "panneau : rien à valider, le journal s'affiche",
    !(await panel.locator('[data-view="journal"]').isHidden()) &&
      (await panel.locator("#journal li").count()) >= 3,
  );
  await panel.screenshot({ path: join(OUT, "panel-journal.png"), fullPage: true });
  await panel
    .locator("#journal li button", { hasText: /^NQ long/ })
    .first()
    .click();
  await panel.waitForSelector("#r-shots img", { timeout: 6000 }).catch(() => null);
  const href = (await panel.locator("#r-open").getAttribute("href")) ?? "";
  check(
    "clic sur un trade importé : ses captures, et le lien ouvre CE trade dans l'app",
    (await panel.locator("#r-shots img").count()) === 2 &&
      href.endsWith(`/journal?account=acc-bt&trade=${encodeURIComponent(nqId)}`),
    href,
  );
  await panel.screenshot({ path: join(OUT, "panel-review.png"), fullPage: true });

  // ══ CALENDRIER : les mêmes sommes que le journal ══
  const ariaLabels = () =>
    panel
      .locator(".tv-day[aria-label]")
      .evaluateAll((n) => n.map((x) => x.getAttribute("aria-label")));
  await panel.locator("#back").click();
  await panel.locator('#tabs button[data-tab="calendar"]').click();
  await panel.waitForSelector(".tv-day[data-tone]", { timeout: 6000 }).catch(() => null);
  const day14 = [...stub.trades.values()].filter(
    (t) => t.trade_date === "2023-03-14" && (t.account ?? "acc-bt") === "acc-bt",
  );
  const net14 = day14.reduce((a, t) => a + Number(t.pnl), 0);
  const money = (n: number) => `${n >= 0 ? "+" : "−"}$${Math.abs(n).toFixed(2)}`;
  const label14 = `Mar 14: ${money(net14)}, ${day14.length} trade${day14.length > 1 ? "s" : ""}`;
  check(
    "calendrier : mois du dernier trade, case du 14 = net et nombre de trades du journal",
    (await panel.locator("#cal-title").textContent()) === "March 2023" &&
      (await panel.locator(`.tv-day[aria-label="${label14}"]`).count()) === 1,
    { label14, cells: await ariaLabels() },
  );
  await panel.locator(`.tv-day[aria-label="${label14}"]`).click();
  check(
    "clic sur une case : le journal de ce jour",
    !(await panel.locator('[data-view="journal"]').isHidden()) &&
      (await panel.locator("#j-day").textContent()) === "Mar 14 ×" &&
      (await panel.locator("#journal li").count()) === day14.length,
  );
  await panel.locator("#j-day").click();

  // ══ NOUVEAU TRADE PENDANT QUE LE PANNEAU EST OUVERT : la case se remplit ══
  await panel.locator('#tabs button[data-tab="calendar"]').click();
  await site.bringToFront();
  await js(`setClock("2023-03-15 09:30:00"); toast("Buy 1 NQ filled @ 12,000.00")`);
  await sleep(400);
  await js(`setClock("2023-03-15 09:40:00"); toast("Sell 1 NQ filled @ 12,010.00 — P&L +$200.00")`);
  check(
    "nouveau trade : sa case du calendrier se remplit, marquée",
    await panel
      .waitForSelector('.tv-day.tv-new[aria-label^="Mar 15: +$200.00"]', { timeout: 10_000 })
      .then(() => true)
      .catch(() => false),
    await ariaLabels(),
  );
  // Un panneau latéral est visible à côté du graphique : idem ici (une page
  // à l'arrière-plan suspend ses animations).
  await panel.bringToFront();
  await sleep(1200);
  check(
    "la case marquée reste affichée (le fondu ne se rejoue pas à chaque rafraîchissement)",
    (await panel
      .locator('.tv-day.tv-new[aria-label^="Mar 15"]')
      .evaluate((n) => getComputedStyle(n).opacity)
      .catch(() => "absent")) === "1",
  );
  await panel.screenshot({ path: join(OUT, "panel-calendar.png"), fullPage: true });
  await panel.locator('#tabs button[data-tab="journal"]').click();
  check(
    "… et sa ligne du journal, marquée et à valider",
    (await panel.locator("#journal li button.tv-new", { hasText: "To validate" }).count()) === 1,
  );

  // ══ COMPTE : n'importe lequel des comptes du trader ══
  await panel.locator("#account").selectOption("acc-prop");
  check(
    "changer de compte : la connexion pointe sur lui, son journal (vide) s'affiche",
    (await until(() => stub.account === "acc-prop")) &&
      (await panel
        .waitForSelector("#journal-empty:not([hidden])", { timeout: 6000 })
        .then(() => true)
        .catch(() => false)),
  );
  await panel.locator("#account").selectOption("acc-bt");
  check(
    "revenir au compte de backtest : ses trades reviennent",
    (await until(() => stub.account === "acc-bt")) &&
      (await panel
        .waitForSelector("#journal li", { timeout: 6000 })
        .then(() => true)
        .catch(() => false)),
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
