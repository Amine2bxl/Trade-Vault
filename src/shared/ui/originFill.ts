/**
 * Remplissage depuis l'origine du pointeur - pour TOUS les boutons
 * (`.btn-primary`, `.btn-ghost`, `.btn-fill`).
 *
 * Un seul écouteur délégué sur `document` sert tous les boutons : boutons
 * React (`Button`), boutons bruts des pages et de la vitrine. Au survol ou à
 * l'appui, l'origine (le point d'entrée du pointeur) et le diamètre qui
 * couvre le bouton sont écrits en variables CSS ; la feuille de style fait
 * grandir le disque depuis ce point. Aucune dépendance, aucun composant à
 * modifier côté appelants.
 */

import "../../app/theme/da-2027.css";
import "../../app/theme/sky-2027.css";

const TARGET = ".btn-primary, .btn-ghost, .btn-fill";

function isDisabled(el: HTMLElement): boolean {
  return el.hasAttribute("disabled") || el.getAttribute("aria-disabled") === "true";
}

function fillAt(el: HTMLElement, clientX: number, clientY: number): void {
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return;
  const x = Math.max(0, Math.min(rect.width, clientX - rect.left));
  const y = Math.max(0, Math.min(rect.height, clientY - rect.top));
  // Le disque doit couvrir le coin le plus éloigné de l'origine.
  const diameter = Math.ceil(
    2 *
      Math.max(
        Math.hypot(x, y),
        Math.hypot(rect.width - x, y),
        Math.hypot(x, rect.height - y),
        Math.hypot(rect.width - x, rect.height - y),
      ),
  );
  el.style.setProperty("--fill-x", `${x.toFixed(1)}px`);
  el.style.setProperty("--fill-y", `${y.toFixed(1)}px`);
  el.style.setProperty("--fill-size", `${diameter}px`);
}

function moveAt(el: HTMLElement, clientX: number, clientY: number): void {
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return;
  // Position du pointeur pour le halo et le liseré qui le suivent.
  el.style.setProperty("--mx", `${(clientX - rect.left).toFixed(1)}px`);
  el.style.setProperty("--my", `${(clientY - rect.top).toFixed(1)}px`);
}

function closestButton(event: Event): HTMLElement | null {
  const target = event.target;
  if (!(target instanceof Element)) return null;
  return target.closest<HTMLElement>(TARGET);
}

/**
 * Installe les écouteurs délégués. Renvoie la fonction de nettoyage.
 * Idempotent côté cycle de vie : à appeler une fois dans un effet racine.
 */
export function installOriginFill(): () => void {
  if (typeof document === "undefined") return () => {};

  const onOver = (e: PointerEvent) => {
    const el = closestButton(e);
    if (!el || isDisabled(el)) return;
    fillAt(el, e.clientX, e.clientY);
    moveAt(el, e.clientX, e.clientY);
    el.dataset.fill = "on";
  };

  const onMove = (e: PointerEvent) => {
    const el = closestButton(e);
    if (!el || isDisabled(el)) return;
    moveAt(el, e.clientX, e.clientY);
  };

  const onOut = (e: PointerEvent) => {
    const el = closestButton(e);
    if (!el) return;
    const next = e.relatedTarget instanceof Element ? e.relatedTarget.closest(TARGET) : null;
    if (next === el) return;
    delete el.dataset.fill;
    delete el.dataset.press;
    el.style.removeProperty("--mx");
    el.style.removeProperty("--my");
  };

  const onDown = (e: PointerEvent) => {
    const el = closestButton(e);
    if (!el || isDisabled(el) || e.button !== 0) return;
    fillAt(el, e.clientX, e.clientY);
    moveAt(el, e.clientX, e.clientY);
    el.dataset.fill = "on";
    el.dataset.press = "on";
  };

  const onUp = (e: PointerEvent) => {
    const el = closestButton(e);
    if (!el) return;
    delete el.dataset.press;
  };

  // Clavier : le disque part du centre, seulement en focus visible.
  const onFocusIn = (e: FocusEvent) => {
    const el = closestButton(e);
    if (!el || isDisabled(el)) return;
    if (!(el instanceof HTMLElement) || !el.matches(":focus-visible")) return;
    const rect = el.getBoundingClientRect();
    fillAt(el, rect.left + rect.width / 2, rect.top + rect.height / 2);
    el.dataset.fill = "on";
  };

  const onFocusOut = (e: FocusEvent) => {
    const el = closestButton(e);
    if (!el) return;
    if (el.matches(":hover")) return;
    delete el.dataset.fill;
    delete el.dataset.press;
  };

  document.addEventListener("pointerover", onOver, true);
  document.addEventListener("pointermove", onMove, true);
  document.addEventListener("pointerout", onOut, true);
  document.addEventListener("pointerdown", onDown, true);
  document.addEventListener("pointerup", onUp, true);
  document.addEventListener("pointercancel", onUp, true);
  document.addEventListener("focusin", onFocusIn, true);
  document.addEventListener("focusout", onFocusOut, true);

  return () => {
    document.removeEventListener("pointerover", onOver, true);
    document.removeEventListener("pointermove", onMove, true);
    document.removeEventListener("pointerout", onOut, true);
    document.removeEventListener("pointerdown", onDown, true);
    document.removeEventListener("pointerup", onUp, true);
    document.removeEventListener("pointercancel", onUp, true);
    document.removeEventListener("focusin", onFocusIn, true);
    document.removeEventListener("focusout", onFocusOut, true);
  };
}
