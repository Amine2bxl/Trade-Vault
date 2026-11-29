import type { ReviewCard } from "../review/card";
import { IS_DEV } from "../shared/config";

/**
 * LA FENÊTRE DE REVUE, DANS LA PAGE DE LA PLATEFORME.
 *
 * Un panneau de verre compact, en bas à droite, dans une racine fantôme : le
 * style de la plateforme ne l'atteint pas, et en production (`closed`) la page
 * ne peut pas lire ce que le trader y écrit. Il apparaît quand un trade est
 * ENTIÈREMENT clos (capture de sortie déjà prise), ne prend jamais le focus
 * (les raccourcis de trading restent à la plateforme), et ne demande que trois
 * choses : qualité du setup (1–5), plan respecté (oui / non), notes.
 *
 * Plusieurs trades clos en même temps : une file, une carte à la fois ; une
 * carte commencée n'est jamais écrasée (brouillon gardé par trade).
 * Pendant une capture, le panneau se masque : il ne figure jamais sur l'image.
 */

interface Draft {
  quality: number;
  plan: "yes" | "no" | null;
  notes: string;
}

const STYLE = `
:host{all:initial}
*{box-sizing:border-box}
.wrap{--font:-apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;position:fixed;right:16px;bottom:16px;z-index:2147483646;font:13px/1.4 var(--font);color:#f4f5f6;-webkit-font-smoothing:antialiased;
  --mint:#31d68a;--profit:#61f8ab;--loss:#f87171;--muted:#9ba1a6;--faint:#6f767c;--edge:rgb(255 255 255/.09);--plate:rgb(8 9 10/.5);--ease:cubic-bezier(.16,1,.3,1)}
.glass{position:relative;border-radius:22px;border:1px solid var(--edge);background:rgb(19 20 22/.96);
  box-shadow:inset 0 1px 0 rgb(255 255 255/.1),inset 0 -1px 0 rgb(255 255 255/.02),0 24px 48px -16px rgb(0 0 0/.85)}
@supports ((-webkit-backdrop-filter:blur(1px)) or (backdrop-filter:blur(1px))){
  .glass{background:linear-gradient(180deg,rgb(40 43 48/.62),rgb(20 22 25/.72));-webkit-backdrop-filter:blur(28px) saturate(170%);backdrop-filter:blur(28px) saturate(170%)}}
.panel{width:360px;max-height:calc(100vh - 32px);overflow:auto;padding:14px;display:grid;gap:12px;scrollbar-width:thin}
.head{display:flex;align-items:center;gap:8px}
.mark{width:22px;height:22px;border-radius:7px;display:grid;place-items:center;background:rgb(49 214 138/.14);color:var(--mint)}
.brand{font-weight:650;font-size:13px}
.plat{color:var(--muted);font-size:12px}
.chip{margin-left:auto;display:inline-flex;align-items:center;gap:5px;font-size:11px;font-weight:600;color:var(--muted);padding:3px 8px;border-radius:999px;border:1px solid var(--edge)}
.chip i{width:6px;height:6px;border-radius:50%;background:var(--muted)}
.chip[data-tone=ok]{color:var(--mint)} .chip[data-tone=ok] i{background:var(--mint)}
.chip[data-tone=warn]{color:#f59e0b} .chip[data-tone=warn] i{background:#f59e0b}
.icon{width:28px;height:28px;border-radius:9px;border:0;background:transparent;color:var(--muted);display:grid;place-items:center;cursor:pointer;transition:background-color 120ms var(--ease),color 120ms var(--ease)}
.icon:hover{background:rgb(255 255 255/.07);color:#f4f5f6}
.title{display:flex;align-items:center;gap:8px}
.sym{font-size:17px;font-weight:700;letter-spacing:-.01em}
.dir{font-size:10.5px;font-weight:700;letter-spacing:.06em;padding:3px 7px;border-radius:6px;background:rgb(49 214 138/.14);color:var(--mint)}
.dir[data-short]{background:rgb(248 113 113/.14);color:var(--loss)}
.qty{color:var(--muted);font-size:12px}
.count{margin-left:auto;color:var(--faint);font-size:11.5px;font-variant-numeric:tabular-nums}
.hero{display:flex;align-items:flex-end;justify-content:space-between;gap:8px}
.pnl{font-size:28px;font-weight:700;letter-spacing:-.02em;font-variant-numeric:tabular-nums;line-height:1}
.pnl[data-pos]{color:var(--profit)} .pnl[data-neg]{color:var(--loss)} .pnl[data-none]{color:var(--muted);font-size:20px}
.rr{text-align:right;font-variant-numeric:tabular-nums}
.rr b{display:block;font-size:15px}
.rr span{color:var(--muted);font-size:11.5px}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:6px}
.cell{border-radius:12px;background:var(--plate);border:1px solid var(--edge);padding:8px 10px}
.cell dt{color:var(--faint);font-size:10.5px;font-weight:600;letter-spacing:.04em;text-transform:uppercase}
.cell dd{margin:3px 0 0;font-variant-numeric:tabular-nums;font-weight:600}
.cell dd span{display:block;color:var(--muted);font-weight:500;font-size:11.5px}
.warn{margin:0;color:#f5b94a;font-size:11.5px}
.shots{display:grid;grid-template-columns:1fr 1fr;gap:6px}
.shot{position:relative;border-radius:12px;overflow:hidden;border:1px solid var(--edge);background:var(--plate);aspect-ratio:16/10;padding:0;cursor:zoom-in;color:var(--muted)}
.shot canvas{width:100%;height:100%;display:block}
.shot[disabled]{cursor:default}
.shot .none{position:absolute;inset:0;display:grid;place-items:center;padding:8px;font-size:10.5px;text-align:center;line-height:1.3}
.shot .lab{position:absolute;left:6px;bottom:6px;font-size:10px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;padding:2px 6px;border-radius:6px;background:rgb(0 0 0/.55);color:#f4f5f6}
.label{color:var(--muted);font-size:11px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;margin:0 0 6px}
.stars{display:flex;gap:4px}
.star{width:34px;height:34px;border-radius:10px;border:1px solid var(--edge);background:var(--plate);color:#3a3f45;display:grid;place-items:center;cursor:pointer;transition:color 120ms var(--ease),border-color 120ms var(--ease),transform 120ms var(--ease)}
.star[data-on]{color:var(--mint);border-color:rgb(49 214 138/.45)}
.star:active,.seg button:active,.go:active{transform:scale(.97)}
.seg{display:grid;grid-template-columns:1fr 1fr;gap:4px;padding:3px;border-radius:12px;border:1px solid var(--edge);background:var(--plate)}
.seg button{height:32px;border:0;border-radius:9px;background:transparent;color:var(--muted);font:600 12.5px/1 var(--font);cursor:pointer;transition:background-color 120ms var(--ease),color 120ms var(--ease),transform 120ms var(--ease)}
.seg button[aria-pressed=true]{background:rgb(255 255 255/.1);color:#f4f5f6}
.seg button[data-v=no][aria-pressed=true]{background:rgb(248 113 113/.16);color:#fecaca}
textarea{width:100%;min-height:52px;resize:vertical;border-radius:12px;border:1px solid var(--edge);background:var(--plate);color:#f4f5f6;padding:8px 10px;font:13px/1.4 inherit}
textarea::placeholder{color:var(--faint)}
:is(button,textarea):focus-visible{outline:2px solid var(--mint);outline-offset:1px}
.go{height:42px;border:0;border-radius:13px;background:var(--mint);color:#fff;font:650 13.5px/1 var(--font);cursor:pointer;display:flex;align-items:center;justify-content:center;gap:8px;transition:opacity 120ms var(--ease),transform 120ms var(--ease)}
.go[disabled]{opacity:.45;cursor:default}
.hint{margin:-4px 0 0;color:var(--faint);font-size:11px;text-align:center}
.err{margin:0;color:#fca5a5;font-size:12px}
.pill{display:flex;align-items:center;gap:8px;padding:9px 14px;border-radius:999px;cursor:pointer;color:#f4f5f6;font:600 12.5px/1 var(--font);border:1px solid var(--edge)}
.pill i{width:7px;height:7px;border-radius:50%;background:var(--mint)}
.lightbox{position:fixed;inset:0;z-index:2147483647;background:rgb(0 0 0/.78);display:grid;place-items:center;padding:24px;cursor:zoom-out}
.lightbox canvas{max-width:100%;max-height:100%;border-radius:12px;box-shadow:0 24px 48px -16px rgb(0 0 0/.9)}
.check{display:inline-grid;place-items:center}
@media (prefers-reduced-motion:no-preference){
  .enter{animation:scale-in 260ms var(--ease)}
  .leave{animation:scale-out 180ms var(--ease) forwards}
  .swap{animation:fade-in-up 180ms var(--ease)}
  .check svg path{stroke-dasharray:24;stroke-dashoffset:24;animation:draw 260ms var(--ease) forwards}
}
@keyframes scale-in{from{opacity:0;transform:scale(.97) translateY(6px)}}
@keyframes scale-out{to{opacity:0;transform:scale(.97) translateY(6px)}}
@keyframes fade-in-up{from{opacity:0;transform:translateY(6px)}}
@keyframes draw{to{stroke-dashoffset:0}}
`;

