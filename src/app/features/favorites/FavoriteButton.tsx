import { Star } from "@/shared/ui/icons";
import { cn } from "@/shared/ui/cn";
import { useT } from "@/app/i18n/LanguageContext";

/**
 * L'ÉTOILE UNIQUE DES FAVORIS — même geste et même dessin sur le journal, la
 * bibliothèque, les setups manqués et les fiches ouvertes.
 *
 * `stopPropagation` sur le clic ET le clavier : le bouton vit souvent dans une
 * ligne cliquable (carte, ligne de tableau, en-tête de setup) et ne doit jamais
 * ouvrir l'élément qu'il marque.
 */
export function FavoriteButton({
  active,
  onToggle,
  className,
  iconClassName,
  size = "sm",
  withLabel = false,
}: {
  active: boolean;
  onToggle: () => void;
  className?: string;
  iconClassName?: string;
  size?: "sm" | "md";
  /** Sur téléphone, dans une rangée de boutons texte : l'étoile s'accompagne
   *  de son libellé, comme les autres actions de la rangée. */
  withLabel?: boolean;
}) {
  const { t } = useT();
  const label = active ? t("favorites.remove") : t("favorites.add");
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      onKeyDown={(e) => e.stopPropagation()}
      aria-pressed={active}
      aria-label={label}
      title={label}
      data-active={active || undefined}
      className={cn(
        "shrink-0 rounded-lg transition-colors",
        withLabel
          ? "inline-flex items-center justify-center gap-1.5 px-2.5 text-xs font-semibold"
          : "grid place-items-center",
        size === "sm" ? "h-8" : "h-9",
        !withLabel && (size === "sm" ? "w-8" : "w-9"),
        className,
        // L'état vient APRÈS les surcharges d'appel : une étoile active reste
        // toujours ambrée, même sur une carte sombre ou un bouton de rangée.
        active
          ? "text-amber-300 hover:bg-amber-400/10"
          : "text-slate-500 hover:bg-white/5 hover:text-amber-200 focus-visible:text-amber-200",
      )}
    >
      <Star
        className={cn(
          size === "sm" ? "h-3.5 w-3.5" : "h-4 w-4",
          active && "fill-current",
          iconClassName,
        )}
      />
      {withLabel && <span>{label}</span>}
    </button>
  );
}
