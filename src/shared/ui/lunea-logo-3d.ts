/**
 * LE SYMBOLE LUNEA EN 3D — moteur WebGL pur, sans bibliothèque.
 *
 * Pourquoi un lancer de rayons plutôt qu'une vidéo Blender : une vidéo n'a pas
 * de vrai canal alpha partout (les « bords noirs » de l'ancienne intro), pèse
 * plusieurs centaines de Ko et ne sait ni s'arrêter net ni suivre le chargement.
 * Ici, une seule passe de fragment dessine la scène à la résolution de l'écran :
 *
 *   • un noyau de métal liquide (sphère qui respire, surface à peine ondulée) ;
 *   • deux anneaux chromés emboîtés, chacun tournant sur son propre diamètre
 *     (gyroscope) pendant que leur plan dérive lentement ;
 *   • trois gouttes en orbite, qui rendent la rotation lisible ;
 *   • des pulsions de lumière blanche qui partent du noyau et traversent les
 *     anneaux, et un reflet nacré qui glisse sur le chrome.
 *
 * Le chrome est un pur reflet d'un studio procédural (boîtes à lumière,
 * horizon sombre) : aucune texture à télécharger. La sortie est en alpha
 * PRÉMULTIPLIÉ sur fond transparent — le symbole flotte sur ce qu'il y a
 * derrière lui, sans plaque ni liseré sombre.
 *
 * Coût : la sphère englobante coupe tous les rayons qui ratent le symbole
 * (l'essentiel du cadre), la résolution est plafonnée à 2× et le rendu s'arrête
 * quand l'onglet est caché.
 */

/** Durée de la « construction » du symbole (noyau qui se forme, anneaux qui arrivent). */
export const LUNEA_BUILD_MS = 1500;

export interface LuneaLogoRenderer {
  /** Démarre (ou reprend) l'animation. */
  start(): void;
  /** Met l'animation en pause sans libérer le contexte. */
  stop(): void;
  /** Libère le contexte WebGL et les écouteurs. */
  destroy(): void;
}

export interface LuneaLogoOptions {
  /** Appelé après la première image réellement dessinée. */
  onFirstFrame?: () => void;
  /** Appelé quand la construction est terminée (le symbole est complet). */
  onBuilt?: () => void;
  /** Appelé si le contexte WebGL est perdu : l'appelant montre son repli. */
  onLost?: () => void;
  /** Démarre directement symbole complet (pas de construction). */
  skipBuild?: boolean;
}

const VERT = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

