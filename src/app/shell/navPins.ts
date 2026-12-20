import { useEffect, useLayoutEffect, useState } from "react";
import { HIDDEN_PAGES, SECTIONS, isPage, type Page } from "../types";
import { sectionForPage } from "./navigation";

// Relu avant la peinture côté client : le dock ne clignote pas de la liste
// par défaut vers la liste du trader.
const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

/**
 * LES PAGES ÉPINGLÉES DANS LA BARRE — la barre se personnalise (modèle
 * Orbita, « Personnaliser votre menu »).
 *
 * Le trader choisit les pages qu'il garde dans le dock ; les autres vivent
 * dans le menu « Plus », à un clic, avec leur phrase et leur raccourci.
 * L'ordre n'est pas libre : il suit le déroulé d'une séance (`SECTIONS`),
 * pour que la barre se lise toujours de la préparation à l'analyse.
 *
 * Gardé sur l'appareil (comme le fond d'écran), relu en direct d'un onglet à
 * l'autre par l'événement `storage`, et dans l'onglet par `PINS_EVENT`.
 */

export const NAV_PINS_KEY = "tv.nav.pins.v1";
const PINS_EVENT = "tv:nav-pins";

/** Les pages qui peuvent vivre dans la barre, dans l'ordre d'une séance : ni le compte ni la boîte. */
export const PINNABLE: readonly Page[] = SECTIONS.filter((s) => s.id !== "settings")
  .flatMap((s) => s.pages as readonly Page[])
  .filter((p) => !HIDDEN_PAGES.includes(p));

export const DEFAULT_PINS: readonly Page[] = [
  "dashboard",
  "checklist",
  "news",
  "journal",
  "calendar",
  "analytics",
  "mistakes",
  "insights",
];

/** Au-delà, la barre déborde sur un portable de 1280 px. */
export const MAX_PINS = 10;

/** Une liste lue du stockage : pages connues, épinglables, uniques, dans l'ordre. */
export function sanitizePins(value: unknown): Page[] {
  if (!Array.isArray(value)) return [...DEFAULT_PINS];
  const wanted = new Set(value.filter((v): v is Page => isPage(v) && PINNABLE.includes(v)));
  const pins = PINNABLE.filter((p) => wanted.has(p)).slice(0, MAX_PINS);
  return pins.length > 0 ? pins : [...DEFAULT_PINS];
}

/** Épingle ou retire une page ; la dernière page reste, le plafond tient. */
export function togglePin(pins: readonly Page[], page: Page): Page[] {
  if (!PINNABLE.includes(page)) return [...pins];
  if (pins.includes(page)) {
    return pins.length > 1 ? pins.filter((p) => p !== page) : [...pins];
  }
  if (pins.length >= MAX_PINS) return [...pins];
  const next = new Set([...pins, page]);
  return PINNABLE.filter((p) => next.has(p));
}

/**
 * L'entrée du dock qui s'allume pour la page ouverte : elle-même si elle est
 * épinglée, sinon la première épinglée de son espace (ses vues restent à un
 * onglet sous le titre), sinon rien — la page est alors dans « Plus ».
 */
export function activePinFor(page: Page, pins: readonly Page[]): Page | null {
  if (pins.includes(page)) return page;
  const section = sectionForPage(page);
  if (!section) return null;
  return pins.find((p) => sectionForPage(p) === section) ?? null;
}

export function loadPins(): Page[] {
  if (typeof window === "undefined") return [...DEFAULT_PINS];
  try {
    const raw = window.localStorage.getItem(NAV_PINS_KEY);
    return raw ? sanitizePins(JSON.parse(raw)) : [...DEFAULT_PINS];
  } catch {
    return [...DEFAULT_PINS];
  }
}

export function savePins(pins: readonly Page[]): void {
  try {
    window.localStorage.setItem(NAV_PINS_KEY, JSON.stringify(pins));
  } catch {
    /* stockage indisponible : le choix vaut pour la session */
  }
  window.dispatchEvent(new CustomEvent(PINS_EVENT));
}

export function resetPins(): void {
  try {
    window.localStorage.removeItem(NAV_PINS_KEY);
  } catch {
    /* rien à effacer */
  }
  window.dispatchEvent(new CustomEvent(PINS_EVENT));
}

/** Les épingles courantes, relues à chaque changement (cet onglet ou un autre). */
export function usePins(): Page[] {
  const [pins, setPins] = useState<Page[]>(() => [...DEFAULT_PINS]);
  useIsoLayoutEffect(() => {
    const sync = () => setPins(loadPins());
    sync();
    const onStorage = (e: StorageEvent) => {
      if (e.key === NAV_PINS_KEY) sync();
    };
    window.addEventListener(PINS_EVENT, sync);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(PINS_EVENT, sync);
      window.removeEventListener("storage", onStorage);
    };
  }, []);
  return pins;
}
