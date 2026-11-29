import { APP_ORIGINS } from "../shared/config";
import type { PairingStatus } from "../shared/messages";
import type { LogEvent } from "../storage/db";

/**
 * La fenêtre de l'extension : elle n'invente aucun état. Tout ce qu'elle
 * affiche vient du service worker (`popup_state`), et elle se redessine quand
 * le stockage de l'extension change (synchro terminée, appairage, nouvelle
 * observation) — sans minuterie.
 */

interface PopupState {
  status: PairingStatus;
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

  // Aucun adaptateur n'est livré : le nœud de la plateforme le DIT.
  setNode("platform", "idle", "Adapter not active");
  setNode("extension", "on", s.pending > 0 ? `${s.pending} waiting` : "Running");
  setLink("platform", "idle", false);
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
void refresh();
