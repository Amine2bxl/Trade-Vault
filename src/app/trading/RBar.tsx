import { cn } from "@/shared/ui/cn";

/**
 * RBar - le R d'un trade, de part et d'autre d'un axe (D-042).
 *
 * À droite et plein quand il est gagné, à gauche et hachuré quand il est
 * perdu : le résultat se lit sans distinguer le vert du rouge. `max` est
 * l'échelle commune de la liste ; sans R mesuré, seul l'axe reste.
 */
export function RBar({ r, max, className }: { r: number | null; max: number; className?: string }) {
  const half = r === null || max <= 0 ? 0 : Math.min(1, Math.abs(r) / max) * 50;
  return (
    <span className={cn("tv-rbar", className)} aria-hidden>
      {half > 0 && (
        <span
          className={r !== null && r < 0 ? "is-loss" : "is-gain"}
          style={{ width: `${half}%` }}
        />
      )}
    </span>
  );
}
