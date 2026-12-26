/**
 * SOCLE DES MODULES EN PARTICULES — la mécanique commune à `ParticleAgent`,
 * `ParticleGlobe`, `ParticleEquityCurve` et `ParticleAnalytics`.
 *
 * Rien de métier ici : un seul contexte WebGL 1, un programme compilé une fois,
 * des attributs en VBO, une boucle `requestAnimationFrame` qui ne tourne que
 * quand la toile est à l'écran (`IntersectionObserver`), et le respect de
 * `prefers-reduced-motion` (une image fixe, aucune boucle).
 *
 * LA RÈGLE DE RENDU, héritée du composant d'origine : chaque particule est un
 * point `gl.POINTS` dont le fragment shader trace un disque doux
 * (`smoothstep(0.5, 0.25, distance)`) et dont la couleur est **prémultipliée**
 * (`blendFunc(ONE, ONE_MINUS_SRC_ALPHA)`). Aucun bloom, aucun post-traitement :
 * la lumière vient de la superposition des grains et de leur opacité.
 */

import { useSyncExternalStore } from "react";
import { deviceBudget } from "../deviceBudget";

/* ───────────────────────────── Shaders ───────────────────────────── */

/** Le fragment shader commun : un disque doux, prémultiplié, teinté par `vColor`. */
export const PARTICLE_FRAGMENT = `
precision mediump float;
varying float vAlpha;
varying vec3 vColor;

void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.25, d) * vAlpha;
  // Prémultiplié : la couleur porte déjà son alpha.
  gl_FragColor = vec4(vColor * a, a);
}
`;

/** Le préambule GLSL commun aux vertex shaders des modules adaptés. */
export const PARTICLE_VERTEX_PREAMBLE = `
precision highp float;

uniform vec2 uCenter;
uniform vec2 uUnit;
uniform float uDpr;
uniform float uSize;
uniform float uDensity;
uniform float uPx;
uniform float uTime;
uniform vec3 uPointer;   // xy : curseur en unités de forme ; z : présence 0..1
uniform vec3 uAccent;
uniform vec3 uAccentLight;
uniform vec3 uLoss;

varying float vAlpha;
varying vec3 vColor;

float hash(float n) {
  return fract(sin(n * 12.9898) * 43758.5453);
}

// Yaw autour de y, puis pitch autour de x — même rotation que le buste.
vec3 turn(vec3 v, vec2 by) {
  float cy = cos(by.x);
  float sy = sin(by.x);
  float cp = cos(by.y);
  float sp = sin(by.y);
  vec3 a = vec3(cy * v.x + sy * v.z, v.y, -sy * v.x + cy * v.z);
  return vec3(a.x, cp * a.y - sp * a.z, sp * a.y + cp * a.z);
}

// L'ÉCLAIRAGE DE LA DA — un solide noir et brillant : presque éteint là où la
// surface fait face à la caméra, lumineux sur le limbe (rim), avec une clef
// haute à gauche et un rebond doux par le bas. facing < 0 = face cachée.
float glossyLight(vec3 n, vec3 p, float camera) {
  vec3 toCamera = normalize(vec3(-p.xy, camera - p.z));
  float facing = dot(n, toCamera);
  float rim = pow(1.0 - clamp(abs(facing), 0.0, 1.0), 2.4);
  float key = max(dot(n, normalize(vec3(-0.5, 0.8, 0.55))), 0.0);
  float bounce = max(dot(n, normalize(vec3(0.0, -0.85, 0.5))), 0.0);
  float light = 0.07 + 0.45 * key * key + 1.1 * rim + 0.7 * pow(bounce, 3.0);
  light *= mix(0.08, 1.0, smoothstep(-0.2, 0.15, facing));
  return light;
}
`;

/* ───────────────────────────── Couleurs ───────────────────────────── */

