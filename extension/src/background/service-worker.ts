import { adapterFor, isAppOrigin } from "../shared/config";
import type { ExtensionMessage, PairingInfo, PairingStatus, SiteConfig } from "../shared/messages";
import type { OrderEvent } from "../detector/parse";
import { emptyTracker, track, type TrackerState } from "../detector/tracker";
import { captureTab } from "../screenshots/capture";
import { db } from "../storage/db";
import {
  deletionsFor,
  entryKey,
  observe,
  phasesOf,
  rearm,
  type ObserveOutcome,
} from "../storage/ledger";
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
    sites: Object.keys(await sites()).map((o) => new URL(o).hostname),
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
    const logged: string[] = [];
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
        onTradeLogged: (e) => {
          if (e.tradeId) logged.push(e.tradeId);
        },
        extensionVersion: VERSION,
      });
      if (report.sent > 0 || report.shotsUploaded > 0) {
        await chrome.storage.local.set({ [LAST_SYNC_KEY]: Date.now() });
      }
    } while (again);
    // Après l'envoi des captures : la fenêtre montre le trade avec ses deux images.
    if (logged.length > 0) await openReviewWindow(logged[logged.length - 1]);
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
  // Révision posée dans UNE transaction : deux observations simultanées ou
  // une synchro en cours ne peuvent pas s'écraser.
  let outcome = { kind: "unchanged" } as ObserveOutcome;
  await db.positions.update(key, (prev) => {
    outcome = observe(prev, obs, Date.now());
    return outcome.kind === "accepted" ? outcome.entry : undefined;
  });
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
  // La capture tout de suite : c'est l'état du graphique À L'ÉVÉNEMENT qui
  // compte (la transaction ci-dessus ne coûte que quelques millisecondes).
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
  for (const e of await db.positions.all()) {
    await db.positions.update(e.key, (cur) => cur && rearm(cur, Date.now()));
  }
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

// ── Sites de backtest activés (détecteur générique) ──────────────────────
const SITES_KEY = "sites";
const DETECTOR_ID = "tv-detector";

async function sites(): Promise<Record<string, SiteConfig>> {
  return (
    ((await chrome.storage.local.get(SITES_KEY))[SITES_KEY] as Record<string, SiteConfig>) ?? {}
  );
}

/**
 * Le content script générique n'est enregistré QUE pour les sites activés —
 * et chaque site a demandé sa permission d'hôte au trader, une fois.
 */
async function syncDetectorRegistration(all: Record<string, SiteConfig>) {
  const matches = Object.keys(all).map((o) => `${o}/*`);
  const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [DETECTOR_ID] });
  if (matches.length === 0) {
    if (existing.length) await chrome.scripting.unregisterContentScripts({ ids: [DETECTOR_ID] });
    return;
  }
  const script = {
    id: DETECTOR_ID,
    matches,
    js: ["detector.js"],
    runAt: "document_idle" as const,
    persistAcrossSessions: true,
  };
  if (existing.length) await chrome.scripting.updateContentScripts([script]);
  else await chrome.scripting.registerContentScripts([script]);
}

async function onActivateSite(origin: string, timeZone: string, tabId: number | null) {
  const all = await sites();
  all[origin] = {
    timeZone,
    clockSelector: all[origin]?.clockSelector ?? null,
    clockSample: all[origin]?.clockSample ?? null,
    activatedAt: all[origin]?.activatedAt ?? new Date().toISOString(),
  };
  await chrome.storage.local.set({ [SITES_KEY]: all });
  await syncDetectorRegistration(all);
  // Sans recharger la page : le détecteur démarre tout de suite dans l'onglet.
  if (tabId != null) {
    await chrome.scripting
      .executeScript({ target: { tabId }, files: ["detector.js"] })
      .catch(() => undefined);
  }
  await db.events.add({
    at: Date.now(),
    symbol: "",
    kind: "site_activated",
    detail: new URL(origin).hostname,
  });
  return { ok: true };
}

async function onDeactivateSite(origin: string) {
  const all = await sites();
  delete all[origin];
  await chrome.storage.local.set({ [SITES_KEY]: all });
  await syncDetectorRegistration(all);
  await chrome.permissions.remove({ origins: [`${origin}/*`] }).catch(() => false);
  return { ok: true };
}

