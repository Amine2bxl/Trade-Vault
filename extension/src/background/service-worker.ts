import { adapterFor, isAppOrigin } from "../shared/config";
import type { ExtensionMessage, PairingInfo, PairingStatus } from "../shared/messages";
import { captureTab } from "../screenshots/capture";
import { db } from "../storage/db";
import { deletionsFor, entryKey, observe, phasesOf, rearm } from "../storage/ledger";
import { flush, type FlushReport } from "../synchronization/sync";

/**
 * SERVICE WORKER (Manifest V3) — piloté par les événements, sans minuterie
 * permanente. Il se réveille sur : un message (adaptateur, pont TradeVault,
 * fenêtre), le démarrage du navigateur, l'alarme d'un nouvel essai. Tout son
 * état vit dans IndexedDB et `chrome.storage.local` : il peut être arrêté à
 * tout instant par Chrome et reprendre où il en était.
 */

const VERSION = chrome.runtime.getManifest().version;
const PAIRING_KEY = "pairing";
const AUTH_ERROR_KEY = "authError";
const LAST_SYNC_KEY = "lastSyncAt";
const ALARM = "flush";

async function pairing(): Promise<PairingInfo | null> {
  const r = await chrome.storage.local.get([PAIRING_KEY, AUTH_ERROR_KEY]);
  if (r[AUTH_ERROR_KEY]) return null;
  return (r[PAIRING_KEY] as PairingInfo | undefined) ?? null;
}

async function status(): Promise<PairingStatus> {
  const r = await chrome.storage.local.get([PAIRING_KEY, AUTH_ERROR_KEY]);
  const p = r[PAIRING_KEY] as PairingInfo | undefined;
  return {
    paired: Boolean(p),
    version: VERSION,
    accountId: p?.account?.id ?? null,
    accountName: p?.account?.name ?? null,
    apiBase: p?.apiBase ?? null,
    authError: (r[AUTH_ERROR_KEY] as string | undefined) ?? null,
  };
}

async function setBadge(): Promise<void> {
  const s = await status();
  const errors = (await db.positions.all()).filter((e) => e.sync === "error").length;
  const alert = Boolean(s.authError) || errors > 0;
  await chrome.action.setBadgeText({ text: alert ? "!" : "" });
  if (alert) await chrome.action.setBadgeBackgroundColor({ color: "#f59e0b" });
}

// ── Synchronisation, sérialisée ──────────────────────────────────────────
let running: Promise<FlushReport> | null = null;
let again = false;

function syncNow(): Promise<FlushReport> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    let report: FlushReport;
    do {
      again = false;
      report = await flush({
        now: () => Date.now(),
        fetch: (input, init) => fetch(input, init),
        pairing,
        setAuthError: async (code) => {
          if (code) await chrome.storage.local.set({ [AUTH_ERROR_KEY]: code });
          else await chrome.storage.local.remove(AUTH_ERROR_KEY);
        },
        positions: db.positions,
        shots: db.shots,
        log: db.events.add,
        extensionVersion: VERSION,
      });
      if (report.sent > 0 || report.shotsUploaded > 0) {
        await chrome.storage.local.set({ [LAST_SYNC_KEY]: Date.now() });
      }
    } while (again);
    await chrome.alarms.clear(ALARM);
    if (report.nextWakeAt !== null) {
      // Chrome arrondit les alarmes à 30 s au minimum : c'est le pas des nouveaux essais.
      await chrome.alarms.create(ALARM, { when: Math.max(report.nextWakeAt, Date.now() + 30_000) });
    }
    await setBadge();
    await chrome.storage.local.set({ tick: Date.now() });
    return report;
  })().finally(() => {
    running = null;
  });
  return running;
}

