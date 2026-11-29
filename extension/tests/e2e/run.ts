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
  eventRequests: 0,
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json" } });
const authed = (req: Request) => {
  const t = (req.headers.get("authorization") ?? "").replace("Bearer ", "");
  const rec = stub.tokens.get(t);
  return rec && !rec.revoked;
};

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
            stub.trades.set(id, { ...(stub.trades.get(id) ?? rows.insert), ...rows.update });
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
      writeFileSync(
        join(OUT, `capture-${url.searchParams.get("kind")}-${stub.shots.length}.jpg`),
        bytes,
      );
      return json({ status: "synced" });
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

const context = await chromium.launchPersistentContext(join(OUT, "profile"), {
  // L'obus « headless shell » ne charge pas d'extension : Chromium complet,
  // en mode sans affichage.
  channel: "chromium",
  headless: true,
  args: [`--disable-extensions-except=${EXT_DIR}`, `--load-extension=${EXT_DIR}`],
  viewport: { width: 1100, height: 600 },
});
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
  check("le pont TradeVault signale l'extension installée", installed === "0.1.0", installed);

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
} finally {
  await context.close();
  server.stop(true);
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
