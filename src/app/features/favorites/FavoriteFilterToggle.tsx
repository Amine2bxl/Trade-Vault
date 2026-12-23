import { Star } from "@/shared/ui/icons";
import { cn } from "@/shared/ui/cn";
import { useT } from "@/app/i18n/LanguageContext";

/**
 * LE FILTRE « FAVORIS SEULEMENT » — posé à côté de la recherche, visible sans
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
      className={cn(
        "inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold transition-colors md:h-9 sm:px-3",
        active
          ? "border-amber-400/35 bg-amber-400/10 text-amber-300"
          : "border-white/[0.06] bg-white/[0.03] text-slate-400 hover:border-white/[0.12] hover:text-white",
        className,
      )}
    >
      <Star className={cn("h-3.5 w-3.5", active && "fill-current")} />
      <span className="sr-only sm:not-sr-only sm:whitespace-nowrap">{label}</span>
    </button>
  );
}
