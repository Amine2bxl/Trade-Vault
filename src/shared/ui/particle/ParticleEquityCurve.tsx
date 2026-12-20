"use client";

/**
 * PARTICLE EQUITY CURVE — une courbe d'equity en poussière blanche.
 *
 * La DA de `ParticleAgent` transposée à une série temporelle :
 *   • la courbe est un SOLIDE DE GRAINS — une arête dense, un halo de poudre
 *     plus large, et un remplissage en dégradé qui s'éteint vers la ligne de
 *     base (le « hem » du buste) ;
 *   • les zones sous le plus haut courant (drawdown) teintent leur poussière
 *     en rouge `--tv-chart-red`, sans jamais toucher l'arête blanche ;
 *   • un faisceau balaie la courbe de gauche à droite, comme le faisceau de
 *     l'état « review » du buste ;
 *   • la tête (dernier point) est un nœud lumineux avec halo et ondes ;
 *   • à l'arrivée comme à chaque changement de données, les grains sont
 *     lancés en désordre puis rappelés par des ressorts CPU.
 *
 * Un seul `gl.POINTS`, aucun post-traitement : le halo vient de la
 * superposition des disques doux prémultipliés.
 */

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { cn } from "../cn";
import { deviceBudget } from "../deviceBudget";
import {
  COMMON_UNIFORMS,
  PARTICLE_FRAGMENT,
  PARTICLE_VERTEX_PREAMBLE,
  clamp,
  clamp01,
  createParticleRuntime,
  createProgram,
  gaussian,
  hexToRgb,
  lighten,
  seeded,
  useReducedMotion,
  type ParticleProgram,
  type ParticleRuntime,
  type PointerState,
} from "./runtime";

/* ───────────────────────────── API ───────────────────────────── */

export interface ParticleEquityCurveProps {
  /** La série, dans l'ordre chronologique. Deux points suffisent. */
  values: number[];
  /** Couleur de la courbe et des zones au-dessus du plus haut. Défaut : vert menthe. */
  accent?: string;
  /** Couleur des zones sous le plus haut courant. Défaut : rouge produit. */
  loss?: string;
  /** Grille pointillée discrète. Défaut true. */
  grid?: boolean;
  className?: string;
  ariaLabel?: string;
}

/* ───────────────────────────── Shader ───────────────────────────── */

