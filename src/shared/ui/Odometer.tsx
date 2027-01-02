import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { cn } from "./cn";
import { ODOMETER_SPRINGS, parseOdometerValue, type OdometerValueParts } from "./odometerValue";
import "./Odometer.css";

/**
 * Odometer — chiffres qui roulent sur un tambour, reconstruit pour TradeVault
 * depuis designbookmark.com/motion/odometer (odometer.js / odometer.css).
 *
 * Fidèle au moteur d'origine : une colonne = un ressort indépendant, la
 * retenue se propage de colonne en colonne (report de 70 ms), chaque chiffre
 * est placé sur un tambour (sin/cos), flou de mouvement vertical par filtre
 * SVG selon la vitesse, les colonnes de tête s'ouvrent et se replient sur un
 * ressort de largeur. Les valeurs de raideur/amortissement viennent de
 * tokens.css (--spring-settle 280 22, --count-width 380 22) via
 * ODOMETER_SPRINGS ; `prefers-reduced-motion` amortit critiquement et coupe
 * le flou.
 *
 * Le composant est sans dépendance : il anime ses propres nœuds DOM dans une
 * boucle rAF partagée et ne rend rien à React entre deux changements de
 * valeur. Couleurs, polices et rayons viennent tous des tokens du projet.
 */
export interface OdometerProps {
  /** Texte exact à afficher : « 54.3% », « +0.42 R », « - »… */
  value: string;
  /** Colonnes entières minimales, pour garder une largeur stable. */
  digits?: number;
  /** Afficher les séparateurs de milliers (par défaut true). */
  group?: boolean;
  /** Caractère des milliers (virgule par défaut, ponctuation en-US du produit). */
  groupSeparator?: string;
  className?: string;
  /** Nom lu par les lecteurs d'écran ; par défaut la valeur seule. */
  ariaLabel?: string;
}

interface SpringState {
  x: number;
  v: number;
  t: number;
  k: number;
  c: number;
}

interface OdometerColumn {
  /** Rang de la colonne depuis la droite (0 = dernière décimale). */
  c: number;
  /** Poids de la colonne dans la valeur entière mise à l'échelle. */
  p: number;
  el: HTMLSpanElement;
  nodes: HTMLSpanElement[];
  g: Element;
  id: string;
  s: SpringState;
  w: SpringState;
  sep: HTMLSpanElement | null;
  timer: OdometerTimer | null;
  blur: number;
}

interface OdometerTimer {
  left: number;
  fn: () => void;
}

interface Ticker {
  frame(dt: number): boolean;
  render(): void;
}

interface OdometerInstance {
  set(parts: OdometerValueParts, instant?: boolean): void;
  measure(): void;
  destroy(): void;
  probe: HTMLSpanElement;
}

const NS = "http://www.w3.org/2000/svg";
let uid = 0;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function makeSpring(x: number): SpringState {
  return { x, v: 0, t: x, k: 0, c: 0 };
}

function tuneSpring(s: SpringState, stiffness: number, damping: number, reduce: boolean) {
  s.k = stiffness;
  // Comme Motion.tune : en mouvement réduit, amortissement critique (pas de rebond).
  s.c = reduce ? 2 * Math.sqrt(stiffness) : damping;
}

function stepSpring(s: SpringState, dt: number) {
  const a = -s.k * (s.x - s.t) - s.c * s.v;
  s.v += a * dt;
  s.x += s.v * dt;
}

function atRest(s: SpringState, tolX: number, tolV: number) {
  return Math.abs(s.x - s.t) < tolX && Math.abs(s.v) < tolV;
}

/* ── Boucle rAF partagée par toutes les instances ─────────────────────────── */
const tickers = new Set<Ticker>();
let rafId = 0;
let lastTime = 0;

function wake() {
  if (rafId || tickers.size === 0) return;
  lastTime = performance.now();
  rafId = requestAnimationFrame(tick);
}

function tick(now: number) {
  rafId = 0;
  const dt = Math.min((now - lastTime) / 1000, 1 / 30);
  lastTime = now;
  let alive = false;
  for (const t of tickers) {
    if (t.frame(dt)) alive = true;
  }
  for (const t of tickers) t.render();
  if (alive && tickers.size > 0) rafId = requestAnimationFrame(tick);
}

