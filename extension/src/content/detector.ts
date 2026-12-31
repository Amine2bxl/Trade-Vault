import { adapterForHost } from "../adapters/registry";
import { isOrderTable, mapColumns, rowToEvent } from "../adapters/shared/columns";
import type { AdapterHealth } from "../adapters/types";
import { parseClock } from "../detector/clock";
import { parseOrderText, type OrderEvent } from "../detector/parse";
import type { ReviewCard } from "../review/card";
import { ReviewOverlay } from "./overlay";

/**
 * LE DÉTECTEUR DE LA PAGE — content script injecté UNIQUEMENT sur les sites que
 * le trader a activés depuis le panneau de l'extension.
 *
 * Sources, de la plus sûre à la moins sûre :
 *   1. les tableaux d'ordres et d'exécutions, lus par COLONNES NOMMÉES
 *      (identifiant d'ordre, quantité exécutée, prix moyen, heure, statut) ;
 *   2. le texte des notifications (« Buy 1 NQ filled @ 12,000.25 »).
 * Un tableau que l'adaptateur refuse (résultats d'une stratégie testée) n'est
 * lu ni par colonnes ni par texte. Ce qui était déjà affiché au chargement est
 * de l'HISTOIRE : noté comme vu, jamais rejoué.
 *
 * Coût borné : pas de sondage, un `MutationObserver` regroupé par image, des
 * textes de 300 caractères au plus, 60 candidats par lot.
 */

declare global {
  interface Window {
    __tvDetector?: boolean;
  }
}

interface SiteConfig {
  timeZone: string;
  clockSelector: string | null;
}

const ROW_SELECTOR =
  'tr,[role="row"],li,[role="alert"],[role="status"],[class*="toast" i],[class*="notif" i],[class*="snackbar" i]';
const MAX_TEXT = 300;
const MAX_CANDIDATES = 60;

const adapter = adapterForHost(location.hostname);
/** La revue ne vit que dans la page principale ; les iframes ne font que lire. */
const TOP = window.top === window;
const overlay = TOP ? new ReviewOverlay() : null;

const normalize = (t: string) => t.replace(/\s+/g, " ").trim();

/**
 * Le texte d'un élément, ses morceaux SÉPARÉS : `textContent` colle les
 * cellules d'une ligne (« ESH3Sell2Market ») et le parseur n'y lit plus rien.
 */
function textOf(el: Element): string {
  const parts: string[] = [];
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let total = 0;
  for (let n = walker.nextNode(); n && total <= MAX_TEXT * 2; n = walker.nextNode()) {
    const t = n.nodeValue ?? "";
    if (t.trim()) {
      parts.push(t);
      total += t.length;
    }
  }
  return normalize(parts.join(" "));
}

function candidates(node: Node): Element[] {
  const el = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
  if (!el || el.closest("[data-tv-ignore]")) return [];
  const text = el.textContent ?? "";
  if (text.length <= MAX_TEXT) return [el.closest(ROW_SELECTOR) ?? el];
  // Un panneau entier rendu d'un coup : ses lignes, une par une.
  return [...el.querySelectorAll(ROW_SELECTOR)].slice(0, MAX_CANDIDATES);
}

// ── Tableaux : en-têtes et cellules ───────────────────────────────────────
const headerCache = new WeakMap<Element, string[] | null>();

/** Les en-têtes du tableau (ou de la grille ARIA) qui porte cette ligne. */
function headersOf(row: Element): string[] | null {
  const table = row.closest('table,[role="grid"],[role="table"],[role="treegrid"]');
  if (!table) return null;
  if (headerCache.has(table)) return headerCache.get(table) ?? null;
  let cells = [...table.querySelectorAll('thead th,[role="columnheader"]')];
  if (cells.length === 0) {
    const first = table.querySelector("tr");
    if (first && first.querySelector("th")) cells = [...first.querySelectorAll("th")];
  }
  const headers = cells.length ? cells.map((c) => normalize(c.textContent ?? "")) : null;
  headerCache.set(table, headers);
  return headers;
}

function cellsOf(row: Element): string[] {
  const cells = row.matches("tr")
    ? [...row.children].filter((c) => c.matches("td,th"))
    : [...row.querySelectorAll('[role="gridcell"],[role="cell"]')];
  return cells.map((c) => textOf(c));
}

/** Déjà lu ? Une ligne : pour toute la page ; une notification : 20 s. */
const TOAST_MEMORY_MS = 20_000;
const isRow = (el: Element) => el.matches('tr,[role="row"]');

