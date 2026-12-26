import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { cn } from "../cn";
import { deviceBudget } from "../deviceBudget";
import { FRAG, VERT } from "./shader";
import { buildBust } from "./shapes";
import { StaticBust } from "./StaticBust";

/**
 * MANNEQUIN EN PARTICULES — adapté du composant Particle Agent fourni.
 *
 * WebGL brut, aucune bibliothèque 3D, aucune dépendance hors React. Le buste
 * est un nuage de points ; les motifs de lumière disent seulement la famille
 * d'erreur sélectionnée. Aucune zone du corps ne localise une erreur.
 *
 * Le composant est chargé en `lazy` par la carte ; s'il n'y a pas de WebGL
 * (ou si `prefers-reduced-motion` demande une image fixe), le rendu reste
 * lisible : repli statique quand WebGL manque, image arrêtée sinon.
 */

export type ParticleState = "idle" | "thinking" | "review" | "analyse" | "error" | "streaming";

/**
 * LES 12 MODES DU PERSONNAGE — les 8 modes de Jarvis (voir
 * `shared/ui/neural/modes.ts`) et les 4 visages de la carte des erreurs.
 * Tous se pilotent automatiquement : `auto` les enchaîne, ou l'activité de
 * Jarvis choisit le bon.
 */
export const BUST_MODES = [
  "breathing",
  "listening",
  "understanding",
  "analyse",
  "thinking",
  "revising",
  "writing",
  "speaking",
  "idle",
  "review",
  "error",
  "streaming",
] as const;
export type BustMode = (typeof BUST_MODES)[number];

interface FigureEngine {
  setState(next: BustMode): void;
  /** Envoie un anneau de lumière depuis le haut du torse. */
  ripple(strength: number): void;
  /** Taille du canvas et unité (une tête) en pixels CSS. */
  setFrame(width: number, height: number, cx: number, cy: number, unit: number): void;
  destroy(): void;
}

interface PointerState {
  x: number;
  y: number;
  on: boolean;
}

/** Le uniforme qui porte le poids de chaque motif (l'idle n'en a aucun). */
const PATTERN_UNIFORMS = {
  thinking: "uThink",
  review: "uRows",
  analyse: "uBars",
  error: "uGlitch",
  streaming: "uShed",
} as const;

type PatternState = keyof typeof PATTERN_UNIFORMS;
const PATTERN_NAMES = Object.keys(PATTERN_UNIFORMS) as PatternState[];

interface Pose {
  yaw: number;
  pitch: number;
  roll: number;
  follow: number;
}
const REST: Pose = { yaw: 0, pitch: 0, roll: 0, follow: 1 };

/**
 * Chaque mode des 12 choisit un motif de lumière et une pose du buste. Aucune
 * zone du corps ne localise une erreur : ce sont des gestes d'illustration.
 */
const MODE_LOOK: Record<BustMode, { pattern: PatternState | null; pose: Pose }> = {
  idle: { pattern: null, pose: REST },
  breathing: { pattern: null, pose: REST },
  listening: { pattern: "review", pose: { yaw: 0, pitch: 0.06, roll: 0, follow: 0.6 } },
  understanding: {
    pattern: "thinking",
    pose: { yaw: 0.18, pitch: -0.08, roll: 0, follow: 0.3 },
  },
  analyse: { pattern: "analyse", pose: { yaw: 0, pitch: 0.02, roll: 0.05, follow: 0.25 } },
  thinking: { pattern: "thinking", pose: { yaw: 0.34, pitch: -0.16, roll: 0, follow: 0.15 } },
  revising: { pattern: "review", pose: { yaw: 0, pitch: 0.1, roll: 0, follow: 0.45 } },
  writing: { pattern: "streaming", pose: { yaw: 0.2, pitch: -0.02, roll: 0, follow: 0.2 } },
  speaking: { pattern: "analyse", pose: { yaw: 0, pitch: 0, roll: 0, follow: 0.3 } },
  review: { pattern: "review", pose: { yaw: 0, pitch: 0.1, roll: 0, follow: 0.45 } },
  error: { pattern: "error", pose: { yaw: 0, pitch: 0.04, roll: -0.1, follow: 0.3 } },
  streaming: { pattern: "streaming", pose: { yaw: 0.25, pitch: -0.04, roll: 0, follow: 0.3 } },
};

