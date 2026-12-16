import { monthGrid } from "../../../src/app/features/calendar/calendarGrid";
import { isBreakEven } from "../../../src/domain/trade";
import { ADAPTERS } from "../adapters/registry";
import type { AdapterHealth } from "../adapters/types";
import type { ReviewCard } from "../review/card";
import { APP_ORIGINS, isAppOrigin } from "../shared/config";
import type { PairingStatus, SiteConfig } from "../shared/messages";
import type { LogEvent } from "../storage/db";

/**
 * LE PANNEAU — un mini TradeVault, compact :
 *   Overview  le compte, l'état de la synchro, les plateformes suivies (santé
 *             de leur adaptateur, vérifié ou non) ;
 *   Journal   les trades du compte : ouverts (locaux), clos pas encore
 *             synchronisés, puis ceux de TradeVault ; un clic ouvre le trade
 *             (preuves, chiffres, revue modifiable, suppression) ;
 *   Calendar  les jours du compte, mêmes sommes que l'app ;
 *   Réglages  (roue) site suivi, captures, synchro, diagnostics.
 * Hors ligne, tout ce qui est local reste visible et modifiable : la revue
 * part quand TradeVault répond.
 */

interface Platform {
  origin: string;
  host: string;
  adapter: string;
  label: string;
  verified: boolean;
  reads: string;
  /** Un relevé par cadre de la page (page principale, iframes). */
  health: Record<string, AdapterHealth & { at: number }> | null;
  unmatched: number;
}

interface PopupState {
  status: PairingStatus;
  sites: Record<string, SiteConfig>;
  platforms: Platform[];
  lastSyncAt: number | null;
  open: number;
  pending: number;
  errors: number;
  shotsPending: number;
  shotsHeld: number;
  reviewsPending: number;
  reviewsFailed: number;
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
  review_pending: boolean;
  setup_quality: number;
  notes: string;
  entry_time: string;
  exit_time: string;
  screenshots: string[];
  source: string | null;
  external_id: string | null;
  plan_respected: string | null;
}

interface LocalReview {
  key: string;
  externalId: string;
  quality: number;
  plan: "yes" | "no";
  notes: string;
  sync: string;
  error: string | null;
}

interface Local {
  open: ReviewCard[];
  unsynced: ReviewCard[];
  toValidate: string[];
  reviews: LocalReview[];
}

interface Identity {
  platform: string;
  sessionId: string;
  externalId: string;
}

/** Une ligne du journal : un trade local, ou un trade de TradeVault. */
interface Item {
  id: string;
  date: string;
  symbol: string;
  direction: string;
  pnl: number | null;
  entry: string;
  exit: string;
  open: boolean;
  synced: boolean;
  backtest: boolean;
  identity: Identity | null;
  localKey: string | null;
  card: ReviewCard | null;
  trade: JournalTrade | null;
  review: LocalReview | null;
}

type Tab = "overview" | "journal" | "calendar";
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
const hhmm = (s: string | null | undefined) => (s ? s.slice(0, 5) : "—");
const STAR =
  '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4L2.8 9.5l6.4-.8z"/></svg>';

const EVENT_LABEL: Record<string, string> = {
  order_filled: "Order filled",
  order_partially_filled: "Partial fill",
  order_rejected: "Order rejected",
  order_cancelled: "Order cancelled",
  order_working: "Order working",
  order_placed: "Order placed",
  order_closed: "Position closed",
  opened: "Trade opened",
  closed: "Trade closed",
  trade_synced: "Logged in journal",
  screenshot_entry_captured: "Before screenshot taken",
  screenshot_exit_captured: "After screenshot taken",
  screenshot_entry_uploaded: "Before screenshot saved",
  screenshot_exit_uploaded: "After screenshot saved",
  screenshot_entry_skipped: "Before screenshot not taken",
  screenshot_exit_skipped: "After screenshot not taken",
  paired: "Connected",
  site_activated: "Tracking on",
  auth_required: "Connection expired",
  sync_error: "Sync error",
  observation_rejected: "Reading rejected",
};

