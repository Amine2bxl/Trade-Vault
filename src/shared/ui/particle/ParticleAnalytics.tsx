"use client";

/**
 * PARTICLE ANALYTICS — des colonnes de poussière qui se lisent comme des
 * solides noirs et brillants.
 *
 * C'est l'état « analyse » du buste étendu à un vrai graphique : chaque barre
 * est une BOÎTE EN 3D dont seuls les grains de surface existent, éclairée par
 * la formule exacte du buste (`glossyLight` : sombre de face, incandescente
 * sur le limbe, clef haute à gauche, rebond par le bas). Le dessus d'une barre
 * s'allume donc tout seul, comme un capuchon de lumière.
 *
 *   • les valeurs négatives descendent sous la ligne de base et passent au
 *     rouge produit (`--tv-chart-red`) ;
 *   • la barre `highlight` prend la teinte d'accent, un anneau pulsé et une
 *     plume d'étincelles qui s'élève de son sommet ;
 *   • une onde de lumière monte le long des colonnes (motif « analyse ») ;
 *   • les barres se réassemblent par ressorts CPU à chaque changement de
 *     données : elles poussent ou se replient au lieu de sauter.
 */

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { cn } from "../cn";
import { deviceBudget } from "../deviceBudget";
import {
  COMMON_UNIFORMS,
  PARTICLE_FRAGMENT,
  PARTICLE_VERTEX_PREAMBLE,
  clamp,
  createParticleRuntime,
  createProgram,
  hexToRgb,
  lighten,
  seeded,
  useReducedMotion,
  type ParticleProgram,
  type ParticleRuntime,
  type PointerState,
} from "./runtime";

/* ───────────────────────────── API ───────────────────────────── */

export interface ParticleAnalyticsProps {
  /** Les valeurs, dans l'ordre d'affichage. Négatives = sous la ligne de base. */
  values: number[];
  /** Index de la barre mise en avant (−1 ou absent = aucune). */
  highlight?: number;
  /** Accent de la barre mise en avant. Défaut : vert menthe produit. */
  accent?: string;
  /** Couleur des valeurs négatives. Défaut : rouge produit. */
  loss?: string;
  className?: string;
  ariaLabel?: string;
}

/* ───────────────────────────── Shader ───────────────────────────── */

