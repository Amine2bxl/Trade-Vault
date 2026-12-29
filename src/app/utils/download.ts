/**
 * TÉLÉCHARGER UN FICHIER AVEC SA VRAIE PROGRESSION.
 *
 * Le fichier est lu en flux : chaque morceau reçu fait avancer `report`
 * (0..1) au prorata de la taille annoncée. Le fichier finit ensuite dans un
 * `<a download>` classique — le navigateur enregistre exactement le nom
 * d'origine. Si la taille n'est pas annoncée, la progression saute à 0,5
 * puis à 1 une fois le fichier entier reçu.
 */
export async function downloadUrlWithProgress(
  url: string,
  filename: string,
  report: (progress: number) => void,
): Promise<void> {
  report(0.04);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`download failed: ${res.status}`);
  const total = Number(res.headers.get("content-length")) || 0;
  let blob: Blob;
  if (res.body && total > 0) {
    const reader = res.body.getReader();
    const chunks: BlobPart[] = [];
    let loaded = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        loaded += value.length;
        report(Math.min(0.96, loaded / total));
      }
    }
    blob = new Blob(chunks, {
      type: res.headers.get("content-type") ?? "application/octet-stream",
    });
  } else {
    report(0.5);
    blob = await res.blob();
  }
  const href = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = href;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 4000);
  report(1);
}