let state: PopupState | null = null;
let trades: JournalTrade[] = [];
let local: Local = { open: [], unsynced: [], toValidate: [], reviews: [] };
let items: Item[] = [];
let current: Item | null = null;
let tab: Tab = "overview";
let view: View = "overview";
let chosenTab = false;
let calMonth: string | null = null;
const months = new Map<string, JournalTrade[]>();
let dayFilter: string | null = null;
let accountsLoaded = false;
let known: Set<string> | null = null;
const fresh = new Set<string>();
const entered = new Set<string>();

const paired = () => Boolean(state?.status.paired && !state.status.authError);

// ── Navigation ────────────────────────────────────────────────────────────
function show(next: View) {
  view = next;
  if (next === "overview" || next === "journal" || next === "calendar") tab = next;
  const list = next === "overview" || next === "journal" || next === "calendar";
  $("tabs").hidden = !paired() || !list;
  for (const b of document.querySelectorAll<HTMLButtonElement>("#tabs button")) {
    b.setAttribute("aria-selected", String(b.dataset.tab === tab));
  }
  for (const v of document.querySelectorAll<HTMLElement>("[data-view]")) {
    v.hidden = v.dataset.view !== next || (!paired() && next !== "settings");
  }
}
for (const b of document.querySelectorAll<HTMLButtonElement>("#tabs button")) {
  b.addEventListener("click", () => {
    chosenTab = true;
    show(b.dataset.tab as Tab);
    if (b.dataset.tab === "calendar") void loadCalendar();
  });
}
$("back").addEventListener("click", () => show(tab));
$("settings-back").addEventListener("click", () => show(tab));
$("open-settings").addEventListener("click", () => show("settings"));

// ── Identités ─────────────────────────────────────────────────────────────
/** `platform:session:position` → l'identité de la position (sinon `null`). */
function identityOf(externalId: string | null): Identity | null {
  if (!externalId) return null;
  const host = externalId.slice(0, externalId.indexOf(":"));
  const m = new RegExp(
    `^${host.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}:(${host.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}:\\d{4}-\\d{2}-\\d{2}):(.+)$`,
  ).exec(externalId);
  return m ? { platform: host, sessionId: m[1], externalId: m[2] } : null;
}
const cardIdentity = (c: ReviewCard): Identity => {
  const [sessionId, externalId] = c.key.split("\u0000");
  return { platform: c.platform, sessionId, externalId };
};
const idKey = (i: Identity) => `${i.platform}:${i.sessionId}:${i.externalId}`;

function buildItems() {
  const reviews = new Map(local.reviews.map((r) => [r.externalId, r]));
  const onServer = new Set(trades.map((t) => t.external_id).filter(Boolean));
  const fromCard = (c: ReviewCard, open: boolean): Item => {
    const identity = cardIdentity(c);
    return {
      id: c.key,
      date: c.entryTime.slice(0, 10),
      symbol: c.contract ?? c.symbol,
      direction: c.direction,
      pnl: open ? null : c.netPnl,
      entry: c.entryTime.slice(11),
      exit: c.exitTime?.slice(11) ?? "—",
      open,
      synced: false,
      backtest: true,
      identity,
      localKey: c.key,
      card: c,
      trade: null,
      review: reviews.get(idKey(identity)) ?? null,
    };
  };
  items = [
    ...local.open.map((c) => fromCard(c, true)),
    ...local.unsynced
      .filter((c) => !onServer.has(idKey(cardIdentity(c))))
      .map((c) => fromCard(c, false)),
    ...trades.map((t) => itemFromTrade(t, reviews)),
  ];
}

function itemFromTrade(t: JournalTrade, reviews: Map<string, LocalReview>): Item {
  const identity = identityOf(t.external_id);
  return {
    id: t.id,
    date: t.trade_date,
    symbol: t.symbol,
    direction: t.direction,
    pnl: Number(t.pnl),
    entry: hhmm(t.entry_time),
    exit: hhmm(t.exit_time),
    open: false,
    synced: true,
    backtest: t.source === "backtest",
    identity,
    localKey: identity ? `${identity.sessionId}\u0000${identity.externalId}` : null,
    card: null,
    trade: t,
    review: t.external_id ? (reviews.get(t.external_id) ?? null) : null,
  };
}

