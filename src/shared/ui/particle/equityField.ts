/**
 * LA COURBE D'EQUITY EN PARTICULES 3D — WebGL brut, sans dépendance.
 *
 * Le même principe que le mannequin et la Terre : le CPU ne calcule les
 * positions qu'au changement de données ; à chaque image, le GPU ne reçoit
 * qu'une dizaine d'uniformes. Deux populations :
 *   • le RUBAN — la courbe elle-même, dense, épaisse de quelques centièmes en
 *     profondeur : c'est elle qu'on lit ;
 *   • le VOILE — l'aire entre la courbe et le niveau de départ, clairsemée,
 *     plus dense près de la courbe : elle donne le volume sans rien ajouter à
 *     lire.
 *
 * Les VRAIES données du trader, normalisées : aucune valeur inventée, aucune
 * graduation (la courbe exacte, avec ses axes, reste le graphe du tableau).
 * Couleurs : le ruban prend le vert ou le rouge du P&L selon qu'il est
 * au-dessus ou au-dessous du départ, mêlé de blanc ; le voile reste blanc.
 *
 * Le mouvement est sobre (une première version, sur la courbe classique, a
 * été jugée « trop vénère au début ») : à l'arrivée, les grains montent du
 * niveau de départ vers la courbe, de gauche à droite, en 1,8 s ; au
 * changement de période, chaque grain glisse de son ancienne place à la
 * nouvelle. Ensuite : une respiration, une lente vague de lumière qui
 * parcourt le temps, la caméra qui suit le pointeur de quelques degrés.
 */

export interface EquityFieldHandle {
  setData(values: readonly number[]): void;
  /** Taille CSS du canevas. */
  resize(width: number, height: number): void;
  /** Pointeur en pixels CSS relatifs au canevas ; `on` = au-dessus de lui. */
  setPointer(x: number, y: number, on: boolean): void;
  destroy(): void;
}

export interface EquityFieldOptions {
  reduced: boolean;
  /** Couleurs du P&L, en hexadécimal (#rrggbb). */
  up: string;
  down: string;
}

const VERT = `
attribute vec3 aFrom;
attribute vec3 aTo;
attribute vec3 aSeed;
attribute vec3 aInfo; // x : ruban (1) / voile (0) ; y : signe ; z : temps 0..1

uniform float uMorph;
uniform float uTime;
uniform float uYaw;
uniform float uPitch;
uniform float uYHalf;
uniform float uAspect;
uniform float uSize;
uniform float uWave;
uniform vec2 uFit;
uniform vec3 uPointer;

varying float vAlpha;
varying float vTone;
varying float vKind;

const float CAMERA = 3.6;

void main() {
  // Arrivée en escalier de gauche à droite, adoucie.
  float k = clamp(uMorph * 1.45 - aInfo.z * 0.45, 0.0, 1.0);
  k = k * k * (3.0 - 2.0 * k);
  vec3 p = mix(aFrom, aTo, k);
  p.y *= uYHalf;

  // Respiration : chaque grain dérive d'un cheveu autour de sa place.
  p += 0.01 * vec3(
    sin(uTime * 0.7 + aSeed.x * 31.0),
    sin(uTime * 0.9 + aSeed.y * 29.0),
    sin(uTime * 0.6 + aSeed.z * 37.0)
  );

  float cy = cos(uYaw);
  float sy = sin(uYaw);
  p = vec3(cy * p.x + sy * p.z, p.y, -sy * p.x + cy * p.z);
  float cp = cos(uPitch);
  float sp = sin(uPitch);
  p = vec3(p.x, cp * p.y - sp * p.z, sp * p.y + cp * p.z);

  float persp = CAMERA / (CAMERA - p.z);
  vec2 clip = p.xy * persp * uFit;

  // Le pointeur écarte les grains et les allume.
  vec2 away = (clip - uPointer.xy) * vec2(uAspect, 1.0);
  float near = exp(-dot(away, away) * 16.0) * uPointer.z;
  clip += normalize(away + 0.0001) * near * 0.045 * vec2(1.0 / uAspect, 1.0);
  gl_Position = vec4(clip, 0.0, 1.0);

  float ribbon = step(0.5, aInfo.x);
  float depth = clamp((p.z + 0.5) / 1.0, 0.0, 1.0);
  float wave = exp(-pow((aTo.x - uWave) * 2.4, 2.0));
  float light = mix(0.2, 0.92, ribbon) * (0.55 + 0.45 * depth);
  light += wave * mix(0.18, 0.38, ribbon) + near * 0.55;
  light *= 0.8 + 0.2 * sin(uTime * 1.6 + aSeed.x * 47.0);
  light *= k;

  vAlpha = clamp(light, 0.0, 1.0);
  vTone = aInfo.y;
  vKind = ribbon;
  gl_PointSize = max(1.0, uSize * persp * mix(0.6 + 0.5 * aSeed.y, 0.95 + 0.6 * aSeed.y, ribbon));
}
`;