const health: AdapterHealth = {
  adapter: adapter.id,
  label: adapter.label,
  verified: adapter.verified,
  tables: 0,
  ignoredTables: 0,
  rowEvents: 0,
  textEvents: 0,
  lastEventAt: null,
  clock: "unset",
  frame: TOP ? "top" : "child",
  shadowRoots: 0,
  samples: [],
};
/** Un texte qui a l'air d'un ordre (lettres ET chiffres) mais que rien n'a lu. */
function sample(text: string) {
  if (text.length < 6 || text.length > 160 || !/\d/.test(text) || !/[A-Za-z]/.test(text)) return;
  if (health.samples.includes(text)) return;
  health.samples = [text, ...health.samples].slice(0, 12);
  reportHealth();
}
const seenTables = new WeakSet<Element>();
let healthTimer: ReturnType<typeof setTimeout> | null = null;
function reportHealth() {
  if (healthTimer) return;
  healthTimer = setTimeout(() => {
    healthTimer = null;
    void chrome.runtime.sendMessage({ type: "adapter_health", health }).catch(() => undefined);
  }, 1500);
}

/** Une ligne de tableau : l'événement par colonnes, `null` si non lisible, `"skip"` si refusée. */
function readRow(row: Element, timeZone: string): OrderEvent | null | "skip" {
  const headers = headersOf(row);
  if (!headers) return null;
  // Un tableau que l'adaptateur refuse (résultats de stratégie) n'est lu d'AUCUNE façon.
  const accepted = adapter.acceptsTable(headers);
  const recognized = isOrderTable(mapColumns(headers));
  if (accepted && !recognized) return null;
  const table = row.closest('table,[role="grid"],[role="table"],[role="treegrid"]') as Element;
  if (!seenTables.has(table)) {
    seenTables.add(table);
    if (accepted) health.tables++;
    else health.ignoredTables++;
    reportHealth();
  }
  if (!accepted) return "skip";
  return rowToEvent(headers, cellsOf(row), timeZone) ?? "skip";
}

function start(config: SiteConfig) {
  const seen = new Map<string, number>();
  const known = (t: string) => (seen.get(t) ?? 0) > Date.now();
  // Ce qui est déjà à l'écran est de l'HISTOIRE, pas un événement.
  for (const el of document.querySelectorAll(ROW_SELECTOR)) {
    const t = textOf(el);
    if (t && t.length <= MAX_TEXT) seen.set(t, isRow(el) ? Infinity : Date.now() + TOAST_MEMORY_MS);
    if (isRow(el)) readRow(el, config.timeZone); // inventaire des tableaux, pour le diagnostic
  }

  const clockAt = () => {
    if (!config.clockSelector) return null;
    // L'horloge peut être dans la page principale et les ordres dans une iframe.
    let el = document.querySelector(config.clockSelector);
    if (!el && !TOP) {
      try {
        el = window.top?.document.querySelector(config.clockSelector) ?? null;
      } catch {
        el = null; // iframe d'une autre origine : pas d'accès, horloge inconnue
      }
    }
    const at = el ? parseClock(el.textContent ?? "", config.timeZone) : null;
    health.clock = at ? "set" : "unreadable";
    return at;
  };

  // Un événement à la fois : la fenêtre de revue se masque le temps de la capture.
  let chain: Promise<unknown> = Promise.resolve();
  const send = (event: OrderEvent) => {
    chain = chain.then(async () => {
      overlay?.hideForCapture();
      try {
        await chrome.runtime.sendMessage({
          type: "order_event",
          event,
          clockAt: clockAt(),
          timeframe: adapter.timeframe?.(document) ?? null,
        });
      } catch {
        /* service worker relancé : l'événement suivant repassera */
      } finally {
        overlay?.restore();
      }
    });
  };

  let pending: Node[] = [];
  let scheduled = false;
  const flush = () => {
    scheduled = false;
    const nodes = pending;
    pending = [];
    const done = new Set<Element>();
    let budget = MAX_CANDIDATES;
    for (const node of nodes) {
      for (const el of candidates(node)) {
        if (budget-- <= 0) return;
        if (done.has(el)) continue;
        done.add(el);
        const text = textOf(el);
        if (!text || text.length > MAX_TEXT || known(text)) continue;
        const fromRow = isRow(el) ? readRow(el, config.timeZone) : null;
        if (fromRow === "skip") {
          seen.set(text, Infinity);
          continue;
        }
        const event = fromRow ?? parseOrderText(text);
        if (!event) {
          sample(text);
          continue;
        }
        seen.set(text, isRow(el) ? Infinity : Date.now() + TOAST_MEMORY_MS);
        if (fromRow) health.rowEvents++;
        else health.textEvents++;
        health.lastEventAt = Date.now();
        reportHealth();
        send(event);
      }
    }
  };

  const observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      if (m.type === "characterData") pending.push(m.target);
      else
        for (const n of m.addedNodes) {
          pending.push(n);
          if (n.nodeType === Node.ELEMENT_NODE) findShadows(n as Element, 400);
        }
    }
    if (!scheduled && pending.length > 0) {
      scheduled = true;
      requestAnimationFrame(flush);
    }
  });
  const OPTIONS = { childList: true, subtree: true, characterData: true };
  // Les notifications rendues dans un Shadow DOM OUVERT : observées elles aussi
  // (un Shadow DOM fermé reste invisible à toute extension).
  const watched = new WeakSet<Node>();
  function findShadows(root: Element, budget: number) {
    const stack: Element[] = [root];
    for (let n = 0; stack.length && n < budget; n++) {
      const el = stack.pop() as Element;
      const shadow = el.shadowRoot;
      if (shadow && !watched.has(shadow)) {
        watched.add(shadow);
        observer.observe(shadow, OPTIONS);
        health.shadowRoots++;
        for (const row of shadow.querySelectorAll(ROW_SELECTOR)) {
          const t = textOf(row);
          if (t) seen.set(t, isRow(row) ? Infinity : Date.now() + TOAST_MEMORY_MS);
        }
        stack.push(...shadow.children);
      }
      stack.push(...el.children);
    }
  }
  observer.observe(document.body, OPTIONS);
  findShadows(document.body, 20_000);
  reportHealth();
}