/* Le fragment. GLSL ES 1.0 pour tenir sur WebGL 1 (Safari ancien, Android). */
const FRAG = `
precision highp float;
varying vec2 vUv;

uniform vec2 uRes;
uniform float uTime;
uniform float uPix;      // taille d'un pixel en unités de scène (anticrénelage)
uniform float uCoreS;    // échelle du noyau (construction)
uniform float uRingAS;   // échelle de l'anneau extérieur
uniform float uRingBS;   // échelle de l'anneau intérieur
uniform float uDropS;    // échelle des gouttes
uniform mat3 uRotA;      // monde -> repère de l'anneau A
uniform mat3 uRotB;      // monde -> repère de l'anneau B
uniform vec3 uDrop0;
uniform vec3 uDrop1;
uniform vec3 uDrop2;

const float RA = 0.94;   // rayon de l'anneau extérieur
const float rA = 0.052;  // épaisseur
const float RB = 0.74;
const float rB = 0.046;
const float RC = 0.34;   // noyau
const float RD = 0.042;  // gouttes
const float BOUND = 1.08;

/* pow(x, 2.0) est indéfini pour x < 0 en GLSL (NaN sur certains GPU). */
float sq(float x) { return x * x; }

float sdTorus(vec3 p, float R, float r) {
  vec2 q = vec2(length(p.xz) - R, p.y);
  return length(q) - r;
}

/* Le noyau : une sphère qui respire, à la surface à peine liquide. */
float sdCore(vec3 p) {
  float s = max(uCoreS, 0.0001);
  float wob = sin(p.x * 7.0 + uTime * 1.3) * sin(p.y * 6.0 - uTime * 1.1) * sin(p.z * 7.0 + uTime * 0.9);
  float breathe = 1.0 + 0.04 * sin(uTime * 1.7);
  float morph = 1.0 + 0.03 * sin(uTime * 0.9) * cos(p.x * 4.0 + p.y * 3.0);
  return length(p) - RC * s * breathe * morph + 0.012 * wob * s;
}

/* Identifiant de matière : 0 noyau, 1 anneau A, 2 anneau B, 3 gouttes. */
vec2 map(vec3 p) {
  vec2 res = vec2(sdCore(p), 0.0);
  if (uRingAS > 0.002) {
    float d = sdTorus(uRotA * p, RA * uRingAS, rA * uRingAS);
    if (d < res.x) res = vec2(d, 1.0);
  }
  if (uRingBS > 0.002) {
    float d = sdTorus(uRotB * p, RB * uRingBS, rB * uRingBS);
    if (d < res.x) res = vec2(d, 2.0);
  }
  if (uDropS > 0.002) {
    float r = RD * uDropS;
    float d = min(length(p - uDrop0) - r, min(length(p - uDrop1) - r * 0.8, length(p - uDrop2) - r * 0.65));
    if (d < res.x) res = vec2(d, 3.0);
  }
  return res;
}

vec3 calcNormal(vec3 p) {
  const vec2 k = vec2(1.0, -1.0);
  float e = 0.0009;
  return normalize(
    k.xyy * map(p + k.xyy * e).x +
    k.yyx * map(p + k.yyx * e).x +
    k.yxy * map(p + k.yxy * e).x +
    k.xxx * map(p + k.xxx * e).x
  );
}

/* Le studio que reflète le chrome : horizon sombre, boîtes à lumière, et une
   bande qui tourne lentement — c'est elle qui fait « couler » la lumière. */
vec3 env(vec3 r) {
  float y = r.y;
  /* Un studio presque noir : c'est le contraste noir / blanc qui fait le chrome. */
  vec3 c = mix(vec3(0.0015), vec3(0.05), smoothstep(-0.4, 1.0, y));
  c += vec3(3.2) * exp(-sq((y - 0.8) * 8.0)) * smoothstep(1.0, 0.2, abs(r.x));          // plafonnier
  c += vec3(1.3) * exp(-sq((y - 0.36) * 22.0)) * smoothstep(1.0, 0.3, abs(r.x + 0.2));  // filet fin
  c += vec3(1.7) * exp(-sq((r.x + 0.84) * 9.0)) * smoothstep(0.95, 0.05, abs(y));       // boîte gauche
  c += vec3(1.2) * exp(-sq((r.x - 0.9) * 14.0)) * smoothstep(0.9, 0.1, abs(y - 0.1));   // liseré droit
  c += vec3(0.22) * exp(-sq((y + 0.38) * 16.0));                                         // reflet du sol
  float a = uTime * 0.35;
  vec2 dir = vec2(cos(a), sin(a));
  float band = dot(normalize(r.xz + 0.0001), dir);
  c += vec3(1.3) * exp(-sq((band - 0.94) * 22.0)) * smoothstep(-0.3, 0.4, y + 0.3);
  return c;
}

/* Nacre : une irisation à très faible saturation qui glisse avec le temps. */
vec3 pearl(float x) {
  vec3 h = 0.5 + 0.5 * cos(6.2831 * (x + vec3(0.0, 0.33, 0.67)));
  return mix(vec3(1.0), h, 0.07);
}

void main() {
  vec2 uv = vUv * vec2(uRes.x / uRes.y, 1.0);
  vec3 ro = vec3(0.0, 0.0, 3.1);
  vec3 rd = normalize(vec3(uv * 0.452, -1.0));

  /* Sphère englobante : la plupart des pixels s'arrêtent ici. */
  float b = dot(ro, rd);
  float c = dot(ro, ro) - BOUND * BOUND;
  float h = b * b - c;
  float closest = length(ro - rd * b);          // distance du rayon au centre
  float halo = 0.085 * exp(-closest * closest * 2.6) * uCoreS;
  vec3 glow = vec3(1.0) * halo;
  float glowA = halo;

  /* Pulsion : une onde blanche part du noyau toutes les 2,8 s. */
  float wave = fract(uTime / 2.8) * 1.35;
  float waveFade = 1.0 - smoothstep(0.85, 1.35, wave);

  vec3 surf = vec3(0.0);
  float surfA = 0.0;

  if (h > 0.0) {
    float t = -b - sqrt(h);
    float tEnd = -b + sqrt(h);
    t = max(t, 0.0);
    float minD = 1e9;
    float minT = t;
    vec2 hit = vec2(-1.0);
    for (int i = 0; i < 80; i++) {
      vec3 p = ro + rd * t;
      vec2 m = map(p);
      if (m.x < minD) { minD = m.x; minT = t; }
      if (m.x < 0.0012 * t) { hit = vec2(t, m.y); break; }
      t += m.x * 0.92;
      if (t > tEnd) break;
    }

    if (hit.x > 0.0) {
      vec3 p = ro + rd * hit.x;
      vec3 n = calcNormal(p);
      vec3 r = reflect(rd, n);
      float ndv = max(dot(n, -rd), 0.0);
      float fres = pow(1.0 - ndv, 4.0);
      vec3 col = env(r);
      col *= mix(0.6, 1.0, fres);
      col += fres * 0.1;
      col *= pearl(dot(n, vec3(0.3, 0.6, 0.2)) * 0.6 + uTime * 0.05);
      col *= vec3(0.95, 0.97, 1.0);                     // chrome froid
      if (hit.y < 0.5) {
        /* Le noyau couve une lumière intérieure qui respire. */
        col += vec3(0.09) * pow(ndv, 4.0) * (0.5 + 0.5 * sin(uTime * 1.7));
      }
      float rr = length(p);
      col += vec3(1.3) * exp(-sq((rr - wave) * 11.0)) * waveFade;
      surf = col;
      surfA = 1.0;
    } else {
      /* Anticrénelage de silhouette : un rayon qui frôle la surface prend la
         lumière de rasance du chrome (blanche), en couverture partielle. */
      float cover = 1.0 - smoothstep(0.0, uPix * minT * 1.6, minD);
      surf = vec3(0.6) + vec3(0.4) * exp(-sq((length(ro + rd * minT) - wave) * 11.0)) * waveFade;
      surfA = cover;
    }
  }

  /* Tonalité douce et gamma approché, puis composition prémultipliée. */
  surf = surf / (1.0 + surf * 0.55);
  surf = pow(surf, vec3(0.4545));
  vec3 rgb = surf * surfA + glow * (1.0 - surfA);
  float a = surfA + glowA * (1.0 - surfA);
  gl_FragColor = vec4(rgb, a);
}
`;

