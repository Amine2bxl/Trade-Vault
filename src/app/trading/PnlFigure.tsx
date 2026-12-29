import type { ReactNode } from "react";
import { cn } from "@/shared/ui/cn";
import { formatMoney } from "@/shared/currency";
import { TrendingDown, TrendingUp } from "@/shared/ui/icons";

/**
 * PnlFigure — le résultat d'une page (D-042).
 *
 * Le montant reste blanc : c'est la mesure. La pastille porte le sens, par la
 * flèche ET par la couleur, pour rester lisible sans distinguer vert et rouge.
 * `detail` complète la flèche (un pourcentage, un R) quand il existe.
 */
export function PnlFigure({
  label,
  value,
  empty = false,
  detail,
  className,
}: {
  label: string;
  value: number;
  /** Aucun trade : le zéro s'éteint et ne porte aucun sens. */
  empty?: boolean;
  detail?: ReactNode;
  className?: string;
}) {
  const gain = value > 0;
  return (
    <div className={cn("tv-pnl", className)}>
      <span className="tv-label">{label}</span>
      <span className="ins-read-row">
        <span className={cn("tv-figure ins-figure tv-pnl-value", empty && "is-empty")}>
          {formatMoney(empty ? 0 : value, { signed: !empty })}
        </span>
        {!empty && value !== 0 && (
          <span className={cn("tv-figure ins-delta", gain ? "is-gain" : "is-loss")}>
            {gain ? (
              <TrendingUp className="h-3.5 w-3.5" aria-hidden />
            ) : (
              <TrendingDown className="h-3.5 w-3.5" aria-hidden />
            )}
            {detail}
          </span>
        )}
      </span>
    </div>
  );
}