const STAR =
  '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4L2.8 9.5l6.4-.8z"/></svg>';
const MARK =
  '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 16l5-5 4 4 7-8"/></svg>';
const CHECK =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

const money = (n: number) => `${n >= 0 ? "+" : "−"}$${Math.abs(n).toFixed(2)}`;
const price = (n: number | null) =>
  n === null ? "—" : n.toLocaleString("en-US", { maximumFractionDigits: 6 });
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** `data:` → image dessinée dans un canvas : aucun chargement, aucune CSP `img-src`. */
async function paint(canvas: HTMLCanvasElement, dataUrl: string, cover: boolean) {
  const b64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/jpeg" }));
  const ratio = window.devicePixelRatio || 1;
  const box = canvas.getBoundingClientRect();
  const w = cover ? Math.max(1, Math.round(box.width * ratio)) : bitmap.width;
  const h = cover ? Math.max(1, Math.round(box.height * ratio)) : bitmap.height;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const scale = cover ? Math.max(w / bitmap.width, h / bitmap.height) : 1;
  const dw = bitmap.width * scale;
  const dh = bitmap.height * scale;
  ctx.drawImage(bitmap, (w - dw) / 2, (h - dh) / 2, dw, dh);
  bitmap.close();
}

export class ReviewOverlay {
  private host = document.createElement("div");
  private root: ShadowRoot;
  private wrap = el("div", "wrap");
  private cards: ReviewCard[] = [];
  private drafts = new Map<string, Draft>();
  private minimized = false;
  private paired = true;
  private busy = false;