/* ───────────── Matrices (colonne d'abord, comme GLSL) ───────────── */

type M3 = [number, number, number, number, number, number, number, number, number];

function mul(a: M3, b: M3): M3 {
  const o = new Array(9).fill(0) as M3;
  for (let c = 0; c < 3; c++)
    for (let r = 0; r < 3; r++)
      o[c * 3 + r] = a[r] * b[c * 3] + a[3 + r] * b[c * 3 + 1] + a[6 + r] * b[c * 3 + 2];
  return o;
}
const rx = (t: number): M3 => {
  const c = Math.cos(t);
  const s = Math.sin(t);
  return [1, 0, 0, 0, c, s, 0, -s, c];
};
const ry = (t: number): M3 => {
  const c = Math.cos(t);
  const s = Math.sin(t);
  return [c, 0, -s, 0, 1, 0, s, 0, c];
};
const rz = (t: number): M3 => {
  const c = Math.cos(t);
  const s = Math.sin(t);
  return [c, s, 0, -s, c, 0, 0, 0, 1];
};
const transpose = (m: M3): M3 => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
const apply = (m: M3, v: [number, number, number]): [number, number, number] => [
  m[0] * v[0] + m[3] * v[1] + m[6] * v[2],
  m[1] * v[0] + m[4] * v[1] + m[7] * v[2],
  m[2] * v[0] + m[5] * v[1] + m[8] * v[2],
];

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const easeOutCubic = (x: number) => 1 - Math.pow(1 - x, 3);
/* Le noyau se forme comme une goutte : léger dépassement puis stabilisation. */
const easeOutBack = (x: number) => {
  const c1 = 1.5;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
};

/**
 * L'orientation des anneaux à l'instant `t` (secondes).
 *
 * Pose de départ = celle du symbole 2D : ellipses inclinées à −28° et +42°.
 * Chaque anneau tourne ensuite sur son propre diamètre (le grand axe de son
 * ellipse), à des vitesses différentes et en sens opposés, pendant que son
 * plan dérive lentement : on lit un gyroscope, jamais deux fois la même image.
 */
function ringPose(t: number, spinIn: number) {
  const deg = Math.PI / 180;
  const worldA = mul(
    rz(-28 * deg + Math.sin(t * 0.21) * 10 * deg),
    mul(rx(26 * deg + t * 0.85 + spinIn), ry(t * 1.25)),
  );
  const worldB = mul(
    rz(42 * deg + Math.sin(t * 0.17 + 1.3) * 12 * deg),
    mul(rx(36 * deg - t * 0.62 - spinIn * 0.8), ry(-t * 0.95)),
  );
  return { worldA, worldB };
}

