import markSrc from "@/assets/tradevault-logo.webp";
import { cn } from "./cn";

/**
 * LA MARQUE - le logo TradeVault « Liquid Chrome ».
 *
 * Le T, le V et les trois barres montantes, en chrome liquide brillant avec
 * leurs gouttes en suspension : le fichier livre par la marque, detoure et
 * decline en icones (favicon, PWA, carte de partage, rapport). Ce composant
 * est l'unique point d'entree du sigle dans l'interface : navbar, landing,
 * onboarding, rapports, ecran d'erreur et ecran de chargement le lisent tous.
 */
export function TradeVaultSymbol({
  className,
  size = 32,
  title,
}: {
  className?: string;
  size?: number | string;
  /** Nom accessible ; sinon le symbole est decoratif. */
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