function compile(gl: WebGLRenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  return gl.getShaderParameter(shader, gl.COMPILE_STATUS) ? shader : null;
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** Rend `null` si WebGL n'est pas disponible : l'appelant affiche le repli. */
function createFigure(
  canvas: HTMLCanvasElement,
  { reduced, pointer }: { reduced: boolean; pointer: { readonly current: PointerState } },
): FigureEngine | null {
  let gl: WebGLRenderingContext | null = null;
  try {
    gl = canvas.getContext("webgl", {
      alpha: true,
      antialias: false,
      premultipliedAlpha: true,
    }) as WebGLRenderingContext | null;
  } catch {
    gl = null;
  }
  if (!gl) return null;

  const vert = compile(gl, gl.VERTEX_SHADER, VERT);
  const frag = compile(gl, gl.FRAGMENT_SHADER, FRAG);
  const program = gl.createProgram();
  if (!vert || !frag || !program) return null;
  gl.attachShader(program, vert);
  gl.attachShader(program, frag);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);

  // Grain fin : la densité suit la SURFACE du canvas. Un avatar de 40 px
  // (Jarvis dans la barre, le chat) ne paie pas 16 000 points ; la scène de la
  // carte garde son nuage complet.
  const rect = canvas.getBoundingClientRect();
  const area = Math.max(1, rect.width * rect.height);
  // Le budget de l'appareil réduit le nuage : la physique des ressorts tourne
  // sur le processeur, point par point, à chaque image.
  const cap = (window.innerWidth < 640 ? 16000 : 32000) * deviceBudget().density;
  const count = Math.round(clamp(area * 0.75, 1200, cap));
  const bust = buildBust(count);

  const pos = new Float32Array(count * 3);
  const vel = new Float32Array(count * 3);
  const seed = new Float32Array(count * 3);
  const stiff = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    stiff[i] = 22 + Math.random() * 30;
    for (let k = 0; k < 3; k++) seed[i * 3 + k] = Math.random();
  }
  if (reduced) {
    pos.set(bust.pos);
  } else {
    // ARRIVÉE : le nuage se rassemble autour du buste (pas sur tout l'écran),
    // puis les ressorts le posent en une fraction de seconde.
    for (let i = 0; i < count * 3; i++) pos[i] = (Math.random() - 0.5) * 2.6;
  }

  const attribute = (name: string, data: Float32Array, usage: number) => {
    const buffer = gl!.createBuffer();
    const location = gl!.getAttribLocation(program, name);
    gl!.bindBuffer(gl!.ARRAY_BUFFER, buffer);
    gl!.bufferData(gl!.ARRAY_BUFFER, data, usage);
    if (location >= 0) {
      gl!.enableVertexAttribArray(location);
      gl!.vertexAttribPointer(location, 3, gl!.FLOAT, false, 0, 0);
    }
    return buffer;
  };
  const posBuffer = attribute("aPos", pos, gl.DYNAMIC_DRAW);
  attribute("aNor", bust.nor, gl.STATIC_DRAW);
  attribute("aSeed", seed, gl.STATIC_DRAW);

  const uniform = (name: string) => gl!.getUniformLocation(program, name);
  const uCenter = uniform("uCenter");
  const uScale = uniform("uScale");
  const uSize = uniform("uSize");
  const uTime = uniform("uTime");
  const uBody = uniform("uBody");
  const uHead = uniform("uHead");
  const uRoll = uniform("uRoll");
  const uPointer = uniform("uPointer");
  const uRipple = uniform("uRipple");
  const uDensity = uniform("uDensity");
  const uDpr = uniform("uDpr");
  const patternUniforms = PATTERN_NAMES.map((name) => uniform(PATTERN_UNIFORMS[name]));
  const weights = PATTERN_NAMES.map(() => 0);

  gl.disable(gl.DEPTH_TEST);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.clearColor(0, 0, 0, 0);

  let state: BustMode = "idle";
  let frame = { width: 0, height: 0, cx: 0, cy: 0, unit: 100 };
  let dpr = 1;
  let time = 0;
  let headYaw = 0;
  let headPitch = 0;
  let headRoll = 0;
  let follow = 1;
  let lookX = 0;
  let lookY = 0;
  let pointerX = 0;
  let pointerY = 0;
  let presence = 0;
  let rippleAge = 100;
  let rippleStrength = 0;

  const step = (dt: number) => {
    // Ressorts : chaque particule est tirée vers sa place sur le buste.
    const damp = Math.exp(-dt * 7);
    const tp = bust.pos;
    for (let i = 0; i < count; i++) {
      const k = stiff[i] * dt;
      for (let j = i * 3, end = j + 3; j < end; j++) {
        const v = (vel[j] + (tp[j] - pos[j]) * k) * damp;
        vel[j] = v;
        pos[j] += v * dt;
      }
    }

    // Les motifs se croisent en douceur : jamais de coupure sèche.
    const ease = Math.min(1, dt * 5);
    const look = MODE_LOOK[state];
    PATTERN_NAMES.forEach((name, i) => {
      weights[i] += ((look.pattern === name ? 1 : 0) - weights[i]) * ease;
    });
    const pose = look.pose;
    headYaw += (pose.yaw - headYaw) * ease;
    headPitch += (pose.pitch - headPitch) * ease;
    headRoll += (pose.roll - headRoll) * ease;
    follow += (pose.follow - follow) * ease;

    // Pointeur : lu à chaque image car la page peut défiler.
    const { x, y, on } = pointer.current;
    const rect = canvas.getBoundingClientRect();
    const ux = (x - rect.left - frame.cx) / frame.unit;
    const uy = -(y - rect.top - frame.cy) / frame.unit;
    presence += ((on ? 1 : 0) - presence) * Math.min(1, dt * 5);
    if (on) {
      const quick = Math.min(1, dt * 12);
      pointerX += (ux - pointerX) * quick;
      pointerY += (uy - pointerY) * quick;
    }
    const lazy = Math.min(1, dt * 3);
    lookX += ((on ? clamp(ux / 3.5, -1, 1) : 0) - lookX) * lazy;
    lookY += ((on ? clamp(-uy / 3, -1, 1) : 0) - lookY) * lazy;

    rippleAge += dt;
  };

  const draw = () => {
    if (!frame.width || !frame.height) return;
    gl!.clear(gl!.COLOR_BUFFER_BIT);
    const { width, height, cx, cy, unit } = frame;
    gl!.uniform2f(uCenter, (cx / width) * 2 - 1, 1 - (cy / height) * 2);
    gl!.uniform2f(uScale, (unit * 2) / width, (unit * 2) / height);
    gl!.uniform1f(uSize, Math.max(1, unit * 0.0052) * dpr);
    gl!.uniform1f(uDpr, dpr);
    // Dessiné petit, chaque grain rend moins de lumière (pas de tache blanche).
    gl!.uniform1f(uDensity, clamp((unit / 150) ** 0.9, 0.16, 1));
    gl!.uniform1f(uTime, time);
    gl!.uniform2f(uHead, headYaw + lookX * 0.5 * follow, headPitch + lookY * 0.24 * follow);
    gl!.uniform2f(
      uBody,
      lookX * 0.12 * follow + Math.sin(time * 0.4) * 0.05,
      lookY * 0.05 * follow + Math.sin(time * 0.31) * 0.02,
    );
    gl!.uniform1f(uRoll, headRoll);
    gl!.uniform3f(uPointer, pointerX, pointerY, presence);
    gl!.uniform2f(uRipple, rippleAge, rippleStrength);
    patternUniforms.forEach((location, i) => gl!.uniform1f(location, weights[i]));
    gl!.bindBuffer(gl!.ARRAY_BUFFER, posBuffer);
    gl!.bufferSubData(gl!.ARRAY_BUFFER, 0, pos);
    gl!.drawArrays(gl!.POINTS, 0, count);
  };

  // La boucle ne tourne que quand le canvas est à l'écran.
  let raf = 0;
  let last = 0;
  const tick = (now: number) => {
    const dt = Math.min(0.033, (now - last) / 1000);
    last = now;
    time += dt;
    step(dt);
    draw();
    raf = requestAnimationFrame(tick);
  };
  const start = () => {
    if (raf || reduced) return;
    last = performance.now();
    raf = requestAnimationFrame(tick);
  };
  const stop = () => {
    cancelAnimationFrame(raf);
    raf = 0;
  };
  let watcher: IntersectionObserver | null = null;
  if (typeof IntersectionObserver !== "undefined") {
    watcher = new IntersectionObserver(([entry]) => (entry.isIntersecting ? start() : stop()));
    watcher.observe(canvas);
  } else {
    start();
  }

  return {
    setState(next) {
      state = next;
      if (!reduced) return;
      // Sans boucle, on saute à l'image fixe de l'état.
      const look = MODE_LOOK[next];
      PATTERN_NAMES.forEach((name, i) => {
        weights[i] = look.pattern === name ? 1 : 0;
      });
      const pose = look.pose;
      headYaw = pose.yaw;
      headPitch = pose.pitch;
      headRoll = pose.roll;
      follow = pose.follow;
      draw();
    },
    ripple(strength) {
      if (reduced) return;
      rippleAge = 0;
      rippleStrength = strength;
    },
    setFrame(width, height, cx, cy, unit) {
      dpr = Math.min(window.devicePixelRatio || 1, deviceBudget().dprCap);
      const w = Math.max(1, Math.round(width * dpr));
      const h = Math.max(1, Math.round(height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        gl!.viewport(0, 0, w, h);
      }
      frame = { width, height, cx, cy, unit };
      // Un redimensionnement vide le canvas : sans boucle, on redessine.
      if (reduced) draw();
    },
    destroy() {
      stop();
      watcher?.disconnect();
    },
  };
}

