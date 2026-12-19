import { useEffect, useRef } from "react";
import { cn } from "./cn";

/**
 * LE CHAMP D'AMBIANCE — la poussière d'argent et de cyan derrière l'application.
 *
 * Un canvas fixe, derrière le contenu : quelques dizaines de grains de
 * poussière dérivent lentement, avec une parallaxe discrète au pointeur. La
 * lumière et la nappe chromée sont peintes en CSS (`.tv-ambient::before` /
 * `::after` dans `app/theme/argent.css`) : le canvas ne porte que les grains.
 *
 * Performance : densité bornée (~36 à 110 grains), DPR plafonné à 1,5,
 * animation stoppée quand l'onglet est caché, image fixe si l'utilisateur
 * demande moins de mouvement (`prefers-reduced-motion`). Aucun événement de
 * défilement n'est écouté.
 */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Grain {
  x: number;
  y: number;
  r: number;
  a: number;
  vx: number;
  vy: number;
  tw: number;
  ts: number;
  depth: number;
  /** Grain teinté du cyan glacé de LUNEA (#9CE1FF). */
  cool: boolean;
}

export function AmbientField({
  density = 1,
  className,
}: {
  /** Multiplicateur de densité (0.6 sur mobile, 1 par défaut). */
  density?: number;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const rand = mulberry32(20261219);
    let w = 0;
    let h = 0;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    let grains: Grain[] = [];

    const seed = () => {
      const count = Math.round(
        Math.min(110, Math.max(32, (w * h) / 22000)) * Math.max(0.4, density),
      );
      grains = Array.from({ length: count }, () => ({
        x: rand() * w,
        y: rand() * h,
        r: 0.4 + rand() * 1.5,
        a: 0.07 + rand() * 0.42,
        vx: (rand() - 0.5) * 0.05,
        vy: -(0.015 + rand() * 0.075),
        tw: rand() * Math.PI * 2,
        ts: 0.0006 + rand() * 0.0018,
        depth: 0.35 + rand() * 0.65,
        cool: rand() < 0.24,
      }));
    };

    const resize = () => {
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.max(1, Math.round(w * dpr));
      canvas.height = Math.max(1, Math.round(h * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (grains.length === 0) seed();
    };
    resize();

    // Parallaxe douce : la cible suit le pointeur, la valeur la rejoint en
    // quelques images. Aucun re-render React.
    let px = 0;
    let py = 0;
    let tx = 0;
    let ty = 0;
    const onMove = (e: PointerEvent) => {
      tx = e.clientX / Math.max(1, w) - 0.5;
      ty = e.clientY / Math.max(1, h) - 0.5;
    };
    window.addEventListener("pointermove", onMove, { passive: true });

    let raf = 0;
    let last = performance.now();
    const draw = (now: number) => {
      const dt = Math.min(48, now - last);
      last = now;
      px += (tx - px) * 0.035;
      py += (ty - py) * 0.035;
      ctx.clearRect(0, 0, w, h);
      for (const g of grains) {
        if (!reduce) {
          g.x += g.vx * dt * 0.06;
          g.y += g.vy * dt * 0.06;
          g.tw += g.ts * dt;
          if (g.y < -6) {
            g.y = h + 6;
            g.x = rand() * w;
          }
          if (g.x < -6) g.x = w + 6;
          if (g.x > w + 6) g.x = -6;
        }
        const twinkle = 0.62 + 0.38 * Math.sin(g.tw);
        const x = g.x - px * 30 * g.depth;
        const y = g.y - py * 20 * g.depth;
        ctx.beginPath();
        ctx.fillStyle = g.cool
          ? `rgba(156,225,255,${(g.a * twinkle).toFixed(3)})`
          : `rgba(255,255,255,${(g.a * twinkle).toFixed(3)})`;
        ctx.arc(x, y, g.r, 0, Math.PI * 2);
        ctx.fill();
      }
      if (!reduce) raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);

    const onVisibility = () => {
      cancelAnimationFrame(raf);
      if (!document.hidden && !reduce) {
        last = performance.now();
        raf = requestAnimationFrame(draw);
      }
    };
    const onResize = () => {
      resize();
      if (reduce) {
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(draw);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("resize", onResize);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [density]);

  return (
    <div className={cn("tv-ambient", className)} aria-hidden="true">
      <canvas ref={ref} className="tv-ambient__canvas" />
    </div>
  );
}

export default AmbientField;