/** Où en est la revue de ce trade — dit sans détour. */
function reviewState(i: Item): { text: string; tone: string } {
  if (i.open) return { text: "Open", tone: "open" };
  if (i.review?.sync === "conflict")
    return { text: "Edited in TradeVault — kept there", tone: "warn" };
  if (i.review?.sync === "error")
    return { text: "Validation not accepted — Retry in Settings", tone: "warn" };
  if (i.review?.sync === "pending") return { text: "Validated · syncing", tone: "ok" };
  if (i.review?.sync === "synced") return { text: "Validated", tone: "ok" };
  if (!i.backtest) return { text: "", tone: "" };
  if (!i.synced) return { text: "To validate · not synced yet", tone: "" };
  return i.trade?.review_pending
    ? { text: "To validate", tone: "" }
    : { text: "Validated", tone: "ok" };
}
const toValidate = (i: Item) =>
  !i.open && i.backtest && !i.review && (!i.synced || i.trade?.review_pending);

// ── Un trade : détails, preuves, revue ───────────────────────────────────
let quality = 0;
let plan: "yes" | "no" | null = null;
const stars = $("r-quality");
for (let i = 1; i <= 5; i++) {
  const b = el("button");
  b.type = "button";
  b.innerHTML = STAR;
  b.dataset.v = String(i);
  b.setAttribute("role", "radio");
  b.setAttribute("aria-label", `${i} star${i > 1 ? "s" : ""}`);
  b.addEventListener("click", () => {
    quality = i;
    paintStars();
  });
  stars.append(b);
}
function paintStars() {
  [...stars.children].forEach((s, k) => {
    if (k < quality) (s as HTMLElement).dataset.on = "1";
    else delete (s as HTMLElement).dataset.on;
    s.setAttribute("aria-checked", String(k + 1 === quality));
  });
}
for (const b of $("r-plan").querySelectorAll<HTMLButtonElement>("button")) {
  b.addEventListener("click", () => {
    plan = b.dataset.v as "yes" | "no";
    for (const x of $("r-plan").querySelectorAll("button"))
      x.setAttribute("aria-pressed", String((x as HTMLElement).dataset.v === plan));
  });
}

function shotUrl(urls: string[], kind: "entry" | "exit", i: number) {
  const named = (u: string) => {
    try {
      return new URL(u).pathname.match(/-(entry|exit)\.jpg$/)?.[1] ?? null;
    } catch {
      return null;
    }
  };
  return urls.find((u) => named(u) === kind) ?? (urls.some((u) => named(u)) ? undefined : urls[i]);
}

function openTrade(i: Item) {
  current = i;
  const c = i.card;
  const t = i.trade;
  $("r-error").hidden = true;
  $("r-title").textContent = `${i.symbol} ${i.direction === "short" ? "Short" : "Long"}`;
  $("r-meta").textContent = c ? `${i.date} · ${c.quantity} ct · ${c.platformLabel}` : i.date;
  const pnl = $("r-pnl");
  pnl.textContent = i.pnl === null ? (i.open ? "Open" : "P&L unknown") : money(i.pnl);
  pnl.className = `tv-num ${i.pnl === null ? "" : i.pnl >= 0 ? "tv-pos" : "tv-neg"}`;
  const risk = c ? c.risk : t && Number(t.risk_amount) > 0 ? Number(t.risk_amount) : null;
  $("r-r").textContent =
    risk && i.pnl !== null ? `${(i.pnl / risk).toFixed(2)}R` : risk ? "" : "R unknown";
  $("r-risk").textContent = risk ? `$${risk.toFixed(2)}` : "—";
  $("r-entry").textContent = i.entry;
  $("r-exit").textContent = i.exit;
  const st = reviewState(i);
  $("r-state").textContent = st.text;
  $("r-state").dataset.tone = st.tone;
  $("r-shots").replaceChildren(
    ...(["entry", "exit"] as const).map((kind, k) => {
      const label = kind === "entry" ? "Before" : "After";
      const f = el("figure");
      const url = c ? c.shots[kind].data : t ? shotUrl(t.screenshots ?? [], kind, k) : null;
      if (url) {
        const a = Object.assign(el("a"), { href: url, target: "_blank", rel: "noopener" });
        a.append(Object.assign(el("img"), { src: url, alt: `${label} screenshot` }));
        f.append(a);
      } else f.append(el("div", c?.shots[kind].note ?? "No screenshot", "tv-noshot"));
      f.append(el("figcaption", label));
      return f;
    }),
  );
  // La revue : trois réponses, pour un trade de l'extension clos et identifié.
  const canReview = !i.open && i.backtest && Boolean(i.identity);
  $("r-judge").hidden = !canReview;
  $("r-save").hidden = !canReview;
  quality = i.review?.quality ?? (t && !t.review_pending ? Number(t.setup_quality) : 0);
  plan =
    i.review?.plan ??
    (t?.plan_respected === "yes" || t?.plan_respected === "no" ? t.plan_respected : null);
  paintStars();
  for (const x of $("r-plan").querySelectorAll("button"))
    x.setAttribute("aria-pressed", String((x as HTMLElement).dataset.v === plan));
  $<HTMLTextAreaElement>("r-notes").value = i.review?.notes ?? t?.notes ?? "";
  $("r-save").textContent = toValidate(i) ? "Validate trade" : "Save review";
  $("r-delete").hidden = !(t && t.source === "backtest");
  const base = state?.status.apiBase ?? APP_ORIGINS[0];
  const account = state?.status.accountId;
  const open = $<HTMLAnchorElement>("r-open");
  open.hidden = !t;
  if (t) {
    open.href = `${base}/journal?${account ? `account=${encodeURIComponent(account)}&` : ""}trade=${encodeURIComponent(t.id)}`;
  }
  show("trade");
}

