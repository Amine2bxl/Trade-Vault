import { useEffect, useRef } from "react";

/**
 * LA MATIÈRE DE L'INTRO — le sigle TradeVault en métal liquide, rendu en 3D
 * par WebGL (lancer de rayons sur un champ de gouttes fusionnées).
 *
 * Fixe, sans zoom ni caméra mobile : la scène occupe exactement la boîte du
 * sigle vectoriel qui se pose par-dessus (`LoadingScreen`, même `viewBox`).
 * Les gouttes arrivent de leur position dispersée vers les morceaux du T, du V
 * et des trois barres, fusionnent, s'aplatissent, puis s'effacent pendant que
 * le sigle net apparaît — même place, même taille.
 *
 * Le rendu suit `startedAt` (horloge absolue) : un remontage du composant ne
 * redémarre jamais l'animation. Sans WebGL ou sous mouvement réduit, rien
 * n'est dessiné : le sigle vectoriel reste, net.
 */

export const LIQUID_MORPH_MS = 1500;
export const LIQUID_TOTAL_MS = 1800;

const VERT = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const FRAG = `
precision highp float;
varying vec2 vUv;
uniform float uTime;
uniform float uMerge;
uniform float uFlat;

float smin(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}

// Une goutte : part de \`start\`, rejoint sa place sur le sigle \`target\`.
float blob(vec3 p, vec2 start, vec2 target, float r0, float r1, float stag) {
  float m = smoothstep(0.0, 1.0, clamp(uMerge * 1.35 - stag * 0.045, 0.0, 1.0));
  vec2 c = mix(start, target, m);
  c += vec2(sin(uTime * 1.1 + stag * 9.0), cos(uTime * 0.9 + stag * 7.0)) * 0.012 * (1.0 - m);
  float r = mix(r0, r1, m);
  float zs = mix(0.85, 0.20, uFlat);
  vec3 q = p - vec3(c, 0.0);
  q.z /= zs;
  return (length(q) - r) * zs;
}

float map(vec3 p) {
  float k = mix(0.20, 0.085, uFlat);
  float d = blob(p, vec2(-0.55, 0.15), vec2(-0.54, 0.48), 0.13, 0.155, 0.0);
  d = smin(d, blob(p, vec2( 0.05, 0.55), vec2(-0.04, 0.48), 0.12, 0.155, 1.0), k);
  d = smin(d, blob(p, vec2(-0.45,-0.25), vec2(-0.29, 0.29), 0.13, 0.140, 2.0), k);
  d = smin(d, blob(p, vec2(-0.05, 0.25), vec2(-0.06, 0.04), 0.12, 0.140, 3.0), k);
  d = smin(d, blob(p, vec2( 0.25,-0.55), vec2( 0.15,-0.46), 0.13, 0.150, 4.0), k);
  d = smin(d, blob(p, vec2( 0.50,-0.20), vec2( 0.35, 0.08), 0.12, 0.140, 5.0), k);
  d = smin(d, blob(p, vec2( 0.42, 0.50), vec2( 0.69, 0.50), 0.13, 0.155, 6.0), k);
  d = smin(d, blob(p, vec2(-0.68, 0.28), vec2(-0.24,-0.25), 0.10, 0.105, 7.0), k);
  d = smin(d, blob(p, vec2(-0.15,-0.52), vec2(-0.47,-0.375),0.09, 0.095, 8.0), k);
  d = smin(d, blob(p, vec2( 0.70, 0.05), vec2(-0.67,-0.50), 0.08, 0.085, 9.0), k);
  return d;
}

vec3 shade(vec3 p, vec3 n) {
  vec3 v = normalize(vec3(0.0, 0.0, 3.0) - p);
  float fres = pow(1.0 - max(dot(n, v), 0.0), 3.0);
  vec3 r = reflect(-v, n);
  // Studio : sol sombre, ciel vert, boîte à lumière blanche en haut.
  float sky = smoothstep(-0.6, 0.9, r.y);
  vec3 env = mix(vec3(0.05, 0.17, 0.12), vec3(0.50, 0.97, 0.78), sky);
  env += vec3(1.0) * smoothstep(0.5, 0.95, r.y) * 0.95;
  env += vec3(0.30, 0.85, 0.60) * smoothstep(0.4, 0.0, abs(r.x - 0.3)) * 0.25;
  // Matière : émeraude profonde, éclaircie vers le haut.
  vec3 base = mix(vec3(0.05, 0.33, 0.21), vec3(0.26, 0.95, 0.62), smoothstep(-0.5, 0.8, n.y * 0.5 + 0.5));
  vec3 col = mix(base, env, 0.55 + 0.35 * fres);
  // Lumière clé + reflet large + contre-jour.
  vec3 L = normalize(vec3(-0.55, 0.75, 0.65));
  col += vec3(1.0) * pow(max(dot(n, normalize(L + v)), 0.0), 90.0) * 0.95;
  col += vec3(0.72, 1.0, 0.88) * pow(max(dot(n, normalize(L + v)), 0.0), 14.0) * 0.22;
  vec3 L2 = normalize(vec3(0.6, -0.35, 0.7));
  col += vec3(0.6, 1.0, 0.85) * pow(max(dot(n, normalize(L2 + v)), 0.0), 40.0) * 0.30;
  col += vec3(0.45, 1.0, 0.8) * fres * 0.32;
  col += base * 0.14;
  return col;
}

void main() {
  vec2 p = vUv * 2.0 - 1.0;
  vec3 ro = vec3(0.0, 0.0, 3.0);
  vec3 rd = normalize(vec3(p, -3.0));
  float t = 0.0;
  float hit = 0.0;
  for (int i = 0; i < 110; i++) {
    float d = map(ro + rd * t);
    if (d < 0.0015) { hit = 1.0; break; }
    t += d;
    if (t > 6.0) break;
  }
  if (hit < 0.5) {
    gl_FragColor = vec4(0.0);
    return;
  }
  vec3 pos = ro + rd * t;
  vec2 e = vec2(0.002, 0.0);
  vec3 n = normalize(vec3(
    map(pos + e.xyy) - map(pos - e.xyy),
    map(pos + e.yxy) - map(pos - e.yxy),
    map(pos + e.yyx) - map(pos - e.yyx)
  ));
  vec3 col = shade(pos, n);
  gl_FragColor = vec4(col, 1.0);
}
`;

