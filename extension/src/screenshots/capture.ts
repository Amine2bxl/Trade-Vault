import { LIMITS } from "../../../src/modules/platforms/types";

/**
 * LA CAPTURE DU GRAPHIQUE — au moment même de l'événement.
 *
 * `captureVisibleTab` photographie l'onglet ACTIF d'une fenêtre (la page, sans
 * l'interface du navigateur) : si le trader a changé d'onglet, l'image
 * montrerait autre chose que son graphique. On vérifie donc, juste avant, que
 * l'onglet qui a signalé l'événement est l'onglet actif de SA fenêtre et que
 * cette fenêtre n'est pas réduite (le focus, lui, n'est pas exigé : le trader
 * peut écrire dans une autre fenêtre). Une image UNIFORME (fenêtre masquée,
 * rendu suspendu) est refusée : aucune capture plutôt qu'une capture fausse
 * ou vide, jamais celle d'un autre onglet. Chrome limite l'appel à 2 par seconde
 * (`MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND`) : les captures sont
 * sérialisées et espacées.
 *
 * Une capture ratée ne bloque jamais le trade : elle est seulement absente.
 */

export type CaptureFailure =
  | "tab_hidden"
  | "window_minimized"
  | "blank_frame"
  | "too_large"
  | `capture_failed${string}`;

const MIN_SPACING_MS = 550;
const MAX_WIDTH = 1920;
let last = 0;
let queue: Promise<unknown> = Promise.resolve();

/**
 * Une image d'une seule couleur (à quelques niveaux près) n'est pas un
 * graphique : fenêtre masquée ou rendu suspendu. 64 points suffisent.
 */
export function isUniform(
  ctx: { getImageData(x: number, y: number, w: number, h: number): { data: ArrayLike<number> } },
  width: number,
  height: number,
): boolean {
  const { data } = ctx.getImageData(0, 0, width, height);
  let min = 255;
  let max = 0;
  for (let i = 0; i < 64; i++) {
    const x = Math.floor(((i % 8) + 0.5) * (width / 8));
    const y = Math.floor((Math.floor(i / 8) + 0.5) * (height / 8));
    const p = (y * width + x) * 4;
    const lum = (data[p] + data[p + 1] + data[p + 2]) / 3;
    min = Math.min(min, lum);
    max = Math.max(max, lum);
  }
  return max - min < 3;
}

/** Réduit à 1920 px de large et ré-encode en JPEG sous la limite du serveur. */
export async function compress(dataUrl: string): Promise<Blob | CaptureFailure> {
  const source = await (await fetch(dataUrl)).blob();
  const bitmap = await createImageBitmap(source);
  const scale = Math.min(1, MAX_WIDTH / bitmap.width);
  const canvas = new OffscreenCanvas(
    Math.round(bitmap.width * scale),
    Math.round(bitmap.height * scale),
  );
  const ctx = canvas.getContext("2d");
  if (!ctx) return "capture_failed";
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  if (isUniform(ctx, canvas.width, canvas.height)) return "blank_frame";
  for (const quality of [0.82, 0.68, 0.55]) {
    const blob = await canvas.convertToBlob({ type: "image/jpeg", quality });
    if (blob.size <= LIMITS.maxScreenshotBytes) return blob;
  }
  return "too_large";
}

async function captureOnce(tabId: number, windowId: number): Promise<Blob | CaptureFailure> {
  try {
    const [tab, win] = await Promise.all([chrome.tabs.get(tabId), chrome.windows.get(windowId)]);
    if (!tab.active || tab.windowId !== windowId) return "tab_hidden";
    if (win.state === "minimized") return "window_minimized";
    const wait = last + MIN_SPACING_MS - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    last = Date.now();
    const dataUrl = await chrome.tabs.captureVisibleTab(windowId, { format: "jpeg", quality: 90 });
    return await compress(dataUrl);
  } catch (e) {
    // Le message de Chrome dit POURQUOI (permission, onglet fermé…) : il va
    // au journal de la fenêtre, borné.
    return `capture_failed: ${String((e as Error)?.message ?? e).slice(0, 120)}`;
  }
}

/** File unique : deux clôtures simultanées ne dépassent pas le quota de Chrome. */
export function captureTab(tabId: number, windowId: number): Promise<Blob | CaptureFailure> {
  const next = queue.then(() => captureOnce(tabId, windowId));
  queue = next.catch(() => undefined);
  return next;
}
