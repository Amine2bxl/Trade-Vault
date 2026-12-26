import { Fragment, useEffect, useRef } from "react";
import { deviceBudget } from "../deviceBudget";

/**
 * LA DICTÉE EN GRAINS — ce que le trader dit sort d'un monticule de points
 * et se pose, mot après mot, dans le champ de Jarvis.
 *
 * Né du composant « glyph mound voice input » (une démo qui rejouait une
 * phrase écrite d'avance), refait pour le produit :
 *  - les MOTS sont ceux que la reconnaissance vocale entend vraiment
 *    (`transcript`, provisoire puis final) — aucune phrase de démonstration ;
 *  - un seul langage de particules (D-024) : la matrice de points argentés,
 *    pas de glyphes en police monospace (une seule police, D-023) ;
 *  - le monticule RÉAGIT à la parole : chaque mot reçu le soulève, le silence
 *    le laisse retomber ; à l'arrêt, il s'affaisse pendant que le texte final
 *    arrive (`closing`).
 *
 * Coût : une toile 2D bornée au compositeur, une boucle qui ne vit que
 * pendant la dictée et s'arrête onglet caché ou hors écran, DPR plafonné par
 * le budget de l'appareil, lueur sautée sur un appareil modeste.
 * `prefers-reduced-motion` : monticule immobile, mots en fondu, aucun vol.
 */

interface Particle {
  born: number;
  dur: number;
  x0: number;
  y0: number;
  cx: number;
  cy: number;
  x1: number;
  y1: number;
  size: number;
}

/** Temps (secondes) du vol d'un grain et de la mise au point d'un mot. */
const FLIGHT = 0.6;
const RESOLVE = 0.45;
/** Hauteur maximale du monticule, en pixels. */
const MOUND = 46;
const PITCH = 4.6;
const ROWS = 11;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (v: number) => {
  const x = clamp01(v);
  return x * x * (3 - 2 * x);
};
// Bruit stable par cellule, pour un scintillement de grains libres.
const hn = (a: number, b: number, c: number) => {
  const s = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453;
  return s - Math.floor(s);
};

export function splitWords(transcript: string): string[] {
  return transcript.trim().split(/\s+/).filter(Boolean);
}