  constructor() {
    this.host.dataset.tvIgnore = "1";
    this.host.setAttribute("data-tradevault", "review");
    // Ouvert en build de test (les tests y entrent), fermé en production.
    this.root = this.host.attachShadow({ mode: IS_DEV ? "open" : "closed" });
    const style = el("style");
    style.textContent = STYLE;
    this.root.append(style, this.wrap);
    this.wrap.addEventListener("keydown", (e) => {
      if (e.key === "Escape") this.minimize(true);
    });
  }

  /** Masqué le temps d'une capture : jamais sur l'image du graphique. */
  hideForCapture() {
    this.host.style.visibility = "hidden";
  }
  restore() {
    this.host.style.visibility = "";
  }

  /** Nouvelle file venue du service worker ; la carte en cours reste en tête. */
  update(cards: ReviewCard[], paired: boolean) {
    this.paired = paired;
    const current = this.cards[0]?.key;
    const next = [...cards];
    const i = next.findIndex((c) => c.key === current);
    if (i > 0) next.unshift(...next.splice(i, 1));
    this.cards = next;
    if (this.cards.length === 0) return this.unmount();
    if (!this.host.isConnected) document.documentElement.append(this.host);
    this.render(current !== this.cards[0]?.key);
  }

  private unmount() {
    this.host.remove();
    this.wrap.replaceChildren();
  }

  private minimize(on: boolean) {
    this.minimized = on;
    this.render(true);
  }

  private draft(key: string): Draft {
    let d = this.drafts.get(key);
    if (!d) {
      const card = this.cards.find((c) => c.key === key);
      d = {
        quality: card?.review?.quality ?? 0,
        plan: card?.review?.plan ?? null,
        notes: card?.review?.notes ?? "",
      };
      this.drafts.set(key, d);
    }
    return d;
  }

