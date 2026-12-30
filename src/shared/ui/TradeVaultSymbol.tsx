import markSrc from "@/assets/tradevault-logo.png";
import { cn } from "./cn";

/**
 * LA MARQUE - le logo TradeVault « Liquid Chrome ».
 *
 * Le T, le V et les trois barres montantes, en chrome liquide brillant avec
 * leurs gouttes en suspension : le fichier livré par la marque, détouré et
 * décliné en icônes (favicon, PWA, carte de partage, rapport). Ce composant
 * est l'unique point d'entrée du sigle dans l'interface : navbar, landing,
 * onboarding, rapports, écran d'erreur et écran de chargement le lisent tous.
 */
export function TradeVaultSymbol({
  className,
  size = 32,
  title,
}: {
  className?: string;
  size?: number | string;
  /** Nom accessible ; sinon le symbole est décoratif. */
  title?: string;
}) {
  return (
    <img
      src={markSrc}
      width={size}
      height={size}
      alt={title ?? ""}
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      draggable={false}
      loading="eager"
      decoding="async"
      className={cn("tv-chrome-mark shrink-0 object-contain select-none", className)}
    />
  );
}
