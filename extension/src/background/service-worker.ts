import { adapterFor, isAppOrigin } from "../shared/config";
import type { ExtensionMessage, PairingInfo, PairingStatus, SiteConfig } from "../shared/messages";
import type { OrderEvent } from "../detector/parse";
import { emptyTracker, track, type TrackerState } from "../detector/tracker";
import { adapterForHost } from "../adapters/registry";
import { buildCard, blobToDataUrl, type ReviewCard } from "../review/card";
import { captureTab, type CaptureFailure } from "../screenshots/capture";
import { db, type PendingReview, type PendingShot } from "../storage/db";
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
        reviews: db.reviews,
        log: db.events.add,
        extensionVersion: VERSION,
      });
      if (report.sent > 0 || report.shotsUploaded > 0 || report.reviewsSynced > 0) {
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
/**
 * UNE capture par événement et par onglet : deux trades clos par la même
 * sortie partagent la même image (jamais deux photos d'un même instant).
 */
type ShotCache = Map<number, Promise<Blob | CaptureFailure>>;

async function onObservation(
  msg: Extract<ExtensionMessage, { type: "observation" }>,
  tab: chrome.tabs.Tab | undefined,
  shotCache: ShotCache = new Map(),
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
    let pending: Promise<Blob | CaptureFailure> = Promise.resolve("tab_hidden");
    if (tab?.id != null) {
      pending = shotCache.get(tab.id) ?? captureTab(tab.id, tab.windowId);
      shotCache.set(tab.id, pending);
    }
    const result = await pending;
    if (typeof result === "string") {
      // Dit honnêtement, gardé pour la fenêtre de revue : jamais une autre image.
      await db.shots.put({
        key: `${key}\u0000${kind}`,
        sessionId: obs.sessionId,
        externalId: obs.externalId,
        kind,
        blob: null,
        capturedAt: Date.now(),
        attempts: 0,
        nextAttemptAt: null,
        error: null,
        skipped: result.startsWith("capture_failed") ? "capture_failed" : result,
      });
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

/**
 * Le site ACTIVÉ au nom duquel parle un content script : son origine, sinon —
 * iframe about:blank / blob / srcdoc du site — celle de la page de l'onglet.
 */
async function siteFor(
  origin: string | undefined,
  sender: { frameId?: number; tab?: { url?: string } },
): Promise<string | null> {
  const all = await sites();
  if (origin && all[origin]) return origin;
  if (!sender.frameId || !sender.tab?.url) return null;
  try {
    const top = new URL(sender.tab.url).origin;
    return all[top] ? top : null;
  } catch {
    return null;
  }
}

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
    // Le graphique et le gestionnaire d'ordres d'une plateforme vivent souvent
    // dans une iframe du site (about:blank et blob compris).
    allFrames: true,
    matchOriginAsFallback: true,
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
      .executeScript({ target: { tabId, allFrames: true }, files: ["detector.js"] })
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
  // Un seul cadre a reçu le clic : les autres cessent d'attendre.
  void chrome.tabs.sendMessage(tabId, { type: "pick_clock_cancel" }).catch(() => undefined);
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
  timeframe?: string | null,
  frameId?: number,
) {
  const next = orderQueue.then(() =>
    applyOrderEvent(event, clockAt, origin, tab, timeframe, frameId),
  );
  orderQueue = next.catch(() => undefined);
  return next;
}

async function applyOrderEvent(
  event: OrderEvent,
  clockAt: string | null,
  origin: string,
  tab?: chrome.tabs.Tab,
  timeframe?: string | null,
  frameId?: number,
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
  const stored = (await chrome.storage.local.get(key))[key] as TrackerState | undefined;
  // État d'une version précédente (une position par instrument) : repartir à neuf.
  const state = stored && Array.isArray(stored.executions) ? stored : emptyTracker();
  const result = track(state, event, {
    site,
    timeZone: config.timeZone,
    now: Date.now(),
    clockAt,
    timeframe: timeframe ?? null,
  });
  await chrome.storage.local.set({ [key]: result.state });
  const shotCache: ShotCache = new Map();
  // Événement lu dans une iframe : la revue de la page principale se masque
  // aussi le temps de la capture (jamais sur l'image).
  const fromFrame = Boolean(frameId) && tab?.id != null && result.observations.length > 0;
  const overlay = (hidden: boolean) =>
    chrome.tabs
      .sendMessage(tab?.id as number, { type: "overlay_visibility", hidden }, { frameId: 0 })
      .catch(() => undefined);
  if (fromFrame) await overlay(true);
  try {
    for (const observation of result.observations) {
      await onObservation({ type: "observation", observation }, tab, shotCache);
    }
  } finally {
    if (fromFrame) void overlay(false);
  }
  // Trade entièrement clos ET capturé : il entre dans la file de revue de la page.
  const closedKeys = result.observations
    .filter((o) => result.closed.includes(o.externalId))
    .map((o) => entryKey(o.sessionId, o.externalId));
  if (closedKeys.length > 0) {
    const queue = await reviewQueue();
    for (const k of closedKeys) {
      if (!queue.some((q) => q.key === k)) queue.push({ key: k, origin, at: Date.now() });
    }
    await chrome.storage.local.set({ [REVIEW_QUEUE_KEY]: queue.slice(-20) });
    if (tab?.id != null) {
      void chrome.tabs.sendMessage(tab.id, { type: "reviews_changed" }).catch(() => undefined);
    }
  }
  if (result.observations.length === 0) await chrome.storage.local.set({ tick: Date.now() });
  return { ok: true, observations: result.observations.length };
}

async function popupState() {
  const [s, entries, shots, events, stored, reviews, allSites] = await Promise.all([
    status(),
    db.positions.all(),
    db.shots.all(),
    db.events.recent(10),
    chrome.storage.local.get(LAST_SYNC_KEY),
    db.reviews.all(),
    sites(),
  ]);
  // Par site activé : son adaptateur, sa santé lue sur la page, ses sorties orphelines.
  const platforms = await Promise.all(
    Object.keys(allSites).map(async (origin) => {
      const host = new URL(origin).hostname;
      const adapter = adapterForHost(host);
      const keys = [`health:${origin}`, `tracker:${host}`];
      const got = await chrome.storage.local.get(keys);
      const tracker = got[keys[1]] as TrackerState | undefined;
      return {
        origin,
        host,
        adapter: adapter.id,
        label: adapter.label,
        verified: adapter.verified,
        reads: adapter.reads,
        health: got[keys[0]] ?? null,
        unmatched: tracker && Array.isArray(tracker.executions) ? tracker.unmatched : 0,
      };
    }),
  );
  return {
    status: s,
    sites: allSites,
    platforms,
    reviewsPending: reviews.filter((r) => r.sync === "pending").length,
    reviewsFailed: reviews.filter((r) => r.sync === "error" || r.sync === "conflict").length,
    shotsHeld: shots.filter((x) => x.held).length,
    lastSyncAt: (stored[LAST_SYNC_KEY] as number | undefined) ?? null,
    open: entries.filter((e) => e.snapshot.status === "open").length,
    pending: entries.filter((e) => e.sync === "pending").length,
    errors: entries.filter((e) => e.sync === "error").length,
    closedSynced: entries.filter((e) => e.snapshot.status === "closed" && e.sync === "synced")
      .length,
    shotsPending: shots.filter((x) => x.blob && !x.uploadedAt).length,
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

// ── Revues : file de la page, cartes, envoi différé ─────────────────────
const REVIEW_QUEUE_KEY = "reviewQueue";
interface QueuedReview {
  key: string;
  origin: string;
  at: number;
  dismissed?: boolean;
}

async function reviewQueue(): Promise<QueuedReview[]> {
  return (
    ((await chrome.storage.local.get(REVIEW_QUEUE_KEY))[REVIEW_QUEUE_KEY] as
      | QueuedReview[]
      | undefined) ?? []
  );
}

async function cardFor(key: string): Promise<ReviewCard | null> {
  const entry = await db.positions.get(key);
  if (!entry) return null;
  const all = await db.shots.all();
  const shot = (kind: string) => all.find((x) => x.key === `${key}\u0000${kind}`);
  const encoded = new Map<string, string>();
  for (const x of [shot("entry"), shot("exit")]) {
    if (x?.blob) encoded.set(x.key, await blobToDataUrl(x.blob));
  }
  return buildCard(
    entry,
    { entry: shot("entry"), exit: shot("exit") },
    await db.reviews.get(key),
    (x: PendingShot | undefined) => (x ? (encoded.get(x.key) ?? null) : null),
  );
}

/** Les trades à valider d'un site, dans l'ordre de clôture. */
async function pendingCards(origin: string): Promise<ReviewCard[]> {
  const queue = (await reviewQueue()).filter((q) => q.origin === origin && !q.dismissed);
  const cards: ReviewCard[] = [];
  for (const q of queue) {
    if (await db.reviews.get(q.key)) continue;
    const card = await cardFor(q.key);
    if (card) cards.push(card);
  }
  return cards;
}

const QUALITY_OK = (q: unknown) => Number.isInteger(q) && (q as number) >= 1 && (q as number) <= 5;

async function onReviewSubmit(
  msg: Extract<ExtensionMessage, { type: "review_submit" }>,
  origin: string | undefined,
  fromExtension: boolean,
) {
  if (!QUALITY_OK(msg.quality) || (msg.plan !== "yes" && msg.plan !== "no")) {
    return { ok: false, error: "invalid" };
  }
  const notes = typeof msg.notes === "string" ? msg.notes.slice(0, 5000) : "";
  let target: Omit<
    PendingReview,
    "quality" | "plan" | "notes" | "editedAt" | "sync" | "attempts" | "nextAttemptAt" | "error"
  > | null = null;
  if (msg.key) {
    const entry = await db.positions.get(msg.key);
    // Une page ne valide que les trades de SON site.
    if (
      !entry ||
      (!fromExtension && origin && new URL(origin).hostname !== entry.snapshot.platform)
    ) {
      return { ok: false, error: "forbidden" };
    }
    target = {
      key: msg.key,
      platform: entry.snapshot.platform,
      sessionId: entry.snapshot.sessionId,
      externalId: entry.snapshot.externalId,
      expectPending: !(await db.reviews.get(msg.key)),
    };
  } else if (msg.trade && fromExtension) {
    const t = msg.trade;
    target = {
      key: entryKey(t.sessionId, t.externalId),
      platform: t.platform,
      sessionId: t.sessionId,
      externalId: t.externalId,
      expectPending: t.pending,
    };
  }
  if (!target) return { ok: false, error: "invalid" };
  await db.reviews.put({
    ...target,
    quality: msg.quality,
    plan: msg.plan,
    notes,
    editedAt: Date.now(),
    sync: "pending",
    attempts: 0,
    nextAttemptAt: Date.now(),
    error: null,
  });
  const queue = (await reviewQueue()).filter((q) => q.key !== target!.key);
  await chrome.storage.local.set({ [REVIEW_QUEUE_KEY]: queue });
  void syncNow();
  return { ok: true };
}

/** Le panneau : trades encore ouverts et revues locales (hors ligne compris). */
async function localTrades() {
  const [entries, reviews, queue] = await Promise.all([
    db.positions.all(),
    db.reviews.all(),
    reviewQueue(),
  ]);
  const open: ReviewCard[] = [];
  const unsynced: ReviewCard[] = [];
  const recent = entries.sort((a, b) => b.updatedAt - a.updatedAt);
  for (const e of recent.filter((x) => x.snapshot.status === "open").slice(0, 20)) {
    const card = await cardFor(e.key);
    if (card) open.push(card);
  }
  // Clos mais pas encore chez TradeVault (hors ligne) : visibles quand même.
  for (const e of recent
    .filter((x) => x.snapshot.status === "closed" && (x.sync !== "synced" || !x.tradeId))
    .slice(0, 50)) {
    const card = await cardFor(e.key);
    if (card) unsynced.push(card);
  }
  return {
    ok: true,
    open,
    unsynced,
    toValidate: queue.filter((q) => !reviews.some((r) => r.key === q.key)).map((q) => q.key),
    reviews: reviews.map((r) => ({
      key: r.key,
      externalId: `${r.platform}:${r.sessionId}:${r.externalId}`,
      quality: r.quality,
      plan: r.plan,
      notes: r.notes,
      sync: r.sync,
      error: r.error,
    })),
  };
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
      return reply(siteFor(origin, sender).then(async (o) => (o ? (await sites())[o] : null)));
    case "order_event":
      return reply(
        siteFor(origin, sender).then((o) =>
          onOrderEvent(
            msg.event,
            msg.clockAt,
            o ?? origin ?? "",
            sender.tab,
            msg.timeframe,
            sender.frameId,
          ),
        ),
      );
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
    case "review_submit": {
      // Depuis une page : un site ACTIVÉ seulement.
      if (!fromExtension) {
        return reply(
          siteFor(origin, sender).then((o) =>
            o ? onReviewSubmit(msg, o, false) : { ok: false, error: "forbidden" },
          ),
        );
      }
      return reply(onReviewSubmit(msg, origin, true));
    }
    case "pending_reviews":
      return reply(
        siteFor(origin, sender).then(async (o) => {
          if (!o) return { cards: [], paired: false };
          const st = await status();
          return { cards: await pendingCards(o), paired: st.paired && !st.authError };
        }),
      );
    case "review_dismiss":
      return reply(
        reviewQueue().then(async (queue) => {
          const q = queue.find((x) => x.key === msg.key && (fromExtension || x.origin === origin));
          if (q) q.dismissed = true;
          await chrome.storage.local.set({ [REVIEW_QUEUE_KEY]: queue });
          return { ok: Boolean(q) };
        }),
      );
    case "local_trades":
      if (!fromExtension) return sendResponse({ ok: false, error: "forbidden" });
      return reply(localTrades());
    case "delete_trade":
      if (!fromExtension || typeof msg.id !== "string" || msg.id.length > 64) {
        return sendResponse({ ok: false, error: "forbidden" });
      }
      return reply(
        callApi("/api/platforms/delete", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ id: msg.id }),
        }),
      );
    case "adapter_health":
      return reply(
        siteFor(origin, sender).then(async (o) => {
          if (!o) return { ok: false };
          // Un relevé par cadre (page + iframes) ; ceux de plus de 30 min s'effacent.
          const key = `health:${o}`;
          const prev = ((await chrome.storage.local.get(key))[key] ?? {}) as Record<
            string,
            { at: number }
          >;
          const now = Date.now();
          const next = Object.fromEntries(
            Object.entries(prev).filter(([, h]) => h && now - h.at < 30 * 60_000),
          );
          next[String(sender.frameId ?? 0)] = { ...(msg.health as object), at: now };
          await chrome.storage.local.set({ [key]: next });
          return { ok: true };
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
          // Images refusées et revues en erreur : un nouvel essai, à la demande.
          for (const x of await db.shots.all()) {
            if (x.held) await db.shots.put({ ...x, held: false, nextAttemptAt: null, attempts: 0 });
          }
          for (const r of await db.reviews.all()) {
            // Revues en erreur OU en attente de leur prochain essai : maintenant.
            if (r.sync === "error" || r.sync === "pending") {
              await db.reviews.put({
                ...r,
                sync: "pending",
                nextAttemptAt: Date.now(),
                attempts: 0,
              });
            }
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
// Mise à jour de l'extension : l'enregistrement du détecteur suit la version
// (iframes comprises) sans réactiver les sites.
const resyncDetector = () =>
  sites()
    .then(syncDetectorRegistration)
    .catch(() => undefined);
chrome.runtime.onStartup.addListener(() => {
  void panelOnClick();
  void resyncDetector();
  void syncNow();
});
chrome.runtime.onInstalled.addListener(() => {
  void panelOnClick();
  void resyncDetector();
  void syncNow();
});
