import type { ReactNode } from "react";
import { cn } from "./cn";
import { density } from "./tokens";

/**
 * EmptyState — the one way a screen says "nothing here yet". Same glass
 * surface as everywhere else, centered, with room for a guided next step
 * (ROADMAP P2 #19: empty states become pedagogical, not dead ends).
 */
export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("glass tv-empty", density.cardPadLoose, className)}>
      {icon && <div className="tv-empty-icon">{icon}</div>}
      <p className="tv-empty-title">{title}</p>
      {description && <p className="tv-empty-text">{description}</p>}
      {action && <div className="mt-5 flex justify-center">{action}</div>}
    </div>
  );
}
