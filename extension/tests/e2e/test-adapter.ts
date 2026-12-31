/**
 * SOURCE SYNTHÉTIQUE du test de pipeline — n'existe que dans le build
 * `--test-adapter=http://localhost:PORT`, jamais dans le build publié.
 *
 * La page de test (`fixture.html`) poste des observations ; ce content script
 * les relaie au service worker exactement comme le ferait un adaptateur de
 * plateforme. Elle ne simule PAS Alltra : elle éprouve la chaîne de
 * l'extension (registre, captures, file, envoi, reprise).
 */
window.addEventListener("message", (event: MessageEvent) => {
  if (event.source !== window || event.origin !== location.origin) return;
  const data = event.data as { source?: string; message?: unknown; id?: number } | null;
  if (data?.source !== "tv-fixture") return;
  chrome.runtime
    .sendMessage(data.message)
    .then((result) =>
      window.postMessage({ source: "tv-fixture-result", id: data.id, result }, location.origin),
    )
    .catch((e: unknown) =>
      window.postMessage(
        { source: "tv-fixture-result", id: data.id, result: { ok: false, error: String(e) } },
        location.origin,
      ),
    );
});
document.documentElement.dataset.tvTestAdapter = "1";
