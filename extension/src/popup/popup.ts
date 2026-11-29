import { APP_ORIGINS, isAppOrigin } from "../shared/config";
import type { PairingStatus, SiteConfig } from "../shared/messages";
import type { LogEvent } from "../storage/db";

/**
 * La fenêtre de l'extension : elle n'invente aucun état. Tout ce qu'elle
 * affiche vient du service worker (`popup_state`), et elle se redessine quand
 * le stockage de l'extension change (synchro terminée, appairage, nouvelle
 * observation) — sans minuterie.
 */

interface PopupState {
  status: PairingStatus;
  sites: Record<string, SiteConfig>;
  lastSyncAt: number | null;
  open: number;
  pending: number;
  errors: number;
  closedSynced: number;
  shotsPending: number;
  positions: {
    symbol: string;
    direction: string;
    position: string;
    sync: string;
    error: string | null;
  }[];
  events: LogEvent[];
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const EVENT_LABEL: Record<string, string> = {
  detected: "Position detected",
  opened: "Position opened",
  scaled_in: "Added to position",
  partially_closed: "Partial exit",
  stops_updated: "Stop / target moved",
  closed: "Position closed",
  edited: "Edited on the platform",
  deleted: "Deleted on the platform",
  reversed: "Position reversed",
  trade_synced: "Trade sent to the journal",
  sync_error: "Sync error",
  auth_required: "Connection expired",
  paired: "Connected to TradeVault",
  site_activated: "Tracking enabled on",
  order_placed: "Order placed",
  order_working: "Order working",
  order_filled: "Order filled",
  order_partially_filled: "Order partially filled",
  order_rejected: "Order rejected",
  order_cancelled: "Order cancelled",
  order_closed: "Position closed",
  observation_rejected: "Unreadable data ignored",
  screenshot_entry_captured: "Entry screenshot taken",
  screenshot_exit_captured: "Exit screenshot taken",
  screenshot_entry_uploaded: "Entry screenshot saved",
  screenshot_exit_uploaded: "Exit screenshot saved",
  screenshot_entry_skipped: "Entry screenshot skipped",
  screenshot_exit_skipped: "Exit screenshot skipped",
  screenshot_entry_failed: "Entry screenshot failed",
  screenshot_exit_failed: "Exit screenshot failed",
};

/** Le refus de Chrome le plus probable, dit en clair. */
function eventDetail(e: LogEvent): string {
  if (e.detail?.includes("activeTab"))
    return " — click the TradeVault icon (Alt+Shift+K) in this tab once";
  if (e.detail === "tab_hidden") return " — the chart tab was not in front";
  return "";
}

const ERROR_LABEL: Record<string, string> = {
  token_expired:
    "Your connection expired. Reconnect from TradeVault → Settings → Connected platforms.",
  unauthorized: "TradeVault no longer recognises this extension. Reconnect it from TradeVault.",
  plan_limit:
    "Your plan's monthly trade limit is reached: closed backtests wait until you upgrade.",
  retry_exhausted: "TradeVault could not be reached after several attempts. Use Retry now.",
};

const time = (ms: number) =>
  new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });

let previous: PopupState | null = null;
let seenEventIds = new Set<number>();

function setNode(name: string, state: "idle" | "on" | "warn", sub: string, live = false) {
  const node = document.querySelector<HTMLElement>(`[data-node="${name}"]`);
  if (!node) return;
  node.dataset.state = state;
  node.dataset.live = live ? "1" : "0";
  $(`node-${name}`).textContent = sub;
}

function setLink(name: string, state: "idle" | "on" | "warn", pulse: boolean) {
  const link = document.querySelector<HTMLElement>(`[data-link="${name}"]`);
  if (!link) return;
  link.dataset.state = state;
  // Relancer le tracé : retirer puis reposer l'attribut à l'image suivante.
  link.dataset.pulse = "0";
  if (pulse) requestAnimationFrame(() => (link.dataset.pulse = "1"));
}