function createOdometer(
  root: HTMLSpanElement,
  parts: OdometerValueParts,
  opts: { group: boolean; groupSeparator: string },
): OdometerInstance {
  const reduce =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const { roll, width, staggerMs, blur: BLUR } = ODOMETER_SPRINGS;
  const fracCount = parts.fractionDigits.length;
  const intCols = parts.integerColumns;
  const totalCols = intCols + fracCount;
  const max = 10 ** totalCols - 1;

  root.replaceChildren();
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  svg.setAttribute("class", "tv-odo-defs");
  const defs = document.createElementNS(NS, "defs");
  svg.appendChild(defs);
  root.appendChild(svg);

  const span = (cls: string, text: string) => {
    const el = document.createElement("span");
    el.className = cls;
    el.textContent = text;
    return el;
  };

  const preEl = parts.prefix ? span("tv-odo-pre", parts.prefix) : null;
  if (preEl) root.appendChild(preEl);

  const cols: OdometerColumn[] = [];
  let dotEl: HTMLSpanElement | null = null;

  for (let c = totalCols - 1; c >= 0; c--) {
    const el = span("tv-odo-col", "");
    const nodes: HTMLSpanElement[] = [];
    for (let k = 0; k < 4; k++) {
      const d = span("tv-odo-dg", "");
      el.appendChild(d);
      nodes.push(d);
    }

    // Un filtre SVG par colonne : flou vertical dont la force suit la vitesse.
    const f = document.createElementNS(NS, "filter");
    const id = `tv-odo-blur-${uid++}`;
    f.setAttribute("id", id);
    f.setAttribute("x", "-20%");
    f.setAttribute("y", "-60%");
    f.setAttribute("width", "140%");
    f.setAttribute("height", "220%");
    const g = document.createElementNS(NS, "feGaussianBlur");
    g.setAttribute("stdDeviation", "0 0");
    f.appendChild(g);
    defs.appendChild(f);

    const s = makeSpring(0);
    const w = makeSpring(c <= fracCount ? 1 : 0);
    tuneSpring(s, roll.stiffness, roll.damping, reduce);
    tuneSpring(w, width.stiffness, width.damping, reduce);

    const col: OdometerColumn = {
      c,
      p: 10 ** c,
      el,
      nodes,
      g,
      id,
      s,
      w,
      sep: null,
      timer: null,
      blur: -1,
    };
    root.appendChild(el);

    // Milliers : séparateur APRÈS la colonne des milliers (côté entier).
    if (opts.group && c > fracCount && (c - fracCount) % 3 === 0) {
      col.sep = span("tv-odo-sep tv-odo-group", opts.groupSeparator);
      root.appendChild(col.sep);
    }
    // Décimales : séparateur entre les unités (c === fracCount) et les dixièmes.
    if (fracCount > 0 && c === fracCount) {
      dotEl = span("tv-odo-sep tv-odo-dot", parts.decimalSeparator || ".");
      root.appendChild(dotEl);
    }
    cols[c] = col;
  }

  const sufEl = parts.suffix ? span("tv-odo-suf", parts.suffix) : null;
  if (sufEl) root.appendChild(sufEl);

  const probe = span("tv-odo-probe", "0");
  root.appendChild(probe);
  const sepProbe = opts.group ? span("tv-odo-probe", opts.groupSeparator) : null;
  if (sepProbe) root.appendChild(sepProbe);

  let H = 0;
  let DW = 0;
  let SW = 0;
  let R = 1;
  let destroyed = false;

  function render() {
    if (destroyed) return;
    for (const col of cols) {
      if (!col) continue;
      const s = col.s;
      const x = s.x;
      const base = Math.floor(x);
      for (let k = 0; k < 4; k++) {
        const n = col.nodes[k];
        const i = base - 1 + k;
        // Pas de zéros de tête, rien au-delà des bornes ; les décimales et
        // l'unité gardent leur zéro.
        const blank = i < 0 || i * col.p > max || (col.c > fracCount && i === 0);
        const txt = blank ? "" : String(((i % 10) + 10) % 10);
        if (n.textContent !== txt) n.textContent = txt;
        const a = clamp(((i - x) * H) / R, -1.5, 1.5);
        const cs = Math.cos(a);
        n.style.transform = `translate3d(-50%, ${(R * Math.sin(a)).toFixed(2)}px, 0) scaleY(${cs.toFixed(3)})`;
        n.style.opacity = (cs * cs * cs).toFixed(3);
      }
      const w = Math.max(0, col.w.x);
      const wc = Math.min(w, 1);
      const op = clamp(w * 1.5 - 0.2, 0, 1);
      col.el.style.width = `${(w * DW).toFixed(2)}px`;
      col.el.style.opacity = op.toFixed(3);
      if (col.sep) {
        col.sep.style.width = `${(w * SW).toFixed(2)}px`;
        col.sep.style.opacity = op.toFixed(3);
      }
      // Vitesse en px/s : flou vertical + étirement vertical.
      const px = Math.abs(s.v) * H;
      const b = reduce ? 0 : Math.round(Math.min(px * 0.0032 * BLUR, H * 0.16) * 4) / 4;
      if (b !== col.blur) {
        col.blur = b;
        if (b < 0.25) {
          col.el.style.filter = "none";
        } else {
          col.g.setAttribute("stdDeviation", `0 ${b}`);
          col.el.style.filter = `url(#${col.id})`;
        }
      }
      col.el.style.transform = `scale(${(0.45 + 0.55 * wc).toFixed(3)}, ${(
        1 + Math.min(px * 0.00005 * BLUR, 0.16)
      ).toFixed(3)})`;
    }
  }

  function measure() {
    if (destroyed) return;
    const r = probe.getBoundingClientRect();
    H = r.height;
    DW = r.width;
    R = H > 0 ? H * 0.9 : 1;
    if (sepProbe) SW = sepProbe.getBoundingClientRect().width;
    render();
  }

  const timers: OdometerTimer[] = [];
  function dropTimer(timer: OdometerTimer | null) {
    if (!timer) return;
    const idx = timers.indexOf(timer);
    if (idx !== -1) timers.splice(idx, 1);
  }

  function target(col: OdometerColumn, t: number, instant: boolean, seed = false) {
    const s = col.s;
    if (instant) {
      s.x = s.t = t;
      s.v = 0;
    } else if (seed) {
      // Entrée : chaque colonne visible fait au plus un tour.
      s.t = t;
      s.x = t > 0 || col.c <= fracCount ? t - 10 : 0;
      s.v = 0;
    } else {
      // Un grand saut ne fait pas plus de deux tours : on décale de tours
      // entiers, le chiffre affiché reste le même.
      const d = t - s.x;
      if (Math.abs(d) > 25 && (col.c <= fracCount || s.x >= 1)) {
        s.x += Math.trunc((d - Math.sign(d) * 15) / 10) * 10;
      }
      s.t = t;
    }
    col.w.t = col.c <= fracCount || t > 0 ? 1 : 0;
    if (instant) {
      col.w.x = col.w.t;
      col.w.v = 0;
    } else if (seed) {
      col.w.v = 0;
      if (col.c > fracCount) col.w.x = 0;
      else {
        col.w.x = 1;
        col.w.t = 1;
      }
    }
  }

  let value = parts.scaled;

  function apply(col: OdometerColumn, instant: boolean) {
    col.timer = null;
    if (destroyed) return;
    target(col, Math.floor(value / col.p), instant);
  }

  const ticker: Ticker = {
    frame(dt) {
      if (destroyed) return false;
      // 1. Les timers : la retenue se propage de colonne en colonne.
      for (let i = timers.length - 1; i >= 0; i--) {
        const timer = timers[i];
        timer.left -= dt;
        if (timer.left <= 0) {
          timers.splice(i, 1);
          timer.fn();
        }
      }
      // 2. Les ressorts, en 4 sous-pas (comme Motion).
      const sub = dt / 4;
      for (let step = 0; step < 4; step++) {
        for (const col of cols) {
          if (!col) continue;
          stepSpring(col.s, sub);
          stepSpring(col.w, sub);
        }
      }
      let moving = timers.length > 0;
      if (!moving) {
        for (const col of cols) {
          if (!col) continue;
          if (!atRest(col.s, 0.0005, 0.002) || !atRest(col.w, 0.0005, 0.005)) {
            moving = true;
            break;
          }
        }
      }
      return moving;
    },
    render,
  };

  const inst: OdometerInstance = {
    probe,
    set(next, instant = false) {
      if (destroyed) return;
      if (preEl && preEl.textContent !== next.prefix) preEl.textContent = next.prefix;
      if (sufEl && sufEl.textContent !== next.suffix) sufEl.textContent = next.suffix;
      if (dotEl && dotEl.textContent !== (next.decimalSeparator || ".")) {
        dotEl.textContent = next.decimalSeparator || ".";
      }
      if (next.scaled === value && !instant) return;
      value = next.scaled;
      for (const col of cols) {
        if (!col) continue;
        if (instant) {
          if (col.timer) {
            dropTimer(col.timer);
            col.timer = null;
          }
          target(col, Math.floor(value / col.p), true);
        } else if (col.c <= fracCount) {
          apply(col, false);
        } else if (!col.timer) {
          const delay = ((col.c - fracCount) * staggerMs) / 1000;
          if (delay <= 0) apply(col, false);
          else col.timer = { left: delay, fn: () => apply(col, false) };
          if (col.timer) timers.push(col.timer);
        }
      }
      if (instant) render();
      else wake();
    },
    measure,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      tickers.delete(ticker);
      timers.length = 0;
      for (const col of cols) if (col) col.timer = null;
      root.replaceChildren();
    },
  };

  // Mesure avant le premier rendu, puis état d'entrée : en mouvement réduit on
  // pose la valeur finale ; sinon chaque colonne visible roule au plus un tour
  // et les colonnes de tête s'ouvrent sur leur ressort de largeur.
  measure();
  for (const col of cols) {
    if (!col) continue;
    target(col, Math.floor(value / col.p), reduce, !reduce);
  }
  render();
  tickers.add(ticker);
  if (!reduce) wake();

  return inst;
}

