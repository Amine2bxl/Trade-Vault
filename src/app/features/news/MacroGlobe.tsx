import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";
import { pointFor, type RegionStat } from "./macroRegions";

interface MacroGlobeProps {
  stats: RegionStat[];
  selected: Set<string>;
  /** Devises des prochaines publications, dans l'ordre. */
  flow: string[];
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

/* Le globe est dessiné en 2D : une sphère orthographique, son quadrillage,
   un marqueur par place financière et des arcs pour le flux des prochaines
   publications. Pas de dépendance 3D, pas de texture : le thème fournit les
   couleurs, le geste fait tourner la sphère, un clic filtre la région. */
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
    let highlight = "#61f8ab";
    let themeReadAt = 0;
    const view = { cx: 0, cy: 0, r: 1 };

    const readTheme = (now: number) => {
      if (now - themeReadAt < 400) return;
      themeReadAt = now;
      const cs = getComputedStyle(canvas);
      accent = cs.getPropertyValue("--tv-accent").trim() || accent;
      highlight = cs.getPropertyValue("--tv-highlight").trim() || highlight;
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

    const project = (lat: number, lon: number) => {
      const la = (lat * Math.PI) / 180;
      const lo = (lon * Math.PI) / 180 + yawRef.current;
      const x0 = Math.cos(la) * Math.sin(lo);
      const y0 = Math.sin(la);
      const z0 = Math.cos(la) * Math.cos(lo);
      const ct = Math.cos(tiltRef.current);
      const st = Math.sin(tiltRef.current);
      const y = y0 * ct - z0 * st;
      const z = y0 * st + z0 * ct;
      return { x: view.cx + x0 * view.r, y: view.cy - y * view.r, z };
    };

    const draw = () => {
      const { cx, cy, r } = view;
      ctx.clearRect(0, 0, w, h);

      // Disque de la sphère.
      const disk = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.4, r * 0.1, cx, cy, r);
      disk.addColorStop(0, "rgb(255 255 255 / 0.065)");
      disk.addColorStop(1, "rgb(255 255 255 / 0.012)");
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = disk;
      ctx.fill();
      ctx.strokeStyle = "rgb(255 255 255 / 0.13)";
      ctx.lineWidth = 1;
      ctx.stroke();

      // Quadrillage : parallèles puis méridiens, face visible seulement.
      ctx.strokeStyle = "rgb(255 255 255 / 0.065)";
      for (let lat = -60; lat <= 60; lat += 30) {
        ctx.beginPath();
        let pen = false;
        for (let lon = -180; lon <= 180; lon += 6) {
          const p = project(lat, lon);
          if (p.z > 0) {
            if (pen) ctx.lineTo(p.x, p.y);
            else ctx.moveTo(p.x, p.y);
            pen = true;
          } else {
            pen = false;
          }
        }
        ctx.stroke();
      }
      for (let lon = -180; lon < 180; lon += 30) {
        ctx.beginPath();
        let pen = false;
        for (let lat = -90; lat <= 90; lat += 6) {
          const p = project(lat, lon);
          if (p.z > 0) {
            if (pen) ctx.lineTo(p.x, p.y);
            else ctx.moveTo(p.x, p.y);
            pen = true;
          } else {
            pen = false;
          }
        }
        ctx.stroke();
      }

      const current = propsRef.current;

      // Arcs du flux : chaque publication à venir rejoint la suivante.
      const sequence = current.flow
        .map((currency) => pointFor(currency))
        .filter((p): p is NonNullable<typeof p> => p !== null);
      for (let i = 0; i < sequence.length - 1; i++) {
        const a = project(sequence[i].lat, sequence[i].lon);
        const b = project(sequence[i + 1].lat, sequence[i + 1].lon);
        if (a.z <= 0.05 || b.z <= 0.05) continue;
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2;
        const ox = mx - cx;
        const oy = my - cy;
        const ol = Math.hypot(ox, oy) || 1;
        const bulge = 0.26 * Math.hypot(b.x - a.x, b.y - a.y) + 8;
        const qx = mx + (ox / ol) * bulge;
        const qy = my + (oy / ol) * bulge;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.quadraticCurveTo(qx, qy, b.x, b.y);
        ctx.strokeStyle = "rgb(255 255 255 / 0.16)";
        ctx.lineWidth = 1;
        ctx.stroke();
        const t = reduce ? 0.55 : (phase * 0.00022 + i * 0.18) % 1;
        const u = 1 - t;
        const dx = u * u * a.x + 2 * u * t * qx + t * t * b.x;
        const dy = u * u * a.y + 2 * u * t * qy + t * t * b.y;
        ctx.beginPath();
        ctx.arc(dx, dy, 1.8, 0, Math.PI * 2);
        ctx.fillStyle = highlight;
        ctx.fill();
      }

      // Marqueurs des régions.
      const markers: Marker[] = [];
      for (const stat of current.stats) {
        const p = project(stat.lat, stat.lon);
        if (p.z <= 0) continue;
        const isSelected = current.selected.has(stat.currency);
        const depth = 0.45 + 0.55 * p.z;
        const radius = 3.1 + Math.min(stat.weight, 10) * 0.48;
        markers.push({ currency: stat.currency, x: p.x, y: p.y, r: radius + 8 });

        ctx.globalAlpha = depth;
        ctx.beginPath();
        ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
        ctx.fillStyle = stat.live ? "#f59e0b" : isSelected ? highlight : accent;
        ctx.fill();
        if (stat.high > 0) {
          ctx.beginPath();
          ctx.arc(p.x, p.y, radius + 3, 0, Math.PI * 2);
          ctx.strokeStyle = "rgb(239 68 68 / 0.85)";
          ctx.lineWidth = 1;
          ctx.stroke();
        }
        if (isSelected) {
          const pulse = reduce ? 0 : (Math.sin(phase * 0.0035) + 1) / 2;
          ctx.beginPath();
          ctx.arc(p.x, p.y, radius + 5 + pulse * 4, 0, Math.PI * 2);
          ctx.strokeStyle = highlight;
          ctx.globalAlpha = 0.55 * (1 - pulse * 0.6) * depth;
          ctx.lineWidth = 1;
          ctx.stroke();
          ctx.globalAlpha = depth;
        }
        if (isSelected || stat.live || stat.currency === current.focus) {
          ctx.font = "600 10px Inter, system-ui, sans-serif";
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          ctx.fillStyle = "rgb(255 255 255 / 0.82)";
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
      if (!dragRef.current) yawRef.current += dt * 0.00009;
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
    tiltRef.current = Math.max(-1.15, Math.min(1.15, tiltRef.current + dy * 0.005));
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