async function onPickClock(origin: string, tabId: number) {
  const picked = await chrome.tabs
    .sendMessage<{ selector: string; sample: string } | null>(tabId, { type: "pick_clock" })
    .catch(() => null);
  if (!picked) return { ok: false };
  const all = await sites();
  if (!all[origin]) return { ok: false };
  all[origin] = { ...all[origin], clockSelector: picked.selector, clockSample: picked.sample };
  await chrome.storage.local.set({ [SITES_KEY]: all });
  return { ok: true, sample: picked.sample };
}

/**
 * Un événement d'ordre lu sur un site activé : journal de la fenêtre, puis
 * suivi des positions (état DURABLE par site : il survit au rechargement de
 * la page et à l'arrêt du service worker), puis le même chemin qu'une
 * observation — révision, captures, file, envoi.
 */
// Les événements se suivent : deux notifications arrivées dans la même image
// lisaient le même état et la seconde effaçait la première.
let orderQueue: Promise<unknown> = Promise.resolve();
function onOrderEvent(
  event: OrderEvent,
  clockAt: string | null,
  origin: string,
  tab?: chrome.tabs.Tab,
) {
  const next = orderQueue.then(() => applyOrderEvent(event, clockAt, origin, tab));
  orderQueue = next.catch(() => undefined);
  return next;
}