// ── Observations d'un adaptateur ─────────────────────────────────────────
async function onObservation(
  msg: Extract<ExtensionMessage, { type: "observation" }>,
  tab: chrome.tabs.Tab | undefined,
): Promise<{ ok: boolean; error?: string; events?: string[] }> {
  const obs = msg.observation;
  const key = entryKey(obs.sessionId, obs.externalId);
  const prev = await db.positions.get(key);
  const outcome = observe(prev, obs, Date.now());
  if (outcome.kind === "unchanged") return { ok: true, events: [] };
  if (outcome.kind === "invalid") {
    await db.events.add({
      at: Date.now(),
      symbol: obs.symbol ?? "",
      kind: "observation_rejected",
      detail: outcome.error,
    });
    return { ok: false, error: outcome.error };
  }
  // La capture d'abord : c'est l'état du graphique À L'ÉVÉNEMENT qui compte,
  // et chaque écriture en base la retarderait.
  const shots = outcome.captures.map(async (kind) => {
    const result = tab?.id != null ? await captureTab(tab.id, tab.windowId) : "tab_hidden";
    if (typeof result === "string") {
      await db.events.add({
        at: Date.now(),
        symbol: obs.symbol,
        kind: `screenshot_${kind}_skipped`,
        detail: result,
      });
      return;
    }
    await db.shots.put({
      key: `${key}\u0000${kind}`,
      sessionId: obs.sessionId,
      externalId: obs.externalId,
      kind,
      blob: result,
      capturedAt: Date.now(),
      attempts: 0,
      nextAttemptAt: null,
      error: null,
    });
    await db.events.add({
      at: Date.now(),
      symbol: obs.symbol,
      kind: `screenshot_${kind}_captured`,
    });
  });
  await db.positions.put(outcome.entry);
  for (const kind of outcome.events) {
    await db.events.add({ at: Date.now(), symbol: obs.symbol, kind });
  }
  await Promise.all(shots);
  // La fenêtre, si elle est ouverte, se redessine sur ce signal.
  await chrome.storage.local.set({ tick: Date.now() });
  void syncNow();
  return { ok: true, events: outcome.events };
}

async function onSessionListing(msg: Extract<ExtensionMessage, { type: "session_listing" }>) {
  const all = await db.positions.all();
  const gone = deletionsFor(all, msg.sessionId, new Set(msg.externalIds), new Date().toISOString());
  for (const obs of gone) {
    await onObservation({ type: "observation", observation: obs }, undefined);
  }
  return { ok: true, deleted: gone.length };
}

// ── Appairage ────────────────────────────────────────────────────────────
async function onPair(code: string, origin: string) {
  const previous = (await chrome.storage.local.get(PAIRING_KEY))[PAIRING_KEY] as
    | PairingInfo
    | undefined;
  let res: Response;
  try {
    res = await fetch(`${origin}/api/platforms/pair`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code, extensionVersion: VERSION, previousToken: previous?.token }),
    });
  } catch {
    return { ok: false, error: "network" };
  }
  const body = (await res.json().catch(() => null)) as
    | (Omit<PairingInfo, "apiBase" | "pairedAt"> & { error?: string })
    | null;
  if (!res.ok || !body?.token) return { ok: false, error: body?.error ?? `http_${res.status}` };
  const info: PairingInfo = {
    token: body.token,
    tokenExpiresAt: body.tokenExpiresAt,
    platform: body.platform,
    account: body.account,
    apiBase: origin,
    pairedAt: new Date().toISOString(),
  };
  await chrome.storage.local.set({ [PAIRING_KEY]: info });
  await chrome.storage.local.remove(AUTH_ERROR_KEY);
  await db.events.add({
    at: Date.now(),
    symbol: "",
    kind: "paired",
    detail: body.account?.name ?? "",
  });
  // Ce qui attendait l'appairage (ou un nouveau jeton) repart.
  for (const e of await db.positions.all()) await db.positions.put(rearm(e, Date.now()));
  void syncNow();
  return { ok: true, accountName: info.account?.name ?? null };
}