const VERT = `
${PARTICLE_VERTEX_PREAMBLE}

attribute vec3 aPos;     // position courante (ressorts CPU)
attribute vec3 aTarget;  // position cible sur la courbe
attribute vec4 aMeta;    // (kind, tx 0..1, drawdown 0..1, aux)
attribute vec3 aSeed;

uniform float uPulse;    // secondes depuis le dernier changement de données

const float TAU = 6.2831853;
const float BASE_Y = -0.66;
const float TOP_Y = 0.62;

void main() {
  float kind = aMeta.x;
  float tx = aMeta.y;
  float dd = aMeta.z;
  float aux = aMeta.w;

  float isSpine = 1.0 - step(0.5, kind);
  float isCore = step(0.5, kind) * (1.0 - step(1.5, kind));
  float isGlow = step(1.5, kind) * (1.0 - step(2.5, kind));
  float isFill = step(2.5, kind) * (1.0 - step(3.5, kind));
  float isGrid = step(3.5, kind) * (1.0 - step(4.5, kind));
  float isHead = step(4.5, kind) * (1.0 - step(5.5, kind));

  vec2 target = aTarget.xy;
  vec2 pos = aPos.xy;

  // Arrivée : un grain qui n'a pas rejoint sa cible ne s'allume pas encore.
  float gap = length(pos - target);
  float arrive = 1.0 - smoothstep(0.02, 0.45, gap);

  // Le faisceau qui balaie la courbe (comme « review » sur le buste).
  float cycle = fract(uTime * 0.16);
  float pass = min(cycle / 0.72, 1.0);
  float sweepD = (tx - pass) * 16.0;
  // Le faisceau attend que la courbe soit posée : pas de flash pendant l'arrivée.
  float beam = exp(-sweepD * sweepD) * (1.0 - smoothstep(0.9, 1.0, pass));
  beam *= smoothstep(0.8, 2.6, uTime);

  // L'onde qui repart de la tête quand les données changent.
  float waveD = (tx - 1.0 + uPulse * 1.1) * 6.0;
  float wave = exp(-waveD * waveD) * exp(-uPulse * 1.4);
  float beat = 0.72 + 0.28 * sin(uTime * 2.2);

  vec2 screen = pos;
  float light = 0.0;
  vec3 color = vec3(1.0);
  float sizeMix = 0.0;

  if (isGrid > 0.5) {
    screen = target;
    light = (aux > 0.5 ? 0.26 : 0.11) * (0.6 + 0.4 * aSeed.x);
    color = vec3(0.72, 0.80, 0.88);
    sizeMix = -0.2;
  } else if (isFill > 0.5) {
    // Remplissage : dense contre la courbe, éteint vers la ligne de base.
    float depth = aux;
    float nearLine = pow(1.0 - depth, 2.0);
    light = (0.08 + 0.82 * nearLine) * (0.6 + 0.4 * aSeed.x);
    light *= 1.0 + beam * 0.5 + wave * 0.45;
    light *= 0.45 + 0.55 * smoothstep(BASE_Y, 0.3, target.y);
    color = mix(mix(uAccent, uAccentLight, 0.12), uLoss, smoothstep(0.01, 0.08, dd));
    sizeMix = 0.3;
  } else if (isGlow > 0.5) {
    // Halo large : peu lumineux par grain, c'est la superposition qui luit.
    light = 0.085 + 0.12 * aSeed.x;
    light += beam * 0.3 + wave * 0.38;
    color = mix(mix(uAccent, uAccentLight, 0.2), uLoss, smoothstep(0.12, 0.5, dd) * 0.85);
    sizeMix = 0.45;
  } else if (isSpine > 0.5) {
    light = 1.15 + beam * 0.8 + wave * 0.75;
    color = mix(vec3(1.0), uAccent, 0.16);
    sizeMix = 0.35;
  } else if (isCore > 0.5) {
    light = (0.5 + 0.4 * aSeed.x + beam * 0.65 + wave * 0.55) * (1.0 - 0.3 * dd);
    color = mix(mix(vec3(1.0), uAccent, 0.32), uLoss, smoothstep(0.12, 0.55, dd) * 0.8);
    sizeMix = 0.15;
  } else {
    // TÊTE ET ANNEAUX — centrés sur la position courante de la tête.
    screen = pos;
    vec2 dir = vec2(cos(aSeed.y * TAU), sin(aSeed.y * TAU));
    if (isHead > 0.5) {
      float rpx = pow(aSeed.x, 1.6) * 9.0;
      screen += dir * rpx * uPx;
      light = (1.45 - 0.9 * aSeed.x) * beat;
      color = mix(vec3(1.0), uAccentLight, 0.4);
      sizeMix = 0.35;
    } else if (aux < 0.5) {
      // Halo fixe autour de la tête.
      float rpx = 7.0 + 30.0 * aSeed.x;
      screen += dir * rpx * uPx;
      light = (1.0 - aSeed.x) * 0.5 * beat;
      color = uAccent;
    } else {
      // Onde qui s'élargit et s'éteint.
      float rt = fract(uTime * 0.4 + aSeed.z);
      float rpx = 7.0 + rt * 78.0;
      screen += dir * rpx * uPx;
      light = pow(1.0 - rt, 2.3) * 0.95;
      color = uAccentLight;
      sizeMix = 0.3;
    }
  }

  // Le curseur écarte les grains et les allume au passage.
  vec2 away = screen - uPointer.xy;
  float near = exp(-dot(away, away) * 14.0) * uPointer.z * (1.0 - isGrid);
  screen += normalize(away + 0.0001) * near * 0.05;
  light += near * 0.35;

  light *= mix(1.0, arrive, 1.0 - isGrid);

  gl_Position = vec4(uCenter + screen * uUnit, 0.0, 1.0);
  float pointPx = uSize * (0.75 + 0.5 * aSeed.y) * (1.0 + sizeMix * 0.55);
  gl_PointSize = clamp(pointPx, 1.0, 18.0 * uDpr);
  vColor = color;
  vAlpha = clamp(light * uDensity, 0.0, 1.0);
}
`;

const ATTRIBUTES = ["aPos", "aTarget", "aMeta", "aSeed"] as const;
const UNIFORMS = [...COMMON_UNIFORMS, "uPulse"] as const;