async function applyOrderEvent(
  event: OrderEvent,
  clockAt: string | null,
  origin: string,
  tab?: chrome.tabs.Tab,
) {
  const site = new URL(origin).hostname;
  const config = (await sites())[origin];
  if (!config) return { ok: false, error: "forbidden" };
  const summary = [event.side, event.quantity, event.kind, event.price && `@ ${event.price}`]
    .filter(Boolean)
    .join(" ");
  await db.events.add({
    at: Date.now(),
    symbol: event.symbol ?? "",
    kind: `order_${event.status}`,
    detail: summary,
  });
  const key = `tracker:${site}`;
  const state =
    ((await chrome.storage.local.get(key))[key] as TrackerState | undefined) ?? emptyTracker();
  const result = track(state, event, { site, timeZone: config.timeZone, now: Date.now(), clockAt });
  await chrome.storage.local.set({ [key]: result.state });
  for (const observation of result.observations) {
    await onObservation({ type: "observation", observation }, tab);
  }
  if (result.observations.length === 0) await chrome.storage.local.set({ tick: Date.now() });
  return { ok: true, observations: result.observations.length };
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
    sites: await sites(),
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

// ── Fenêtre de validation : elle s'ouvre seule à chaque trade clos ───────
const REVIEW_WINDOW_KEY = "review_window";
const REVIEW_W = 420;
const REVIEW_H = 780;

/**
 * Le trade vient d'entrer au journal : une petite fenêtre s'ouvre à droite du
 * navigateur, SANS prendre le focus — la fenêtre du graphique reste au premier
 * plan, donc la capture d'entrée du trade suivant n'est pas perdue. Si le
 * trader est en train d'y valider un trade, on ne la touche pas : elle passe
 * d'elle-même au trade suivant après validation.
 */
async function openReviewWindow(tradeId: string) {
  const saved = (await chrome.storage.local.get(REVIEW_WINDOW_KEY))[REVIEW_WINDOW_KEY] as
    | number
    | undefined;
  if (saved != null) {
    const win = await chrome.windows.get(saved).catch(() => null);
    if (win?.focused) return;
    if (win) await chrome.windows.remove(saved).catch(() => undefined);
  }
  const host = await chrome.windows.getLastFocused().catch(() => null);
  const at =
    host?.left != null && host.width
      ? { left: Math.max(0, host.left + host.width - REVIEW_W - 16), top: (host.top ?? 0) + 72 }
      : {};
  const props = {
    url: chrome.runtime.getURL(`popup.html?trade=${encodeURIComponent(tradeId)}`),
    type: "popup" as const,
    width: REVIEW_W,
    height: REVIEW_H,
    focused: false,
  };
  // Chrome refuse une position à moitié hors de l'écran : on retombe alors
  // sur sa position par défaut plutôt que de ne rien montrer.
  const win = await chrome.windows
    .create({ ...props, ...at })
    .catch(() => chrome.windows.create(props))
    .catch(() => null);
  if (win?.id != null) await chrome.storage.local.set({ [REVIEW_WINDOW_KEY]: win.id });
}

// ── Journal et relecture (le jeton reste ici) ────────────────────────────

/** Le compte choisi devient celui de la connexion, côté serveur PUIS ici. */
async function onSetAccount(accountId: string) {
  const res = (await callApi("/api/platforms/account", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ accountId }),
  })) as { ok: boolean; account?: PairingInfo["account"] };
  if (!res.ok || !res.account) return res;
  const p = await pairing();
  if (p) await chrome.storage.local.set({ [PAIRING_KEY]: { ...p, account: res.account } });
  return { ok: true, account: res.account };
}
async function callApi(path: string, init: RequestInit = {}) {
  const p = await pairing();
  if (!p) return { ok: false, error: "not_paired" };
  try {
    const res = await fetch(`${p.apiBase}${path}`, {
      ...init,
      headers: { ...(init.headers ?? {}), authorization: `Bearer ${p.token}` },
    });
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (res.status === 401) await chrome.storage.local.set({ [AUTH_ERROR_KEY]: "token_expired" });
    return res.ok
      ? { ok: true, ...body }
      : { ok: false, error: (body.error as string) ?? `http_${res.status}` };
  } catch {
    return { ok: false, error: "network" };
  }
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
    case "site_config":
      return reply(sites().then((all) => (origin && all[origin]) || null));
    case "order_event":
      return reply(onOrderEvent(msg.event, msg.clockAt, origin ?? "", sender.tab));
    case "activate_site":
      if (!fromExtension || !/^https?:\/\/[^/]+$/.test(msg.origin)) {
        return sendResponse({ ok: false, error: "forbidden" });
      }
      return reply(onActivateSite(msg.origin, msg.timeZone, msg.tabId));
    case "deactivate_site":
      if (!fromExtension) return sendResponse({ ok: false, error: "forbidden" });
      return reply(onDeactivateSite(msg.origin));
    case "set_site_timezone":
      if (!fromExtension) return sendResponse({ ok: false, error: "forbidden" });
      return reply(
        sites().then(async (all) => {
          if (!all[msg.origin]) return { ok: false };
          all[msg.origin] = { ...all[msg.origin], timeZone: msg.timeZone };
          await chrome.storage.local.set({ [SITES_KEY]: all });
          return { ok: true };
        }),
      );
    case "pick_clock":
      if (!fromExtension) return sendResponse({ ok: false, error: "forbidden" });
      return reply(onPickClock(msg.origin, msg.tabId));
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
    case "journal": {
      if (!fromExtension) return sendResponse({ ok: false, error: "forbidden" });
      const q = new URLSearchParams();
      if (typeof msg.id === "string" && msg.id.length > 0 && msg.id.length <= 64)
        q.set("id", msg.id);
      if (typeof msg.month === "string" && /^\d{4}-\d{2}$/.test(msg.month))
        q.set("month", msg.month);
      return reply(callApi(`/api/platforms/trades${q.size ? `?${q}` : ""}`));
    }
    case "accounts":
      if (!fromExtension) return sendResponse({ ok: false, error: "forbidden" });
      return reply(callApi("/api/platforms/accounts"));
    case "set_account":
      if (!fromExtension || typeof msg.accountId !== "string") {
        return sendResponse({ ok: false, error: "forbidden" });
      }
      return reply(onSetAccount(msg.accountId));
    case "review":
      if (!fromExtension) return sendResponse({ ok: false, error: "forbidden" });
      return reply(
        callApi("/api/platforms/review", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(msg.review),
        }),
      );
    case "popup_state":
      if (!fromExtension) return sendResponse({ ok: false, error: "forbidden" });
      return reply(popupState());
    case "retry":
      if (!fromExtension) return sendResponse({ ok: false, error: "forbidden" });
      return reply(
        (async () => {
          await chrome.storage.local.remove(AUTH_ERROR_KEY);
          for (const e of await db.positions.all()) {
            await db.positions.update(e.key, (cur) => cur && rearm(cur, Date.now()));
          }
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
// Reprise après un redémarrage du navigateur ou une mise à jour. Le clic sur
// l'icône ouvre le panneau latéral (et accorde `activeTab` à l'onglet).
const panelOnClick = () =>
  chrome.sidePanel?.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => undefined);
chrome.runtime.onStartup.addListener(() => {
  void panelOnClick();
  void syncNow();
});
chrome.runtime.onInstalled.addListener(() => {
  void panelOnClick();
  void syncNow();
});
