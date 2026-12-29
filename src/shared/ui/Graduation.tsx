import type { CSSProperties } from "react";
import { cn } from "./cn";

/**
 * Graduation — LA JAUGE EN RÈGLE GRADUÉE (D-042).
 *
 * Remplace les anneaux : une proportion se compare sur une même ligne de base,
 * pas d'un cercle à l'autre. Chaque trait vaut une part égale de l'échelle ;
 * `mark` pose un repère (seuil de rentabilité, facteur 1) que la valeur doit
 * dépasser. Un seul élément peint par dégradé : aucune liste de traits dans le
 * DOM, aucune animation en boucle.
 *
 * Décorative pour un lecteur d'écran : le chiffre voisin porte la valeur.
 */
export function Graduation({
  value,
  mark,
  title,
  className,
}: {
  /** Part remplie, de 0 à 1. */
  value: number;
  /** Repère facultatif, de 0 à 1. */
  mark?: number | null;
  /** Ce que veut dire le repère, au survol. */
  title?: string;
  className?: string;
}) {
  const clamp = (n: number) => Math.max(0, Math.min(1, Number.isFinite(n) ? n : 0));
  return (
    <span
      className={cn("tv-grad", className)}
      title={title}
      aria-hidden
      style={{ "--grad-v": `${clamp(value) * 100}%` } as CSSProperties}
    >
      <span className="tv-grad-fill" />
      {mark !== undefined && mark !== null && (
        <span className="tv-grad-mark" style={{ left: `${clamp(mark) * 100}%` }} />
      )}
    </span>
  );
}
