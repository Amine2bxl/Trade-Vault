import { isLand, LAND_RINGS } from "./worldLand";

/**
 * LUNEA — LA TERRE 3D (WebGL2, sans dépendance).
 *
 * Une sphère éclairée par un fragment shader : texture équirectangulaire
 * dessinée une seule fois (océan presque noir, terres en points blancs et
 * argent, méridiens fins), terminateur doux, reflet spéculaire sur l'océan et
 * liseré d'atmosphère blanc — noir et blanc depuis le 2026-12-20. La caméra
 * est orthographique : la rotation (lacet + inclinaison) vient du globe, qui
 * gère le geste.
 */

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;

export interface EarthHandle {
  resize(): void;
  render(yaw: number, tilt: number, timeMs: number, reduce: boolean): void;
  dispose(): void;
}

const VERT = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec2 aUv;
uniform mat3 uRot;
uniform vec2 uFit;
out vec3 vN;
out vec2 vUv;
void main() {
  vec3 p = uRot * aPos;
  vN = p;
  vUv = aUv;
  gl_Position = vec4(p.xy * uFit * 0.985, 0.0, 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;
in vec3 vN;
in vec2 vUv;
uniform sampler2D uMap;
uniform vec3 uLight;
out vec4 outColor;
void main() {
  vec3 n = normalize(vN);
  // Caméra orthographique tournée vers −z : seul l'hémisphère z > 0 est vu.
  // Sans ce rejet (ni profondeur ni élimination des faces), l'hémisphère
  // arrière se peignait par-dessus et son liseré remplissait tout le disque
  // d'un bleu pâle.
  if (n.z < 0.0) discard;
  vec3 l = normalize(uLight);
  float ndl = dot(n, l);
  float day = smoothstep(-0.38, 0.58, ndl);
  vec3 tex = texture(uMap, vUv).rgb;
  vec3 col = tex * (0.20 + 1.02 * day);
  col += vec3(0.2, 0.21, 0.23) * tex * (0.32 * (1.0 - day));
  float rim = pow(1.0 - clamp(n.z, 0.0, 1.0), 3.1);
  col += vec3(0.86, 0.88, 0.92) * rim * (0.36 + 0.5 * day);
  vec3 h = normalize(l + vec3(0.0, 0.0, 1.0));
  float spec = pow(max(dot(n, h), 0.0), 46.0);
  col += vec3(0.92, 0.93, 0.95) * spec * 0.3;
  outColor = vec4(col, 1.0);
}`;

function hash(x: number, y: number): number {
  const s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return s - Math.floor(s);
}

let cachedMap: HTMLCanvasElement | null = null;

/** La carte du monde : océan presque noir, terres en points, grille fine. */
function buildMap(): HTMLCanvasElement {
  if (cachedMap) return cachedMap;
  const W = 1024;
  const H = 512;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d")!;
  const gx = (lon: number) => ((lon + 180) / 360) * W;
  const gy = (lat: number) => ((90 - lat) / 180) * H;

  const ocean = ctx.createLinearGradient(0, 0, 0, H);
  ocean.addColorStop(0, "#0b0c0e");
  ocean.addColorStop(0.5, "#08090a");
  ocean.addColorStop(1, "#0c0d0f");
  ctx.fillStyle = ocean;
  ctx.fillRect(0, 0, W, H);

  // Méridiens et parallèles : un fil blanc, presque invisible.
  ctx.strokeStyle = "rgba(255,255,255,0.08)";
  ctx.lineWidth = 1;
  for (let lon = -180; lon <= 180; lon += 30) {
    const x = gx(lon);
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
    ctx.stroke();
  }
  for (let lat = -60; lat <= 60; lat += 30) {
    const y = gy(lat);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }

  // Les côtes, trait d'argent très discret.
  ctx.strokeStyle = "rgba(231,233,237,0.24)";
  ctx.lineWidth = 0.8;
  for (const ring of LAND_RINGS) {
    ctx.beginPath();
    let prev: number | null = null;
    for (let i = 0; i < ring.length; i += 2) {
      const lon = ring[i];
      const lat = ring[i + 1];
      const jump = prev !== null && Math.abs(lon - prev) > 180;
      if (i === 0 || jump) ctx.moveTo(gx(lon), gy(lat));
      else ctx.lineTo(gx(lon), gy(lat));
      prev = lon;
    }
    ctx.stroke();
  }

  // Les terres : une trame de points blancs, ~26 % plus lumineux — le relief
  // se lit par la densité de lumière, sans couleur.
  const step = 1.3;
  let row = 0;
  for (let lat = -58; lat <= 82; lat += step, row++) {
    const cos = Math.max(0.22, Math.cos(lat * DEG));
    const dLon = step / cos;
    const start = -180 + (row % 2 ? dLon / 2 : 0);
    for (let lon = start; lon < 180; lon += dLon) {
      const jLat = lat + (hash(lon, lat) - 0.5) * step * 0.5;
      const jLon = lon + (hash(lon + 17.3, lat - 5.1) - 0.5) * dLon * 0.5;
      if (!isLand(jLon, jLat)) continue;
      const h = hash(jLon * 0.71, jLat * 1.37);
      const cool = h > 0.74;
      ctx.fillStyle = cool
        ? `rgba(255,255,255,${(0.55 + h * 0.4).toFixed(2)})`
        : `rgba(224,229,234,${(0.34 + h * 0.42).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(gx(jLon), gy(jLat), 1.15 + h * 0.75, 0, TAU);
      ctx.fill();
    }
  }
  cachedMap = c;
  return c;
}

function compile(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader | null {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

/** Construit la sphère (positions + UV) et ses indices. */
function buildSphere(latStep: number, lonStep: number) {
  const verts: number[] = [];
  const idx: number[] = [];
  const rows = Math.round(180 / latStep) + 1;
  const cols = Math.round(360 / lonStep) + 1;
  for (let r = 0; r < rows; r++) {
    const lat = 90 - r * latStep;
    const la = lat * DEG;
    const cl = Math.cos(la);
    for (let c = 0; c < cols; c++) {
      const lon = -180 + c * lonStep;
      const lo = lon * DEG;
      verts.push(
        cl * Math.sin(lo),
        Math.sin(la),
        cl * Math.cos(lo),
        c / (cols - 1),
        r / (rows - 1),
      );
    }
  }
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c;
      const b = a + 1;
      const d = a + cols;
      const e = d + 1;
      idx.push(a, d, b, b, d, e);
    }
  }
  return { verts: new Float32Array(verts), idx: new Uint16Array(idx) };
}

export function createEarth(canvas: HTMLCanvasElement): EarthHandle | null {
  let gl: WebGL2RenderingContext | null = null;
  try {
    gl = canvas.getContext("webgl2", {
      alpha: true,
      antialias: true,
      premultipliedAlpha: true,
      powerPreference: "low-power",
    });
  } catch {
    gl = null;
  }
  if (!gl) return null;
  const ctx = gl;

  const vs = compile(ctx, ctx.VERTEX_SHADER, VERT);
  const fs = compile(ctx, ctx.FRAGMENT_SHADER, FRAG);
  if (!vs || !fs) return null;
  const prog = ctx.createProgram();
  if (!prog) return null;
  ctx.attachShader(prog, vs);
  ctx.attachShader(prog, fs);
  ctx.linkProgram(prog);
  if (!ctx.getProgramParameter(prog, ctx.LINK_STATUS)) return null;

  const uRot = ctx.getUniformLocation(prog, "uRot");
  const uFit = ctx.getUniformLocation(prog, "uFit");
  const uLight = ctx.getUniformLocation(prog, "uLight");
  const uMap = ctx.getUniformLocation(prog, "uMap");

  const { verts, idx } = buildSphere(3, 3);
  const vbo = ctx.createBuffer();
  ctx.bindBuffer(ctx.ARRAY_BUFFER, vbo);
  ctx.bufferData(ctx.ARRAY_BUFFER, verts, ctx.STATIC_DRAW);
  const ibo = ctx.createBuffer();
  ctx.bindBuffer(ctx.ELEMENT_ARRAY_BUFFER, ibo);
  ctx.bufferData(ctx.ELEMENT_ARRAY_BUFFER, idx, ctx.STATIC_DRAW);
  const stride = 5 * 4;
  ctx.enableVertexAttribArray(0);
  ctx.vertexAttribPointer(0, 3, ctx.FLOAT, false, stride, 0);
  ctx.enableVertexAttribArray(1);
  ctx.vertexAttribPointer(1, 2, ctx.FLOAT, false, stride, 3 * 4);

  const tex = ctx.createTexture();
  ctx.bindTexture(ctx.TEXTURE_2D, tex);
  ctx.pixelStorei(ctx.UNPACK_FLIP_Y_WEBGL, true);
  ctx.texImage2D(ctx.TEXTURE_2D, 0, ctx.RGBA, ctx.RGBA, ctx.UNSIGNED_BYTE, buildMap());
  ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_WRAP_S, ctx.REPEAT);
  ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_WRAP_T, ctx.CLAMP_TO_EDGE);
  ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MIN_FILTER, ctx.LINEAR);
  ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MAG_FILTER, ctx.LINEAR);

  ctx.useProgram(prog);
  ctx.disable(ctx.DEPTH_TEST);
  ctx.disable(ctx.CULL_FACE);
  ctx.clearColor(0, 0, 0, 0);

  let w = 1;
  let h = 1;

  const resize = () => {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = Math.max(1, rect.width);
    h = Math.max(1, rect.height);
    const pw = Math.max(1, Math.round(w * dpr));
    const ph = Math.max(1, Math.round(h * dpr));
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
    ctx.viewport(0, 0, pw, ph);
  };

  const render = (yaw: number, tilt: number, _timeMs: number, _reduce: boolean) => {
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    const ct = Math.cos(tilt);
    const st = Math.sin(tilt);
    // R = Rx(tilt) * Ry(yaw), colonnes en ordre column-major.
    const rot = new Float32Array([cy, st * sy, -ct * sy, 0, ct, st, sy, -st * cy, ct * cy]);
    ctx.clear(ctx.COLOR_BUFFER_BIT);
    ctx.useProgram(prog);
    ctx.activeTexture(ctx.TEXTURE0);
    ctx.bindTexture(ctx.TEXTURE_2D, tex);
    ctx.uniform1i(uMap, 0);
    const aspect = w / h;
    const fx = aspect >= 1 ? 1 / aspect : 1;
    const fy = aspect >= 1 ? 1 : aspect;
    ctx.uniform2f(uFit, fx, fy);
    ctx.uniformMatrix3fv(uRot, false, rot);
    ctx.uniform3f(uLight, -0.48, 0.36, 0.8);
    ctx.bindBuffer(ctx.ARRAY_BUFFER, vbo);
    ctx.bindBuffer(ctx.ELEMENT_ARRAY_BUFFER, ibo);
    ctx.enableVertexAttribArray(0);
    ctx.enableVertexAttribArray(1);
    ctx.vertexAttribPointer(0, 3, ctx.FLOAT, false, stride, 0);
    ctx.vertexAttribPointer(1, 2, ctx.FLOAT, false, stride, 3 * 4);
    ctx.drawElements(ctx.TRIANGLES, idx.length, ctx.UNSIGNED_SHORT, 0);
  };

  const dispose = () => {
    ctx.deleteBuffer(vbo);
    ctx.deleteBuffer(ibo);
    ctx.deleteTexture(tex);
    ctx.deleteProgram(prog);
    ctx.deleteShader(vs);
    ctx.deleteShader(fs);
  };

  resize();
  return { resize, render, dispose };
}