const VERT = `
${PARTICLE_VERTEX_PREAMBLE}

attribute vec3 aPos;     // position courante (ressorts CPU)
attribute vec3 aTarget;  // position cible (boîte, socle ou sommet)
attribute vec3 aNormal;  // normale locale de la face (avant rotation)
attribute vec4 aMeta;    // (index de barre, classe, aléa, sens ±1)
attribute vec3 aSeed;
attribute float aKind;   // 0 surface de barre · 1 balise · 2 ligne de base

uniform float uYaw;
uniform float uPitch;
uniform float uHighlight;

const float CAMERA = 5.0;
const float TAU = 6.2831853;

void main() {
  float kind = aKind;
  float isBar = 1.0 - step(0.5, kind);
  float isBeacon = step(0.5, kind) * (1.0 - step(1.5, kind));
  float isBase = step(1.5, kind);

  float barIndex = aMeta.x;
  float hot = 1.0 - step(0.5, abs(barIndex - uHighlight));
  float isNeg = step(aMeta.w, -0.5);

  vec3 pivot = vec3(0.0, 0.03, 0.0);
  float gap = length(aPos - aTarget);
  float arrive = 1.0 - smoothstep(0.02, 0.5, gap);

  vec2 screen = vec2(0.0);
  float light = 0.0;
  vec3 color = vec3(1.0);
  float sizeMix = 0.0;

  if (isBar > 0.5) {
    vec3 p = turn(aTarget - pivot, vec2(uYaw, uPitch)) + pivot;
    vec3 n = normalize(turn(aNormal, vec2(uYaw, uPitch)) + 0.0001);
    float persp = CAMERA / (CAMERA - p.z);
    screen = p.xy * persp * 0.92;

    // La formule du buste : solide noir, lumineux sur le limbe.
    light = glossyLight(n, p, CAMERA);
    // Le dessus (normale locale +y) est le capuchon lumineux de la colonne.
    light *= 1.0 + 0.65 * step(0.5, aNormal.y);
    // L'onde qui monte le long des colonnes, comme l'état « analyse ».
    float climb = pow(0.5 + 0.5 * sin(aTarget.y * 7.0 - uTime * 4.5), 10.0);
    light += climb * 0.42;

    color = mix(vec3(1.0), uLoss, isNeg);
    color = mix(color, mix(uAccent, uAccentLight, 0.35), hot);
    light += hot * 0.2;
    light *= 0.86 + 0.14 * sin(uTime * 1.3 + aSeed.x * 40.0);
    light *= arrive;
  } else if (isBeacon > 0.5) {
    vec3 c = turn(aTarget - pivot, vec2(uYaw, uPitch)) + pivot;
    float perspC = CAMERA / (CAMERA - c.z);
    vec2 cs = c.xy * perspC * 0.92;
    float active = hot * step(0.0, uHighlight);
    color = mix(uAccent, uAccentLight, 0.6);
    if (aMeta.y < 0.5) {
      // Deux anneaux pulsés, décalés d'une demi-période.
      float rt = fract(uTime * 0.45 + aSeed.z);
      float rpx = 12.0 + rt * 66.0;
      screen = cs + vec2(cos(aSeed.y * TAU), sin(aSeed.y * TAU)) * rpx * uPx;
      light = pow(1.0 - rt, 2.3) * 0.95 * active;
      sizeMix = 0.35;
    } else {
      // Une plume d'étincelles qui s'élève du sommet et s'éteint.
      float age = fract(uTime * 0.5 + aSeed.x);
      float rise = 0.03 + age * 0.36;
      screen = cs + vec2((aSeed.y - 0.5) * 0.2 * age, rise * (0.5 + 0.5 * aSeed.z));
      light = pow(1.0 - age, 2.0) * 0.85 * active;
      sizeMix = 0.2;
    }
    light *= arrive;
  } else {
    vec3 p = turn(aTarget - pivot, vec2(uYaw, uPitch)) + pivot;
    float persp = CAMERA / (CAMERA - p.z);
    screen = p.xy * persp * 0.92;
    light = (0.10 + 0.14 * aSeed.x) * (0.6 + 0.4 * step(0.0, aTarget.z));
    color = vec3(0.72, 0.80, 0.88);
    sizeMix = -0.2;
  }

  // Le curseur écarte les grains et les allume au passage.
  vec2 away = screen - uPointer.xy;
  float near = exp(-dot(away, away) * 14.0) * uPointer.z * (1.0 - isBase);
  screen += normalize(away + 0.0001) * near * 0.05;
  light += near * 0.35;

  gl_Position = vec4(uCenter + screen * uUnit, 0.0, 1.0);
  float pointPx = uSize * (0.75 + 0.5 * aSeed.y) * (1.0 + 0.4 * isBar * step(0.5, aNormal.y));
  pointPx *= 1.0 + sizeMix * 0.55;
  gl_PointSize = clamp(pointPx, 1.0, 18.0 * uDpr);
  vColor = color;
  vAlpha = clamp(light * uDensity, 0.0, 1.0);
}
`;

const ATTRIBUTES = ["aPos", "aTarget", "aNormal", "aMeta", "aSeed", "aKind"] as const;
const UNIFORMS = [...COMMON_UNIFORMS, "uYaw", "uPitch", "uHighlight"] as const;

/* ───────────────────────────── Géométrie ───────────────────────────── */

const KIND = { bar: 0, beacon: 1, base: 2 } as const;
const BASE_Y = -0.55;
const CHART_HALF = 1.5;
const MAX_BAR_H = 1.12;

interface AnalyticsGeometry {
  target: Float32Array;
  normal: Float32Array;
  meta: Float32Array;
  seed: Float32Array;
  kind: Float32Array;
  count: number;
}

interface Face {
  normal: [number, number, number];
  /** Tire un point uniforme sur la face. */
  sample: (rand: () => number) => [number, number, number];
  weight: number;
}