function render(s: PopupState) {
  const { status } = s;
  $("version").textContent = `v${status.version}`;
  const chip = $("state-chip");
  const authError = status.authError;
  chip.textContent = authError ? "Reconnect" : status.paired ? "Connected" : "Not connected";
  chip.dataset.tone = authError ? "warn" : status.paired ? "ok" : "";

  const tracked = Boolean(site && s.sites[site.origin]);
  $("node-platform-name").textContent = site ? site.host : "Backtest site";
  setNode("platform", tracked ? "on" : "idle", tracked ? "Tracked" : "Not tracked");
  setNode("extension", "on", s.pending > 0 ? `${s.pending} waiting` : "Running");
  setLink("platform", tracked ? "on" : "idle", false);
  renderSite(s);
  const justSynced =
    previous !== null && s.lastSyncAt !== null && s.lastSyncAt !== previous.lastSyncAt;
  if (authError) {
    setNode("app", "warn", "Reconnect needed");
    setLink("app", "warn", false);
  } else if (status.paired) {
    setNode("app", "on", status.accountName ?? "Connected", s.pending > 0);
    setLink("app", "on", justSynced);
  } else {
    setNode("app", "idle", "Not connected");
    setLink("app", "idle", false);
  }

  $("m-open").textContent = String(s.open);
  $("m-pending").textContent = String(s.pending);
  $("m-synced").textContent = String(s.closedSynced);
  $("m-shots").textContent = String(s.shotsPending);
  $("last-sync").textContent = s.lastSyncAt ? `Last sync ${time(s.lastSyncAt)}` : "Never synced";

  const positions = $("positions");
  positions.replaceChildren(
    ...s.positions.map((p) => {
      const li = document.createElement("li");
      const label = document.createElement("span");
      const b = document.createElement("b");
      b.textContent = `${p.symbol} ${p.direction}`;
      label.append(b, ` · ${p.position.replace("_", " ").toLowerCase()}`);
      const state = document.createElement("span");
      state.textContent =
        p.sync === "SYNCED" ? "synced" : p.sync === "ERROR" ? (p.error ?? "error") : "waiting";
      li.append(label, state);
      return li;
    }),
  );
  $("positions-card").hidden = s.positions.length === 0;

  const events = $("events");
  events.replaceChildren(
    ...s.events.map((e) => {
      const li = document.createElement("li");
      if (e.id != null && !seenEventIds.has(e.id) && previous) li.dataset.new = "1";
      const label = document.createElement("span");
      if (e.symbol) {
        const b = document.createElement("b");
        b.textContent = e.symbol;
        label.append(b, " ");
      }
      label.append(
        (EVENT_LABEL[e.kind] ?? e.kind) + (e.kind.endsWith("_skipped") ? eventDetail(e) : ""),
      );
      const t = document.createElement("time");
      t.textContent = time(e.at);
      li.append(label, t);
      return li;
    }),
  );
  seenEventIds = new Set(s.events.map((e) => e.id ?? -1));
  $("events-empty").hidden = s.events.length > 0;

  const errorCode = authError ?? s.positions.find((p) => p.error)?.error ?? null;
  const error = $("error");
  error.hidden = !errorCode;
  error.textContent = errorCode ? (ERROR_LABEL[errorCode] ?? `Sync error: ${errorCode}`) : "";

  $("connect").hidden = status.paired && !authError;
  $("connect").textContent = authError ? "Reconnect in TradeVault" : "Connect in TradeVault";
  $("retry").hidden = !status.paired || (s.pending === 0 && s.errors === 0 && !authError);
  $("disconnect").hidden = !status.paired;
  previous = s;
}

// ── Ce site ────────────────────────────────────────────────────────────
interface CurrentSite {
  origin: string;
  host: string;
  tabId: number;
}
let site: CurrentSite | null = null;
let allTabs = false;

const ZONES = [
  "America/New_York",
  "America/Chicago",
  "Europe/London",
  "Europe/Paris",
  "Europe/Brussels",
  "UTC",
  "Asia/Tokyo",
  "Australia/Sydney",
];
const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

