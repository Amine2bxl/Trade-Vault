/**
 * LES IMAGES À PARTAGER - le socle commun (outil du coût des erreurs, trade).
 *
 * L'image est dessinée dans le navigateur : rien ne quitte l'appareil tant que
 * la personne ne l'a pas elle-même enregistrée ou envoyée.
 */
export const SHARE_W = 1200;
export const SHARE_H = 630;

export interface ShareCanvas {
  c: CanvasRenderingContext2D;
  font: (weight: number, size: number) => void;
  toPng: () => Promise<Blob>;
}

/** Fond noir, lueur d'angle et nom du produit : la même carte partout. */
export async function createShareCanvas(): Promise<ShareCanvas> {
  const canvas = document.createElement("canvas");
  canvas.width = SHARE_W;
  canvas.height = SHARE_H;
  const c = canvas.getContext("2d");
  if (!c) throw new Error("canvas");
  await document.fonts?.ready;
  const family = getComputedStyle(document.body).fontFamily || "sans-serif";
  const font = (weight: number, size: number) => {
    c.font = `${weight} ${size}px ${family}`;
  };

  c.fillStyle = "#000";
  c.fillRect(0, 0, SHARE_W, SHARE_H);
  const glow = c.createRadialGradient(SHARE_W, 0, 0, SHARE_W, 0, 760);
  glow.addColorStop(0, "rgba(255,255,255,0.10)");
  glow.addColorStop(1, "rgba(255,255,255,0)");
  c.fillStyle = glow;
  c.fillRect(0, 0, SHARE_W, SHARE_H);

  // Le sigle chrome, puis le nom : la marque de toutes les images partagees.
  try {
    const mark = new Image();
    mark.src = "/branding/tradevault-mark.webp";
    await mark.decode();
    if (mark.naturalWidth > 0) c.drawImage(mark, 52, 34, 72, 72);
  } catch {
    // logo indisponible : le nom seul suffit
  }
  font(600, 26);
  c.fillStyle = "#fff";
  c.fillText("TradeVault", 136, 80);

  const toPng = () =>
    new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("blob"))), "image/png"),
    );
  return { c, font, toPng };
}

export function saveImage(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Vrai si le navigateur ouvre une feuille de partage (surtout les téléphones). */
export const canShareImage = (): boolean =>
  typeof navigator !== "undefined" && typeof navigator.share === "function";

/** Fermer la feuille de partage n'est pas une panne : seule une vraie erreur remonte. */
export async function shareImage(
  blob: Blob,
  name: string,
  text: { title: string; url: string },
): Promise<void> {
  const file = new File([blob], name, { type: "image/png" });
  try {
    await navigator.share(
      navigator.canShare?.({ files: [file] }) ? { files: [file], ...text } : text,
    );
  } catch (e) {
    if ((e as Error)?.name !== "AbortError") throw e;
  }
}