const REDUCED_QUERY = "(prefers-reduced-motion: reduce)";

function subscribeReduced(onChange: () => void) {
  const query = window.matchMedia(REDUCED_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function useReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeReduced,
    () => window.matchMedia(REDUCED_QUERY).matches,
    () => false,
  );
}

/** Hauteur de la boîte en unités (le buste fait ~2,1 têtes). */
export const UNITS_PER_SLOT = 2.25;
/** Largeur minimale couverte par le buste (épaules + dérive), en têtes. Elle
 *  borne l'échelle sur un écran large ou haut : sinon les épaules sortent du
 *  cadre et sont coupées en ligne droite sur les côtés. */
export const UNITS_PER_WIDTH = 2.35;

export interface ParticleAgentProps {
  /** Un des 12 modes (`BUST_MODES`) ; les états de la carte en font partie. */
  state?: BustMode;
  /**
   * Enchaîne automatiquement les 12 modes (vrai par défaut : le personnage
   * agit seul). Les avatars pilotés par une activité passent `false`.
   */
  auto?: boolean;
  /** La tête suit le curseur quand le buste est au repos. Défaut : oui. */
  followCursor?: boolean;
  /** Taille et position, par exemple « h-full w-full ». */
  className?: string;
  /** Texte affiché avec le repli statique quand WebGL est absent. */
  fallbackLabel?: string;
  /**
   * Le personnage écoute TOUTE la fenêtre : la tête suit le curseur où qu'il
   * soit, chaque clic envoie un anneau de lumière. Pour la présence de fond,
   * posée derrière le contenu (le canevas ne capte aucun clic).
   */
  windowPointer?: boolean;
}

