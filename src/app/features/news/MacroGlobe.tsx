import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";
import { pointFor, type RegionStat } from "./macroRegions";
import { isLand, LAND_RINGS } from "./worldLand";

interface MacroGlobeProps {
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

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const LAND_STEP = 2.4;
const LAND_DOT = 1.25;
const LAND_BUCKETS = 6;
const LAT_LIMIT = 1.02;
/** Durée caractéristique du vol vers une région (ms). */
const FLY_EASE_MS = 170;

/* Grille de points des terres : construite une fois pour toute la session.
   `xyz` est plat [x, y, z, …] sur la sphère unité, chaque point décalé un peu
   pour que la trame ne ressemble pas à une grille parfaite. */
let landDots: Float32Array | null = null;

function hash(x: number, y: number): number {
  const s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return s - Math.floor(s);
}

function landLattice(): Float32Array {
  if (landDots) return landDots;
  const out: number[] = [];
  let row = 0;
  for (let lat = -58; lat <= 82; lat += LAND_STEP, row++) {
    const cos = Math.max(0.22, Math.cos(lat * DEG));
    const stepLon = LAND_STEP / cos;
    const start = -180 + (row % 2 ? stepLon / 2 : 0);
    for (let lon = start; lon < 180; lon += stepLon) {
      const jLat = lat + (hash(lon, lat) - 0.5) * LAND_STEP * 0.32;
      const jLon = lon + (hash(lon + 17.3, lat - 5.1) - 0.5) * stepLon * 0.32;
      if (!isLand(jLon, jLat)) continue;
      const la = jLat * DEG;
      const lo = jLon * DEG;
      out.push(Math.cos(la) * Math.sin(lo), Math.sin(la), Math.cos(la) * Math.cos(lo));
    }
  }
  landDots = Float32Array.from(out);
  return landDots;
}

/* Le globe est dessiné en 2D : une sphère orthographique en points, ses
   côtes, un marqueur par place financière et des arcs en pointillés pour le
   flux des prochaines publications. Quand la news suivante concerne une
   devise, la caméra vole vers sa place (USD → New York) et s'y tient ; le
   geste fait tourner la sphère, un clic filtre la région. */
export default function MacroGlobe({
  stats,
  selected,
  flow,
  focus,
  label,
  onSelect,
}: MacroGlobeProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const yawRef = useRef(-0.55);
  const tiltRef = useRef(0.38);
  const targetYawRef = useRef(-0.55);
  const targetTiltRef = useRef(0.38);
  const dragRef = useRef<{ id: number; x: number; y: number; moved: boolean } | null>(null);
  const markersRef = useRef<Marker[]>([]);
  const propsRef = useRef({ stats, selected, flow, focus, onSelect });
  const scheduleRef = useRef<() => void>(() => {});
  propsRef.current = { stats, selected, flow, focus, onSelect };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduceQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reduce = reduceQuery.matches;
    let raf = 0;
    let lastTime = 0;
    let phase = 0;
    let w = 1;
    let h = 1;
    let accent = "#31d68a";
    let highlight = "#6be3a8";
    let land = "#98a2b3";
    let border = "rgba(255,255,255,0.16)";
    let themeReadAt = 0;
    const view = { cx: 0, cy: 0, r: 1 };

    const readTheme = (now: number) => {
      if (now - themeReadAt < 400) return;
      themeReadAt = now;
      const cs = getComputedStyle(canvas);
      accent = cs.getPropertyValue("--tv-accent").trim() || accent;
      highlight = cs.getPropertyValue("--tv-highlight").trim() || highlight;
      land = cs.getPropertyValue("--tv-text-secondary").trim() || land;
      border = cs.getPropertyValue("--tv-border-strong").trim() || border;
    };

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = Math.max(1, rect.width);
      h = Math.max(1, rect.height);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      view.r = Math.min(w, h) / 2 - 14;
      view.cx = w / 2;
      view.cy = h / 2;
    };

    /** Projette un point de la sphère (lat, lon en degrés) vers l'écran. */
    const project = (lat: number, lon: number) => {
      const la = lat * DEG;
      const lo = lon * DEG;
      const x = Math.cos(la) * Math.sin(lo);
      const y = Math.sin(la);
      const z = Math.cos(la) * Math.cos(lo);
      const cy = Math.cos(yawRef.current);
      const sy = Math.sin(yawRef.current);
      const x1 = x * cy + z * sy;
      const z1 = z * cy - x * sy;
      const ct = Math.cos(tiltRef.current);
      const st = Math.sin(tiltRef.current);
      const y2 = y * ct - z1 * st;
      const z2 = y * st + z1 * ct;
      return { x: view.cx + x1 * view.r, y: view.cy - y2 * view.r, z: z2 };
    };

