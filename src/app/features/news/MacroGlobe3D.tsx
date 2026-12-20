import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { pointFor, type RegionStat } from "./macroRegions";
import { createEarth, type EarthHandle } from "./earth3d";
import MacroGlobe from "./MacroGlobe";

interface MacroGlobe3DProps {
  stats: RegionStat[];
  selected: Set<string>;
  /** Devises des prochaines publications, dans l'ordre. */
  flow: string[];
  /** Devise de la news à suivre : le globe vole vers sa place. */
  focus: string | null;
  label: string;
  onSelect: (currency: string) => void;
}

interface Marker {
  currency: string;
  x: number;
  y: number;
  r: number;
}

type Vec3 = [number, number, number];

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const LAT_LIMIT = 0.95;
const FLY_EASE_MS = 240;
const SPIN_SPEED = 0.00005;
const ARC_STEPS = 46;

function toVec(lat: number, lon: number): Vec3 {
  const la = lat * DEG;
  const lo = lon * DEG;
  const cl = Math.cos(la);
  return [cl * Math.sin(lo), Math.sin(la), cl * Math.cos(lo)];
}

/** Point d'un arc grand-cercle entre `a` et `b`, soulevé au-dessus de la sphère. */
function arcVec(a: Vec3, b: Vec3, lift: number, t: number): Vec3 {
  const dot = Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]));
  const omega = Math.acos(dot);
  let x: number;
  let y: number;
  let z: number;
  if (omega < 1e-4) {
    x = a[0];
    y = a[1];
    z = a[2];
  } else {
    const so = Math.sin(omega);
    const ka = Math.sin((1 - t) * omega) / so;
    const kb = Math.sin(t * omega) / so;
    x = a[0] * ka + b[0] * kb;
    y = a[1] * ka + b[1] * kb;
    z = a[2] * ka + b[2] * kb;
  }
  const h = 1 + lift * Math.sin(Math.PI * t);
  return [x * h, y * h, z * h];
}

interface ArcLink {
  from: string;
  to: string;
  live: boolean;
}

/* LA TERRE 3D — une sphère WebGL (océan graphite, terres en points d'argent
   et de cyan) surmontée d'un calque 2D pour les arcs néon, les marqueurs de
   places financières et leurs étiquettes. Le geste fait tourner la sphère,
   un clic filtre la région ; quand la news suivante concerne une devise, la
   caméra vole vers sa place puis reprend sa rotation. Sans WebGL2, l'ancien
   globe en points 2D prend le relais. */