function compile(gl: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    console.warn("[TradeVault] shader d'intro :", gl.getShaderInfoLog(sh));
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

const smoothstep01 = (x: number) => {
  const v = Math.min(1, Math.max(0, x));
  return v * v * (3 - 2 * v);
};

export function IntroLiquidMark({ startedAt }: { startedAt: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    let gl: WebGLRenderingContext | null = null;
    try {
      gl = canvas.getContext("webgl", {
        alpha: true,
        antialias: true,
        premultipliedAlpha: true,
        powerPreference: "high-performance",
      }) as WebGLRenderingContext | null;
    } catch {
      gl = null;
    }
    if (!gl) return;
    const ctx = gl;

    const vs = compile(ctx, ctx.VERTEX_SHADER, VERT);
    const fs = compile(ctx, ctx.FRAGMENT_SHADER, FRAG);
    if (!vs || !fs) return;
    const prog = ctx.createProgram();
    if (!prog) return;
    ctx.attachShader(prog, vs);
    ctx.attachShader(prog, fs);
    ctx.linkProgram(prog);
    if (!ctx.getProgramParameter(prog, ctx.LINK_STATUS)) {
      console.warn("[TradeVault] programme d'intro :", ctx.getProgramInfoLog(prog));
      return;
    }
    ctx.useProgram(prog);

    const buf = ctx.createBuffer();
    ctx.bindBuffer(ctx.ARRAY_BUFFER, buf);
    ctx.bufferData(ctx.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), ctx.STATIC_DRAW);
    const aPos = ctx.getAttribLocation(prog, "aPos");
    ctx.enableVertexAttribArray(aPos);
    ctx.vertexAttribPointer(aPos, 2, ctx.FLOAT, false, 0, 0);

    const uTime = ctx.getUniformLocation(prog, "uTime");
    const uMerge = ctx.getUniformLocation(prog, "uMerge");
    const uFlat = ctx.getUniformLocation(prog, "uFlat");

    // Résolution physique de l'écran (doublée au plus), plafonnée : la scène
    // reste nette sur un écran 4K sans coûter un rendu 4K plein cadre.
    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      const side = Math.min(900, Math.max(1, Math.round(Math.max(rect.width, rect.height) * dpr)));
      if (canvas.width !== side || canvas.height !== side) {
        canvas.width = side;
        canvas.height = side;
      }
      ctx.viewport(0, 0, canvas.width, canvas.height);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    let raf = 0;
    let cancelled = false;
    const render = (now: number) => {
      if (cancelled) return;
      const elapsed = Math.max(0, now - startedAt);
      const merge = Math.min(1, elapsed / LIQUID_MORPH_MS);
      // Fonte du canevas sur le dernier tiers : le sigle vectoriel apparaît
      // (même horloge, `tv-intro-logo-in`) pendant que le liquide s'efface.
      const fade = Math.min(1, Math.max(0, (elapsed / LIQUID_TOTAL_MS - 0.64) / 0.36));
      canvas.style.opacity = String(1 - smoothstep01(fade));
      ctx.uniform1f(uTime, elapsed / 1000);
      ctx.uniform1f(uMerge, merge);
      ctx.uniform1f(uFlat, smoothstep01((merge - 0.3) / 0.7));
      ctx.drawArrays(ctx.TRIANGLES, 0, 3);
      if (elapsed < LIQUID_TOTAL_MS + 120) {
        raf = requestAnimationFrame(render);
      } else {
        // Le sigle vectoriel a pris le relais : plus aucun rendu.
        canvas.style.opacity = "0";
      }
    };
    raf = requestAnimationFrame(render);

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      ctx.deleteBuffer(buf);
      ctx.deleteProgram(prog);
      ctx.deleteShader(vs);
      ctx.deleteShader(fs);
    };
  }, [startedAt]);

  return <canvas ref={canvasRef} aria-hidden className="tv-intro__liquid" />;
}