  private render(animate: boolean) {
    const card = this.cards[0];
    if (!card) return this.unmount();
    if (this.minimized) {
      const pill = el("button", "pill glass");
      pill.type = "button";
      pill.append(el("i"), `TradeVault · ${this.cards.length} to validate`);
      pill.setAttribute(
        "aria-label",
        `Open TradeVault review, ${this.cards.length} trade(s) to validate`,
      );
      pill.addEventListener("click", () => this.minimize(false));
      this.wrap.replaceChildren(pill);
      return;
    }
    // Première apparition : le panneau entre ; carte suivante : le contenu change.
    const wasOpen = this.wrap.querySelector(".panel") !== null;
    const panel = el("section", `panel glass${animate && !wasOpen && !reduced() ? " enter" : ""}`);
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", `Validate ${card.symbol} trade`);

    // En-tête : identité, plateforme, état, réduire, fermer.
    const head = el("div", "head");
    const mark = el("span", "mark");
    mark.innerHTML = MARK;
    const chip = el("span", "chip");
    chip.dataset.tone = this.paired ? (card.sync === "synced" ? "ok" : "") : "warn";
    chip.append(
      el("i"),
      !this.paired ? "Not connected" : card.sync === "synced" ? "Synced" : "Saved · syncing",
    );
    const min = el("button", "icon");
    min.type = "button";
    min.setAttribute("aria-label", "Minimize");
    min.innerHTML =
      '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 12h12"/></svg>';
    min.addEventListener("click", () => this.minimize(true));
    const close = el("button", "icon");
    close.type = "button";
    close.setAttribute("aria-label", "Close — the trade stays to validate in the side panel");
    close.innerHTML =
      '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
    close.addEventListener("click", () => void this.dismiss(card.key));
    const brand = el("span");
    brand.append(el("span", "brand", "TradeVault"), el("span", "plat", ` · ${card.platformLabel}`));
    head.append(mark, brand, chip, min, close);

    // Le trade.
    const title = el("div", "title");
    const dir = el("span", "dir", card.direction === "short" ? "SHORT" : "LONG");
    if (card.direction === "short") dir.dataset.short = "1";
    title.append(
      el("span", "sym", card.contract ?? card.symbol),
      dir,
      el("span", "qty", `${card.quantity} ct`),
      el("span", "count", this.cards.length > 1 ? `1 of ${this.cards.length}` : ""),
    );
    const hero = el("div", "hero");
    const pnl = el("div", "pnl", card.netPnl === null ? "P&L unknown" : money(card.netPnl));
    if (card.netPnl === null) pnl.dataset.none = "1";
    else if (card.netPnl >= 0) pnl.dataset.pos = "1";
    else pnl.dataset.neg = "1";
    const rr = el("div", "rr");
    rr.append(
      el("b", "", card.r === null ? "—" : `${card.r.toFixed(2)} R`),
      el("span", "", card.risk === null ? "Risk unknown" : `Risk $${card.risk.toFixed(2)}`),
    );
    hero.append(pnl, rr);
    const grid = el("dl", "grid");
    for (const [label, value, when] of [
      ["Entry", price(card.entryPrice), card.entryTime],
      ["Exit", price(card.exitPrice), card.exitTime ?? "—"],
    ] as const) {
      const c = el("div", "cell");
      const dd = el("dd", "", value);
      dd.append(el("span", "", when));
      c.append(el("dt", "", label), dd);
      grid.append(c);
    }

    // Les preuves : avant / après, agrandissables.
    const shots = el("div", "shots");
    for (const [kind, label] of [
      ["entry", "Before"],
      ["exit", "After"],
    ] as const) {
      const s = card.shots[kind];
      const b = el("button", "shot");
      b.type = "button";
      if (s.data) {
        const canvas = el("canvas");
        b.append(canvas);
        b.setAttribute("aria-label", `${label} screenshot — enlarge`);
        b.addEventListener("click", () => this.lightbox(s.data as string));
        requestAnimationFrame(
          () => void paint(canvas, s.data as string, true).catch(() => undefined),
        );
      } else {
        b.disabled = true;
        b.append(el("span", "none", s.note ?? "No screenshot"));
      }
      b.append(el("span", "lab", label));
      shots.append(b);
    }

    // Les trois réponses du trader.
    const d = this.draft(card.key);
    const qualityWrap = el("div");
    qualityWrap.append(el("p", "label", "Setup quality"));
    const stars = el("div", "stars");
    stars.setAttribute("role", "radiogroup");
    stars.setAttribute("aria-label", "Setup quality, 1 to 5");
    const paintStars = (n: number) =>
      [...stars.children].forEach((s, i) =>
        i < n ? ((s as HTMLElement).dataset.on = "1") : delete (s as HTMLElement).dataset.on,
      );
    for (let i = 1; i <= 5; i++) {
      const s = el("button", "star");
      s.type = "button";
      s.innerHTML = STAR;
      s.setAttribute("role", "radio");
      s.setAttribute("aria-label", `${i} star${i > 1 ? "s" : ""}`);
      s.setAttribute("aria-checked", String(d.quality === i));
      s.dataset.v = String(i);
      s.addEventListener("mouseenter", () => paintStars(i));
      s.addEventListener("click", () => {
        d.quality = i;
        [...stars.children].forEach((x, k) => x.setAttribute("aria-checked", String(k + 1 === i)));
        paintStars(i);
        refresh();
      });
      stars.append(s);
    }
    stars.addEventListener("mouseleave", () => paintStars(d.quality));
    paintStars(d.quality);
    qualityWrap.append(stars);

    const planWrap = el("div");
    planWrap.append(el("p", "label", "Plan respected"));
    const seg = el("div", "seg");
    for (const [v, label] of [
      ["yes", "Yes"],
      ["no", "No"],
    ] as const) {
      const b = el("button", "", label);
      b.type = "button";
      b.dataset.v = v;
      b.setAttribute("aria-pressed", String(d.plan === v));
      b.addEventListener("click", () => {
        d.plan = v;
        [...seg.children].forEach((x) =>
          x.setAttribute("aria-pressed", String((x as HTMLElement).dataset.v === v)),
        );
        refresh();
      });
      seg.append(b);
    }
    planWrap.append(seg);

    const notes = el("textarea");
    notes.placeholder = "Notes (optional)";
    notes.maxLength = 5000;
    notes.value = d.notes;
    notes.setAttribute("aria-label", "Notes, optional");
    notes.addEventListener("input", () => (d.notes = notes.value));
    // La page ne doit pas voir les touches tapées ici (raccourcis de la plateforme).
    notes.addEventListener("keydown", (e) => e.stopPropagation());

    const go = el("button", "go", "Validate trade");
    go.type = "button";
    const hint = el("p", "hint", "Rate the setup and say if the plan was respected.");
    const err = el("p", "err");
    err.hidden = true;
    const refresh = () => {
      const ready = d.quality > 0 && d.plan !== null;
      go.disabled = !ready || this.busy;
      hint.hidden = ready;
    };
    refresh();
    go.addEventListener("click", () => void this.submit(card, go, err));

    const body = el("div");
    body.style.display = "grid";
    body.style.gap = "12px";
    if (animate && wasOpen && !reduced()) body.className = "swap";
    body.append(title, hero, grid);
    if (card.discrepancy) body.append(el("p", "warn", card.discrepancy));
    body.append(shots, qualityWrap, planWrap, notes, err, go, hint);
    panel.append(head, body);
    this.wrap.replaceChildren(panel);
  }

