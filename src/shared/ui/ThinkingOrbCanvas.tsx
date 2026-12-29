import { useEffect, useRef } from "react";
import {
  MODE_FRAMES,
  paintFrame,
  resolvePreset,
  type OrbSize,
  type OrbState,
} from "thinking-orbs/engine";

/**
 * L'ORBE DE RÉFLEXION — le moteur de `thinking-orbs` sur notre propre canvas.
 *
 * Pourquoi le moteur et pas le composant `ThinkingOrb` : sous React 19, la
 * prop `ref` arrive dans `...rest` du composant et écrase sa `ref` interne
 * (`...rest` est étalé après `ref`) ; le canvas garde alors sa taille par
 * défaut (300 × 150) et ne peint jamais. Ici, la `ref` est posée directement
 * sur le canvas, et les images viennent des neuf cadres réglés du paquet
 * (`MODE_FRAMES`, `resolvePreset`, `paintFrame`) — même rendu, même vitesse.
 */
export function ThinkingOrbCanvas({
  state,
  size = 64,
  speed = 1,
  paused = false,
  className,
  label,
}: {
  state: OrbState;
  size?: OrbSize;
  /** Multiplie l'horloge de l'animation. */
  speed?: number;
  /** Fige l'image. */
  paused?: boolean;
  className?: string;
  /** Nom accessible ; sinon décoratif. */
  label?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const { mode, speed: baseSpeed, opts } = resolvePreset(state, size);
    const frameFn = MODE_FRAMES[mode];
    const effectiveSpeed = baseSpeed * speed;
    const draw = (tSec: number) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);
      paintFrame(ctx, frameFn(size, tSec, opts), true);
    };

    // Mouvement réduit : une image fixe, comme le paquet.
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      draw(0.6);
      return;
    }

    let raf = 0;
    let running = false;
    const loop = () => {
      draw((performance.now() / 1000) * effectiveSpeed);
      if (running) raf = requestAnimationFrame(loop);
    };
    const start = () => {
      if (running || paused) return;
      running = true;
      raf = requestAnimationFrame(loop);
    };
    const stop = () => {
      running = false;
      cancelAnimationFrame(raf);
    };

    draw((performance.now() / 1000) * effectiveSpeed);

    let visible = true;
    const io =
      typeof IntersectionObserver !== "undefined"
        ? new IntersectionObserver(([entry]) => {
            visible = entry.isIntersecting;
            if (visible && document.visibilityState !== "hidden") start();
            else stop();
          })
        : null;
    io?.observe(canvas);
    const onVisibility = () => {
      if (document.visibilityState === "hidden") stop();
      else if (visible) start();
    };
    document.addEventListener("visibilitychange", onVisibility);
    if (!io) start();

    return () => {
      stop();
      io?.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [state, size, speed, paused]);

  return (
    <canvas
      ref={ref}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={className}
      style={{ width: size, height: size, display: "block" }}
    />
  );
}