async function onDisconnect() {
  const p = (await chrome.storage.local.get(PAIRING_KEY))[PAIRING_KEY] as PairingInfo | undefined;
  if (p) {
    try {
      await fetch(`${p.apiBase}/api/platforms/disconnect`, {
        method: "POST",
        headers: { authorization: `Bearer ${p.token}` },
      });
    } catch {
      /* Révocation côté serveur au mieux : le jeton local est oublié quoi qu'il arrive. */
    }
  }
  await chrome.storage.local.remove([PAIRING_KEY, AUTH_ERROR_KEY, LAST_SYNC_KEY]);
  await Promise.all([db.positions.clear(), db.shots.clear(), db.events.clear()]);
  await chrome.alarms.clear(ALARM);
  await setBadge();
  return { ok: true };
}

async function popupState() {
  const [s, entries, shots, events, stored] = await Promise.all([
    status(),
    db.positions.all(),
    db.shots.all(),
    db.events.recent(10),
    chrome.storage.local.get(LAST_SYNC_KEY),
  ]);
  return {
    status: s,
    adapters: 0,
    lastSyncAt: (stored[LAST_SYNC_KEY] as number | undefined) ?? null,
    open: entries.filter((e) => e.snapshot.status === "open").length,
    pending: entries.filter((e) => e.sync === "pending").length,
    errors: entries.filter((e) => e.sync === "error").length,
    closedSynced: entries.filter((e) => e.snapshot.status === "closed" && e.sync === "synced")
      .length,
    shotsPending: shots.length,
    positions: entries
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 5)
      .map((e) => ({
        symbol: e.snapshot.symbol,
        direction: e.snapshot.direction,
        ...phasesOf(e),
        error: e.error,
      })),
    events,
  };
}

// ── Routage des messages, avec contrôle de l'expéditeur ──────────────────
chrome.runtime.onMessage.addListener((raw, sender, sendResponse) => {
  const msg = raw as ExtensionMessage;
  const origin = sender.origin ?? (sender.url ? new URL(sender.url).origin : undefined);
  // Une page de l'extension (fenêtre, même ouverte en onglet) — pas un content
  // script, qui porte le même `sender.id` mais l'origine de la page web.
  const fromExtension =
    sender.id === chrome.runtime.id && origin === new URL(chrome.runtime.getURL("")).origin;
  const reply = (p: Promise<unknown>) => {
    p.then(sendResponse, () => sendResponse({ ok: false, error: "internal" }));
    return true;
  };
  switch (msg?.type) {
    case "observation":
      // Seul un adaptateur DÉCLARÉ, sur l'origine de SA plateforme, observe.
      if (!adapterFor(origin)) return sendResponse({ ok: false, error: "forbidden" });
      return reply(onObservation(msg, sender.tab));
    case "session_listing":
      if (!adapterFor(origin)) return sendResponse({ ok: false, error: "forbidden" });
      return reply(onSessionListing(msg));
    case "pair":
      if (!isAppOrigin(origin) || typeof msg.code !== "string") {
        return sendResponse({ ok: false, error: "forbidden" });
      }
      return reply(onPair(msg.code, origin as string));
    case "status":
      if (!fromExtension && !isAppOrigin(origin))
        return sendResponse({ ok: false, error: "forbidden" });
      return reply(status());
    case "popup_state":
      if (!fromExtension) return sendResponse({ ok: false, error: "forbidden" });
      return reply(popupState());
    case "retry":
      if (!fromExtension) return sendResponse({ ok: false, error: "forbidden" });
      return reply(
        (async () => {
          await chrome.storage.local.remove(AUTH_ERROR_KEY);
          for (const e of await db.positions.all()) await db.positions.put(rearm(e, Date.now()));
          return syncNow();
        })(),
      );
    case "disconnect":
      if (!fromExtension) return sendResponse({ ok: false, error: "forbidden" });
      return reply(onDisconnect());
    default:
      return sendResponse({ ok: false, error: "unknown_message" });
  }
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM) void syncNow();
});
// Reprise après un redémarrage du navigateur ou une mise à jour.
chrome.runtime.onStartup.addListener(() => void syncNow());
chrome.runtime.onInstalled.addListener(() => void syncNow());