$("review").addEventListener("submit", async (e) => {
  e.preventDefault();
  const i = current;
  if (!i?.identity) return;
  if (quality < 1 || !plan) {
    $("r-error").hidden = false;
    $("r-error").textContent = "Rate the setup and say if the plan was respected.";
    return;
  }
  $<HTMLButtonElement>("r-save").disabled = true;
  const res = (await chrome.runtime.sendMessage({
    type: "review_submit",
    ...(i.card
      ? { key: i.localKey }
      : { trade: { ...i.identity, pending: Boolean(i.trade?.review_pending) } }),
    quality,
    plan,
    notes: $<HTMLTextAreaElement>("r-notes").value,
  })) as { ok: boolean; error?: string };
  $<HTMLButtonElement>("r-save").disabled = false;
  if (!res?.ok) {
    $("r-error").hidden = false;
    $("r-error").textContent = `Not saved (${res?.error ?? "error"}).`;
    return;
  }
  await refresh();
  show(tab);
});

$("r-delete").addEventListener("click", async () => {
  const t = current?.trade;
  if (!t || !confirm("Delete this trade from TradeVault? Its screenshots are deleted too.")) return;
  const res = (await chrome.runtime.sendMessage({ type: "delete_trade", id: t.id })) as {
    ok: boolean;
    error?: string;
  };
  if (!res?.ok) {
    $("r-error").hidden = false;
    $("r-error").textContent = `Not deleted (${res?.error ?? "error"}).`;
    return;
  }
  months.clear();
  await refresh();
  show("journal");
});

// ── Journal ───────────────────────────────────────────────────────────────
function mark(node: HTMLElement, key: string) {
  node.classList.add("tv-new");
  if (!entered.has(key)) node.classList.add("tv-in");
  entered.add(key);
}

