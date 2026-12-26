import { useId, useMemo } from "react";
import { cn } from "@/shared/ui/cn";

const W = 600;
const H = 160;
const PAD = 10;

/**
 * LA COURBE LUMINEUSE — le P&L cumulé d'une liste, en un trait d'argent.
 *
 * `steps` est la suite des résultats, du plus ancien au plus récent ; la courbe
 * part de zéro et les additionne. Le trait est blanc : le vert et le rouge
 * restent au montant écrit à côté. Le pointillé marque zéro, le point allumé
 * la dernière valeur. Le conteneur donne la hauteur (`className`).
 */
export function PnlCurve({
  steps,
  label,
  className,
}: {
  steps: readonly number[];
  label: string;
  className?: string;
}) {
  const id = useId();
  const shape = useMemo(() => {
    if (steps.length === 0) return null;
    let sum = 0;
    const values = [0, ...steps.map((s) => (sum += s))];
    const min = Math.min(...values);
    const max = Math.max(...values);
    const span = max - min || 1;
    const x = (i: number) => (i / (values.length - 1)) * W;
    const y = (v: number) => PAD + (1 - (v - min) / span) * (H - PAD * 2);
    const line = values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`);
    return {
      line: line.join(""),
      area: `${line.join("")}L${W} ${H}L0 ${H}Z`,
      zero: y(0),
      last: (y(sum) / H) * 100,
    };
  }, [steps]);
  if (!shape) return null;
  return (
    <div className={cn("pnl-curve", className)} role="img" aria-label={label}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id={`${id}-f`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#fff" stopOpacity="0.2" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
          <linearGradient id={`${id}-s`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#fff" stopOpacity="0.25" />
            <stop offset="1" stopColor="#fff" />
          </linearGradient>
        </defs>
        <path d={shape.area} fill={`url(#${id}-f)`} />
        <line
          x1="0"
          x2={W}
          y1={shape.zero}
          y2={shape.zero}
          stroke="#fff"
          strokeOpacity="0.16"
          strokeDasharray="3 5"
          vectorEffect="non-scaling-stroke"
        />
        <path
          d={shape.line}
          fill="none"
          stroke={`url(#${id}-s)`}
          strokeWidth="1.75"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <span className="pnl-curve-dot" style={{ top: `${shape.last}%` }} aria-hidden="true" />
    </div>
  );
}
