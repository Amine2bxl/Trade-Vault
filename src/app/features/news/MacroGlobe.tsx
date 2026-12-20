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

type Vec3 = [number, number, number];

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const LAND_STEP = 2.2;
const LAND_DOT = 1.2;
const LAND_BUCKETS = 7;
const LAT_LIMIT = 0.95;
/** Durée du vol vers une région (ms). */
const FLY_EASE_MS = 240;
/** Vitesse de rotation propre de la sphère (rad/ms). */
const SPIN_SPEED = 0.00005;
/** Pas d'échantillonnage des arcs. */
const ARC_STEPS = 46;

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

/* Le globe est dessiné en 2D : une sphère orthographique en points, ses
   côtes, un marqueur par place financière et des arcs néon entre les pays.
   La sphère tourne toujours sur elle-même ; quand la news suivante concerne
   une devise, la caméra vole vers sa place (USD → New York) puis reprend sa
   rotation. Le geste fait tourner la sphère, un clic filtre la région. */
export default function MacroGlobe({
  stats,
  selected,
  flow,
  focus,
  label,
  onSelect,
}: MacroGlobeProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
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
    let accent = "#dfe3e7";
    let highlight = "#ffffff";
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
      view.r = Math.min(w, h) / 2 - 12;
      view.cx = w / 2;
      view.cy = h / 2;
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

      /** Un point passe derrière la sphère quand il est négatif ET dans le disque. */
      const hidden = (p: { x: number; y: number; z: number }) =>
        p.z < 0 && Math.hypot(p.x - vcx, p.y - vcy) < vr;

      // Atmosphère puis disque de la sphère.
      const halo = ctx.createRadialGradient(vcx, vcy, vr * 0.94, vcx, vcy, vr * 1.14);
      halo.addColorStop(0, accent);
      halo.addColorStop(1, "transparent");
      ctx.globalAlpha = 0.1;
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(vcx, vcy, vr * 1.14, 0, TAU);
      ctx.fill();
      ctx.globalAlpha = 1;

      const disk = ctx.createRadialGradient(
        vcx - vr * 0.35,
        vcy - vr * 0.4,
        vr * 0.1,
        vcx,
        vcy,
        vr,
      );
      disk.addColorStop(0, "rgb(255 255 255 / 0.08)");
      disk.addColorStop(1, "rgb(255 255 255 / 0.015)");
      ctx.beginPath();
      ctx.arc(vcx, vcy, vr, 0, TAU);
      ctx.fillStyle = disk;
      ctx.fill();

      // Côtes : trait fin, seulement sur la face visible.
      ctx.strokeStyle = border;
      ctx.globalAlpha = 0.4;
      ctx.lineWidth = 0.7;
      for (const ring of LAND_RINGS) {
        ctx.beginPath();
        let pen = false;
        for (let i = 0; i < ring.length; i += 2) {
          const p = projectVec(...toVec(ring[i + 1], ring[i]));
          if (p.z > 0.03) {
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

      // Terre en points, regroupée en profondeurs pour ne remplir que
      // quelques chemins par image.
      const dots = landLattice();
      const buckets: Path2D[] = Array.from({ length: LAND_BUCKETS }, () => new Path2D());
      for (let i = 0; i < dots.length; i += 3) {
        const x = dots[i];
        const y = dots[i + 1];
        const z = dots[i + 2];
        const x1 = x * cyaw + z * syaw;
        const z1 = z * cyaw - x * syaw;
        const y2 = y * ctilt - z1 * stilt;
        const z2 = y * stilt + z1 * ctilt;
        if (z2 <= 0.03) continue;
        const sx = vcx + x1 * vr;
        const sy = vcy - y2 * vr;
        const bucket = Math.min(LAND_BUCKETS - 1, Math.floor(z2 * LAND_BUCKETS));
        const path = buckets[bucket];
        path.moveTo(sx + LAND_DOT, sy);
        path.arc(sx, sy, LAND_DOT, 0, TAU);
      }
      ctx.fillStyle = land;
      for (let b = 0; b < LAND_BUCKETS; b++) {
        const depth = (b + 0.5) / LAND_BUCKETS;
        ctx.globalAlpha = 0.14 + 0.8 * Math.pow(depth, 0.6);
        ctx.fill(buckets[b]);
      }
      ctx.globalAlpha = 1;

      // Contour du limbe.
      ctx.beginPath();
      ctx.arc(vcx, vcy, vr, 0, TAU);
      ctx.strokeStyle = border;
      ctx.lineWidth = 1;
      ctx.stroke();

      const current = propsRef.current;

      // Réseau des pays : le flux des prochaines publications (arcs vifs) et
      // une étoile depuis la région suivie vers toutes les autres (arcs
      // calmes). Les deux se voient en permanence, comme des néons.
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
        // Aucun arc si toute la courbe est derrière le globe.
        if (!pts.some((p) => p.vis)) continue;

        const grad = ctx.createLinearGradient(head.x, head.y, tail.x, tail.y);
        grad.addColorStop(0, link.live ? accent : highlight);
        grad.addColorStop(1, link.live ? highlight : accent);

        // Halo néon : trait large et translucide sous le trait fin.
        ctx.strokeStyle = grad;
        ctx.lineWidth = link.live ? 4 : 3;
        ctx.globalAlpha = link.live ? 0.14 : 0.07;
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

        // Cœur du néon.
        ctx.strokeStyle = grad;
        ctx.lineWidth = link.live ? 1.25 : 0.9;
        ctx.globalAlpha = link.live ? 0.72 : 0.3;
        ctx.beginPath();
        pen = false;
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

        // Perles le long de l'arc.
        ctx.fillStyle = highlight;
        ctx.globalAlpha = link.live ? 0.7 : 0.28;
        for (let s = 2; s < pts.length - 1; s += 3) {
          const p = pts[s];
          if (!p.vis) continue;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 1, 0, TAU);
          ctx.fill();
        }
        ctx.globalAlpha = 1;

        if (!link.live) continue;

        // Le paquet : tête vive, queue courte, qui suit l'arc.
        const t = reduce ? 0.58 : (phase * 0.00018 + li * 0.19) % 1;
        const at = (v: number) => {
          const clamped = Math.max(0, Math.min(1, v));
          const p = projectVec(...arcVec(a, b, lift, clamped));
          return p;
        };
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
          ctx.globalAlpha = 0.45;
          ctx.fillStyle = glow;
          ctx.beginPath();
          ctx.arc(hp.x, hp.y, 12, 0, TAU);
          ctx.fill();
        }
        ctx.globalAlpha = 1;

        // À l'arrivée : onde au point d'atterrissage et étincelles.
        const arrival = (t - 0.82) / 0.18;
        if (arrival > 0 && arrival <= 1) {
          const dest = tail;
          if (!hidden(dest)) {
            const ease = 1 - Math.pow(1 - arrival, 2);
            ctx.strokeStyle = highlight;
            ctx.lineWidth = 1;
            ctx.globalAlpha = (1 - arrival) * 0.65;
            ctx.beginPath();
            ctx.arc(dest.x, dest.y, 5 + ease * 24, 0, TAU);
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
                ctx.moveTo(dest.x + Math.cos(ang) * r0, dest.y + Math.sin(ang) * r0);
                ctx.lineTo(dest.x + Math.cos(ang) * r1, dest.y + Math.sin(ang) * r1);
                ctx.stroke();
              }
              ctx.globalAlpha = 1;
            }
          }
        }
      }

      // Marqueurs des régions.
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

        // Lueur portée sous les pastilles mises en avant.
        if (isFocus || isSelected || isHover) {
          const pulse = reduce ? 0.4 : (Math.sin(phase * 0.0032) + 1) / 2;
          ctx.beginPath();
          ctx.arc(p.x, p.y, radius + 5 + pulse * 5, 0, TAU);
          ctx.strokeStyle = highlight;
          ctx.globalAlpha = 0.62 * (1 - pulse * 0.55) * depth;
          ctx.lineWidth = 1;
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

        // Étiquette : seulement les devises mises en avant, pour que les
        // places proches (Europe) ne se chevauchent pas.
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
        // La sphère tourne toujours sur elle-même. Pendant un vol vers une
        // région (news suivie), la rotation attend puis reprend sans à-coup.
        const flying = !reduce && time < flyUntilRef.current;
        if (!reduce && !flying) targetYawRef.current += dt * SPIN_SPEED;
        const k = reduce ? 1 : 1 - Math.exp(-dt / (flying ? FLY_EASE_MS : 180));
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

  // La news suivante change de devise : le globe vole vers sa place, puis
  // reprend sa rotation propre.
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
    flyUntilRef.current = performance.now() + FLY_EASE_MS * 2.6;
    scheduleRef.current();
  }, [focus]);

  useEffect(() => {
    scheduleRef.current();
  }, [stats, selected, flow, focus]);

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
    const canvas = e.currentTarget;
    canvas.setPointerCapture?.(e.pointerId);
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
    <canvas
      ref={canvasRef}
      className="macro-globe-canvas"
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
  );
}