function renderJournal() {
  const pending = items.filter(toValidate).length;
  $("review-count").hidden = pending === 0;
  $("review-count").textContent = String(pending);
  const list = dayFilter
    ? calendarItems(dayFilter.slice(0, 7)).filter((i) => i.date === dayFilter)
    : items;
  $("j-day").hidden = !dayFilter;
  $("j-day").textContent = dayFilter ? `${longDay(dayFilter)} ×` : "";
  $("journal-empty").hidden = list.length > 0;
  const closed = list.filter((i) => !i.open && i.pnl !== null);
  const net = closed.reduce((s, i) => s + (i.pnl as number), 0);
  $("j-summary").textContent = list.length
    ? `${list.length} trade${list.length > 1 ? "s" : ""} · net ${money(net)}`
    : "";
  $("journal").replaceChildren(
    ...list.map((i) => {
      const b = el("button");
      b.type = "button";
      if (fresh.has(i.id)) mark(b, i.id);
      const left = el("span");
      left.append(el("b", `${i.symbol} ${i.direction}`), el("span", ` · ${i.date}`, "tv-meta"));
      const right = el(
        "span",
        i.pnl === null ? (i.open ? "Open" : "—") : money(i.pnl),
        `tv-num ${i.pnl === null ? "tv-meta" : i.pnl >= 0 ? "tv-pos" : "tv-neg"}`,
      );
      const st = reviewState(i);
      const sub = el(
        "span",
        [`${i.entry} → ${i.exit}`, st.text].filter(Boolean).join(" · "),
        "tv-meta",
      );
      if (toValidate(i)) {
        sub.className = "tv-tag";
        sub.textContent = `${i.entry} → ${i.exit} · ${st.text}`;
      }
      b.append(left, right, sub);
      b.addEventListener("click", () => openTrade(i));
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
  if (!paired()) return;
  const [res, loc] = await Promise.all([
    chrome.runtime.sendMessage({ type: "journal" }) as Promise<{
      ok: boolean;
      trades?: JournalTrade[];
    }>,
    chrome.runtime.sendMessage({ type: "local_trades" }) as Promise<Local & { ok: boolean }>,
  ]);
  if (loc?.ok) local = loc;
  if (res?.ok) trades = res.trades ?? [];
  buildItems();
  // Confirmation visuelle : ce qui vient d'arriver est marqué quelques secondes.
  const arrived = known ? items.filter((i) => !known!.has(i.id) && !i.open) : [];
  known = new Set(items.map((i) => i.id));
  if (arrived.length > 0) {
    for (const i of arrived) fresh.add(i.id);
    calMonth = arrived[0].date.slice(0, 7);
    months.delete(calMonth);
    setTimeout(() => {
      for (const i of arrived) fresh.delete(i.id);
      renderJournal();
      if (calMonth) renderCalendar(calMonth);
    }, 4000);
  }
  calMonth ??= items.find((i) => !i.open)?.date.slice(0, 7) ?? localMonth();
  renderJournal();
  renderOverview();
  if (!chosenTab && view === "overview" && items.some(toValidate)) show("journal");
  if (view === "calendar" || arrived.length > 0) await loadCalendar();
}

// ── Calendrier : la grille et les sommes de l'app ───────────────────────
/** Les trades d'un mois : ceux de TradeVault, plus ceux clos ici et pas encore envoyés. */
function calendarItems(m: string): Item[] {
  const reviews = new Map(local.reviews.map((r) => [r.externalId, r]));
  const server = (months.get(m) ?? []).map((t) => itemFromTrade(t, reviews));
  const onServer = new Set(server.map((i) => i.trade?.external_id));
  const offline = items.filter(
    (i) =>
      !i.synced &&
      !i.open &&
      i.date.startsWith(m) &&
      (!i.identity || !onServer.has(idKey(i.identity))),
  );
  return [...server, ...offline];
}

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
  const rows = calendarItems(m).filter((i) => i.pnl !== null) as (Item & { pnl: number })[];
  for (const t of rows) {
    const d = (byDate[t.date] ??= { pnl: 0, count: 0, be: 0, fresh: false });
    d.pnl += t.pnl;
    d.count++;
    if (isBreakEven({ pnl: t.pnl })) d.be++;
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

// ── Overview : compte, synchro, plateformes ──────────────────────────────
const TYPE_LABEL: Record<string, string> = {
  personal: "Personal",
  prop: "Prop",
  demo: "Demo",
  live: "Live",
  backtest: "Backtest",
};

async function loadAccounts() {
  const res = (await chrome.runtime.sendMessage({ type: "accounts" })) as {
    ok: boolean;
    accounts?: { id: string; name: string; type: string }[];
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

function renderOverview() {
  const s = state;
  if (!s) return;
  const waiting = s.pending + s.reviewsPending + s.shotsPending;
  const failed = s.errors + s.reviewsFailed + s.shotsHeld;
  const dot = $("sync-dot");
  dot.dataset.tone = !paired() ? "off" : failed > 0 ? "warn" : "";
  $("sync-title").textContent = !paired()
    ? "Not connected"
    : failed > 0
      ? "Some items need attention"
      : waiting > 0
        ? "Syncing…"
        : "Everything is synced";
  $("f-pending").textContent = String(waiting);
  $("f-failed").textContent = String(failed);
  $("f-review").textContent = String(items.filter(toValidate).length);
  $("sync-last").textContent = s.lastSyncAt
    ? `Last sync ${time(s.lastSyncAt)}${s.open ? ` · ${s.open} trade${s.open > 1 ? "s" : ""} open` : ""}`
    : "Never synced yet.";

  // Les plateformes : celles suivies, puis Alltra et TradingView si elles ne le sont pas.
  const rows: HTMLElement[] = [];
  const tracked = new Set(s.platforms.map((p) => p.adapter));
  for (const p of s.platforms) rows.push(platformRow(p.label, p.host, p, true));
  for (const a of ADAPTERS) {
    if (!tracked.has(a.id)) rows.push(platformRow(a.label, a.hosts[0], null, false));
  }
  $("platforms").replaceChildren(...rows);
}

function platformRow(label: string, host: string, p: Platform | null, on: boolean): HTMLElement {
  const li = el("li", undefined, "tv-platform");
  const name = el("b", label);
  const badge = el("span", on ? "Tracking" : "Off", "tv-badge");
  badge.dataset.tone = on ? "ok" : "";
  li.append(name, badge);
  // Tous les cadres de la page (le graphique vit souvent dans une iframe).
  const hs = p?.health ? Object.values(p.health) : [];
  const sum = (k: "tables" | "ignoredTables" | "rowEvents" | "textEvents" | "shadowRoots") =>
    hs.reduce((a, h) => a + (h[k] ?? 0), 0);
  const events = sum("rowEvents") + sum("textEvents");
  const last = Math.max(0, ...hs.map((h) => h.lastEventAt ?? 0));
  const frames = hs.filter((h) => h.frame === "child").length;
  const lines = [
    on ? host : `Open ${host}, then Settings → Track trades on this site.`,
    p && !p.verified ? "Adapter not yet verified on the live platform." : "",
    hs.length
      ? `Reading the page${frames ? ` and ${frames} frame${frames > 1 ? "s" : ""}` : ""} · ${sum("tables")} order table${sum("tables") === 1 ? "" : "s"} · ${events} event${events === 1 ? "" : "s"}${last ? ` · last ${time(last)}` : ""}${sum("ignoredTables") ? ` · ${sum("ignoredTables")} ignored (strategy results)` : ""}`
      : on
        ? "Not reading yet: reload the platform tab once."
        : "",
    hs.some((h) => h.clock === "unreadable") && !hs.some((h) => h.clock === "set")
      ? "Replay clock unreadable: pick it again in Settings."
      : "",
    p && p.unmatched > 0
      ? `${p.unmatched} exit fill(s) without an open trade — kept, not logged.`
      : "",
  ].filter(Boolean);
  for (const line of lines) li.append(el("span", line, "tv-meta"));
  // Ce que la page affiche sans que rien n'ait été reconnu : de quoi régler la lecture.
  const samples = [...new Set(hs.flatMap((h) => h.samples ?? []))].slice(0, 12);
  if (on && samples.length) {
    const d = el("details", undefined, "tv-samples");
    d.append(el("summary", `What the page shows (${samples.length} unrecognized)`));
    const ul = el("ul");
    for (const t of samples) ul.append(el("li", t));
    const copy = el("button", "Copy", "tv-btn tv-btn-subtle");
    copy.type = "button";
    copy.addEventListener("click", () => {
      void navigator.clipboard
        .writeText(samples.join("\n"))
        .then(() => (copy.textContent = "Copied"));
    });
    d.append(ul, copy);
    li.append(d);
  }
  return li;
}

// ── Ce site ─────────────────────────────────────────────────────────────
interface CurrentSite {
  /** `null` tant que Chrome ne donne pas l'adresse de l'onglet (accès pas encore accordé). */
  origin: string | null;
  host: string | null;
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

$<HTMLSelectElement>("site-tz").append(
  ...[...new Set([localZone, ...ZONES])].map((z) => Object.assign(el("option", z), { value: z })),
);

/** Un site web activable : http(s), pas TradeVault lui-même. */
const webOrigin = (raw: string | undefined) => {
  try {
    const url = new URL(raw ?? "");
    return /^https?:$/.test(url.protocol) && !isAppOrigin(url.origin) ? url : null;
  } catch {
    return null;
  }
};

/**
 * L'onglet actif. Sans accès accordé au site, Chrome ne donne PAS son adresse
 * à l'extension : l'onglet reste activable, il est identifié après l'accord.
 */
async function loadSite() {
  const [t] = await chrome.tabs.query({ active: true, currentWindow: true });
  site = null;
  if (t?.id == null) return;
  const url = t.url ? webOrigin(t.url) : null;
  if (t.url && !url) return; // chrome://, page de TradeVault… : rien à suivre ici
  site = { origin: url?.origin ?? null, host: url?.hostname ?? null, tabId: t.id };
  allTabs = await chrome.permissions.contains({ origins: ["<all_urls>"] });
}
// Le panneau reste ouvert d'un onglet à l'autre : il suit l'onglet actif.
chrome.tabs.onActivated.addListener(() => void loadSite().then(refresh));
chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (tabId === site?.tabId && info.status === "complete") void loadSite().then(refresh);
});

function renderSite(s: PopupState) {
  const config = site?.origin ? s.sites[site.origin] : undefined;
  $("site-name").textContent = site
    ? (site.host ?? "This tab")
    : "Open Alltra, TradingView or your backtest site in this tab";
  $("site-status").textContent = !site
    ? "The extension tracks only the sites you enable."
    : config
      ? "Tracked: every trade you take here is logged with its screenshots."
      : "Not tracked. Enable it once. Chrome then asks for access to all sites: it needs that to take before/after screenshots without a click. Only the sites you enable are read.";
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
  // Accès accordé : Chrome donne maintenant l'adresse de l'onglet.
  const url = webOrigin((await chrome.tabs.get(site.tabId).catch(() => null))?.url);
  if (!url) {
    $("site-status").textContent = "This tab is not a website the extension can track.";
    return;
  }
  site = { origin: url.origin, host: url.hostname, tabId: site.tabId };
  allTabs = true;
  await chrome.runtime.sendMessage({
    type: "activate_site",
    origin: url.origin,
    timeZone: localZone,
    tabId: site.tabId,
  });
  void refresh();
});
$("site-off").addEventListener("click", async () => {
  if (!site?.origin) return;
  await chrome.runtime.sendMessage({ type: "deactivate_site", origin: site.origin });
  void refresh();
});
$("site-tz").addEventListener("change", (e) => {
  if (!site?.origin) return;
  void chrome.runtime.sendMessage({
    type: "set_site_timezone",
    origin: site.origin,
    timeZone: (e.target as HTMLSelectElement).value,
  });
});
$("site-clock-pick").addEventListener("click", () => {
  if (site?.origin)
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
  $("sync-line").textContent =
    `${s.open} open · ${s.pending + s.reviewsPending + s.shotsPending} waiting · ${
      s.lastSyncAt ? `last sync ${time(s.lastSyncAt)}` : "never synced"
    }${s.shotsHeld ? ` · ${s.shotsHeld} screenshot(s) refused` : ""}`;
  const errorCode = status.authError ?? s.positions.find((p) => p.error)?.error ?? null;
  $("error").hidden = !errorCode;
  $("error").textContent = errorCode ? (ERROR_LABEL[errorCode] ?? `Sync error: ${errorCode}`) : "";
  $("events").replaceChildren(
    ...s.events.slice(0, 10).map((e) => {
      const li = el("li");
      li.append(
        el(
          "span",
          `${e.symbol ? `${e.symbol} ` : ""}${EVENT_LABEL[e.kind] ?? e.kind}${e.detail ? ` — ${e.detail}` : ""}`,
        ),
        el("time", time(e.at)),
      );
      return li;
    }),
  );
  $("retry").hidden =
    !status.paired ||
    (s.pending === 0 &&
      s.errors === 0 &&
      s.shotsHeld === 0 &&
      s.reviewsFailed === 0 &&
      !status.authError);
  $("disconnect").hidden = !status.paired;
  renderOverview();
  show(view);
}

async function refresh() {
  const s = await chrome.runtime.sendMessage<PopupState>({ type: "popup_state" });
  if (s && "status" in s) render(s);
  if (!paired()) return;
  if (!accountsLoaded) await loadAccounts();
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
