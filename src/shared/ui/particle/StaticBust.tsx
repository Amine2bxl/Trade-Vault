import { useMemo } from "react";
import { buildBust } from "./shapes";

/**
 * REPLI STATIQUE du mannequin — utilisé avant le chargement du chunk WebGL
 * et quand WebGL est absent (ou préféré sans mouvement).
 *
 * Même géométrie de buste que le rendu animé, en points SVG : aucune image,
 * aucune dépendance, lisible sans JavaScript côté canvas. Purement décoratif.
 */
export function StaticBust({ className = "" }: { className?: string }) {
  const dots = useMemo(() => {
    const { pos, nor } = buildBust(520);
    const out: { x: number; y: number; r: number; o: number }[] = [];
    for (let i = 0; i < pos.length; i += 3) {
      const z = pos[i + 2];
      const nz = nor[i + 2];
      const depth = Math.min(1, Math.max(0.2, 0.75 - z * 0.35));
      const rim = 0.35 + 0.65 * Math.abs(nz);
      // Les points de derrière sont moins visibles : le buste garde un volume.
      const o = Math.min(0.85, 0.16 + depth * rim * 0.55);
      out.push({ x: pos[i], y: -pos[i + 1], r: 0.011 + (i % 5) * 0.0012, o });
    }
    // Les plus lointains d'abord, pour que les premiers planent devant.
    return out.sort((a, b) => a.o - b.o);
  }, []);

  return (
    <div className={`tv-mm-static ${className}`} aria-hidden>
      <svg viewBox="-1.18 -1.16 2.36 2.42" preserveAspectRatio="xMidYMid meet" role="presentation">
        {dots.map((d, i) => (
          <circle key={i} cx={d.x} cy={d.y} r={d.r} fill="currentColor" opacity={d.o} />
        ))}
      </svg>
    </div>
  );
}