const FRAG = `
precision mediump float;
varying float vAlpha;
varying float vTone;
varying float vKind;
uniform vec3 uUp;
uniform vec3 uDown;

void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.15, d) * vAlpha;
  vec3 tone = vTone > 0.0 ? uUp : uDown;
  // Le ruban porte la couleur du P&L, mêlée de blanc ; le voile reste blanc.
  vec3 col = mix(vec3(1.0), tone, vKind * 0.62);
  gl_FragColor = vec4(col * a, a);
}
`;

/** Nombre de points de la courbe rééchantillonnée. */
const SAMPLES = 180;
/** Demi-largeur du graphe, en unités du monde. */
const HALF_W = 1.7;
/** Part des grains qui dessinent la courbe (le reste fait le voile). */
const RIBBON_SHARE = 0.56;
const ARRIVAL_S = 1.8;
const MORPH_S = 0.9;

function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim());
  if (!m) return [1, 1, 1];
  return [parseInt(m[1], 16) / 255, parseInt(m[2], 16) / 255, parseInt(m[3], 16) / 255];
}

function compile(gl: WebGLRenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  return gl.getShaderParameter(shader, gl.COMPILE_STATUS) ? shader : null;
}

/** Rééchantillonne en `SAMPLES` points, normalisés dans [-1, 1] (départ = 0). */
function normalize(values: readonly number[]) {
  const n = values.length;
  const out = new Float32Array(SAMPLES);
  const signs = new Float32Array(SAMPLES);
  let lo = 0;
  let hi = 0;
  for (const v of values) {
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  const span = hi - lo || 1;
  const toUnit = (v: number) => ((v - lo) / span) * 2 - 1;
  for (let i = 0; i < SAMPLES; i++) {
    const f = n === 1 ? 0 : (i / (SAMPLES - 1)) * (n - 1);
    const a = Math.floor(f);
    const b = Math.min(n - 1, a + 1);
    const v = values[a] + (values[b] - values[a]) * (f - a);
    out[i] = toUnit(v) * 0.92;
    signs[i] = v >= 0 ? 1 : -1;
  }
  return { curve: out, signs, base: toUnit(0) * 0.92 };
}

/** Variable gaussienne (Box-Muller) à partir de deux tirages fixes. */
function gauss(u: number, v: number) {
  return Math.sqrt(-2 * Math.log(Math.max(1e-6, u))) * Math.cos(6.2831853 * v);
}

export function createEquityField(
  canvas: HTMLCanvasElement,
  { reduced, up, down }: EquityFieldOptions,
): EquityFieldHandle | null {
  let gl: WebGLRenderingContext | null = null;
  try {
    gl = canvas.getContext("webgl", {
      alpha: true,
      antialias: false,
      premultipliedAlpha: true,
      powerPreference: "low-power",
    }) as WebGLRenderingContext | null;
  } catch {
    gl = null;
  }
  if (!gl) return null;
  const ctx = gl;

  const vert = compile(ctx, ctx.VERTEX_SHADER, VERT);
  const frag = compile(ctx, ctx.FRAGMENT_SHADER, FRAG);
  const program = ctx.createProgram();
  if (!vert || !frag || !program) return null;
  ctx.attachShader(program, vert);
  ctx.attachShader(program, frag);
  ctx.linkProgram(program);
  if (!ctx.getProgramParameter(program, ctx.LINK_STATUS)) return null;
  ctx.useProgram(program);

  // La densité suit la surface, plafonnée : un bandeau de 1200 × 300 px reçoit
  // ~11 000 grains, un téléphone moitié moins.
  const rect = canvas.getBoundingClientRect();
  const area = Math.max(1, rect.width * rect.height);
  const cap = window.innerWidth < 640 ? 6000 : 12000;
  const count = Math.round(Math.min(cap, Math.max(2500, area * 0.03)));
  const ribbonCount = Math.round(count * RIBBON_SHARE);

  // Tirages FIXES par grain : d'un jeu de données à l'autre, le grain i garde
  // sa place relative — il glisse au lieu de sauter.
  const rand = new Float32Array(count * 6);
  for (let i = 0; i < rand.length; i++) rand[i] = Math.random();

  const from = new Float32Array(count * 3);
  const to = new Float32Array(count * 3);
  const seed = new Float32Array(count * 3);
  const info = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    seed[i * 3] = rand[i * 6 + 3];
    seed[i * 3 + 1] = rand[i * 6 + 4];
    seed[i * 3 + 2] = rand[i * 6 + 5];
  }

  const buffer = (name: string, data: Float32Array, usage: number) => {
    const b = ctx.createBuffer();
    const loc = ctx.getAttribLocation(program, name);
    ctx.bindBuffer(ctx.ARRAY_BUFFER, b);
    ctx.bufferData(ctx.ARRAY_BUFFER, data, usage);
    if (loc >= 0) {
      ctx.enableVertexAttribArray(loc);
      ctx.vertexAttribPointer(loc, 3, ctx.FLOAT, false, 0, 0);
    }
    return b;
  };
  const fromBuf = buffer("aFrom", from, ctx.DYNAMIC_DRAW);
  const toBuf = buffer("aTo", to, ctx.DYNAMIC_DRAW);
  const infoBuf = buffer("aInfo", info, ctx.DYNAMIC_DRAW);
  buffer("aSeed", seed, ctx.STATIC_DRAW);

  const u = (name: string) => ctx.getUniformLocation(program, name);
  const uMorph = u("uMorph");
  const uTime = u("uTime");
  const uYaw = u("uYaw");
  const uPitch = u("uPitch");
  const uYHalf = u("uYHalf");
  const uAspect = u("uAspect");
  const uSize = u("uSize");
  const uWave = u("uWave");
  const uFit = u("uFit");
  const uPointer = u("uPointer");
  ctx.uniform3fv(u("uUp"), hexToRgb(up));
  ctx.uniform3fv(u("uDown"), hexToRgb(down));

  ctx.disable(ctx.DEPTH_TEST);
  ctx.enable(ctx.BLEND);
  ctx.blendFunc(ctx.ONE, ctx.ONE_MINUS_SRC_ALPHA);
  ctx.clearColor(0, 0, 0, 0);

  let hasData = false;
  let morph = 1;
  let morphSpeed = 1 / ARRIVAL_S;
  let time = 0;
  let width = 1;
  let height = 1;
  let dpr = 1;
  let pointerX = 0;
  let pointerY = 0;
  let presence = 0;
  let target = { x: 0, y: 0, on: false };

  const layout = (values: readonly number[]) => {
    const { curve, signs, base } = normalize(values);
    const at = (t: number) => {
      const f = t * (SAMPLES - 1);
      const a = Math.floor(f);
      const b = Math.min(SAMPLES - 1, a + 1);
      return { y: curve[a] + (curve[b] - curve[a]) * (f - a), s: signs[Math.round(f)] };
    };
    const first = !hasData;
    for (let i = 0; i < count; i++) {
      const r = i * 6;
      const ribbon = i < ribbonCount;
      // Le ruban est réparti en strates régulières (pas de trou), le voile
      // au hasard.
      const t = ribbon ? Math.min(1, (i + rand[r]) / ribbonCount) : rand[r];
      const { y, s } = at(t);
      const x = -HALF_W + t * 2 * HALF_W;
      const yy = ribbon
        ? y + gauss(rand[r + 1], rand[r + 2]) * 0.018
        : base + (y - base) * Math.pow(rand[r + 1], 0.55);
      const z = (rand[r + 2] - 0.5) * (ribbon ? 0.22 : 0.36);
      const j = i * 3;
      if (first) {
        // Arrivée : du niveau de départ, à la même abscisse.
        from[j] = x;
        from[j + 1] = base + (rand[r + 4] - 0.5) * 0.06;
        from[j + 2] = z;
      } else {
        // Changement : de la place actuelle (fin de l'animation en cours).
        from[j] = to[j];
        from[j + 1] = to[j + 1];
        from[j + 2] = to[j + 2];
      }
      to[j] = x;
      to[j + 1] = yy;
      to[j + 2] = z;
      info[j] = ribbon ? 1 : 0;
      info[j + 1] = s;
      // Le changement de période glisse d'un bloc ; seule l'arrivée cascade.
      info[j + 2] = first ? t : 0;
    }
    ctx.bindBuffer(ctx.ARRAY_BUFFER, fromBuf);
    ctx.bufferSubData(ctx.ARRAY_BUFFER, 0, from);
    ctx.bindBuffer(ctx.ARRAY_BUFFER, toBuf);
    ctx.bufferSubData(ctx.ARRAY_BUFFER, 0, to);
    ctx.bindBuffer(ctx.ARRAY_BUFFER, infoBuf);
    ctx.bufferSubData(ctx.ARRAY_BUFFER, 0, info);
    morph = reduced ? 1 : 0;
    morphSpeed = 1 / (first ? ARRIVAL_S : MORPH_S);
    hasData = true;
  };

  const draw = () => {
    ctx.clear(ctx.COLOR_BUFFER_BIT);
    if (!hasData) return;
    const aspect = width / height;
    // Le graphe remplit la largeur ; sa hauteur suit le format du bandeau.
    const sx = 1 / (HALF_W + 0.2);
    ctx.uniform2f(uFit, sx, sx * aspect);
    ctx.uniform1f(uYHalf, Math.min(0.8, Math.max(0.22, ((HALF_W + 0.2) / aspect) * 0.8)));
    ctx.uniform1f(uAspect, aspect);
    ctx.uniform1f(uSize, 1.7 * dpr);
    ctx.uniform1f(uMorph, morph);
    ctx.uniform1f(uTime, time);
    ctx.uniform1f(uYaw, -0.3 + Math.sin(time * 0.13) * 0.1 + pointerX * 0.16 * presence);
    ctx.uniform1f(uPitch, 0.16 + Math.sin(time * 0.11) * 0.04 - pointerY * 0.08 * presence);
    ctx.uniform1f(uWave, -HALF_W - 0.4 + ((time * 0.085) % 1) * (2 * HALF_W + 0.8));
    ctx.uniform3f(uPointer, pointerX, pointerY, presence);
    ctx.drawArrays(ctx.POINTS, 0, count);
  };

  let raf = 0;
  let last = 0;
  let visible = true;
  const tick = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    time += dt;
    morph = Math.min(1, morph + dt * morphSpeed);
    const ease = Math.min(1, dt * 6);
    presence += ((target.on ? 1 : 0) - presence) * ease;
    if (target.on) {
      pointerX += (target.x - pointerX) * ease;
      pointerY += (target.y - pointerY) * ease;
    }
    draw();
    raf = requestAnimationFrame(tick);
  };
  const start = () => {
    if (raf || reduced || !visible || document.hidden) return;
    last = performance.now();
    raf = requestAnimationFrame(tick);
  };
  const stop = () => {
    cancelAnimationFrame(raf);
    raf = 0;
  };
  const onVisibility = () => (document.hidden ? stop() : start());
  document.addEventListener("visibilitychange", onVisibility);
  let watcher: IntersectionObserver | null = null;
  if (typeof IntersectionObserver !== "undefined") {
    watcher = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) start();
      else stop();
    });
    watcher.observe(canvas);
  } else {
    start();
  }

  return {
    setData(values) {
      if (values.length < 2) return;
      layout(values);
      if (reduced) draw();
      else start();
    },
    resize(w, h) {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(1, w);
      height = Math.max(1, h);
      const pw = Math.round(width * dpr);
      const ph = Math.round(height * dpr);
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw;
        canvas.height = ph;
        ctx.viewport(0, 0, pw, ph);
      }
      // Sans boucle (mouvement réduit), un redimensionnement vide le canevas.
      if (reduced) draw();
    },
    setPointer(x, y, on) {
      target = { x: (x / width) * 2 - 1, y: 1 - (y / height) * 2, on };
    },
    destroy() {
      stop();
      watcher?.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      // Pas de `loseContext()` : en mode strict, React remonte l'effet sur le
      // MÊME canevas, qui rendrait alors un contexte perdu.
    },
  };
}
