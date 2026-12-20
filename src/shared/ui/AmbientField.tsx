import { useEffect, useRef } from "react";
import { cn } from "./cn";
import { deviceBudget } from "./deviceBudget";

/**
 * LE CHAMP D'AMBIANCE — la couche vivante de l'environnement (D-024).
 *
 * Deux choses, une seule boucle :
 *  - la PIÈCE de la scène (crêtes, métal liquide, halo — peinte en CSS par
 *    `html[data-scene]`) suit le pointeur de quelques pixels : une parallaxe
 *    en `transform`, aucun repeint ;
 *  - la POUSSIÈRE d'argent (canvas 2D) dérive lentement, plus ou moins dense
 *    selon la scène (aucune sur Obsidienne) et selon l'appareil.
 *
 * Performance : la boucle ne tourne que s'il y a de la poussière à animer ou
 * une parallaxe qui n'a pas fini de rejoindre le pointeur ; elle s'arrête
 * onglet caché. DPR plafonné par le budget de l'appareil. Une seule teinte
 * par passe et `globalAlpha` par grain : aucune chaîne construite par image.
 * `prefers-reduced-motion` : une image fixe, aucune parallaxe. Aucun
 * événement de défilement n'est écouté.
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

/** Densité de poussière propre à chaque scène (voir `argent.css`). */
const SCENE_DUST: Record<string, number> = {
  cosmos: 1,
  eclipse: 0.7,
  horizon: 0.5,
  mercury: 0.35,
  obsidian: 0,
};

/** Amplitude de la parallaxe de la pièce, en pixels. */
const PARALLAX_X = 14;
const PARALLAX_Y = 9;

export function AmbientField({
  density = 1,
  className,
}: {
  /** Multiplicateur de densité supplémentaire (1 par défaut). */
  density?: number;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const scene = sceneRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const budget = deviceBudget();
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    const parallax = !reduce && finePointer && !budget.low;
    const root = document.documentElement;
    let w = 0;
    let h = 0;
    const dpr = Math.min(window.devicePixelRatio || 1, budget.dprCap, 1.5);
    let grains: Grain[] = [];

    const seed = () => {
      const rand = mulberry32(20261219);
      const sceneDust = SCENE_DUST[root.dataset.scene ?? "cosmos"] ?? 1;
      const count = Math.round(
        Math.min(110, Math.max(32, (w * h) / 22000)) *
          Math.max(0.4, density) *
          budget.density *
          sceneDust,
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
      seed();
    };

    // Parallaxe douce : la cible suit le pointeur, la valeur la rejoint en
    // quelques images. Aucun re-render React.
    let px = 0;
    let py = 0;
    let tx = 0;
    let ty = 0;
    let raf = 0;
    let last = performance.now();

    const paint = (dt: number) => {
      ctx.clearRect(0, 0, w, h);
      for (let pass = 0; pass < 2; pass++) {
        const cool = pass === 1;
        ctx.fillStyle = cool ? "rgb(156,225,255)" : "rgb(255,255,255)";
        for (const g of grains) {
          if (g.cool !== cool) continue;
          const twinkle = 0.62 + 0.38 * Math.sin(g.tw);
          ctx.globalAlpha = g.a * twinkle;
          ctx.beginPath();
          ctx.arc(g.x - px * 30 * g.depth, g.y - py * 20 * g.depth, g.r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
      if (reduce) return;
      for (const g of grains) {
        g.x += g.vx * dt * 0.06;
        g.y += g.vy * dt * 0.06;
        g.tw += g.ts * dt;
        if (g.y < -6) {
          g.y = h + 6;
          g.x = Math.random() * w;
        }
        if (g.x < -6) g.x = w + 6;
        if (g.x > w + 6) g.x = -6;
      }
    };

    const frame = (now: number) => {
      raf = 0;
      const dt = Math.min(48, now - last);
      last = now;
      px += (tx - px) * 0.05;
      py += (ty - py) * 0.05;
      if (scene && parallax) {
        scene.style.transform = `translate3d(${(-px * PARALLAX_X).toFixed(2)}px, ${(-py * PARALLAX_Y).toFixed(2)}px, 0)`;
      }
      paint(dt);
      const settling = Math.abs(tx - px) + Math.abs(ty - py) > 0.0015;
      if (!document.hidden && !reduce && (grains.length > 0 || settling)) {
        raf = requestAnimationFrame(frame);
      }
    };

    const wake = () => {
      if (raf || document.hidden) return;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    };

    const onMove = (e: PointerEvent) => {
      tx = e.clientX / Math.max(1, w) - 0.5;
      ty = e.clientY / Math.max(1, h) - 0.5;
      wake();
    };

    resize();
    raf = requestAnimationFrame(frame);
    if (parallax) window.addEventListener("pointermove", onMove, { passive: true });

    const onVisibility = () => {
      cancelAnimationFrame(raf);
      raf = 0;
      if (!document.hidden) wake();
    };
    const onResize = () => {
      resize();
      wake();
    };
    // Changer de scène (Apparence, aperçu au survol) refait la poussière.
    const sceneWatch = new MutationObserver(() => {
      seed();
      wake();
      if (reduce) requestAnimationFrame(frame);
    });
    sceneWatch.observe(root, { attributes: true, attributeFilter: ["data-scene"] });
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("resize", onResize);

    return () => {
      cancelAnimationFrame(raf);
      sceneWatch.disconnect();
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [density]);

  return (
    <div className={cn("tv-ambient", className)} aria-hidden="true">
      <div ref={sceneRef} className="tv-ambient__scene" />
      <canvas ref={ref} className="tv-ambient__canvas" />
    </div>
  );
}

export default AmbientField;
