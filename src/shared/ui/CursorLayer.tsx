import { useEffect, useRef, useState } from "react";
import { deviceBudget } from "./deviceBudget";
import { CursorTrail } from "./CursorTrail";
import { readCursorStyle, subscribeCursorStyle, type CursorStyle } from "./cursorPref";

/**
 * LA COUCHE DE CURSEUR — un seul point de montage pour les styles.
 *
 * `orb3d` (défaut) : la sphère chromée en relief — elle REMPLACE le pointeur
 * système, qui est masqué tant qu'elle vit. `trail` : la traînée de mercure.
 * `glow` : le halo blanc derrière le pointeur. `off` : rien (pointeur natif).
 * Le choix vit dans Apparence, sur l'appareil ; changer le style le remplace
 * en direct, sans recharger.
 */
export function CursorLayer() {
  const [style, setStyle] = useState<CursorStyle>(() => readCursorStyle());
  useEffect(() => subscribeCursorStyle(setStyle), []);

  // La sphère 3D est le curseur : le natif s'efface, sur pointeur fin
  // seulement. Tactile, mouvement réduit ou appareil modeste : rien n'est
  // masqué, le pointeur système reste.
  useEffect(() => {
    const root = document.documentElement;
    const custom = style === "orb3d" && cursorAllowed();
    root.classList.toggle("tv-cursor-custom", custom);
    return () => root.classList.remove("tv-cursor-custom");
  }, [style]);

  if (style === "trail") return <CursorTrail />;
  if (style === "orb3d") return <Cursor3D />;
  if (style === "glow") return <CursorGlow />;
  return null;
}

/** Garde commune : pointeur fin, mouvement accepté, appareil à l'aise. */
function cursorAllowed(): boolean {
  if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return false;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
  return !deviceBudget().low;
}

/**
 * LA SPHÈRE 3D — le curseur en volume, façon Liquid Trading Journal.
 *
 * C'est LE curseur : le natif est masqué par `html.tv-cursor-custom` (voir
 * `CursorLayer`). Une petite bille chromée suit le pointeur de près — un
 * léger retard crée la masse. Sa rotation suit la vitesse du déplacement et
 * la bille s'aplatit un peu dans l'axe du mouvement (squash & stretch),
 * comme une goutte de métal. `transform` seulement, boucle arrêtée au repos.
 */
export function Cursor3D() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || !cursorAllowed()) return;

    let cibleX = window.innerWidth / 2;
    let cibleY = window.innerHeight / 2;
    let x = cibleX;
    let y = cibleY;
    let vx = 0;
    let vy = 0;
    let raf = 0;
    let vivant = false;
    let visible = false;

    const boucle = () => {
      const dx = cibleX - x;
      const dy = cibleY - y;
      // Rattrapage rapide : le curseur reste précis sous la main.
      x += dx * 0.45;
      y += dy * 0.45;
      vx = vx * 0.82 + dx * 0.18;
      vy = vy * 0.82 + dy * 0.18;
      const speed = Math.min(1, Math.hypot(vx, vy) / 44);
      const rotY = Math.max(-32, Math.min(32, vx * 0.9));
      const rotX = Math.max(-28, Math.min(28, -vy * 0.9));
      const stretch = 1 + speed * 0.28;
      const squeeze = 1 - speed * 0.16;
      el.style.transform =
        `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%) ` +
        `perspective(220px) rotateX(${rotX.toFixed(2)}deg) rotateY(${rotY.toFixed(2)}deg) ` +
        `scale(${stretch.toFixed(3)}, ${squeeze.toFixed(3)}) rotate(${(
          (x * 0.35 + y * 0.2) %
          360
        ).toFixed(1)}deg)`;
      if (Math.abs(dx) < 0.05 && Math.abs(dy) < 0.05 && speed < 0.01) {
        vivant = false;
        return;
      }
      raf = requestAnimationFrame(boucle);
    };

    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      cibleX = e.clientX;
      cibleY = e.clientY;
      if (!visible) {
        visible = true;
        el.dataset.on = "1";
      }
      if (!vivant) {
        vivant = true;
        raf = requestAnimationFrame(boucle);
      }
    };
    const onLeave = () => {
      visible = false;
      delete el.dataset.on;
    };

    window.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerleave", onLeave);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerleave", onLeave);
    };
  }, []);

  return (
    <div ref={ref} className="lu-cursor3d" aria-hidden="true">
      <span className="lu-cursor3d-ring" />
      <span className="lu-cursor3d-ball" />
    </div>
  );
}

/**
 * LE HALO — une lueur blanche très douce derrière le pointeur.
 *
 * Un seul dégradé radial déplacé par `transform`, avec un retard de 10 % :
 * le halo traîne un peu, on lit une lumière posée dans l'espace, pas une
 * pastille collée au curseur. Rien au-dessus du contenu (le halo est monté
 * dans la fenêtre, derrière les blocs), rien sur tactile ni mouvement réduit.
 */
export function CursorGlow() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || !cursorAllowed()) return;

    let cibleX = window.innerWidth / 2;
    let cibleY = window.innerHeight / 2;
    let x = cibleX;
    let y = cibleY;
    let raf = 0;
    let vivant = false;
    let visible = false;

    const boucle = () => {
      const dx = cibleX - x;
      const dy = cibleY - y;
      x += dx * 0.1;
      y += dy * 0.1;
      el.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%)`;
      if (Math.abs(dx) < 0.05 && Math.abs(dy) < 0.05) {
        vivant = false;
        return;
      }
      raf = requestAnimationFrame(boucle);
    };

    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      cibleX = e.clientX;
      cibleY = e.clientY;
      if (!visible) {
        visible = true;
        el.dataset.on = "1";
      }
      if (!vivant) {
        vivant = true;
        raf = requestAnimationFrame(boucle);
      }
    };
    const onLeave = () => {
      visible = false;
      delete el.dataset.on;
    };

    window.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerleave", onLeave);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerleave", onLeave);
    };
  }, []);

  return <div ref={ref} className="lu-cursor-glow" aria-hidden="true" />;
}

export default CursorLayer;
