import { monthGrid } from "../../../src/app/features/calendar/calendarGrid";
import { isBreakEven } from "../../../src/domain/trade";
import { PLAN_REASONS } from "../../../src/modules/platforms/types";
import { APP_ORIGINS, isAppOrigin } from "../shared/config";
import type { PairingStatus, SiteConfig } from "../shared/messages";
import type { LogEvent } from "../storage/db";

/**
 * LE PANNEAU — un mini TradeVault : le compte choisi, son JOURNAL et son
 * CALENDRIER, rien d'autre. Un trade qui arrive s'y voit (ligne et case
 * marquées) ; un clic l'ouvre : captures, risque, entrée, sortie, R, puis
 * plan respecté, qualité /5, note, Valider. Les réglages (site suivi,
 * captures) sont derrière la roue ; la mécanique (fuseau, horloge du rejeu,
 * synchro) est repliée dans « Advanced ».
 * La même page sert de FENÊTRE DE VALIDATION (`popup.html?trade=<id>`),
 * ouverte seule par le service worker à chaque trade clos : le trade, sans
 * navigation ; elle se ferme quand il ne reste rien à valider.
 * Les chiffres viennent de TradeVault ; le calendrier additionne comme
 * celui de l'app (même grille `monthGrid`, même `isBreakEven`).
 */

interface PopupState {
  status: PairingStatus;
  sites: Record<string, SiteConfig>;
  lastSyncAt: number | null;
  open: number;
  pending: number;
  errors: number;
  positions: { error: string | null }[];
  events: LogEvent[];
}

interface JournalTrade {
  id: string;
  trade_date: string;
  symbol: string;
  direction: string;
  pnl: number;
  risk_amount: number;
  r_multiple: number;
  risk_source: string | null;
  review_pending: boolean;
  strategy: string;
  mistakes: string[];
  setup_quality: number;
  confidence: number;
  notes: string;
  entry_time: string;
  exit_time: string;
  screenshots: string[];
  source: string | null;
  plan_respected: string | null;
  reason: string | null;
}

interface Account {
  id: string;
  name: string;
  type: string;
}

type Tab = "journal" | "calendar";
type View = Tab | "trade" | "settings";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, cls?: string) => {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (cls) e.className = cls;
  return e;
};
const money = (n: number) => `${n >= 0 ? "+" : "−"}$${Math.abs(n).toFixed(2)}`;
const compact = (n: number) => {
  const a = Math.abs(n);
  return `${n >= 0 ? "+" : "−"}$${a >= 1000 ? `${(a / 1000).toFixed(1)}k` : Math.round(a)}`;
};
const time = (ms: number) =>
  new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const pad = (n: number) => String(n).padStart(2, "0");
const localMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
};
const shiftMonth = (m: string, by: number) => {
  const [y, mo] = m.split("-").map(Number);
  const d = new Date(y, mo - 1 + by, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
};
const longDay = (date: string) =>
  new Date(`${date}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const fromExtension = (t: JournalTrade) => t.source === "backtest";
const toValidate = (t: JournalTrade) => t.review_pending && fromExtension(t);

const REASON_LABEL: Record<string, string> = {
  fomo: "FOMO",
  revenge: "Revenge",
  early_entry: "Early entry",
  late_entry: "Late entry",
  wrong_setup: "Wrong setup",
  wrong_timing: "Wrong timing",
  wrong_risk: "Wrong risk",
  other: "Other",
};
const TYPE_LABEL: Record<string, string> = {
  personal: "Personal",
  prop: "Prop",
  demo: "Demo",
  live: "Live",
  backtest: "Backtest",
};
const EVENT_LABEL: Record<string, string> = {
  order_filled: "Order filled",
  order_partially_filled: "Partial fill",
  order_rejected: "Order rejected",
  order_cancelled: "Order cancelled",
  order_working: "Order working",
  order_placed: "Order placed",
  order_closed: "Position closed",
  opened: "Position opened",
  closed: "Position closed",
  trade_synced: "Logged in journal",
  screenshot_entry_uploaded: "Before screenshot saved",
  screenshot_exit_uploaded: "After screenshot saved",
  screenshot_entry_skipped: "Before screenshot skipped",
  screenshot_exit_skipped: "After screenshot skipped",
  paired: "Connected",
  site_activated: "Tracking on",
  auth_required: "Connection expired",
  sync_error: "Sync error",
};

let state: PopupState | null = null;
let trades: JournalTrade[] = [];
let current: JournalTrade | null = null;
let tab: Tab = "journal";
let view: View = "journal";
/** Fenêtre de validation : le trade qu'elle a été ouverte pour montrer. */
let solo = new URLSearchParams(location.search).get("trade");
const isWindow = Boolean(solo);
if (isWindow) document.body.classList.add("tv-solo");
/** Trades déjà vus : ceux qui apparaissent ensuite sont marqués « nouveau ». */
let known: Set<string> | null = null;
const fresh = new Set<string>();
/** Déjà apparus en fondu : un nouveau rendu ne rejoue pas l'entrée (pas de clignotement). */
const entered = new Set<string>();
const mark = (node: HTMLElement, key: string) => {
  node.classList.add("tv-new");
  if (!entered.has(key)) node.classList.add("tv-in");
  entered.add(key);
};
let calMonth: string | null = null;
const months = new Map<string, JournalTrade[]>();
let dayFilter: string | null = null;
let accountsLoaded = false;

// ── Navigation ────────────────────────────────────────────────────────────
function show(next: View) {
  view = next;
  if (next === "journal" || next === "calendar") tab = next;
  const paired = Boolean(state?.status.paired && !state.status.authError);
  const list = next === "journal" || next === "calendar";
  $("tabs").hidden = !paired || !list;
  $("account-row").hidden = !paired || !list;
  for (const b of document.querySelectorAll<HTMLButtonElement>("#tabs button")) {
    b.setAttribute("aria-selected", String(b.dataset.tab === tab));
  }
  for (const v of document.querySelectorAll<HTMLElement>("[data-view]")) {
    v.hidden = v.dataset.view !== next || (!paired && next !== "settings");
  }
}
for (const b of document.querySelectorAll<HTMLButtonElement>("#tabs button")) {
  b.addEventListener("click", () => {
    show(b.dataset.tab as Tab);
    if (b.dataset.tab === "calendar") void loadCalendar();
  });
}
$("back").addEventListener("click", () => show(tab));
$("settings-back").addEventListener("click", () => show(tab));
$("open-settings").addEventListener("click", () => show("settings"));

// ── Choix uniques (boutons pressés) ─────────────────────────────────────────
function pressGroup(
  container: HTMLElement,
  values: readonly (string | number)[],
  labels?: (v: string) => string,
) {
  container.replaceChildren(
    ...values.map((v) => {
      const b = el("button", labels ? labels(String(v)) : String(v));
      b.type = "button";
      b.dataset.v = String(v);
      b.setAttribute("aria-pressed", "false");
      return b;
    }),
  );
}
const pressed = (c: HTMLElement) =>
  [...c.querySelectorAll<HTMLButtonElement>("button[aria-pressed='true']")].map(
    (b) => b.dataset.v!,
  );
function setPressed(c: HTMLElement, values: readonly string[]) {
  for (const b of c.querySelectorAll<HTMLButtonElement>("button")) {
    b.setAttribute("aria-pressed", String(values.includes(b.dataset.v!)));
  }
}
function single(c: HTMLElement, onChange?: () => void) {
  c.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest("button");
    if (!b) return;
    const on = b.getAttribute("aria-pressed") !== "true";
    setPressed(c, on ? [b.dataset.v!] : []);
    onChange?.();
  });
}

pressGroup($("r-quality"), [1, 2, 3, 4, 5]);
pressGroup($("r-reason"), PLAN_REASONS, (v) => REASON_LABEL[v] ?? v);
single($("r-plan"), () => {
  const plan = pressed($("r-plan"))[0];
  $("r-reason").hidden = !plan || plan === "yes";
  if ($("r-reason").hidden) setPressed($("r-reason"), []);
});
single($("r-quality"));
single($("r-reason"));

// ── Un trade : vérifier, valider ──────────────────────────────────────────
// R : le même calcul que le journal (P&L / risque du stop initial).
const rOf = (t: JournalTrade, risk: number) =>
  risk > 0 ? `${(Number(t.pnl) / risk).toFixed(2)}R` : "R unknown";
const hhmm = (s: string | null | undefined) => (s ? s.slice(0, 5) : "—");
/** Avant / après, par le nom du fichier (`…-entry.jpg`, `…-exit.jpg`). */
function shotOf(t: JournalTrade, kind: "entry" | "exit", i: number) {
  const named = (u: string) => {
    try {
      return new URL(u).pathname.match(/-(entry|exit)\.jpg$/)?.[1] ?? null;
    } catch {
      return null;
    }
  };
  return (
    t.screenshots.find((u) => named(u) === kind) ??
    (t.screenshots.some((u) => named(u)) ? undefined : t.screenshots[i])
  );
}

function openTrade(t: JournalTrade | null) {
  current = t;
  $("review").hidden = !t;
  $("review-empty").hidden = Boolean(t);
  $("r-error").hidden = true;
  if (!t) return;
  $("r-logged").hidden = !toValidate(t);
  $("r-judge").hidden = !fromExtension(t);
  $("r-save").hidden = !fromExtension(t);
  $("r-title").textContent = `${t.symbol} ${t.direction === "short" ? "Short" : "Long"}`;
  $("r-meta").textContent = t.trade_date;
  const pnl = $("r-pnl");
  pnl.textContent = money(Number(t.pnl));
  pnl.className = `tv-num ${Number(t.pnl) >= 0 ? "tv-pos" : "tv-neg"}`;
  const risk = Number(t.risk_amount);
  $("r-r").textContent = rOf(t, risk);
  $("r-risk").textContent = risk > 0 ? `$${risk.toFixed(2)}` : "—";
  $("r-entry").textContent = hhmm(t.entry_time);
  $("r-exit").textContent = hhmm(t.exit_time);
  // Stop non lu sur la page : le trader donne son risque, le R suit.
  $("r-risk-field").hidden = risk > 0;
  $<HTMLInputElement>("r-risk-input").value = "";
  $("r-shots").replaceChildren(
    ...(["entry", "exit"] as const).map((kind, i) => {
      const label = kind === "entry" ? "Before" : "After";
      const f = el("figure");
      const url = shotOf(t, kind, i);
      if (url) {
        const a = Object.assign(el("a"), { href: url, target: "_blank", rel: "noopener" });
        a.append(Object.assign(el("img"), { src: url, alt: `${label} screenshot` }));
        f.append(a);
      } else f.append(el("div", "No screenshot", "tv-noshot"));
      f.append(el("figcaption", label));
      return f;
    }),
  );
  setPressed($("r-plan"), t.plan_respected ? [t.plan_respected] : []);
  $("r-reason").hidden = !t.plan_respected || t.plan_respected === "yes";
  setPressed($("r-reason"), t.reason ? [t.reason] : []);
  // Un import non relu n'a pas encore de qualité : rien n'est pré-coché.
  setPressed($("r-quality"), t.review_pending ? [] : [String(t.setup_quality)]);
  $<HTMLTextAreaElement>("r-notes").value = t.notes ?? "";
  // Le formulaire complet de l'app, ouvert sur CE trade (compte basculé).
  const base = state?.status.apiBase ?? APP_ORIGINS[0];
  const account = state?.status.accountId;
  $<HTMLAnchorElement>("r-open").href =
    `${base}/journal?${account ? `account=${encodeURIComponent(account)}&` : ""}trade=${encodeURIComponent(t.id)}`;
}
$("r-risk-input").addEventListener("input", (e) => {
  const v = Number((e.target as HTMLInputElement).value);
  if (current) $("r-r").textContent = rOf(current, v > 0 ? v : 0);
});

$("review").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!current) return;
  const save = $<HTMLButtonElement>("r-save");
  save.disabled = true;
  const plan = pressed($("r-plan"))[0] ?? null;
  const quality = Number(pressed($("r-quality"))[0] ?? current.setup_quality);
  const risk = Number($<HTMLInputElement>("r-risk-input").value);
  // Setup et erreurs : ceux du trade, inchangés (l'app les gère en détail).
  const res = (await chrome.runtime.sendMessage({
    type: "review",
    review: {
      id: current.id,
      strategy: current.strategy || "Other",
      mistakes: current.mistakes ?? [],
      setupQuality: quality,
      confidence: current.confidence,
      notes: $<HTMLTextAreaElement>("r-notes").value,
      planRespected: plan,
      reason: plan && plan !== "yes" ? (pressed($("r-reason"))[0] ?? null) : null,
      risk: !$("r-risk-field").hidden && risk > 0 ? risk : null,
    },
  })) as { ok: boolean; error?: string };
  save.disabled = false;
  if (!res?.ok) {
    $("r-error").hidden = false;
    $("r-error").textContent = `Not saved (${res?.error ?? "error"}). Try again.`;
    return;
  }
  solo = null;
  months.clear();
  await loadJournal();
  const next = trades.find(toValidate) ?? null;
  if (isWindow) {
    // Fenêtre de validation : le suivant s'il y en a, sinon elle se ferme.
    if (!next) return window.close();
    return openTrade(next);
  }
  show(tab);
  if (tab === "calendar") void loadCalendar();
});

// ── Journal ───────────────────────────────────────────────────────────────
const planText = (t: JournalTrade) =>
  t.plan_respected === "yes"
    ? "plan respected"
    : t.plan_respected === "no"
      ? "plan broken"
      : t.plan_respected === "partial"
        ? "plan partly"
        : "";

function renderJournal() {
  const pending = trades.filter(toValidate).length;
  $("review-count").hidden = pending === 0;
  $("review-count").textContent = String(pending);
  const list = dayFilter
    ? (months.get(dayFilter.slice(0, 7)) ?? []).filter((t) => t.trade_date === dayFilter)
    : trades;
  $("j-day").hidden = !dayFilter;
  $("j-day").textContent = dayFilter ? `${longDay(dayFilter)} ×` : "";
  $("journal-empty").hidden = list.length > 0;
  const net = list.reduce((s, t) => s + Number(t.pnl), 0);
  $("j-summary").textContent = list.length
    ? `${list.length} trade${list.length > 1 ? "s" : ""} · net ${money(net)}`
    : "";
  $("journal").replaceChildren(
    ...list.map((t) => {
      const b = el("button");
      b.type = "button";
      if (fresh.has(t.id)) mark(b, t.id);
      const left = el("span");
      left.append(
        el("b", `${t.symbol} ${t.direction}`),
        el("span", ` · ${t.trade_date}`, "tv-meta"),
      );
      const right = el(
        "span",
        money(Number(t.pnl)),
        `tv-num ${Number(t.pnl) >= 0 ? "tv-pos" : "tv-neg"}`,
      );
      const sub = toValidate(t)
        ? el("span", "To validate", "tv-tag")
        : el(
            "span",
            [hhmm(t.entry_time) + " → " + hhmm(t.exit_time), planText(t)]
              .filter(Boolean)
              .join(" · "),
            "tv-meta",
          );
      b.append(left, right, sub);
      b.addEventListener("click", () => {
        openTrade(t);
        show("trade");
      });
      const li = el("li");
      li.append(b);
      return li;
    }),
  );
}
$("j-day").addEventListener("click", () => {
  dayFilter = null;
  renderJournal();
});

async function loadJournal() {
  if (!state?.status.paired || state.status.authError) return;
  const res = (await chrome.runtime.sendMessage({ type: "journal" })) as {
    ok: boolean;
    trades?: JournalTrade[];
  };
  if (!res?.ok) return;
  trades = res.trades ?? [];
  // Le trade de la fenêtre peut ne pas être parmi les 50 derniers : on le lit.
  if (solo && !trades.some((t) => t.id === solo)) {
    const one = (await chrome.runtime.sendMessage({ type: "journal", id: solo })) as {
      ok: boolean;
      trades?: JournalTrade[];
    };
    if (one?.ok && one.trades?.[0]) trades = [one.trades[0], ...trades];
  }
  // Confirmation visuelle : ce qui vient d'arriver est marqué quelques secondes.
  const arrived = known ? trades.filter((t) => !known!.has(t.id)) : [];
  known = new Set(trades.map((t) => t.id));
  if (arrived.length > 0) {
    for (const t of arrived) fresh.add(t.id);
    calMonth = arrived[0].trade_date.slice(0, 7);
    months.delete(calMonth);
    setTimeout(() => {
      for (const t of arrived) fresh.delete(t.id);
      renderJournal();
      if (calMonth) renderCalendar(calMonth);
    }, 4000);
  }
  calMonth ??= trades[0]?.trade_date.slice(0, 7) ?? localMonth();
  renderJournal();
  if (isWindow) {
    if (!current || !trades.some((t) => t.id === current?.id)) {
      openTrade(trades.find((t) => t.id === solo) ?? trades.find(toValidate) ?? null);
    }
    show("trade");
  } else if (view === "calendar" || arrived.length > 0) {
    await loadCalendar();
  }
}

// ── Calendrier : la grille et les sommes de l'app ───────────────────────
async function loadCalendar() {
  const m = calMonth ?? localMonth();
  if (!months.has(m)) {
    const res = (await chrome.runtime.sendMessage({ type: "journal", month: m })) as {
      ok: boolean;
      trades?: JournalTrade[];
    };
    if (!res?.ok) return;
    months.set(m, res.trades ?? []);
  }
  if (m === (calMonth ?? localMonth())) renderCalendar(m);
}

function renderCalendar(m: string) {
  const [y, mo] = m.split("-").map(Number);
  $("cal-title").textContent = new Date(y, mo - 1, 1).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });
  const byDate: Record<string, { pnl: number; count: number; be: number; fresh: boolean }> = {};
  for (const t of months.get(m) ?? []) {
    const d = (byDate[t.trade_date] ??= { pnl: 0, count: 0, be: 0, fresh: false });
    d.pnl += Number(t.pnl);
    d.count++;
    if (isBreakEven({ pnl: Number(t.pnl) })) d.be++;
    if (fresh.has(t.id)) d.fresh = true;
  }
  let net = 0;
  let count = 0;
  let days = 0;
  let green = 0;
  const cells: HTMLElement[] = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) =>
    el("span", d, "tv-wd"),
  );
  for (const row of monthGrid(y, mo - 1)) {
    for (const cell of row) {
      const data = byDate[cell.date];
      const c = el("button", undefined, "tv-day");
      c.type = "button";
      c.setAttribute("role", "gridcell");
      c.append(el("span", String(cell.day)));
      if (!cell.inMonth) c.dataset.out = "1";
      if (data && cell.inMonth) {
        net += data.pnl;
        count += data.count;
        days++;
        if (data.pnl > 0) green++;
      }
      if (data) {
        const allBE = data.count === data.be;
        c.dataset.tone = allBE || data.pnl === 0 ? "flat" : data.pnl > 0 ? "win" : "loss";
        c.append(el("b", compact(data.pnl)), el("span", `${data.count} tr`));
        c.setAttribute(
          "aria-label",
          `${longDay(cell.date)}: ${money(data.pnl)}, ${data.count} trade${data.count > 1 ? "s" : ""}`,
        );
        if (data.fresh) mark(c, `day:${cell.date}`);
        c.addEventListener("click", () => {
          dayFilter = cell.date;
          show("journal");
          renderJournal();
        });
      } else c.disabled = true;
      cells.push(c);
    }
  }
  $("cal").replaceChildren(...cells);
  $("cal-sum").textContent = count
    ? `${money(net)} · ${count} trade${count > 1 ? "s" : ""} · ${green}/${days} green day${days > 1 ? "s" : ""}`
    : "No trade this month.";
}
$("cal-prev").addEventListener("click", () => {
  calMonth = shiftMonth(calMonth ?? localMonth(), -1);
  void loadCalendar();
});
$("cal-next").addEventListener("click", () => {
  calMonth = shiftMonth(calMonth ?? localMonth(), 1);
  void loadCalendar();
});

// ── Compte : n'importe lequel des comptes du trader ─────────────────────
async function loadAccounts() {
  const res = (await chrome.runtime.sendMessage({ type: "accounts" })) as {
    ok: boolean;
    accounts?: Account[];
    current?: string;
  };
  if (!res?.ok) return;
  const select = $<HTMLSelectElement>("account");
  select.replaceChildren(
    ...(res.accounts ?? []).map((a) =>
      Object.assign(el("option", `${a.name} · ${TYPE_LABEL[a.type] ?? a.type}`), { value: a.id }),
    ),
  );
  if (res.current) select.value = res.current;
  accountsLoaded = true;
}
$("account").addEventListener("change", async (e) => {
  const select = e.target as HTMLSelectElement;
  select.disabled = true;
  const res = (await chrome.runtime.sendMessage({
    type: "set_account",
    accountId: select.value,
  })) as { ok: boolean };
  select.disabled = false;
  if (!res?.ok) {
    accountsLoaded = false;
    return void refresh();
  }
  // Un autre compte : un autre journal, un autre calendrier.
  trades = [];
  known = null;
  fresh.clear();
  months.clear();
  dayFilter = null;
  calMonth = null;
  current = null;
  await refresh();
});

// ── Ce site ─────────────────────────────────────────────────────────────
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
  const [t] = await chrome.tabs.query({ active: true, currentWindow: true });
  const url = t?.url ? new URL(t.url) : null;
  if (t?.id != null && url && /^https?:$/.test(url.protocol) && !isAppOrigin(url.origin)) {
    site = { origin: url.origin, host: url.hostname, tabId: t.id };
  }
  allTabs = await chrome.permissions.contains({ origins: ["<all_urls>"] });
  $<HTMLSelectElement>("site-tz").append(
    ...[...new Set([localZone, ...ZONES])].map((z) => Object.assign(el("option", z), { value: z })),
  );
}

function renderSite(s: PopupState) {
  const config = site ? s.sites[site.origin] : undefined;
  $("site-name").textContent = site
    ? site.host
    : "Open your backtest site or TradingView in this tab";
  $("site-status").textContent = !site
    ? "The extension tracks only the sites you enable."
    : config
      ? "Tracked: every trade you take here is logged with its screenshots."
      : "Not tracked. Enable it once: Chrome asks for access so before/after screenshots are automatic. Only the sites you enable are read.";
  $("site-activate").hidden = !site || Boolean(config);
  $("site-clock-pick").hidden = !config;
  $("site-off").hidden = !config;
  $("site-fields").hidden = !config;
  if (config) {
    $<HTMLSelectElement>("site-tz").value = config.timeZone;
    $("site-clock").textContent = config.clockSelector
      ? `Replay clock: “${config.clockSample ?? "set"}”`
      : "Replay clock not set: trades are dated today. Pick it on a replay site.";
  }
  $("capture-mode").textContent = allTabs
    ? "Before/after screenshots are automatic on tracked sites."
    : "Screenshots are off: Chrome needs your OK once.";
  $("capture-all").hidden = allTabs;
}

$("site-activate").addEventListener("click", async () => {
  if (!site) return;
  // Captures sans geste : `captureVisibleTab` exige `<all_urls>` (constaté,
  // D-006). Le détecteur, lui, ne tourne que sur les sites activés.
  if (!(await chrome.permissions.request({ origins: ["<all_urls>"] }))) return;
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
$("site-tz").addEventListener("change", (e) => {
  if (!site) return;
  void chrome.runtime.sendMessage({
    type: "set_site_timezone",
    origin: site.origin,
    timeZone: (e.target as HTMLSelectElement).value,
  });
});
$("site-clock-pick").addEventListener("click", () => {
  if (site)
    void chrome.runtime.sendMessage({ type: "pick_clock", origin: site.origin, tabId: site.tabId });
});
$("capture-all").addEventListener("click", async () => {
  allTabs = await chrome.permissions.request({ origins: ["<all_urls>"] });
  void refresh();
});

// ── État général ─────────────────────────────────────────────────────────
const ERROR_LABEL: Record<string, string> = {
  token_expired:
    "Your connection expired. Reconnect from TradeVault → Settings → Connected platforms.",
  unauthorized: "TradeVault no longer recognises this extension. Reconnect it from TradeVault.",
  plan_limit:
    "Your plan's monthly trade limit is reached: closed backtests wait until you upgrade.",
  retry_exhausted: "TradeVault could not be reached after several attempts. Use Retry now.",
};

function render(s: PopupState) {
  state = s;
  const { status } = s;
  const chip = $("state-chip");
  chip.textContent = status.authError ? "Reconnect" : status.paired ? "Connected" : "Not connected";
  chip.dataset.tone = status.authError ? "warn" : status.paired ? "ok" : "";
  const needsConnect = !status.paired || Boolean(status.authError);
  $("connect-card").hidden = !needsConnect;
  $("connect").textContent = status.authError ? "Reconnect TradeVault" : "Connect TradeVault";
  renderSite(s);
  $("sync-line").textContent = `${s.open} open · ${s.pending} waiting · ${
    s.lastSyncAt ? `last sync ${time(s.lastSyncAt)}` : "never synced"
  }`;
  const errorCode = status.authError ?? s.positions.find((p) => p.error)?.error ?? null;
  $("error").hidden = !errorCode;
  $("error").textContent = errorCode ? (ERROR_LABEL[errorCode] ?? `Sync error: ${errorCode}`) : "";
  $("events").replaceChildren(
    ...s.events.slice(0, 6).map((e) => {
      const li = el("li");
      li.append(
        el("span", `${e.symbol ? `${e.symbol} ` : ""}${EVENT_LABEL[e.kind] ?? e.kind}`),
        el("time", time(e.at)),
      );
      return li;
    }),
  );
  $("retry").hidden = !status.paired || (s.pending === 0 && s.errors === 0 && !status.authError);
  $("disconnect").hidden = !status.paired;
  show(view);
}

async function refresh() {
  const s = await chrome.runtime.sendMessage<PopupState>({ type: "popup_state" });
  if (s && "status" in s) render(s);
  if (!state?.status.paired || state.status.authError) return;
  if (!accountsLoaded && !isWindow) await loadAccounts();
  await loadJournal();
}

$("connect").addEventListener("click", () => {
  void chrome.tabs.create({
    url: `${state?.status.apiBase ?? APP_ORIGINS[0]}/settings?pane=platforms`,
  });
});
$("retry").addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "retry" });
  void refresh();
});
$("disconnect").addEventListener("click", async () => {
  if (!confirm("Disconnect this extension from TradeVault?")) return;
  await chrome.runtime.sendMessage({ type: "disconnect" });
  accountsLoaded = false;
  void refresh();
});

// Un trade vient d'être enregistré, une synchro a abouti : on relit.
let pendingRefresh: ReturnType<typeof setTimeout> | null = null;
chrome.storage.onChanged.addListener(() => {
  if (pendingRefresh) clearTimeout(pendingRefresh);
  pendingRefresh = setTimeout(() => void refresh(), 300);
});
void loadSite().then(refresh);