/* ───────────────────────────── Géométrie ───────────────────────────── */

const X_MIN = -1.2;
const X_MAX = 1.2;
const BASE_Y = -0.66;
const TOP_Y = 0.62;

const KIND = { spine: 0, core: 1, glow: 2, fill: 3, grid: 4, head: 5, ring: 6 } as const;

interface CurveGeometry {
  target: Float32Array;
  meta: Float32Array;
  seed: Float32Array;
  /** kind par particule (pour les cas particuliers côté CPU). */
  kinds: Float32Array;
  count: number;
}

/** Interpolateur de la série, en unités de forme. */
interface CurveSampler {
  yAt(tx: number): number;
  peakAt(tx: number): number;
  ddAt(tx: number): number;
  head: [number, number];
}

function makeSampler(values: readonly number[]): CurveSampler {
  const src = values.length >= 2 ? values : [values[0] ?? 0, values[0] ?? 0];
  const n = src.length;
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of src) {
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  const span = hi - lo || Math.max(1, Math.abs(hi) || 1);
  const pad = span * 0.1;
  const withPad = span + pad * 2;
  const mapY = (v: number) => BASE_Y + ((v - (lo - pad)) / withPad) * (TOP_Y - BASE_Y);
  const ys = new Float32Array(n);
  const peaks = new Float32Array(n);
  let run = -Infinity;
  for (let i = 0; i < n; i++) {
    const y = mapY(src[i]);
    ys[i] = y;
    if (y > run) run = y;
    peaks[i] = run;
  }
  const at = (arr: Float32Array, tx: number) => {
    const f = clamp01(tx) * (n - 1);
    const i = Math.min(n - 2, Math.floor(f));
    const k = f - i;
    return arr[i] + (arr[i + 1] - arr[i]) * k;
  };
  return {
    yAt: (tx) => at(ys, tx),
    peakAt: (tx) => at(peaks, tx),
    ddAt: (tx) => clamp01(((at(peaks, tx) - at(ys, tx)) / withPad) * 1.25),
    head: [X_MAX, ys[n - 1]],
  };
}