    const draw = () => {
      const { cx, cy, r } = view;
      ctx.clearRect(0, 0, w, h);

      // Atmosphère puis disque de la sphère.
      const halo = ctx.createRadialGradient(cx, cy, r * 0.96, cx, cy, r * 1.12);
      halo.addColorStop(0, accent);
      halo.addColorStop(1, "transparent");
      ctx.globalAlpha = 0.08;
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 1.12, 0, TAU);
      ctx.fill();
      ctx.globalAlpha = 1;

      const disk = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.4, r * 0.1, cx, cy, r);
      disk.addColorStop(0, "rgb(255 255 255 / 0.07)");
      disk.addColorStop(1, "rgb(255 255 255 / 0.015)");
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, TAU);
      ctx.fillStyle = disk;
      ctx.fill();

      // Côtes : trait fin, seulement sur la face visible.
      ctx.strokeStyle = border;
      ctx.globalAlpha = 0.42;
      ctx.lineWidth = 0.7;
      for (const ring of LAND_RINGS) {
        ctx.beginPath();
        let pen = false;
        for (let i = 0; i < ring.length; i += 2) {
          const p = project(ring[i + 1], ring[i]);
          if (p.z > 0.04) {
            if (pen) ctx.lineTo(p.x, p.y);
            else ctx.moveTo(p.x, p.y);
            pen = true;
          } else {
            pen = false;
          }
        }
        ctx.stroke();
      }
      ctx.globalAlpha = 1;

      // Terre en points, regroupée en six profondeurs pour ne remplir que
      // quelques chemins par image.
      const dots = landLattice();
      const buckets: Path2D[] = Array.from({ length: LAND_BUCKETS }, () => new Path2D());
      const ct = Math.cos(tiltRef.current);
      const st = Math.sin(tiltRef.current);
      const cyaw = Math.cos(yawRef.current);
      const syaw = Math.sin(yawRef.current);
      for (let i = 0; i < dots.length; i += 3) {
        const x = dots[i];
        const y = dots[i + 1];
        const z = dots[i + 2];
        const x1 = x * cyaw + z * syaw;
        const z1 = z * cyaw - x * syaw;
        const y2 = y * ct - z1 * st;
        const z2 = y * st + z1 * ct;
        if (z2 <= 0.03) continue;
        const sx = cx + x1 * r;
        const sy = cy - y2 * r;
        const bucket = Math.min(LAND_BUCKETS - 1, Math.floor(z2 * LAND_BUCKETS));
        const path = buckets[bucket];
        path.moveTo(sx + LAND_DOT, sy);
        path.arc(sx, sy, LAND_DOT, 0, TAU);
      }
      ctx.fillStyle = land;
      for (let b = 0; b < LAND_BUCKETS; b++) {
        const depth = (b + 0.5) / LAND_BUCKETS;
        ctx.globalAlpha = 0.16 + 0.78 * Math.pow(depth, 0.6);
        ctx.fill(buckets[b]);
      }
      ctx.globalAlpha = 1;

      // Contour du limbe.
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, TAU);
      ctx.strokeStyle = border;
      ctx.lineWidth = 1;
      ctx.stroke();

      const current = propsRef.current;

      // Arcs du flux : chaque publication à venir rejoint la suivante.
      const seq = current.flow
        .map((currency) => pointFor(currency))
        .filter((p): p is NonNullable<typeof p> => p !== null);
      for (let i = 0; i < seq.length - 1; i++) {
        const a = project(seq[i].lat, seq[i].lon);
        const b = project(seq[i + 1].lat, seq[i + 1].lon);
        if (a.z <= 0.06 || b.z <= 0.06) continue;
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2;
        const ox = mx - cx;
        const oy = my - cy;
        const ol = Math.hypot(ox, oy) || 1;
        const bulge = 0.3 * Math.hypot(b.x - a.x, b.y - a.y) + 8;
        const qx = mx + (ox / ol) * bulge;
        const qy = my + (oy / ol) * bulge;

        const span = Math.hypot(b.x - a.x, b.y - a.y) + bulge;
        const steps = Math.max(8, Math.min(44, Math.round(span / 5)));
        ctx.fillStyle = accent;
        for (let s = 1; s < steps; s++) {
          const t = s / steps;
          const u = 1 - t;
          const dx = u * u * a.x + 2 * u * t * qx + t * t * b.x;
          const dy = u * u * a.y + 2 * u * t * qy + t * t * b.y;
          ctx.globalAlpha = 0.34;
          ctx.beginPath();
          ctx.arc(dx, dy, 1, 0, TAU);
          ctx.fill();
        }

        // Le paquet : une tête vive et une courte queue, qui suit l'arc.
        const head = reduce ? 0.55 : (phase * 0.00022 + i * 0.18) % 1;
        for (let k = 6; k >= 0; k--) {
          const t = head - k * 0.022;
          if (t < 0) continue;
          const u = 1 - t;
          const dx = u * u * a.x + 2 * u * t * qx + t * t * b.x;
          const dy = u * u * a.y + 2 * u * t * qy + t * t * b.y;
          ctx.fillStyle = highlight;
          ctx.globalAlpha = k === 0 ? 1 : 0.55 - k * 0.07;
          ctx.beginPath();
          ctx.arc(dx, dy, k === 0 ? 2.3 : 1.4, 0, TAU);
          ctx.fill();
        }
      }

      // Marqueurs des régions.
      const markers: Marker[] = [];
      for (const stat of current.stats) {
        const p = project(stat.lat, stat.lon);
        if (p.z <= 0.04) continue;
        const isSelected = current.selected.has(stat.currency);
        const isFocus = stat.currency === current.focus;
        const depth = 0.45 + 0.55 * p.z;
        const radius = 3 + Math.min(stat.weight, 10) * 0.46;
        markers.push({ currency: stat.currency, x: p.x, y: p.y, r: radius + 8 });

        // Anneau du marqueur suivi (news en cours / prochaine publication).
        if (isFocus) {
          const pulse = reduce ? 0.3 : (Math.sin(phase * 0.0035) + 1) / 2;
          ctx.beginPath();
          ctx.arc(p.x, p.y, radius + 4 + pulse * 4, 0, TAU);
          ctx.strokeStyle = highlight;
          ctx.globalAlpha = 0.6 * (1 - pulse * 0.55) * depth;
          ctx.lineWidth = 1;
          ctx.stroke();
        }

        ctx.globalAlpha = depth;
        ctx.beginPath();
        ctx.arc(p.x, p.y, radius, 0, TAU);
        ctx.fillStyle = stat.live ? "#f59e0b" : isSelected ? highlight : accent;
        ctx.fill();
        if (stat.high > 0) {
          ctx.beginPath();
          ctx.arc(p.x, p.y, radius + 3, 0, TAU);
          ctx.strokeStyle = "rgb(239 68 68 / 0.85)";
          ctx.lineWidth = 1;
          ctx.stroke();
        }
        if (isSelected) {
          const pulse = reduce ? 0 : (Math.sin(phase * 0.0035) + 1) / 2;
          ctx.beginPath();
          ctx.arc(p.x, p.y, radius + 5 + pulse * 4, 0, TAU);
          ctx.strokeStyle = highlight;
          ctx.globalAlpha = 0.55 * (1 - pulse * 0.6) * depth;
          ctx.lineWidth = 1;
          ctx.stroke();
          ctx.globalAlpha = depth;
        }
        if (isSelected || stat.live || isFocus) {
          ctx.font = "600 10px Inter, system-ui, sans-serif";
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          ctx.fillStyle = highlight;
          ctx.fillText(stat.currency, p.x + radius + 4, p.y);
        }
        ctx.globalAlpha = 1;
      }
      markersRef.current = markers;
    };

    const tick = (time: number) => {
      raf = 0;
      const dt = Math.min(time - lastTime || 16, 48);
      lastTime = time;
      phase += dt;

      if (!dragRef.current) {
        // Sans news à suivre, la sphère tourne lentement. Dès qu'une devise
        // est suivie, elle s'y tient : le vol est amorti, sans à-coup.
        if (!propsRef.current.focus) targetYawRef.current += dt * 0.00004;
        const k = reduce ? 1 : 1 - Math.exp(-dt / FLY_EASE_MS);
        yawRef.current += (targetYawRef.current - yawRef.current) * k;
        tiltRef.current += (targetTiltRef.current - tiltRef.current) * k;
      }

      readTheme(time);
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
    };
  }, []);

  // La news suivante change de devise : le globe vole vers sa place.
  useEffect(() => {
    if (!focus) return;
    const point = pointFor(focus);
    if (!point) return;
    const desired = -(point.lon * DEG);
    let diff = (desired - yawRef.current) % TAU;
    if (diff > Math.PI) diff -= TAU;
    if (diff < -Math.PI) diff += TAU;
    targetYawRef.current = yawRef.current + diff;
    targetTiltRef.current = Math.max(-LAT_LIMIT, Math.min(LAT_LIMIT, point.lat * DEG));
    scheduleRef.current();
  }, [focus]);

  useEffect(() => {
    scheduleRef.current();
  }, [stats, selected, flow, focus]);

  const onPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = e.currentTarget;
    canvas.setPointerCapture?.(e.pointerId);
    dragRef.current = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== e.pointerId) return;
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
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    let best: Marker | null = null;
    let bestDist = Infinity;
    for (const m of markersRef.current) {
      const d = Math.hypot(m.x - x, m.y - y);
      if (d < m.r && d < bestDist) {
        best = m;
        bestDist = d;
      }
    }
    if (best) propsRef.current.onSelect(best.currency);
  };

  return (
    <canvas
      ref={canvasRef}
      className="macro-globe-canvas"
      role="img"
      aria-label={label}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => {
        dragRef.current = null;
      }}
    />
  );
}