function buildAnalyticsGeometry(
  values: readonly number[],
  highlight: number,
  small: boolean,
): AnalyticsGeometry {
  const rand = seeded(515151);
  const src = values.length ? values.slice(0, 40) : [0];
  const n = src.length;
  let maxAbs = 1e-9;
  for (const v of src) maxAbs = Math.max(maxAbs, Math.abs(Number.isFinite(v) ? v : 0));

  const target: number[] = [];
  const normal: number[] = [];
  const meta: number[] = [];
  const seed: number[] = [];
  const kind: number[] = [];

  const cell = (CHART_HALF * 2) / n;
  const barW = cell * 0.62;
  const depth = Math.min(0.24, barW * 0.62);
  const grainsPerBar = Math.max(small ? 420 : 900, Math.round((small ? 12000 : 26000) / n));

  const heights: number[] = [];
  const centres: number[] = [];
  const tops: number[] = [];

  for (let i = 0; i < n; i++) {
    const v = Number.isFinite(src[i]) ? src[i] : 0;
    const dir = v >= 0 ? 1 : -1;
    const h = Math.max(0.012, (Math.abs(v) / maxAbs) * MAX_BAR_H);
    heights.push(h);
    const x0 = -CHART_HALF + cell * i + (cell - barW) / 2;
    const x1 = x0 + barW;
    const yEnd = BASE_Y + dir * h;
    const yLo = Math.min(BASE_Y, yEnd);
    const yHi = Math.max(BASE_Y, yEnd);
    const z0 = -depth / 2;
    const z1 = depth / 2;
    const xc = (x0 + x1) / 2;
    centres.push(xc);
    tops.push(yHi + 0.02);

    const faces: Face[] = [
      {
        normal: [0, 0, 1],
        weight: barW * h * 1.25,
        sample: (r) => [x0 + r() * barW, yLo + r() * h, z1],
      },
      {
        normal: [0, 0, -1],
        weight: barW * h * 0.45,
        sample: (r) => [x0 + r() * barW, yLo + r() * h, z0],
      },
      {
        normal: [-1, 0, 0],
        weight: depth * h,
        sample: (r) => [x0, yLo + r() * h, z0 + r() * depth],
      },
      {
        normal: [1, 0, 0],
        weight: depth * h,
        sample: (r) => [x1, yLo + r() * h, z0 + r() * depth],
      },
      {
        normal: [0, 1, 0],
        weight: barW * depth * 1.1,
        sample: (r) => [x0 + r() * barW, yHi, z0 + r() * depth],
      },
      {
        normal: [0, -1, 0],
        weight: barW * depth * 0.25,
        sample: (r) => [x0 + r() * barW, yLo, z0 + r() * depth],
      },
    ];
    const total = faces.reduce((sum, f) => sum + f.weight, 0);
    for (const face of faces) {
      const count = Math.max(10, Math.round((grainsPerBar * face.weight) / total));
      for (let g = 0; g < count; g++) {
        const [x, y, z] = face.sample(rand);
        target.push(x, y, z);
        normal.push(face.normal[0], face.normal[1], face.normal[2]);
        meta.push(i, 0, rand(), dir);
        seed.push(rand(), rand(), rand());
        kind.push(KIND.bar);
      }
    }
  }

  // LA BALISE — toujours construite (pour garder un nombre de grains stable),
  // allumée seulement quand `highlight` désigne une barre.
  const beaconBar = Number.isInteger(highlight) && highlight >= 0 && highlight < n ? highlight : 0;
  const beaconX = centres[beaconBar];
  const beaconY = tops[beaconBar];
  const rings = small ? 90 : 200;
  const plume = small ? 130 : 300;
  for (let i = 0; i < rings; i++) {
    // Anneaux : la graine z porte la phase (deux anneaux décalés).
    target.push(beaconX, beaconY, 0);
    normal.push(0, 1, 0);
    meta.push(beaconBar, 0, rand(), 1);
    seed.push(rand(), rand(), i % 2 === 0 ? 0 : 0.5);
    kind.push(KIND.beacon);
  }
  for (let i = 0; i < plume; i++) {
    target.push(beaconX, beaconY, 0);
    normal.push(0, 1, 0);
    meta.push(beaconBar, 1, rand(), 1);
    seed.push(rand(), rand(), rand());
    kind.push(KIND.beacon);
  }

  // LA LIGNE DE BASE — deux rangées de points discrets, en arrière et au fond.
  const dots = small ? 60 : 110;
  for (let i = 0; i < dots; i++) {
    const x = -CHART_HALF - 0.08 + ((CHART_HALF * 2 + 0.16) * i) / (dots - 1);
    for (const z of [-depth * 0.75, 0]) {
      target.push(x, BASE_Y - 0.035, z);
      normal.push(0, 0, 1);
      meta.push(-1, 0, rand(), 1);
      seed.push(rand(), rand(), rand());
      kind.push(KIND.base);
    }
  }

  return {
    target: Float32Array.from(target),
    normal: Float32Array.from(normal),
    meta: Float32Array.from(meta),
    seed: Float32Array.from(seed),
    kind: Float32Array.from(kind),
    count: kind.length,
  };
}

/* ───────────────────────────── Moteur ───────────────────────────── */

interface AnalyticsData {
  values: readonly number[];
  highlight: number;
  accent: string;
  loss: string;
}

interface AnalyticsEngine {
  applyData(): void;
  refresh(): void;
  destroy(): void;
}

