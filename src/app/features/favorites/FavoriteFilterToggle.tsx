import { Star } from "@/shared/ui/icons";
import { cn } from "@/shared/ui/cn";
import { useT } from "@/app/i18n/LanguageContext";

/**
 * LE FILTRE « FAVORIS SEULEMENT » - posé à côté de la recherche, visible sans
 * ouvrir la feuille de filtres : marquer une étoile ne sert que si on peut
 * retrouver ses éléments marqués d'un geste.
 */
export function FavoriteFilterToggle({
  active,
  onToggle,
  className,
}: {
  active: boolean;
  onToggle: () => void;
  className?: string;
}) {
  const { t } = useT();
  const label = t("favorites.only");
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={active}
      aria-label={label}
      title={label}
      className={cn("tv-fav-toggle", className)}
    >
      <Star className={cn("h-3.5 w-3.5", active && "fill-current")} />
      <span className="sr-only sm:not-sr-only sm:whitespace-nowrap">{label}</span>
    </button>
  );
}