/** `#rrggbb` (ou `#rgb`) → triplet 0..1 ; blanc par défaut. */
export function hexToRgb(hex: string): [number, number, number] {
  const raw = hex.trim().replace("#", "");
  const full =
    raw.length === 3
      ? raw
          .split("")
          .map((c) => c + c)
          .join("")
      : raw;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return [1, 1, 1];
  return [
    parseInt(full.slice(0, 2), 16) / 255,
    parseInt(full.slice(2, 4), 16) / 255,
    parseInt(full.slice(4, 6), 16) / 255,
  ];
}

/** Éclaircit une couleur (vers le blanc) — pour le cœur d'un néon. */
export function lighten(rgb: [number, number, number], amount: number): [number, number, number] {
  return [
    rgb[0] + (1 - rgb[0]) * amount,
    rgb[1] + (1 - rgb[1]) * amount,
    rgb[2] + (1 - rgb[2]) * amount,
  ];
}

/* ───────────────────────────── Aléatoire ───────────────────────────── */

export type Rng = () => number;

/** Générateur déterministe (mulberry32) : chaque visite dessine la même forme. */
export function seeded(seed: number): Rng {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Loi normale centrée, écart-type 1 (Box-Muller). */
export function gaussian(rand: Rng): number {
  const u = Math.max(1e-7, rand());
  const v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
export const clamp01 = (x: number) => clamp(x, 0, 1);
export const smooth01 = (x: number) => {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
};

/* ───────────────────────────── Curseur & mouvement ───────────────────────────── */

export interface PointerState {
  /** Position viewport en pixels CSS. */
  x: number;
  y: number;
  on: boolean;
}

export const REDUCED_QUERY = "(prefers-reduced-motion: reduce)";

function subscribeReduced(onChange: () => void) {
  const query = window.matchMedia(REDUCED_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

/** `prefers-reduced-motion` réactif (SSR : false). */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeReduced,
    () => window.matchMedia(REDUCED_QUERY).matches,
    () => false,
  );
}

/* ───────────────────────────── WebGL ───────────────────────────── */

/** Compile un shader ; `null` si la compilation échoue (le composant s'efface). */
export function compileShader(gl: WebGLRenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

export interface ParticleProgram {
  program: WebGLProgram;
  attributes: Record<string, number>;
  uniforms: Record<string, WebGLUniformLocation | null>;
}

/** Lie un programme et résout ses attributs / uniformes par nom. */
export function createProgram(
  gl: WebGLRenderingContext,
  vertexSource: string,
  fragmentSource: string,
  attributeNames: readonly string[],
  uniformNames: readonly string[],
): ParticleProgram | null {
  const vert = compileShader(gl, gl.VERTEX_SHADER, vertexSource);
  const frag = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource);
  const program = gl.createProgram();
  if (!vert || !frag || !program) return null;
  gl.attachShader(program, vert);
  gl.attachShader(program, frag);
  gl.linkProgram(program);
  gl.deleteShader(vert);
  gl.deleteShader(frag);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  const attributes: Record<string, number> = {};
  const uniforms: Record<string, WebGLUniformLocation | null> = {};
  for (const name of attributeNames) attributes[name] = gl.getAttribLocation(program, name);
  for (const name of uniformNames) uniforms[name] = gl.getUniformLocation(program, name);
  return { program, attributes, uniforms };
}

/** Crée un VBO pour un attribut et l'active sur `location`. */
export function attributeBuffer(
  gl: WebGLRenderingContext,
  location: number,
  data: Float32Array,
  usage: number,
  size = 3,
): WebGLBuffer | null {
  if (location < 0) return null;
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, data, usage);
  gl.enableVertexAttribArray(location);
  gl.vertexAttribPointer(location, size, gl.FLOAT, false, 0, 0);
  return buffer;
}

/** Remplace le contenu d'un VBO déjà lié (même taille ou taille différente). */
export function uploadBuffer(
  gl: WebGLRenderingContext,
  buffer: WebGLBuffer | null,
  data: Float32Array,
  usage: number,
) {
  if (!buffer) return;
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, data, usage);
}

/* ───────────────────────────── Boucle de rendu ───────────────────────────── */

