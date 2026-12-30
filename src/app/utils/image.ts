// Shared client-side image compression. Used by Trade and Missed Setup uploads so
// large high-DPI screenshots (often >8 MB PNG) never fail on upload/size limits.

// 3840 px sur le grand côté : une capture 4K UHD reste en 4K dans la
// bibliothèque des trades (un graphique doit rester lisible en plein écran).
const MAX_EDGE = 3840;
const QUALITY = 0.95; // très haute qualité : le texte des bougies reste net même zoomé
// Le bucket `trade-screenshots` accepte 5 Mo par fichier tant que la migration
// des pièces jointes n'est pas appliquée : au-delà, on réessaie plus léger
// plutôt que de perdre la capture.
const MAX_BYTES = 4.5 * 1024 * 1024;
const FALLBACK_QUALITIES = [0.88, 0.8, 0.7, 0.6];

function drawToCanvas(file: File, maxEdge = MAX_EDGE): Promise<HTMLCanvasElement> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = (e) => {
      const img = new Image();
      img.onerror = reject;
      img.onload = () => {
        let w = img.width,
          h = img.height;
        if (w > maxEdge || h > maxEdge) {
          const ratio = Math.min(maxEdge / w, maxEdge / h);
          w = Math.round(w * ratio);
          h = Math.round(h * ratio);
        }
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d")!;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas);
      };
      img.src = e.target?.result as string;
    };
    reader.readAsDataURL(file);
  });
}

/** JPEG du canvas, allégé par paliers si le fichier dépasse `MAX_BYTES`. */
async function canvasToJpegBlob(canvas: HTMLCanvasElement, quality = QUALITY): Promise<Blob> {
  const encode = (q: number) =>
    new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", q));
  let blob = await encode(quality);
  if (!blob) throw new Error("Image compression failed");
  for (const q of FALLBACK_QUALITIES) {
    if (blob.size <= MAX_BYTES) break;
    const lighter = await encode(q);
    if (!lighter) break;
    blob = lighter;
  }
  return blob;
}

/** Compress to a base64 JPEG data URL (stored inline, e.g. Trade screenshots). */
export async function compressImageToDataUrl(
  file: File,
  maxEdge = MAX_EDGE,
  quality = QUALITY,
): Promise<string> {
  const canvas = await drawToCanvas(file, maxEdge);
  const blob = await canvasToJpegBlob(canvas, quality);
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = () => resolve(reader.result as string);
    reader.readAsDataURL(blob);
  });
}

/** Compress to a JPEG File (uploaded to storage, e.g. Trade screenshots). */
export async function compressImageToFile(file: File): Promise<File> {
  const canvas = await drawToCanvas(file);
  const blob = await canvasToJpegBlob(canvas);
  return new File([blob], `shot-${Date.now()}.jpg`, { type: "image/jpeg" });
}
