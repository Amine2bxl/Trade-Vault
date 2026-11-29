import { parseOrderText } from "../detector/parse";
import { parseClock } from "../detector/clock";

/**
 * DÉTECTEUR GÉNÉRIQUE — content script injecté UNIQUEMENT sur les sites que le
 * trader a activés depuis la fenêtre de l'extension.
 *
 * Il ne lit aucun sélecteur propre à une plateforme : il observe les nœuds
 * AJOUTÉS à la page (notifications, nouvelles lignes d'ordres) et passe leur
 * texte au parseur. Ce qui était déjà affiché au chargement est noté comme vu
 * et jamais rejoué : réactiver un site ne recrée pas l'historique.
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

/**
 * Déjà lu ? Une LIGNE de tableau reste lue pour toute la page (une liste
 * virtualisée la remet au DOM en défilant) ; une notification, 20 s — deux
 * exécutions identiques plus rapprochées se confondent (limite assumée).
 */
const TOAST_MEMORY_MS = 20_000;
const isRow = (el: Element) => el.matches('tr,[role="row"]');

function start(config: SiteConfig) {
  const seen = new Map<string, number>();
  const known = (t: string) => (seen.get(t) ?? 0) > Date.now();
  // Ce qui est déjà à l'écran est de l'HISTOIRE, pas un événement.
  for (const el of document.querySelectorAll(ROW_SELECTOR)) {
    const t = textOf(el);
    if (t && t.length <= MAX_TEXT) seen.set(t, isRow(el) ? Infinity : Date.now() + TOAST_MEMORY_MS);
  }

  const clockAt = () => {
    if (!config.clockSelector) return null;
    const el = document.querySelector(config.clockSelector);
    return el ? parseClock(el.textContent ?? "", config.timeZone) : null;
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
        const event = parseOrderText(text);
        if (!event) continue;
        seen.set(text, isRow(el) ? Infinity : Date.now() + TOAST_MEMORY_MS);
        void chrome.runtime
          .sendMessage({ type: "order_event", event, clockAt: clockAt() })
          .catch(() => undefined);
      }
    }
  };

  new MutationObserver((mutations) => {
    for (const m of mutations) {
      if (m.type === "characterData") pending.push(m.target);
      else for (const n of m.addedNodes) pending.push(n);
    }
    if (!scheduled && pending.length > 0) {
      scheduled = true;
      requestAnimationFrame(flush);
    }
  }).observe(document.body, { childList: true, subtree: true, characterData: true });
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

function pickClock(): Promise<{ selector: string; sample: string } | null> {
  return new Promise((resolve) => {
    let last: HTMLElement | null = null;
    const over = (e: MouseEvent) => {
      if (last) last.style.outline = "";
      last = e.target as HTMLElement;
      last.style.outline = "2px solid #31d68a";
    };
    const finish = (result: { selector: string; sample: string } | null) => {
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
    document.addEventListener("mouseover", over, true);
    document.addEventListener("click", click, true);
    document.addEventListener("keydown", key, true);
  });
}

/**
 * Confirmation « trade enregistré » — un bandeau discret en bas à droite, dans
 * une racine fantôme (le style du site ne l'atteint pas), ignoré par le
 * détecteur lui-même. Il n'apparaît qu'APRÈS la capture de sortie : il ne
 * figure donc jamais sur l'image.
 */
function confirmLogged(t: { symbol: string; direction: string; pnl: number | null }) {
  const host = document.createElement("div");
  host.dataset.tvIgnore = "1";
  host.style.cssText = "position:fixed;right:16px;bottom:16px;z-index:2147483647";
  const root = host.attachShadow({ mode: "closed" });
  const pnl = t.pnl == null ? "" : ` · ${t.pnl >= 0 ? "+" : "−"}$${Math.abs(t.pnl).toFixed(2)}`;
  root.innerHTML = `<style>
    .c{display:flex;gap:10px;align-items:center;padding:10px 12px;border-radius:14px;
      background:#141517;border:1px solid rgb(255 255 255/.11);color:#f4f5f6;
      font:13px/1.35 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;
      box-shadow:0 12px 32px rgb(0 0 0/.45);max-width:340px}
    .d{width:8px;height:8px;border-radius:50%;background:#31d68a;flex:none}
    b{font-weight:700} .s{color:#9ba1a6;font-size:12px}
    button{margin-left:auto;border:0;border-radius:10px;background:#31d68a;color:#fff;
      font:600 12px/1 inherit;padding:8px 10px;cursor:pointer}
    @media (prefers-reduced-motion:no-preference){.c{animation:i .18s cubic-bezier(.16,1,.3,1)}}
    @keyframes i{from{opacity:0;transform:translateY(6px)}}</style>
    <div class="c" role="status"><span class="d"></span>
      <div><b>Logged in TradeVault</b><div class="s"></div></div>
      <button type="button">Review</button></div>`;
  (root.querySelector(".s") as HTMLElement).textContent =
    `${t.symbol} ${t.direction}${pnl} · before/after screenshots`;
  const close = () => host.parentNode?.removeChild(host);
  root.querySelector("button")?.addEventListener("click", () => {
    void chrome.runtime.sendMessage({ type: "open_review" }).catch(() => undefined);
    close();
  });
  document.body.append(host);
  setTimeout(close, 10_000);
}

if (!window.__tvDetector) {
  window.__tvDetector = true;
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    const m = msg as { type?: string; symbol: string; direction: string; pnl: number | null };
    if (m?.type === "trade_logged") {
      confirmLogged(m);
      return;
    }
    if (m?.type !== "pick_clock") return;
    void pickClock().then(sendResponse);
    return true;
  });
  void chrome.runtime
    .sendMessage<SiteConfig | null>({ type: "site_config" })
    .then((config) => {
      if (config && document.body) start(config);
    })
    .catch(() => undefined);
}

export {};