export interface RuntimeOptions {
  canvas: HTMLCanvasElement;
  reduced: boolean;
  /** Avance la simulation (ressorts, poids, etc.). Appelé avant `onDraw`. */
  onTick?: (dt: number, time: number) => void;
  /** Dessine l'image au temps `time` (secondes). */
  onDraw: (time: number) => void;
  /** La toile a changé de taille CSS ; met à jour centre / échelle / unité. */
  onResize?: (width: number, height: number, dpr: number) => void;
  /** Le contexte WebGL est perdu : le composant peut retomber sur son repli. */
  onContextLost?: () => void;
}

export interface ParticleRuntime {
  gl: WebGLRenderingContext;
  /** Taille CSS de la toile. */
  width: number;
  height: number;
  dpr: number;
  /** Force une mesure + un dessin (utile en mouvement réduit). */
  refresh(): void;
  /** Redessine une image sans attendre la boucle. */
  draw(): void;
  destroy(): void;
}

/**
 * Ouvre le contexte, cale le buffer de dessin sur la taille CSS × DPR (plafonné
 * à 2), et ne fait tourner la boucle que lorsque la toile est visible.
 */
export function createParticleRuntime({
  canvas,
  reduced,
  onTick,
  onDraw,
  onResize,
  onContextLost,
}: RuntimeOptions): ParticleRuntime | null {
  const gl = canvas.getContext("webgl", {
    alpha: true,
    antialias: false,
    premultipliedAlpha: true,
  });
  if (!gl) return null;

  gl.disable(gl.DEPTH_TEST);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.clearColor(0, 0, 0, 0);

  let width = 0;
  let height = 0;
  let dpr = 1;
  let time = 0;
  let raf = 0;
  let last = 0;
  let dead = false;

  const resize = () => {
    if (dead) return;
    const rect = canvas.getBoundingClientRect();
    width = rect.width;
    height = rect.height;
    // Plafond du budget de l'appareil (2 au mieux, 1,25 sur un poste modeste).
    dpr = Math.min(window.devicePixelRatio || 1, deviceBudget().dprCap);
    const w = Math.max(1, Math.round(width * dpr));
    const h = Math.max(1, Math.round(height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      gl.viewport(0, 0, w, h);
    }
    onResize?.(width, height, dpr);
    if (reduced) onDraw(time);
  };

  const draw = () => {
    if (dead || !width || !height) return;
    onDraw(time);
  };

  const tick = (now: number) => {
    const dt = Math.min(0.033, (now - last) / 1000);
    last = now;
    time += dt;
    onTick?.(dt, time);
    draw();
    raf = requestAnimationFrame(tick);
  };

  const start = () => {
    if (raf || reduced || dead) return;
    last = performance.now();
    raf = requestAnimationFrame(tick);
  };

  const stop = () => {
    cancelAnimationFrame(raf);
    raf = 0;
  };

  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();

  const watcher = new IntersectionObserver(([entry]) => {
    if (entry.isIntersecting) start();
    else stop();
  });
  watcher.observe(canvas);

  const handleLost = (event: Event) => {
    event.preventDefault();
    stop();
    onContextLost?.();
  };
  canvas.addEventListener("webglcontextlost", handleLost);

  return {
    gl,
    get width() {
      return width;
    },
    get height() {
      return height;
    },
    get dpr() {
      return dpr;
    },
    refresh() {
      resize();
      onDraw(time);
    },
    draw,
    destroy() {
      dead = true;
      stop();
      observer.disconnect();
      watcher.disconnect();
      canvas.removeEventListener("webglcontextlost", handleLost);
    },
  };
}

/** Uniformes communs à tous les vertex shaders bâtis sur le préambule. */
export const COMMON_UNIFORMS = [
  "uCenter",
  "uUnit",
  "uDpr",
  "uSize",
  "uDensity",
  "uPx",
  "uTime",
  "uPointer",
  "uAccent",
  "uAccentLight",
  "uLoss",
] as const;