// ── File de revue : les trades clos de CE site ───────────────────────────
async function refreshReviews() {
  if (!overlay) return;
  const res = (await chrome.runtime.sendMessage({ type: "pending_reviews" }).catch(() => null)) as {
    cards: ReviewCard[];
    paired: boolean;
  } | null;
  if (res) overlay.update(res.cards, res.paired);
}

// ── Désigner l'horloge du rejeu : survol surligné, clic = choix ──────────────
function cssPath(el: Element): string {
  if (el.id && /^[A-Za-z][\w-]*$/.test(el.id)) return `#${el.id}`;
  const parts: string[] = [];
  let cur: Element | null = el;
  while (cur && cur !== document.body && parts.length < 8) {
    const parent: Element | null = cur.parentElement;
    const tag = cur.tagName.toLowerCase();
    const same = parent ? [...parent.children].filter((c) => c.tagName === cur!.tagName) : [];
    parts.unshift(same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(cur) + 1})` : tag);
    cur = parent;
  }
  return `body > ${parts.join(" > ")}`;
}

/** Plusieurs cadres attendent le clic : celui qui l'a reçu fait abandonner les autres. */
let cancelPick: (() => void) | null = null;

function pickClock(): Promise<{ selector: string; sample: string } | null> {
  return new Promise((resolve) => {
    let last: HTMLElement | null = null;
    const over = (e: MouseEvent) => {
      if (last) last.style.outline = "";
      last = e.target as HTMLElement;
      last.style.outline = "2px solid #31d68a";
    };
    const finish = (result: { selector: string; sample: string } | null) => {
      cancelPick = null;
      if (last) last.style.outline = "";
      document.removeEventListener("mouseover", over, true);
      document.removeEventListener("click", click, true);
      document.removeEventListener("keydown", key, true);
      resolve(result);
    };
    const click = (e: MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const el = e.target as Element;
      finish({ selector: cssPath(el), sample: normalize(el.textContent ?? "").slice(0, 80) });
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && finish(null);
    cancelPick = () => finish(null);
    document.addEventListener("mouseover", over, true);
    document.addEventListener("click", click, true);
    document.addEventListener("keydown", key, true);
  });
}

if (!window.__tvDetector) {
  window.__tvDetector = true;
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    const type = (msg as { type?: string })?.type;
    if (type === "reviews_changed") {
      void refreshReviews();
      return;
    }
    if (type === "overlay_visibility") {
      if ((msg as { hidden?: boolean }).hidden) overlay?.hideForCapture();
      else overlay?.restore();
      return;
    }
    if (type === "pick_clock_cancel") {
      cancelPick?.();
      return;
    }
    if (type !== "pick_clock") return;
    void pickClock().then(sendResponse);
    return true;
  });
  void chrome.runtime
    .sendMessage<SiteConfig | null>({ type: "site_config" })
    .then((config) => {
      if (!config || !document.body) return;
      start(config);
      // Des trades clos pendant que la page était fermée ? Ils attendent ici.
      void refreshReviews();
    })
    .catch(() => undefined);
}

export {};