function buildCurveGeometry(
  values: readonly number[],
  withGrid: boolean,
  small: boolean,
): CurveGeometry {
  const meta: number[] = [];
  const target: number[] = [];
  const seed: number[] = [];
  const kinds: number[] = [];
  const rand = seeded(20261219);
  const sampler = makeSampler(values);
  const [headX, headY] = sampler.head;

  const add = (kind: number, x: number, y: number, tx: number, dd: number, aux: number) => {
    target.push(x, y, 0);
    meta.push(kind, tx, dd, aux);
    seed.push(rand(), rand(), rand());
    kinds.push(kind);
  };

  // 4. LA GRILLE — pointillés horizontaux et repères verticaux.
  if (withGrid) {
    const levels = 4;
    for (let l = 0; l <= levels; l++) {
      const y = BASE_Y + ((TOP_Y - BASE_Y) * l) / levels;
      for (let x = X_MIN - 0.04; x <= X_MAX + 0.04; x += 0.075) {
        if (rand() < 0.28) continue;
        add(
          KIND.grid,
          x + (rand() - 0.5) * 0.02,
          y + (rand() - 0.5) * 0.008,
          clamp01((x - X_MIN) / (X_MAX - X_MIN)),
          0,
          l === 0 ? 1 : 0,
        );
      }
    }
    for (let l = 1; l < 6; l++) {
      const x = X_MIN + ((X_MAX - X_MIN) * l) / 6;
      for (let y = BASE_Y + 0.07; y < TOP_Y; y += 0.075) {
        if (rand() < 0.4) continue;
        add(KIND.grid, x + (rand() - 0.5) * 0.012, y, l / 6, 0, 0);
      }
    }
  }

  const scale = small ? 0.5 : 1;

  // 2. LE HALO — large, peu lumineux, teinté par le drawdown.
  const glowCount = Math.round(3600 * scale);
  for (let i = 0; i < glowCount; i++) {
    const tx = rand();
    const spread = 0.045 + 0.09 * rand();
    const y = sampler.yAt(tx) + gaussian(rand) * spread;
    add(KIND.glow, X_MIN + tx * (X_MAX - X_MIN), y, tx, sampler.ddAt(tx), 0);
  }

  // 3. LE REMPLISSAGE — dense contre la courbe, éteint vers la base.
  const fillCount = Math.round(9000 * scale);
  for (let i = 0; i < fillCount; i++) {
    const tx = rand();
    const top = sampler.yAt(tx);
    const depth = rand() ** 2.2;
    const y = top - depth * Math.max(0.0001, top - BASE_Y) + gaussian(rand) * 0.004;
    add(KIND.fill, X_MIN + tx * (X_MAX - X_MIN), y, tx, sampler.ddAt(tx), depth);
  }

  // 1. LE CŒUR — la matière de la courbe, épaisseur gaussienne.
  const coreCount = Math.round(5400 * scale);
  for (let i = 0; i < coreCount; i++) {
    const tx = rand();
    const sigma = 0.011 + 0.016 * rand();
    const y = sampler.yAt(tx) + gaussian(rand) * sigma;
    add(KIND.core, X_MIN + tx * (X_MAX - X_MIN), y, tx, sampler.ddAt(tx), 0);
  }

  // 0. L'ARÊTE — le trait net qui porte la lecture.
  const spineCount = Math.round(1700 * scale);
  for (let i = 0; i < spineCount; i++) {
    const tx = (i + rand()) / spineCount;
    const y = sampler.yAt(tx) + gaussian(rand) * 0.006;
    add(KIND.spine, X_MIN + tx * (X_MAX - X_MIN), y, tx, 0, 0);
  }

  // 5. LA TÊTE — un nœud dense sur le dernier point.
  const headCount = Math.round(240 * scale);
  for (let i = 0; i < headCount; i++) {
    add(KIND.head, headX, headY, 1, 0, 0);
  }

  // 6. LES ANNEAUX — un halo fixe et une onde qui s'élargit. Toutes les
  // ondes partagent la même phase (graine z = 0) pour former un seul cercle.
  const ringCount = Math.round(560 * scale);
  for (let i = 0; i < ringCount; i++) {
    const ripple = i % 2 === 0 ? 1 : 0;
    add(KIND.ring, headX, headY, 1, 0, ripple);
    if (ripple) seed[seed.length - 1] = 0;
  }

  return {
    target: Float32Array.from(target),
    meta: Float32Array.from(meta),
    seed: Float32Array.from(seed),
    kinds: Float32Array.from(kinds),
    count: kinds.length,
  };
}

/* ───────────────────────────── Moteur ───────────────────────────── */

interface CurveData {
  values: readonly number[];
  accent: string;
  loss: string;
  grid: boolean;
}

interface CurveEngine {
  applyData(): void;
  refresh(): void;
  destroy(): void;
}

