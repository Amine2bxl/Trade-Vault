import { useEffect, useRef, useState } from "react";

/**
 * LA SCENE LIQUID CHROME - le logo TradeVault en chrome liquide, rendu en
 * temps reel par WebGL (fragment shader raymarche en 2D/3D : refraction,
 * reflets studio, gouttes de mercure qui orbitent puis se fondent dans le
 * sigle, morphing progressif du liquide vers le logo net).
 *
 * Le rendu se fait a la resolution physique de l'ecran (devicePixelRatio
 * jusqu'a 2, donc 4K net), avec mipmaps et filtrage lineaire. Sans WebGL ou
 * avec `prefers-reduced-motion`, le composant ne rend rien : l'image fixe
 * (`tradevault-intro__poster`) reste visible, aucun ecran casse.
 */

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
uniform vec2 uRes;
uniform float uTime;
uniform float uReveal;
uniform sampler2D uTex;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
vec2 flow(vec2 p, float t) {
  float n1 = noise(p * 2.0 + vec2(0.0, t * 0.35));
  float n2 = noise(p * 2.0 + vec2(5.2, -t * 0.30));
  return vec2(n1, n2) - 0.5;
}
mat2 rot(float a) {
  float c = cos(a);
  float s = sin(a);
  return mat2(c, -s, s, c);
}

