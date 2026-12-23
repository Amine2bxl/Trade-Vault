import type { KeyboardEvent } from "react";

/**
 * Le clavier d'un groupe de boutons radio : flèches, Début, Fin. À poser sur
 * l'élément `role="radiogroup"`. Une radio cochée se choisit en s'y déplaçant ;
 * sans cela, le second choix de `%` / `$` était hors d'atteinte au clavier.
 */
export function radioKeys(e: KeyboardEvent<HTMLElement>): void {
  const step =
    e.key === "ArrowRight" || e.key === "ArrowDown"
      ? 1
      : e.key === "ArrowLeft" || e.key === "ArrowUp"
        ? -1
        : 0;
  if (!step && e.key !== "Home" && e.key !== "End") return;
  const radios = [
    ...e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]:not([disabled])'),
  ];
  if (radios.length === 0) return;
  e.preventDefault();
  const at = Math.max(
    0,
    radios.findIndex((r) => r.getAttribute("aria-checked") === "true"),
  );
  const next =
    e.key === "Home"
      ? 0
      : e.key === "End"
        ? radios.length - 1
        : (at + step + radios.length) % radios.length;
  radios[next].focus();
  radios[next].click();
}