function createCurveEngine(
  canvas: HTMLCanvasElement,
  reduced: boolean,
  pointer: { readonly current: PointerState },
  read: () => CurveData,
  onFail: () => void,
): CurveEngine | null {
  // Écran étroit ou appareil modeste : la géométrie allégée.
  const small = window.innerWidth < 640 || deviceBudget().low;
  let unitPx = 1;
  let sizeBase = 1;
  let pulseAge = 99;
  let ptrX = 0;
  let ptrY = 0;
  let presence = 0;
  let accentRgb: [number, number, number] = hexToRgb("#61f8ab");
  let lossRgb: [number, number, number] = hexToRgb("#f87171");
  let accentLight: [number, number, number] = lighten(accentRgb, 0.55);

  let runtime: ParticleRuntime | null = null;
  let program: ParticleProgram | null = null;
  let geometry: CurveGeometry | null = null;
  // Physique CPU : chaque grain est un point sur un ressort.
  let pos = new Float32Array(0);
  let vel = new Float32Array(0);
  let stiff = new Float32Array(0);
  let hasBuilt = false;
  let buffers: Partial<Record<(typeof ATTRIBUTES)[number], WebGLBuffer | null>> = {};

  const drawFrame = (time: number) => {
    if (!runtime || !program || !geometry || !geometry.count) return;
    const g = runtime.gl;
    if (!runtime.width || !runtime.height) return;
    g.clear(g.COLOR_BUFFER_BIT);
    g.useProgram(program.program);

    const arrays: [(typeof ATTRIBUTES)[number], Float32Array, number][] = [
      ["aPos", pos, 3],
      ["aTarget", geometry.target, 3],
      ["aMeta", geometry.meta, 4],
      ["aSeed", geometry.seed, 3],
    ];
    for (const [name, , size] of arrays) {
      const loc = program.attributes[name];
      if (loc < 0) continue;
      g.bindBuffer(g.ARRAY_BUFFER, buffers[name] ?? null);
      if (name === "aPos") g.bufferSubData(g.ARRAY_BUFFER, 0, pos);
      g.enableVertexAttribArray(loc);
      g.vertexAttribPointer(loc, size, g.FLOAT, false, 0, 0);
    }

    const u = program.uniforms;
    g.uniform2f(u.uCenter, 0, 0);
    g.uniform2f(u.uUnit, (unitPx * 2) / runtime.width, (unitPx * 2) / runtime.height);
    g.uniform1f(u.uDpr, runtime.dpr);
    g.uniform1f(u.uSize, sizeBase);
    g.uniform1f(u.uPx, 1 / unitPx);
    g.uniform1f(u.uDensity, clamp((unitPx / 150) ** 0.9, 0.16, 1));
    g.uniform1f(u.uTime, time);
    g.uniform3f(u.uPointer, ptrX, ptrY, presence);
    g.uniform3f(u.uAccent, accentRgb[0], accentRgb[1], accentRgb[2]);
    g.uniform3f(u.uAccentLight, accentLight[0], accentLight[1], accentLight[2]);
    g.uniform3f(u.uLoss, lossRgb[0], lossRgb[1], lossRgb[2]);
    g.uniform1f(u.uPulse, pulseAge);
    g.drawArrays(g.POINTS, 0, geometry.count);
  };

  const step = (dt: number) => {
    if (!geometry) return;
    const damp = Math.exp(-dt * 7);
    const tp = geometry.target;
    const n = geometry.count;
    for (let i = 0; i < n; i++) {
      if (geometry.kinds[i] === KIND.grid) continue;
      const k = stiff[i] * dt;
      for (let j = i * 3, end = j + 3; j < end; j++) {
        const v = (vel[j] + (tp[j] - pos[j]) * k) * damp;
        vel[j] = v;
        pos[j] += v * dt;
      }
    }
  };

  runtime = createParticleRuntime({
    canvas,
    reduced,
    onResize(width, height, dpr) {
      unitPx = Math.max(1, Math.min(width / 2.75, height / 1.7));
      sizeBase = Math.max(1, unitPx * 0.0052) * dpr;
    },
    onTick(dt) {
      pulseAge += dt;
      step(dt);
      const { x, y, on } = pointer.current;
      const rect = canvas.getBoundingClientRect();
      const ux = (x - rect.left - rect.width / 2) / unitPx;
      const uy = -(y - rect.top - rect.height / 2) / unitPx;
      presence += ((on ? 1 : 0) - presence) * Math.min(1, dt * 5);
      if (on) {
        const quick = Math.min(1, dt * 10);
        ptrX += (ux - ptrX) * quick;
        ptrY += (uy - ptrY) * quick;
      }
    },
    onDraw: drawFrame,
    onContextLost: onFail,
  });
  if (!runtime) return null;
  const gl = runtime.gl;

  program = createProgram(gl, VERT, PARTICLE_FRAGMENT, ATTRIBUTES, UNIFORMS);
  if (!program) {
    runtime.destroy();
    return null;
  }
  gl.useProgram(program.program);

  return {
    applyData() {
      if (!runtime || !program) return;
      const d = read();
      accentRgb = hexToRgb(d.accent);
      lossRgb = hexToRgb(d.loss);
      accentLight = lighten(accentRgb, 0.55);
      geometry = buildCurveGeometry(d.values, d.grid, small);
      const n = geometry.count;

      const firstBuild = !hasBuilt || pos.length !== n * 3;
      if (firstBuild) {
        // Premier assemblage : une poussière semée autour de sa cible, puis les ressorts.
        pos = new Float32Array(n * 3);
        vel = new Float32Array(n * 3);
        stiff = new Float32Array(n);
        const rand = seeded(1601);
        for (let i = 0; i < n; i++) {
          stiff[i] = 14 + rand() * 26;
          if (reduced || geometry.kinds[i] === KIND.grid) {
            pos[i * 3] = geometry.target[i * 3];
            pos[i * 3 + 1] = geometry.target[i * 3 + 1];
          } else {
            pos[i * 3] = geometry.target[i * 3] + (rand() - 0.5) * 1.15;
            pos[i * 3 + 1] = geometry.target[i * 3 + 1] + (rand() - 0.5) * 0.8;
          }
        }
        hasBuilt = true;
      } else if (!reduced) {
        // Changement de données : on garde la matière et on lui donne une secousse.
        const rand = seeded(90210);
        for (let i = 0; i < n; i++) {
          if (geometry.kinds[i] === KIND.grid) continue;
          vel[i * 3] += (rand() - 0.5) * 0.9;
          vel[i * 3 + 1] += (rand() - 0.5) * 0.9;
        }
      } else {
        for (let i = 0; i < n; i++) {
          pos[i * 3] = geometry.target[i * 3];
          pos[i * 3 + 1] = geometry.target[i * 3 + 1];
          pos[i * 3 + 2] = geometry.target[i * 3 + 2];
        }
      }

      const g = runtime.gl;
      const arrays: [(typeof ATTRIBUTES)[number], Float32Array, number, number][] = [
        ["aPos", pos, 3, g.DYNAMIC_DRAW],
        ["aTarget", geometry.target, 3, g.STATIC_DRAW],
        ["aMeta", geometry.meta, 4, g.STATIC_DRAW],
        ["aSeed", geometry.seed, 3, g.STATIC_DRAW],
      ];
      for (const [name, data, , usage] of arrays) {
        let buffer = buffers[name];
        if (!buffer) {
          buffer = g.createBuffer();
          buffers[name] = buffer;
        }
        g.bindBuffer(g.ARRAY_BUFFER, buffer);
        g.bufferData(g.ARRAY_BUFFER, data, usage);
      }
      // L'onde repart de la tête à chaque changement de données, pas à la pose initiale.
      pulseAge = firstBuild ? 4 : 0;
      if (reduced) drawFrame(0);
    },
    refresh() {
      runtime?.refresh();
    },
    destroy() {
      const g = runtime?.gl;
      if (g) {
        for (const name of ATTRIBUTES) {
          const buffer = buffers[name];
          if (buffer) g.deleteBuffer(buffer);
        }
        if (program) g.deleteProgram(program.program);
      }
      runtime?.destroy();
      runtime = null;
      program = null;
      buffers = {};
    },
  };
}

