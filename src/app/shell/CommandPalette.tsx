import AppleSpotlight, { type AppleSpotlightProps } from "./AppleSpotlight";

/**
 * LA PALETTE DE COMMANDES — même entrée pour l'app (`⌘K`, bouton Rechercher),
 * nouvelle peau : la recherche façon Spotlight (`AppleSpotlight`). Le câblage
 * des trades, des pages et des actions reste ici, côté shell.
 */
export default function CommandPalette(props: AppleSpotlightProps) {
  return <AppleSpotlight {...props} />;
}