  private async submit(card: ReviewCard, go: HTMLButtonElement, err: HTMLElement) {
    const d = this.draft(card.key);
    if (this.busy || !d.plan || d.quality < 1) return;
    this.busy = true;
    go.disabled = true;
    const res = (await chrome.runtime
      .sendMessage({
        type: "review_submit",
        key: card.key,
        quality: d.quality,
        plan: d.plan,
        notes: d.notes,
      })
      .catch(() => null)) as { ok: boolean; error?: string } | null;
    this.busy = false;
    if (!res?.ok) {
      err.hidden = false;
      err.textContent = "Not saved. Try again.";
      go.disabled = false;
      return;
    }
    // Petite confirmation, puis la carte suivante (ou la sortie).
    const check = el("span", "check");
    check.innerHTML = CHECK;
    go.replaceChildren(check, "Validated");
    this.drafts.delete(card.key);
    await new Promise((r) => setTimeout(r, reduced() ? 300 : 650));
    await this.leave(() => {
      this.cards = this.cards.filter((c) => c.key !== card.key);
    });
  }

  private async dismiss(key: string) {
    void chrome.runtime.sendMessage({ type: "review_dismiss", key }).catch(() => undefined);
    await this.leave(() => {
      this.cards = this.cards.filter((c) => c.key !== key);
    });
  }

  private async leave(change: () => void) {
    const panel = this.wrap.firstElementChild as HTMLElement | null;
    const last = this.cards.length <= 1;
    if (panel && last && !reduced()) {
      panel.classList.remove("enter");
      panel.classList.add("leave");
      await new Promise((r) => setTimeout(r, 180));
    }
    change();
    this.render(true);
  }

  private lightbox(data: string) {
    const box = el("div", "lightbox");
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-label", "Screenshot");
    const canvas = el("canvas");
    box.append(canvas);
    const close = () => box.remove();
    box.addEventListener("click", close);
    box.tabIndex = -1;
    box.addEventListener("keydown", (e) => e.key === "Escape" && close());
    this.root.append(box);
    box.focus();
    void paint(canvas, data, false).catch(() => undefined);
  }
}