/* ───────────────────────────── React ───────────────────────────── */

export function ParticleEquityCurve({
  values,
  accent = "#61f8ab",
  loss = "#f87171",
  grid = true,
  className,
  ariaLabel,
}: ParticleEquityCurveProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<CurveEngine | null>(null);
  const pointerRef = useRef<PointerState>({ x: 0, y: 0, on: false });
  const dataRef = useRef<CurveData>({ values, accent, loss, grid });
  dataRef.current = { values, accent, loss, grid };
  const reduced = useReducedMotion();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const engine = createCurveEngine(
      canvas,
      reduced,
      pointerRef,
      () => dataRef.current,
      () => setFailed(true),
    );
    if (!engine) {
      setFailed(true);
      return;
    }
    engineRef.current = engine;
    return () => {
      engineRef.current = null;
      engine.destroy();
    };
  }, [reduced]);

  useEffect(() => {
    engineRef.current?.applyData();
  }, [values, accent, loss, grid, reduced]);

  const handleMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "touch") return;
    pointerRef.current = { x: event.clientX, y: event.clientY, on: true };
  };

  return (
    <div
      role={ariaLabel ? "img" : undefined}
      aria-label={ariaLabel}
      className={cn("overflow-hidden", className ?? "relative h-[420px] w-full")}
      onPointerMove={handleMove}
      onPointerLeave={() => {
        pointerRef.current = { ...pointerRef.current, on: false };
      }}
    >
      {/* Sans WebGL : rien. Un décor qui manque ne s'excuse pas à l'écran. */}
      {failed ? null : (
        <canvas
          ref={canvasRef}
          aria-hidden
          className="pointer-events-none absolute inset-0 h-full w-full"
        />
      )}
    </div>
  );
}
