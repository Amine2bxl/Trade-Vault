import { useEffect, useRef } from "react";
import { deviceBudget } from "./deviceBudget";

/**
 * LA TRAÎNÉE DE MERCURE — le curseur du produit (D-024).
 *
 * L'idée vient de la traînée d'encre d'Orbita ; la matière est celle de
 * Lunea : un filet de métal liquide, effilé, qui s'évapore en 420 ms. Elle
 * vit DANS la fenêtre de contenu, derrière les blocs (`z-index: -1`) : elle
 * dessine dans l'espace, jamais sur un chiffre. Le curseur système reste
 * le curseur — on n'en masque aucun.
 *
 * Coût : une toile 2D, une boucle qui ne tourne que tant qu'un point de la
 * traînée est vivant (immobile = aucune image), DPR plafonné, deux passes de
 * trait par image. Rien sur un écran tactile, sous `prefers-reduced-motion`
 * ou sur un appareil modeste (`deviceBudget`).
 */
const LIFE = 420;
const MAX_POINTS = 28;

interface TrailPoint {
  x: number;
  y: number;
  t: number;
}

export function CursorTrail() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const budget = deviceBudget();
    if (budget.low) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, budget.dprCap, 1.5);
    let w = 0;
    let h = 0;
    const resize = () => {
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
    };
    resize();

    const points: TrailPoint[] = [];
    let raf = 0;

    const stroke = (now: number, width: number, alpha: number) => {
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1];
        const b = points[i];
        const life = 1 - (now - b.t) / LIFE;
        if (life <= 0) continue;
        const along = i / points.length;
        ctx.globalAlpha = alpha * life * along;
        ctx.lineWidth = width * (0.25 + 0.75 * along) * (0.4 + 0.6 * life);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        // Courbe par les milieux : un filet continu, pas une ligne brisée.
        ctx.quadraticCurveTo(a.x, a.y, (a.x + b.x) / 2, (a.y + b.y) / 2);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    };

    const frame = (now: number) => {
      raf = 0;
      while (points.length && now - points[0].t > LIFE) points.shift();
      ctx.clearRect(0, 0, w, h);
      if (points.length > 1) {
        ctx.strokeStyle = "#dfe3e7";
        stroke(now, 7, 0.05); // le corps du mercure, large et presque invisible
        ctx.strokeStyle = "#ffffff";
        stroke(now, 1.8, 0.32); // l'arête qui accroche la lumière
        ctx.globalAlpha = 1;
      }
      if (points.length) raf = requestAnimationFrame(frame);
    };

    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      points.push({ x: e.clientX, y: e.clientY, t: performance.now() });
      if (points.length > MAX_POINTS) points.shift();
      if (!raf) raf = requestAnimationFrame(frame);
    };

    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("resize", resize);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("resize", resize);
    };
  }, []);

  return <canvas ref={ref} className="lu-trail" aria-hidden="true" />;
}

export default CursorTrail;