const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

export function Odometer({
  value,
  digits = 1,
  group = true,
  groupSeparator = ",",
  className,
  ariaLabel,
}: OdometerProps) {
  const rootRef = useRef<HTMLSpanElement>(null);
  const instRef = useRef<OdometerInstance | null>(null);
  const parts = useMemo(() => parseOdometerValue(value, digits), [value, digits]);

  const g = group ? 1 : 0;
  const layoutKey = parts.hasNumber
    ? [
        parts.prefix ? 1 : 0,
        parts.suffix ? 1 : 0,
        parts.integerColumns,
        parts.fractionDigits.length,
        g,
        groupSeparator,
      ].join("|")
    : "static";

  const latest = useRef({ value, parts, group, groupSeparator });
  latest.current = { value, parts, group, groupSeparator };

  // (Re)construction de l'instance seulement quand la structure change : les
  // changements de valeur passent par inst.set() pour animer les colonnes.
  useIsoLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const cur = latest.current;
    if (!cur.parts.hasNumber) {
      instRef.current?.destroy();
      instRef.current = null;
      root.textContent = cur.value;
      return;
    }
    const inst = createOdometer(root, cur.parts, {
      group: cur.group,
      groupSeparator: cur.groupSeparator,
    });
    instRef.current = inst;

    // La sonde suit la taille de police et la police chargée : si la fenêtre
    // change de breakpoint ou qu'une police arrive, on remesure H / DW / SW.
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => inst.measure());
      ro.observe(inst.probe);
    }
    const fonts = typeof document !== "undefined" ? document.fonts : undefined;
    if (fonts?.ready) {
      fonts.ready
        .then(() => {
          if (instRef.current === inst) inst.measure();
        })
        .catch(() => {});
    }

    return () => {
      ro?.disconnect();
      if (instRef.current === inst) instRef.current = null;
      inst.destroy();
    };
  }, [layoutKey]);

  // Changement de valeur à structure constante : les colonnes roulent.
  useIsoLayoutEffect(() => {
    if (!parts.hasNumber) {
      const root = rootRef.current;
      if (root && !instRef.current) root.textContent = value;
      return;
    }
    instRef.current?.set(parts, false);
  }, [value, layoutKey, parts]);

  return (
    <span
      ref={rootRef}
      className={cn("tv-odo", className)}
      role="img"
      aria-label={ariaLabel ?? value}
    />
  );
}