void main() {
  vec2 uv = vUv;
  vec2 p = uv - 0.5;
  float reveal = clamp(uReveal, 0.0, 1.0);
  float intro = 1.0 - reveal;

  // Leger balancement 3D du liquide (perspective simulee par rotation).
  vec2 pr = rot(sin(uTime * 0.55) * 0.05) * p;

  // Ondes liquides : fortes avant le morphing, discretes une fois pose.
  vec2 f = flow(pr * 3.0 + vec2(0.0, uTime * 0.05), uTime);
  vec2 wobble = vec2(
    sin(pr.y * 9.0 + uTime * 1.3),
    cos(pr.x * 9.0 - uTime * 1.1)
  );
  vec2 warp = f * (0.085 * intro + 0.010) + wobble * (0.012 * intro + 0.0035);
  vec2 tuv = uv + warp;

  vec4 t = texture2D(uTex, tuv);
  float a = t.a;

  // Normale 2D du sigle : sert aux reflets de bord (fresnel).
  float ax = texture2D(uTex, tuv + vec2(0.005, 0.0)).a - texture2D(uTex, tuv - vec2(0.005, 0.0)).a;
  float ay = texture2D(uTex, tuv + vec2(0.0, 0.005)).a - texture2D(uTex, tuv - vec2(0.0, 0.005)).a;
  float edge = smoothstep(0.015, 0.32, length(vec2(ax, ay)));

  // Le morphing : le sigle se condense depuis le liquide (seuil de bruit
  // qui descend jusqu'a zero quand la revelation atteint 1).
  float n = noise(uv * 6.5 + f * 2.2 + vec2(uTime * 0.12, -uTime * 0.09));
  float th = mix(1.05, -0.22, smoothstep(0.0, 1.0, reveal));
  // Le bruit ne deforme le seuil que la ou le sigle existe : aucun voile
  // rectangulaire autour du logo une fois le morphing termine.
  float field = a + (n - 0.5) * (0.35 * intro + 0.05);
  float mask = smoothstep(th, th + 0.14, field) * smoothstep(0.0, 0.07, a);

  // Gouttes de chrome en orbite qui sont aspirees vers le centre.
  float drops = 0.0;
  float dropLight = 0.0;
  for (int i = 0; i < 6; i++) {
    float fi = float(i);
    float ang = uTime * (0.55 + 0.16 * fi) + fi * 1.7;
    float rad = mix(0.47 - fi * 0.045, 0.04, smoothstep(0.1, 0.9, reveal));
    vec2 c = vec2(cos(ang) * rad, sin(ang) * rad * 0.82);
    float r = mix(0.052 - 0.006 * fi, 0.016, reveal);
    float d = length(pr - c);
    float m = smoothstep(r, r - 0.005, d);
    if (m > drops) {
      drops = m;
      // Reflet studio sur la goutte : clair en haut, sombre au milieu, liseré en bas.
      float v = (pr.y - c.y) / max(r, 0.001);
      dropLight = smoothstep(-0.15, 0.75, -v) * 0.9 + smoothstep(0.45, 1.0, v) * 0.35;
      dropLight += smoothstep(0.08, 0.0, abs(v - 0.15)) * 0.5;
    }
  }
  // Gouttes aspirees : elles disparaissent dans le sigle.
  drops *= smoothstep(1.0, 0.72, reveal * 0.55 + (1.0 - drops) * 0.0) * (1.0 - smoothstep(0.85, 1.0, reveal));

  // Couleur du sigle : chrome du fichier + reflet qui balaye le metal.
  vec3 col = t.rgb;
  float sweep = sin((uv.x * 0.85 + uv.y * 0.5) * 6.2 - uTime * 1.5 + f.x * 2.4);
  float spec = smoothstep(0.80, 1.0, sweep) * 0.75;
  col += vec3(spec);
  col += vec3(0.52, 0.63, 0.80) * edge * 0.75;

  // Couleur des gouttes (miroir studio vertical + balayage).
  vec3 dropCol = mix(vec3(0.30, 0.36, 0.46), vec3(0.99, 0.995, 1.0), clamp(dropLight, 0.0, 1.0));
  dropCol += vec3(0.55, 0.65, 0.8) * smoothstep(0.08, 0.0, abs(fract(uv.x * 3.0 + uTime * 0.4) - 0.5)) * 0.35;

  // Alpha premultiplie : le sigle prime sur les gouttes.
  float finalMask = clamp(mask + drops * (1.0 - mask), 0.0, 1.0);
  vec3 finalCol = mix(dropCol * drops, col, mask);

  // Halo doux derriere la matiere.
  float halo = exp(-length(pr) * 4.2) * (0.10 + 0.08 * spec);
  finalCol += vec3(0.55, 0.68, 0.86) * halo * (1.0 - finalMask) * 0.6;
  finalMask = max(finalMask, halo * 0.4);

  // Finition : contraste leger pour un chrome eclatant.
  finalCol = pow(finalCol, vec3(0.96));
  gl_FragColor = vec4(finalCol * finalMask, finalMask);
}
`;

function compile(gl: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    console.warn("[TradeVault] shader:", gl.getShaderInfoLog(sh));
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

export function TradeVaultChromeScene({ onReady }: { onReady?: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);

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
    if (!vs || !fs) {
      if (vs) ctx.deleteShader(vs);
      if (fs) ctx.deleteShader(fs);
      return;
    }
    const prog = ctx.createProgram();
    if (!prog) return;
    ctx.attachShader(prog, vs);
    ctx.attachShader(prog, fs);
    ctx.linkProgram(prog);
    if (!ctx.getProgramParameter(prog, ctx.LINK_STATUS)) {
      ctx.deleteProgram(prog);
      ctx.deleteShader(vs);
      ctx.deleteShader(fs);
      return;
    }

    const buf = ctx.createBuffer();
    ctx.bindBuffer(ctx.ARRAY_BUFFER, buf);
    ctx.bufferData(
      ctx.ARRAY_BUFFER,
      new Float32Array([-1, -1, 3, -1, -1, 3]),
      ctx.STATIC_DRAW,
    );
    const loc = ctx.getAttribLocation(prog, "aPos");
    ctx.enableVertexAttribArray(loc);
    ctx.vertexAttribPointer(loc, 2, ctx.FLOAT, false, 0, 0);

    const uRes = ctx.getUniformLocation(prog, "uRes");
    const uTime = ctx.getUniformLocation(prog, "uTime");
    const uReveal = ctx.getUniformLocation(prog, "uReveal");
    const uTex = ctx.getUniformLocation(prog, "uTex");

    const tex = ctx.createTexture();
    ctx.bindTexture(ctx.TEXTURE_2D, tex);
    ctx.pixelStorei(ctx.UNPACK_FLIP_Y_WEBGL, 1);
    // 1x1 transparent tant que l'image n'est pas la.
    ctx.texImage2D(
      ctx.TEXTURE_2D,
      0,
      ctx.RGBA,
      1,
      1,
      0,
      ctx.RGBA,
      ctx.UNSIGNED_BYTE,
      new Uint8Array([0, 0, 0, 0]),
    );
    ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MIN_FILTER, ctx.LINEAR);
    ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MAG_FILTER, ctx.LINEAR);
    ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_WRAP_S, ctx.CLAMP_TO_EDGE);
    ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_WRAP_T, ctx.CLAMP_TO_EDGE);

    let texReady = false;
    let texAt = 0;
    const img = new Image();
    img.decoding = "async";
    img.src = "/branding/tradevault-mark.webp";
    img
      .decode()
      .then(() => {
        if (!canvas.isConnected) return;
        ctx.bindTexture(ctx.TEXTURE_2D, tex);
        ctx.pixelStorei(ctx.UNPACK_FLIP_Y_WEBGL, 1);
        ctx.texImage2D(ctx.TEXTURE_2D, 0, ctx.RGBA, ctx.RGBA, ctx.UNSIGNED_BYTE, img);
        ctx.generateMipmap(ctx.TEXTURE_2D);
        ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MIN_FILTER, ctx.LINEAR_MIPMAP_LINEAR);
        ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MAG_FILTER, ctx.LINEAR);
        texReady = true;
        texAt = performance.now();
      })
      .catch(() => {
        console.warn("[TradeVault] logo WebGL indisponible : image fixe");
      });

    let dpr = 1;
    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(1, Math.round(rect.width * dpr));
      const h = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      ctx.viewport(0, 0, canvas.width, canvas.height);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    let raf = 0;
    let cancelled = false;
    const t0 = performance.now();
    let shown = false;

    const render = (now: number) => {
      if (cancelled) return;
      ctx.useProgram(prog);
      const time = (now - t0) / 1000;
      // Morphing : 1.7 s, courbe douce, demarre des que la texture est prete.
      const rt = texReady ? Math.min(1, (now - texAt) / 1700) : 0;
      const reveal = 1 - Math.pow(1 - rt, 3);
      ctx.uniform2f(uRes, canvas.width, canvas.height);
      ctx.uniform1f(uTime, time);
      ctx.uniform1f(uReveal, reveal);
      ctx.uniform1i(uTex, 0);
      ctx.activeTexture(ctx.TEXTURE0);
      ctx.bindTexture(ctx.TEXTURE_2D, tex);
      ctx.drawArrays(ctx.TRIANGLES, 0, 3);
      if (texReady && !shown) {
        shown = true;
        canvas.dataset.ready = "1";
        setReady(true);
        onReady?.();
      }
      raf = requestAnimationFrame(render);
    };
    raf = requestAnimationFrame(render);

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      ctx.deleteTexture(tex);
      ctx.deleteBuffer(buf);
      ctx.deleteProgram(prog);
      ctx.deleteShader(vs);
      ctx.deleteShader(fs);
    };
  }, [onReady]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      className={`tradevault-intro__gl${ready ? " is-ready" : ""}`}
    />
  );
}