/** Crée le rendu sur `canvas`. Retourne `null` si WebGL n'est pas disponible. */
export function createLuneaLogoRenderer(
  canvas: HTMLCanvasElement,
  options: LuneaLogoOptions = {},
): LuneaLogoRenderer | null {
  const gl = canvas.getContext("webgl", {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: "high-performance",
    preserveDrawingBuffer: false,
  });
  if (!gl) return null;

  const compile = (type: number, src: string) => {
    const s = gl.createShader(type);
    if (!s) return null;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      gl.deleteShader(s);
      return null;
    }
    return s;
  };
  const vs = compile(gl.VERTEX_SHADER, VERT);
  const fs = compile(gl.FRAGMENT_SHADER, FRAG);
  const prog = gl.createProgram();
  if (!vs || !fs || !prog) return null;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);

  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, "aPos");
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

  const u = (name: string) => gl.getUniformLocation(prog, name);
  const U = {
    res: u("uRes"),
    time: u("uTime"),
    pix: u("uPix"),
    coreS: u("uCoreS"),
    ringAS: u("uRingAS"),
    ringBS: u("uRingBS"),
    dropS: u("uDropS"),
    rotA: u("uRotA"),
    rotB: u("uRotB"),
    d0: u("uDrop0"),
    d1: u("uDrop1"),
    d2: u("uDrop2"),
  };

  gl.clearColor(0, 0, 0, 0);

  let raf = 0;
  let running = false;
  let firstFrame = false;
  let built = false;
  let destroyed = false;
  /* L'horloge part de la création : la construction se joue une fois, puis le
     symbole vit en boucle sans jamais « revenir » au début. */
  const t0 = performance.now() - (options.skipBuild ? LUNEA_BUILD_MS : 0);

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    gl.viewport(0, 0, canvas.width, canvas.height);
  };

  const frame = (now: number) => {
    if (!running || destroyed) return;
    raf = requestAnimationFrame(frame);
    resize();
    const ms = now - t0;
    const t = ms / 1000;
    const k = clamp01(ms / LUNEA_BUILD_MS);

    /* La construction, en trois temps qui se chevauchent. */
    const core = easeOutBack(clamp01(k / 0.5));
    const ringA = easeOutCubic(clamp01((k - 0.18) / 0.62));
    const ringB = easeOutCubic(clamp01((k - 0.3) / 0.6));
    const drops = easeOutCubic(clamp01((k - 0.62) / 0.38));
    /* Les anneaux arrivent en tournant vite, puis ralentissent jusqu'au régime
       de croisière : pas de coupure entre l'entrée et la boucle. */
    const spinIn = Math.pow(1 - ringA, 2) * 3.2;

    const { worldA, worldB } = ringPose(t, spinIn);
    const dA = 0.94 * ringA * (1 + 0.035 * Math.sin(t * 2.3));
    const dB = 0.74 * ringB * (1 + 0.03 * Math.sin(t * 1.9 + 1.1));
    const pA = t * 1.1;
    const pB = -t * 0.85 + 2.1;
    const drop0 = apply(worldA, [dA * Math.cos(pA), 0, dA * Math.sin(pA)]);
    const drop1 = apply(worldB, [dB * Math.cos(pB), 0, dB * Math.sin(pB)]);
    const drop2 = apply(worldA, [dA * Math.cos(pA + 3.3), 0, dA * Math.sin(pA + 3.3)]);

    gl.uniform2f(U.res, canvas.width, canvas.height);
    gl.uniform1f(U.time, t);
    gl.uniform1f(U.pix, (2 * 0.452) / canvas.height);
    gl.uniform1f(U.coreS, core);
    gl.uniform1f(U.ringAS, ringA);
    gl.uniform1f(U.ringBS, ringB);
    gl.uniform1f(U.dropS, drops);
    gl.uniformMatrix3fv(U.rotA, false, transpose(worldA));
    gl.uniformMatrix3fv(U.rotB, false, transpose(worldB));
    gl.uniform3f(U.d0, drop0[0], drop0[1], drop0[2]);
    gl.uniform3f(U.d1, drop1[0], drop1[1], drop1[2]);
    gl.uniform3f(U.d2, drop2[0], drop2[1], drop2[2]);

    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    if (!firstFrame) {
      firstFrame = true;
      options.onFirstFrame?.();
    }
    if (!built && k >= 1) {
      built = true;
      options.onBuilt?.();
    }
  };

  const onVisibility = () => {
    if (document.hidden) cancelAnimationFrame(raf);
    else if (running) raf = requestAnimationFrame(frame);
  };
  const onLost = (e: Event) => {
    e.preventDefault();
    running = false;
    cancelAnimationFrame(raf);
    options.onLost?.();
  };
  document.addEventListener("visibilitychange", onVisibility);
  canvas.addEventListener("webglcontextlost", onLost);

  return {
    start() {
      if (running || destroyed) return;
      running = true;
      raf = requestAnimationFrame(frame);
    },
    stop() {
      running = false;
      cancelAnimationFrame(raf);
    },
    destroy() {
      destroyed = true;
      running = false;
      cancelAnimationFrame(raf);
      document.removeEventListener("visibilitychange", onVisibility);
      canvas.removeEventListener("webglcontextlost", onLost);
      gl.deleteProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      gl.deleteBuffer(buf);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