function createAnalyticsEngine(
  canvas: HTMLCanvasElement,
  reduced: boolean,
  pointer: { readonly current: PointerState },
  read: () => AnalyticsData,
  onFail: () => void,
): AnalyticsEngine | null {
  // Écran étroit ou appareil modeste : la géométrie allégée.
  const small = window.innerWidth < 640 || deviceBudget().low;
  let unitPx = 1;
  let sizeBase = 1;
  let ptrX = 0;
  let ptrY = 0;
  let presence = 0;
  let lookX = 0;
  let lookY = 0;
  let accentRgb: [number, number, number] = hexToRgb("#31d68a");
  let accentLight: [number, number, number] = lighten(accentRgb, 0.55);
  let lossRgb: [number, number, number] = hexToRgb("#f87171");
  let activeHighlight = -10;

  let runtime: ParticleRuntime | null = null;
  let program: ParticleProgram | null = null;
  let geometry: AnalyticsGeometry | null = null;
  let pos = new Float32Array(0);
  let vel = new Float32Array(0);
  let stiff = new Float32Array(0);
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
      ["aNormal", geometry.normal, 3],
      ["aMeta", geometry.meta, 4],
      ["aSeed", geometry.seed, 3],
      ["aKind", geometry.kind, 1],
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
    g.uniform1f(u.uYaw, 0.3 + lookX * 0.16 + Math.sin(time * 0.25) * 0.035);
    g.uniform1f(u.uPitch, 0.13 + lookY * 0.1);
    g.uniform1f(u.uHighlight, activeHighlight);
    g.drawArrays(g.POINTS, 0, geometry.count);
  };

  const step = (dt: number) => {
    if (!geometry) return;
    const damp = Math.exp(-dt * 7);
    const tp = geometry.target;
    const n = geometry.count;
    for (let i = 0; i < n; i++) {
      if (geometry.kind[i] === KIND.base) continue;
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
      unitPx = Math.max(1, Math.min(width / 3.6, height / 1.85));
      sizeBase = Math.max(1, unitPx * 0.0052) * dpr;
    },
    onTick(dt) {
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
      const lazy = Math.min(1, dt * 3);
      lookX += ((on ? clamp(ux / 2.2, -1, 1) : 0) - lookX) * lazy;
      lookY += ((on ? clamp(-uy / 1.8, -1, 1) : 0) - lookY) * lazy;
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
      accentLight = lighten(accentRgb, 0.55);
      lossRgb = hexToRgb(d.loss);
      activeHighlight =
        Number.isInteger(d.highlight) && d.highlight >= 0 && d.highlight < d.values.length
          ? d.highlight
          : -10;
      const next = buildAnalyticsGeometry(d.values, d.highlight, small);
      const n = next.count;
      const resized = pos.length !== n * 3;
      geometry = next;

      if (resized) {
        pos = new Float32Array(n * 3);
        vel = new Float32Array(n * 3);
        stiff = new Float32Array(n);
        const rand = seeded(8080);
        for (let i = 0; i < n; i++) {
          stiff[i] = 14 + rand() * 26;
          if (reduced || geometry.kind[i] === KIND.base) {
            pos[i * 3] = geometry.target[i * 3];
            pos[i * 3 + 1] = geometry.target[i * 3 + 1];
            pos[i * 3 + 2] = geometry.target[i * 3 + 2];
          } else {
            pos[i * 3] = (rand() - 0.5) * 5;
            pos[i * 3 + 1] = (rand() - 0.5) * 3.4;
            pos[i * 3 + 2] = (rand() - 0.5) * 1.6;
          }
        }
      } else if (!reduced) {
        const rand = seeded(1212);
        for (let i = 0; i < n; i++) {
          if (geometry.kind[i] === KIND.base) continue;
          vel[i * 3] += (rand() - 0.5) * 0.7;
          vel[i * 3 + 1] += (rand() - 0.5) * 0.7;
          vel[i * 3 + 2] += (rand() - 0.5) * 0.5;
        }
      } else {
        pos.set(geometry.target);
        vel.fill(0);
      }

      const g = runtime.gl;
      const arrays: [(typeof ATTRIBUTES)[number], Float32Array, number, number][] = [
        ["aPos", pos, 3, g.DYNAMIC_DRAW],
        ["aTarget", geometry.target, 3, g.STATIC_DRAW],
        ["aNormal", geometry.normal, 3, g.STATIC_DRAW],
        ["aMeta", geometry.meta, 4, g.STATIC_DRAW],
        ["aSeed", geometry.seed, 3, g.STATIC_DRAW],
        ["aKind", geometry.kind, 1, g.STATIC_DRAW],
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

export function ParticleAnalytics({
  values,
  highlight = -1,
  accent = "#31d68a",
  loss = "#f87171",
  className,
  ariaLabel,
}: ParticleAnalyticsProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<AnalyticsEngine | null>(null);
  const pointerRef = useRef<PointerState>({ x: 0, y: 0, on: false });
  const dataRef = useRef<AnalyticsData>({ values, highlight, accent, loss });
  dataRef.current = { values, highlight, accent, loss };
  const reduced = useReducedMotion();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const engine = createAnalyticsEngine(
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
  }, [values, highlight, accent, loss, reduced]);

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
