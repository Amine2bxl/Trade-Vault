/**
 * LA BOUCLE DE FOCUS d'une fenêtre : quel élément reçoit le focus à la place de
 * celui que le navigateur aurait choisi. `null` = laisser faire.
 *
 * Séparée du DOM pour être testée : la règle tient dans cette fonction, `Modal`
 * ne fait que lui dire où se trouve le focus.
 */
export type FocusPlace =
  /** Dans la fenêtre. */
  | "inside"
  /** Dans une couche ouverte PAR-DESSUS elle (liste, bulle, barre d'outils) : elle
   *  gère son propre clavier, on n'y touche pas. */
  | "above"
  /** Derrière la fenêtre, ou nulle part. */
  | "behind";

export function loopTarget<T>(
  items: readonly T[],
  active: T | null,
  place: FocusPlace,
  backwards: boolean,
): T | null {
  if (place === "above" || items.length === 0) return null;
  const first = items[0];
  const last = items[items.length - 1];
  if (place === "behind") return backwards ? last : first;
  const index = active === null ? -1 : items.indexOf(active);
  // Le panneau lui-même a le focus à l'ouverture : reculer mène à la fin.
  if (backwards) return index <= 0 ? last : null;
  return index === items.length - 1 ? first : null;
}

const FOCUSABLE =
  'a[href], area[href], button, input, select, textarea, summary, iframe, [tabindex], [contenteditable="true"]';

/** Les arrêts de Tab d'un panneau, dans l'ordre du document. */
export function tabStops(panel: HTMLElement): HTMLElement[] {
  return [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) =>
      el.tabIndex >= 0 &&
      !el.matches(":disabled, [type=hidden]") &&
      !el.closest("[inert]") &&
      el.getClientRects().length > 0 &&
      getComputedStyle(el).visibility !== "hidden",
  );
}

/** Où est le focus par rapport à la fenêtre. Une couche ouverte depuis elle est
 *  un portail ajouté APRÈS elle dans `<body>` : elle la suit dans le document. */
export function focusPlace(panel: HTMLElement, active: Element | null): FocusPlace {
  if (!active || active === document.body) return "behind";
  if (panel.contains(active)) return "inside";
  return panel.compareDocumentPosition(active) & Node.DOCUMENT_POSITION_FOLLOWING
    ? "above"
    : "behind";
}