export default function ParticleAgent({
  state = "idle",
  auto = true,
  followCursor = true,
  className,
  fallbackLabel,
  windowPointer = false,
}: ParticleAgentProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const slot = useRef<HTMLDivElement>(null);
  const engine = useRef<FigureEngine | null>(null);
  const pointer = useRef<PointerState>({ x: 0, y: 0, on: false });
  const reduced = useReducedMotion();
  const [unsupported, setUnsupported] = useState(false);

  useEffect(() => {
    const el = canvas.current;
    const home = slot.current;
    if (!el || !home) return;
    const figure = createFigure(el, { reduced, pointer });
    if (!figure) {
      // WebGL absent ou refusé : le repli statique prend le relais.
      setUnsupported(true);
      return;
    }
    setUnsupported(false);
    engine.current = figure;

    const measure = () => {
      const c = el.getBoundingClientRect();
      const s = home.getBoundingClientRect();
      if (!c.width || !c.height) return;
      // « Contenir » dans la boîte : la hauteur règle l'échelle, la largeur
      // la plafonne. Le buste reste entier sur tous les formats d'écran,
      // épaules rondes comprises.
      const unit = Math.min(s.height / UNITS_PER_SLOT, c.width / UNITS_PER_WIDTH);
      figure.setFrame(
        c.width,
        c.height,
        s.left - c.left + s.width / 2,
        s.top - c.top + s.height / 2,
        unit,
      );
    };
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    observer?.observe(el);
    observer?.observe(home);
    measure();

    return () => {
      observer?.disconnect();
      figure.destroy();
      engine.current = null;
    };
  }, [reduced]);

  useEffect(() => {
    const figure = engine.current;
    if (!figure) return;
    figure.setState(state);
    figure.ripple(0.6);
  }, [state, reduced]);

  // La tête ne suit le curseur qu'au repos ; sinon le pointeur est ignoré.
  // Le mode suit l'état demandé (activité de Jarvis, famille d'erreur).
  useEffect(() => {
    engine.current?.setState(state);
  }, [state]);

  // `auto` : les 12 modes défilent seuls, en boucle douce. Un changement
  // d'état relance le cycle à partir du mode courant.
  useEffect(() => {
    if (!auto) return;
    let i = Math.max(0, BUST_MODES.indexOf(state));
    engine.current?.setState(BUST_MODES[i]);
    const id = window.setInterval(() => {
      i = (i + 1) % BUST_MODES.length;
      engine.current?.setState(BUST_MODES[i]);
    }, 5200);
    return () => window.clearInterval(id);
  }, [auto, state]);

  const resting = followCursor && (state === "idle" || state === "breathing");
  useEffect(() => {
    if (!resting && !windowPointer) pointer.current = { ...pointer.current, on: false };
  }, [resting, windowPointer]);

  // Présence de fond : le pointeur et les clics sont lus sur la fenêtre. La
  // pose du mode courant dose déjà combien la tête suit (`follow`).
  useEffect(() => {
    if (!windowPointer) return;
    const onMove = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      pointer.current = { x: event.clientX, y: event.clientY, on: true };
    };
    const onDown = () => engine.current?.ripple(0.85);
    const onLeave = () => {
      pointer.current = { ...pointer.current, on: false };
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerdown", onDown, { passive: true });
    document.documentElement.addEventListener("pointerleave", onLeave);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onDown);
      document.documentElement.removeEventListener("pointerleave", onLeave);
    };
  }, [windowPointer]);

  return (
    <div
      aria-hidden
      className={cn(
        "tv-particle-stage relative overflow-hidden",
        !className && "h-[360px] w-full",
        className,
      )}
      onPointerMove={(event) => {
        if (event.pointerType === "touch") return;
        pointer.current = { x: event.clientX, y: event.clientY, on: resting };
      }}
      onPointerLeave={() => {
        pointer.current = { ...pointer.current, on: false };
      }}
    >
      {unsupported ? (
        <div className="flex h-full w-full flex-col items-center justify-center">
          <StaticBust className="h-[80%] w-full" />
          {fallbackLabel && (
            <p className="tv-row-label mt-2 max-w-[240px] text-center">{fallbackLabel}</p>
          )}
        </div>
      ) : (
        <div className="relative h-full w-full">
          <canvas
            ref={canvas}
            aria-hidden
            className="pointer-events-none absolute inset-0 h-full w-full"
          />
          <div className="absolute inset-0 grid place-items-center">
            <div ref={slot} className="h-[80%] w-full" />
          </div>
        </div>
      )}
    </div>
  );
}