export default function MacroGlobe3D(props: MacroGlobe3DProps) {
  const { stats, selected, flow, focus, label, onSelect } = props;
  const earthRef = useRef<HTMLCanvasElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [fallback, setFallback] = useState(false);
  const yawRef = useRef(0.4);
  const tiltRef = useRef(0.34);
  const targetYawRef = useRef(0.4);
  const targetTiltRef = useRef(0.34);
  const flyUntilRef = useRef(0);
  const dragRef = useRef<{ id: number; x: number; y: number; moved: boolean } | null>(null);
  const hoverRef = useRef<string | null>(null);
  const markersRef = useRef<Marker[]>([]);
  const propsRef = useRef({ stats, selected, flow, focus, onSelect });
  const scheduleRef = useRef<() => void>(() => {});
  const earthHandleRef = useRef<EarthHandle | null>(null);
  propsRef.current = { stats, selected, flow, focus, onSelect };

  useEffect(() => {
    const earthCanvas = earthRef.current;
    const canvas = canvasRef.current;
    if (!earthCanvas || !canvas) return;
    const earth = createEarth(earthCanvas);
    if (!earth) {
      setFallback(true);
      return;
    }
    earthHandleRef.current = earth;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      setFallback(true);
      return;
    }

    const reduceQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reduce = reduceQuery.matches;
    let raf = 0;
    let lastTime = 0;
    let phase = 0;
    let w = 1;
    let h = 1;
    let accent = "#dfe3e7";
    let highlight = "#e7e9ed";
    let themeReadAt = 0;
    const view = { cx: 0, cy: 0, r: 1 };

    const readTheme = (now: number) => {
      if (now - themeReadAt < 400) return;
      themeReadAt = now;
      const cs = getComputedStyle(canvas);
      accent = cs.getPropertyValue("--tv-highlight").trim() || accent;
      highlight = cs.getPropertyValue("--tv-text-primary").trim() || highlight;
    };

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = Math.max(1, rect.width);
      h = Math.max(1, rect.height);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      view.r = Math.min(w, h) / 2 - 12;
      view.cx = w / 2;
      view.cy = h / 2;
      earth.resize();
    };

    const draw = () => {
      const { cx: vcx, cy: vcy, r: vr } = view;
      const cyaw = Math.cos(yawRef.current);
      const syaw = Math.sin(yawRef.current);
      const ctilt = Math.cos(tiltRef.current);
      const stilt = Math.sin(tiltRef.current);
      ctx.clearRect(0, 0, w, h);

      const projectVec = (x: number, y: number, z: number) => {
        const x1 = x * cyaw + z * syaw;
        const z1 = z * cyaw - x * syaw;
        const y2 = y * ctilt - z1 * stilt;
        const z2 = y * stilt + z1 * ctilt;
        return { x: vcx + x1 * vr, y: vcy - y2 * vr, z: z2 };
      };
      const hidden = (p: { x: number; y: number; z: number }) =>
        p.z < 0 && Math.hypot(p.x - vcx, p.y - vcy) < vr;

      const current = propsRef.current;

      // Réseau néon : flux des prochaines publications et étoile depuis la
      // région suivie vers les autres places.
      const livePairs = new Set<string>();
      const links: ArcLink[] = [];
      const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
      const addLink = (from: string, to: string, live: boolean) => {
        if (from === to) return;
        const key = pairKey(from, to);
        if (live && livePairs.has(key)) return;
        if (live) livePairs.add(key);
        links.push({ from, to, live });
      };
      const seq = current.flow.filter((c) => pointFor(c) !== null);
      for (let i = 0; i < seq.length - 1; i++) addLink(seq[i], seq[i + 1], true);
      const hub =
        current.focus ??
        [...current.stats].sort((a, b) => b.weight - a.weight)[0]?.currency ??
        null;
      if (hub) {
        for (const stat of current.stats) {
          if (stat.currency === hub) continue;
          addLink(hub, stat.currency, false);
        }
      }

      const vecByCurrency = new Map<string, Vec3>();
      for (const stat of current.stats) vecByCurrency.set(stat.currency, toVec(stat.lat, stat.lon));

      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      for (let li = 0; li < links.length; li++) {
        const link = links[li];
        const a = vecByCurrency.get(link.from);
        const b = vecByCurrency.get(link.to);
        if (!a || !b) continue;
        const dot = Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]));
        const omega = Math.acos(dot);
        const lift = 0.05 + omega * 0.14;
        const pts: { x: number; y: number; z: number; vis: boolean }[] = [];
        for (let s = 0; s <= ARC_STEPS; s++) {
          const p = projectVec(...arcVec(a, b, lift, s / ARC_STEPS));
          pts.push({ ...p, vis: !hidden(p) });
        }
        const head = pts[0];
        const tail = pts[pts.length - 1];
        if (!pts.some((p) => p.vis)) continue;

        const grad = ctx.createLinearGradient(head.x, head.y, tail.x, tail.y);
        grad.addColorStop(0, link.live ? accent : highlight);
        grad.addColorStop(1, link.live ? highlight : accent);

        const strokePath = () => {
          ctx.beginPath();
          let pen = false;
          for (const p of pts) {
            if (p.vis) {
              if (pen) ctx.lineTo(p.x, p.y);
              else ctx.moveTo(p.x, p.y);
              pen = true;
            } else {
              pen = false;
            }
          }
          ctx.stroke();
        };

        ctx.strokeStyle = grad;
        ctx.lineWidth = link.live ? 4 : 3;
        ctx.globalAlpha = link.live ? 0.15 : 0.07;
        strokePath();
        ctx.strokeStyle = grad;
        ctx.lineWidth = link.live ? 1.3 : 0.9;
        ctx.globalAlpha = link.live ? 0.78 : 0.3;
        strokePath();

        ctx.fillStyle = highlight;
        ctx.globalAlpha = link.live ? 0.72 : 0.28;
        for (let s = 2; s < pts.length - 1; s += 3) {
          const p = pts[s];
          if (!p.vis) continue;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 1, 0, TAU);
          ctx.fill();
        }
        ctx.globalAlpha = 1;

        if (!link.live) continue;

        const t = reduce ? 0.58 : (phase * 0.00018 + li * 0.19) % 1;
        const at = (v: number) => projectVec(...arcVec(a, b, lift, Math.max(0, Math.min(1, v))));
        for (let k = 7; k >= 0; k--) {
          const tt = t - k * 0.016;
          if (tt < 0) continue;
          const p = at(tt);
          if (hidden(p)) continue;
          ctx.fillStyle = k === 0 ? "#ffffff" : highlight;
          ctx.globalAlpha = k === 0 ? 1 : 0.5 - k * 0.055;
          ctx.beginPath();
          ctx.arc(p.x, p.y, k === 0 ? 2.5 : 1.6, 0, TAU);
          ctx.fill();
        }
        const hp = at(t);
        if (!hidden(hp)) {
          const glow = ctx.createRadialGradient(hp.x, hp.y, 0, hp.x, hp.y, 12);
          glow.addColorStop(0, highlight);
          glow.addColorStop(1, "transparent");
          ctx.globalAlpha = 0.5;
          ctx.fillStyle = glow;
          ctx.beginPath();
          ctx.arc(hp.x, hp.y, 12, 0, TAU);
          ctx.fill();
        }
        ctx.globalAlpha = 1;

        // Onde et étincelles à l'arrivée.
        const arrival = (t - 0.82) / 0.18;
        if (arrival > 0 && arrival <= 1 && !hidden(tail)) {
          const ease = 1 - Math.pow(1 - arrival, 2);
          ctx.strokeStyle = highlight;
          ctx.lineWidth = 1;
          ctx.globalAlpha = (1 - arrival) * 0.7;
          ctx.beginPath();
          ctx.arc(tail.x, tail.y, 5 + ease * 24, 0, TAU);
          ctx.stroke();
          ctx.globalAlpha = 1;
          if (!reduce) {
            for (let k = 0; k < 6; k++) {
              const ang = (k / 6) * TAU + li * 1.7;
              const r0 = 6 + ease * (18 + k * 3);
              const r1 = r0 + 4;
              ctx.strokeStyle = k % 2 ? highlight : accent;
              ctx.globalAlpha = (1 - arrival) * 0.75;
              ctx.beginPath();
              ctx.moveTo(tail.x + Math.cos(ang) * r0, tail.y + Math.sin(ang) * r0);
              ctx.lineTo(tail.x + Math.cos(ang) * r1, tail.y + Math.sin(ang) * r1);
              ctx.stroke();
            }
            ctx.globalAlpha = 1;
          }
        }
      }

      // Marqueurs des places financières.
      const markers: Marker[] = [];
      for (const stat of current.stats) {
        const vec = vecByCurrency.get(stat.currency)!;
        const p = projectVec(vec[0], vec[1], vec[2]);
        if (p.z <= 0.04) continue;
        const isSelected = current.selected.has(stat.currency);
        const isFocus = stat.currency === current.focus;
        const isHover = stat.currency === hoverRef.current;
        const depth = 0.4 + 0.6 * p.z;
        const radius = 3.2 + Math.min(stat.weight, 12) * 0.42;
        markers.push({ currency: stat.currency, x: p.x, y: p.y, r: radius + 9 });

        if (isFocus || isSelected || isHover) {
          const pulse = reduce ? 0.4 : (Math.sin(phase * 0.0032) + 1) / 2;
          ctx.beginPath();
          ctx.arc(p.x, p.y, radius + 5 + pulse * 5, 0, TAU);
          ctx.strokeStyle = accent;
          ctx.globalAlpha = 0.72 * (1 - pulse * 0.55) * depth;
          ctx.lineWidth = 1.2;
          ctx.stroke();
        }

        ctx.globalAlpha = depth;
        ctx.beginPath();
        ctx.arc(p.x, p.y, radius, 0, TAU);
        ctx.fillStyle = stat.live
          ? "#f59e0b"
          : isSelected || isHover || isFocus
            ? highlight
            : accent;
        ctx.fill();
        if (stat.high > 0) {
          ctx.beginPath();
          ctx.arc(p.x, p.y, radius + 3, 0, TAU);
          ctx.strokeStyle = "rgb(239 68 68 / 0.85)";
          ctx.lineWidth = 1;
          ctx.stroke();
        }
        ctx.globalAlpha = 1;

        const strong = isSelected || stat.live || isFocus || isHover;
        if (strong) {
          const labelRight = p.x <= vcx + vr * 0.55;
          ctx.font = "700 11px Inter, system-ui, sans-serif";
          ctx.textAlign = labelRight ? "left" : "right";
          ctx.textBaseline = "middle";
          ctx.fillStyle = highlight;
          ctx.globalAlpha = depth;
          ctx.fillText(stat.currency, p.x + (labelRight ? 1 : -1) * (radius + 5), p.y);
          ctx.globalAlpha = 1;
        }
      }
      markersRef.current = markers;
    };

    const tick = (time: number) => {
      raf = 0;
      const dt = Math.min(time - lastTime || 16, 48);
      lastTime = time;
      phase += dt;

      if (!dragRef.current) {
        const flying = !reduce && time < flyUntilRef.current;
        if (!reduce && !flying) targetYawRef.current += dt * SPIN_SPEED;
        const k = reduce ? 1 : 1 - Math.exp(-dt / (flying ? FLY_EASE_MS : 180));
        yawRef.current += (targetYawRef.current - yawRef.current) * k;
        tiltRef.current += (targetTiltRef.current - tiltRef.current) * k;
      }

      readTheme(time);
      earth.render(yawRef.current, tiltRef.current, time, reduce);
      draw();
      if (!reduce) raf = requestAnimationFrame(tick);
    };

    const schedule = () => {
      if (reduce) {
        if (raf) return;
        raf = requestAnimationFrame((time) => {
          raf = 0;
          lastTime = time;
          phase += 16;
          yawRef.current = targetYawRef.current;
          tiltRef.current = targetTiltRef.current;
          readTheme(time);
          earth.render(yawRef.current, tiltRef.current, time, true);
          draw();
        });
        return;
      }
      if (raf) return;
      lastTime = performance.now();
      raf = requestAnimationFrame(tick);
    };
    scheduleRef.current = schedule;

    const onReduceChange = () => {
      reduce = reduceQuery.matches;
      schedule();
    };
    reduceQuery.addEventListener?.("change", onReduceChange);

    const ro = new ResizeObserver(() => {
      resize();
      schedule();
    });
    ro.observe(canvas);
    resize();
    schedule();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      reduceQuery.removeEventListener?.("change", onReduceChange);
      scheduleRef.current = () => {};
      earthHandleRef.current = null;
      earth.dispose();
    };
  }, []);

  useEffect(() => {
    if (fallback || !focus) return;
    const point = pointFor(focus);
    if (!point) return;
    const desired = -(point.lon * DEG);
    let diff = (desired - yawRef.current) % TAU;
    if (diff > Math.PI) diff -= TAU;
    if (diff < -Math.PI) diff += TAU;
    targetYawRef.current = yawRef.current + diff;
    targetTiltRef.current = Math.max(-LAT_LIMIT, Math.min(LAT_LIMIT, point.lat * DEG));
    flyUntilRef.current = performance.now() + FLY_EASE_MS * 2.6;
    scheduleRef.current();
  }, [focus, fallback]);

  useEffect(() => {
    if (fallback) return;
    scheduleRef.current();
  }, [stats, selected, flow, focus, fallback]);

  if (fallback) return <MacroGlobe {...props} />;

  const findMarker = (clientX: number, clientY: number, canvas: HTMLCanvasElement) => {
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    let best: Marker | null = null;
    let bestDist = Infinity;
    for (const m of markersRef.current) {
      const d = Math.hypot(m.x - x, m.y - y);
      if (d < m.r && d < bestDist) {
        best = m;
        bestDist = d;
      }
    }
    return best;
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    dragRef.current = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag) {
      const hit = findMarker(e.clientX, e.clientY, e.currentTarget);
      const next = hit?.currency ?? null;
      if (next !== hoverRef.current) {
        hoverRef.current = next;
        e.currentTarget.style.cursor = next ? "pointer" : "";
        scheduleRef.current();
      }
      return;
    }
    if (drag.id !== e.pointerId) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 2) drag.moved = true;
    yawRef.current += dx * 0.007;
    targetYawRef.current = yawRef.current;
    tiltRef.current = Math.max(-1.15, Math.min(1.15, tiltRef.current + dy * 0.005));
    targetTiltRef.current = tiltRef.current;
    drag.x = e.clientX;
    drag.y = e.clientY;
    scheduleRef.current();
  };

  const onPointerUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    dragRef.current = null;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    if (!drag || drag.moved) return;
    const best = findMarker(e.clientX, e.clientY, e.currentTarget);
    if (best) propsRef.current.onSelect(best.currency);
  };

  return (
    <div className="macro-globe-stage">
      <canvas ref={earthRef} className="macro-globe-canvas macro-globe-earth" aria-hidden="true" />
      <canvas
        ref={canvasRef}
        className="macro-globe-canvas macro-globe-overlay"
        role="img"
        aria-label={label}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={() => {
          if (dragRef.current) return;
          if (hoverRef.current !== null) {
            hoverRef.current = null;
            scheduleRef.current();
          }
        }}
        onPointerCancel={() => {
          dragRef.current = null;
        }}
      />
    </div>
  );
}