export function VoiceMound({
  transcript,
  closing,
  label,
}: {
  /** Ce que la reconnaissance a entendu depuis l'ouverture du micro. */
  transcript: string;
  /** Micro coupé : le texte final arrive, le monticule s'affaisse. */
  closing: boolean;
  /** Indication tant qu'aucun mot n'est arrivé (« J'écoute… »). */
  label: string;
}) {
  const words = splitWords(transcript);
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const labelRef = useRef<HTMLSpanElement>(null);
  const wordRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const live = useRef({ count: words.length, closing });
  live.current = { count: words.length, closing };

  useEffect(() => {
    const box = boxRef.current;
    const canvas = canvasRef.current;
    if (!box || !canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const budget = deviceBudget();
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const dpr = Math.min(window.devicePixelRatio || 1, budget.dprCap);

    let w = 0;
    let h = 0;
    const resize = () => {
      const r = box.getBoundingClientRect();
      w = r.width;
      h = r.height;
      canvas.width = Math.max(1, Math.round(w * dpr));
      canvas.height = Math.max(1, Math.round(h * dpr));
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(box);

    let visible = true;
    const io = new IntersectionObserver(([entry]) => (visible = entry.isIntersecting));
    io.observe(box);

    let clock = 0;
    let last = performance.now();
    let raf = 0;
    let spawned = 0;
    let firstWordAt = -1;
    let closedAt = -1;
    /** Élan de la parole : chaque mot reçu le relance, le silence l'éteint. */
    let voice = 0;
    const landAt: number[] = [];
    let particles: Particle[] = [];

    const centre = (t: number) =>
      w * (0.5 + 0.04 * Math.sin(t * 0.9) + 0.02 * Math.sin(t * 2.3 + 1));
    // Hauteur relative du monticule en x : flancs droits adoucis, une bosse
    // secondaire qui erre, et une intensité qui bat comme des syllabes.
    const shape = (x: number, t: number) => {
      const c = reduce ? w * 0.5 : centre(t);
      const dx = Math.abs(x - c) / (w * 0.36);
      const tri = dx < 1 ? (1 - dx) ** 1.15 : 0;
      const gau = Math.exp(-(((x - c) / (w * 0.16)) ** 2));
      const so = reduce ? w * 0.08 : w * 0.1 * Math.sin(t * 1.3 + 1);
      const sec = 0.3 * Math.exp(-(((x - c - so) / (w * 0.06)) ** 2));
      const beat = reduce
        ? 1
        : 0.72 +
          0.2 * voice * (0.5 + 0.5 * Math.sin(t * 8.3)) * (0.5 + 0.5 * Math.sin(t * 2.9 + 1)) +
          0.08 * Math.sin(t * 11.3 + x * 0.035);
      return ((0.6 * tri + 0.4 * gau + sec) / 1.05) * beat;
    };

    const at = (p: Particle, u: number) => {
      const q = u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2;
      const a = 1 - q;
      return [
        a * a * p.x0 + 2 * a * q * p.cx + q * q * p.x1,
        a * a * p.y0 + 2 * a * q * p.cy + q * q * p.y1,
      ] as const;
    };

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (!visible || document.hidden) return;
      clock += dt;
      const t = clock;
      const { count, closing: isClosing } = live.current;

      if (isClosing && closedAt < 0) closedAt = t;
      if (!isClosing) closedAt = -1;
      // La reconnaissance peut réviser vers moins de mots : on recule.
      if (spawned > count) spawned = count;
      voice = Math.max(0, voice - dt * 1.1);

      // Enveloppe : monte en une seconde, retombe à un frémissement (25 %)
      // quand le micro se coupe.
      const rise = smooth((t - 0.05) / 0.9);
      const fall = closedAt < 0 ? 0 : smooth((t - closedAt) / 0.8);
      const env =
        rise * (0.55 + 0.45 * Math.max(voice, closedAt < 0 ? 0.35 : 0)) * (1 - 0.75 * fall);

      // ── Les mots qui arrivent : des grains partent du monticule ───────
      const cr = box.getBoundingClientRect();
      while (spawned < count) {
        const i = spawned++;
        voice = Math.min(1, voice + 0.55);
        if (firstWordAt < 0) firstWordAt = t;
        landAt[i] = t + (reduce ? 0 : FLIGHT);
        const el = wordRefs.current[i];
        if (!el || reduce) continue;
        const r = el.getBoundingClientRect();
        const tx = r.left - cr.left;
        const ty = r.top - cr.top + r.height / 2;
        const n = Math.min(24, 10 + (el.textContent?.length ?? 4) * 2);
        const c = centre(t);
        const base = h - 4;
        for (let k = 0; k < n; k++) {
          const sx = c + (Math.random() - 0.5) * w * 0.14;
          const sy = base - env * MOUND * shape(sx, t) + 4;
          const x1 = tx + Math.random() * r.width;
          const y1 = ty + (Math.random() - 0.5) * r.height * 0.7;
          particles.push({
            born: t + Math.random() * 0.25,
            dur: 0.4 + Math.random() * 0.2,
            x0: sx,
            y0: sy,
            cx: (sx + x1) / 2 + (Math.random() - 0.3) * 50,
            cy: Math.min(sy, y1) - 6 - Math.random() * 22,
            x1,
            y1,
            size: 0.8 + Math.random() * 0.7,
          });
        }
      }

      // ── Les mots : flous puis nets à l'arrivée de leurs grains ────────
      for (let i = 0; i < count; i++) {
        const el = wordRefs.current[i];
        if (!el) continue;
        const land = landAt[i] ?? t;
        const p = clamp01((t - land + 0.1) / RESOLVE);
        const op = reduce ? smooth(p * 2) : p <= 0 ? 0 : 0.3 + 0.7 * smooth(p);
        const blur = reduce ? 0 : 6 * (1 - smooth(p));
        el.style.opacity = op.toFixed(3);
        el.style.filter = blur > 0.05 ? `blur(${blur.toFixed(2)}px)` : "none";
      }
      if (labelRef.current) {
        const out = firstWordAt < 0 ? 0 : smooth((t - firstWordAt) / 0.3);
        labelRef.current.style.opacity = String(smooth(t / 0.2) * (1 - out));
      }

      // ── La toile : monticule en matrice de points ─────────────────────
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      if (w === 0) return;
      const base = h - 4;
      const cols = Math.floor((w - 8) / PITCH);
      const x0 = (w - cols * PITCH) / 2;
      const c = reduce ? w * 0.5 : centre(t);
      ctx.fillStyle = "rgb(236,238,241)";
      for (let ci = 0; ci < cols; ci++) {
        const x = x0 + (ci + 0.5) * PITCH;
        const hp = env * MOUND * shape(x, t);
        const floor = env * Math.exp(-(((x - c) / (w * 0.36)) ** 8));
        for (let r = 0; r < ROWS; r++) {
          const yc = r * PITCH + PITCH / 2;
          const d = hp - yc;
          let lv = d > 0 ? clamp01(d / (26 * Math.max(0.45, env)) + 0.12) : -1;
          if (r === 0 && floor > 0.2) {
            lv = Math.max(lv, 0.1 + 0.35 * floor * (0.6 + 0.4 * Math.sin(ci * 1.7 + t * 6)));
          }
          let rad: number;
          let alpha: number;
          if (lv < 0) {
            // Quelques grains libres flottent juste au-dessus de la surface.
            if (d < -10 || reduce || Math.abs(x - c) > w * 0.36) continue;
            const s = hn(ci, r, Math.floor(t * 9));
            if (s > 0.12 * env) continue;
            rad = 0.5;
            alpha = 0.35 * env;
          } else {
            const n = reduce ? 0.7 : hn(ci, r, Math.floor(t * 12));
            if (r > 0 && n < 0.34 * (1 - lv)) continue;
            const q = clamp01(lv * (0.3 + 0.95 * n));
            rad = 0.45 + 1.6 * q ** 1.25;
            alpha = (0.3 + 0.7 * q) * Math.min(1, env * 3);
          }
          ctx.globalAlpha = alpha;
          ctx.beginPath();
          ctx.arc(x, base - yc + 2, rad, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // ── Les grains en vol, puis un nuage qui s'éteint sur le mot ──────
      if (!reduce && particles.length) {
        const keep: Particle[] = [];
        for (const p of particles) {
          const age = t - p.born;
          if (age < 0) {
            keep.push(p);
            continue;
          }
          const u = age / p.dur;
          if (u > 1.45) continue;
          keep.push(p);
          const fade = u <= 1 ? 1 : 1 - (u - 1) / 0.45;
          const [x, y] = at(p, Math.min(1, u));
          if (u > 0.04 && u < 1) {
            const [bx, by] = at(p, Math.max(0, u - 0.07));
            ctx.globalAlpha = 0.35 * fade;
            ctx.strokeStyle = "rgb(236,238,241)";
            ctx.lineWidth = p.size * 0.7;
            ctx.beginPath();
            ctx.moveTo(bx, by);
            ctx.lineTo(x, y);
            ctx.stroke();
          }
          ctx.globalAlpha = 0.95 * fade;
          ctx.beginPath();
          ctx.arc(x, y, p.size, 0, Math.PI * 2);
          ctx.fill();
        }
        particles = keep;
      }
      ctx.globalAlpha = 1;

      // ── La lueur : une copie floutée de l'image, en additif ───────────
      if (!budget.low && "filter" in ctx) {
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalCompositeOperation = "lighter";
        ctx.globalAlpha = 0.55;
        ctx.filter = `blur(${(3 * dpr).toFixed(1)}px)`;
        ctx.drawImage(canvas, 0, 0);
        ctx.restore();
      }
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
    };
  }, []);

  return (
    <div ref={boxRef} className="lu-voice-mound" aria-live="polite">
      <div className="lu-voice-mound-text">
        <span ref={labelRef} className="lu-voice-mound-label" aria-hidden={words.length > 0}>
          {label}
        </span>
        <p className="lu-voice-mound-words">
          {words.map((word, i) => (
            <Fragment key={i}>
              <span
                ref={(el) => {
                  wordRefs.current[i] = el;
                }}
                className="inline-block"
                style={{ opacity: 0 }}
              >
                {word}
              </span>
              {i < words.length - 1 ? " " : null}
            </Fragment>
          ))}
        </p>
      </div>
      <canvas ref={canvasRef} aria-hidden="true" className="lu-voice-mound-canvas" />
    </div>
  );
}

export default VoiceMound;
