/**
 * LES COUCHES OUVERTES, de la première à la dernière.
 *
 * Fenêtre, feuille et visionneuse écoutent toutes Échap sur `document`. Sans
 * ordre commun, une seule pression fermait la capture ET le formulaire d'où on
 * l'avait ouverte. Seule la couche du dessus répond au clavier.
 */
const layers: object[] = [];

/** Pose une couche au-dessus des autres ; la fonction rendue la retire. */
export function pushOverlay(layer: object): () => void {
  layers.push(layer);
  return () => {
    const at = layers.lastIndexOf(layer);
    if (at >= 0) layers.splice(at, 1);
  };
}

export const isTopOverlay = (layer: object) => layers[layers.length - 1] === layer;
