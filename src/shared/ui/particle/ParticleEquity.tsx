import { useEffect, useRef, useSyncExternalStore } from "react";
import { cn } from "../cn";
import { createEquityField, type EquityFieldHandle } from "./equityField";

/**
 * LA COURBE D'EQUITY EN PARTICULES 3D — le décor vivant d'un chiffre.
 *
 * Posée DERRIÈRE un contenu (le P&L héros du tableau de bord) : le canevas
 * ne capte aucun clic ; le pointeur est lu sur la fenêtre, pour que la
 * courbe réagisse même quand le curseur survole le texte posé dessus.
 *
 * Chargée en `lazy` par l'appelant. Sans WebGL : rien (le graphe classique,
 * avec ses axes, reste la lecture exacte). Mouvement réduit : une image fixe.
 */

const REDUCED_QUERY = "(prefers-reduced-motion: reduce)";

function subscribeReduced(onChange: () => void) {
  const query = window.matchMedia(REDUCED_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

export interface ParticleEquityProps {
  /** Les valeurs d'equity, dans l'ordre du temps (P&L cumulé depuis le départ). */
  values: readonly number[];
  /** Couleurs du P&L (#rrggbb). */
  up?: string;
  down?: string;
  className?: string;
}

export default function ParticleEquity({
  values,
  up = "#61f8ab",
  down = "#f87171",
  className,
}: ParticleEquityProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const field = useRef<EquityFieldHandle | null>(null);
  const reduced = useSyncExternalStore(
    subscribeReduced,
    () => window.matchMedia(REDUCED_QUERY).matches,
    () => false,
  );
  const valuesRef = useRef(values);
  valuesRef.current = values;
  const key = values.join(",");
  // La dernière série posée : le second effet ne relance pas l'arrivée que
  // le premier vient de lancer.
  const appliedKey = useRef<string | null>(null);

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const handle = createEquityField(el, { reduced, up, down });
    if (!handle) return;
    field.current = handle;

    const measure = () => {
      const r = el.getBoundingClientRect();
      if (r.width && r.height) handle.resize(r.width, r.height);
    };
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    observer?.observe(el);
    measure();
    handle.setData(valuesRef.current);
    appliedKey.current = valuesRef.current.join(",");

    // Le pointeur sur toute la fenêtre : la courbe est sous le texte.
    const onMove = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      const r = el.getBoundingClientRect();
      const x = event.clientX - r.left;
      const y = event.clientY - r.top;
      const inside = x >= 0 && y >= 0 && x <= r.width && y <= r.height;
      handle.setPointer(x, y, inside);
    };
    const onLeave = () => handle.setPointer(0, 0, false);
    window.addEventListener("pointermove", onMove, { passive: true });
    document.documentElement.addEventListener("pointerleave", onLeave);

    return () => {
      observer?.disconnect();
      window.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      handle.destroy();
      field.current = null;
    };
  }, [reduced, up, down]);

  // Nouvelles données (période, compte, trade ajouté) : les grains glissent.
  useEffect(() => {
    if (!field.current || appliedKey.current === key) return;
    appliedKey.current = key;
    field.current.setData(valuesRef.current);
  }, [key]);

  return (
    <canvas
      ref={canvas}
      aria-hidden
      className={cn("pointer-events-none block h-full w-full", className)}
    />
  );
}