async function loadSite() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const url = tab?.url ? new URL(tab.url) : null;
  // Ni TradeVault, ni une page interne du navigateur : un site à suivre.
  if (tab?.id != null && url && /^https?:$/.test(url.protocol) && !isAppOrigin(url.origin)) {
    site = { origin: url.origin, host: url.hostname, tabId: tab.id };
  }
  allTabs = await chrome.permissions.contains({ origins: ["<all_urls>"] });
  const select = $<HTMLSelectElement>("site-tz");
  for (const z of [...new Set([localZone, ...ZONES])]) {
    const o = document.createElement("option");
    o.value = z;
    o.textContent = z;
    select.append(o);
  }
}

function renderSite(s: PopupState) {
  const config = site ? s.sites[site.origin] : undefined;
  $("site-name").textContent = site ? site.host : "Open your backtest site in this tab";
  $("site-status").textContent = !site
    ? "The extension tracks only the sites you enable."
    : config
      ? "Orders and fills shown on this page are read and logged."
      : "Not tracked. Enable it once: Chrome asks for access to this site only.";
  $("site-activate").hidden = !site || Boolean(config);
  $("site-clock-pick").hidden = !config;
  $("site-off").hidden = !config;
  $("site-fields").hidden = !config;
  if (config) {
    $<HTMLSelectElement>("site-tz").value = config.timeZone;
    $("site-clock").textContent = config.clockSelector
      ? `Replay clock: “${config.clockSample ?? "set"}”`
      : "Replay clock: not set — trades are dated today. Pick it so backtests keep their market date.";
  }
  $("capture-mode").textContent = allTabs
    ? "Screenshots: instant on every tracked site."
    : "Screenshots: instant on this tab after you open this window here (Chrome rule). Allow every tab to skip that click.";
  $("capture-all").hidden = allTabs;
}

$("site-activate").addEventListener("click", async () => {
  if (!site) return;
  // Le geste du trader est requis : la demande part d'ici, pas du service worker.
  const granted = await chrome.permissions.request({ origins: [`${site.origin}/*`] });
  if (!granted) return;
  await chrome.runtime.sendMessage({
    type: "activate_site",
    origin: site.origin,
    timeZone: localZone,
    tabId: site.tabId,
  });
  void refresh();
});
$("site-off").addEventListener("click", async () => {
  if (!site) return;
  await chrome.runtime.sendMessage({ type: "deactivate_site", origin: site.origin });
  void refresh();
});
$("site-tz").addEventListener("change", async (e) => {
  if (!site) return;
  const timeZone = (e.target as HTMLSelectElement).value;
  await chrome.runtime.sendMessage({ type: "set_site_timezone", origin: site.origin, timeZone });
});
$("site-clock-pick").addEventListener("click", () => {
  if (!site) return;
  // La fenêtre se ferme au clic dans la page ; le service worker attend le choix.
  void chrome.runtime.sendMessage({ type: "pick_clock", origin: site.origin, tabId: site.tabId });
  window.close();
});
$("capture-all").addEventListener("click", async () => {
  allTabs = await chrome.permissions.request({ origins: ["<all_urls>"] });
  void refresh();
});

async function refresh() {
  const state = await chrome.runtime.sendMessage<PopupState>({ type: "popup_state" });
  if (state && "status" in state) render(state);
}

$("connect").addEventListener("click", async () => {
  const s = previous?.status;
  const base = s?.apiBase ?? APP_ORIGINS[0];
  await chrome.tabs.create({ url: `${base}/settings?pane=platforms` });
});
$("retry").addEventListener("click", async () => {
  const btn = $<HTMLButtonElement>("retry");
  btn.disabled = true;
  try {
    await chrome.runtime.sendMessage({ type: "retry" });
  } finally {
    btn.disabled = false;
    void refresh();
  }
});
$("disconnect").addEventListener("click", async () => {
  if (
    !confirm(
      "Disconnect this extension from TradeVault? Waiting data on this computer is discarded.",
    )
  )
    return;
  await chrome.runtime.sendMessage({ type: "disconnect" });
  void refresh();
});

chrome.storage.onChanged.addListener(() => void refresh());
void loadSite().then(refresh);
