/**
 * PONT TRADEVAULT ↔ EXTENSION — content script injecté sur tradevault.be.
 *
 * L'application ne connaît pas l'identifiant de l'extension : elle lui parle
 * par `window.postMessage`, et ce script relaie vers le service worker.
 * Il ne relaie que des messages de SA propre fenêtre et de SA propre origine,
 * et ne renvoie jamais le jeton : seulement « appairé ou non », et à quel
 * compte.
 *
 *   app → { source: "tradevault-app", type: "tv-ext-ping" | "tv-ext-pair", code? }
 *   ext → { source: "tradevault-extension", type: "tv-ext-ready" | "tv-ext-status" | "tv-ext-pair-result", … }
 */

const VERSION = chrome.runtime.getManifest().version;
document.documentElement.dataset.tvBacktestSync = VERSION;

const post = (payload: Record<string, unknown>) =>
  window.postMessage({ source: "tradevault-extension", ...payload }, location.origin);

window.addEventListener("message", (event: MessageEvent) => {
  if (event.source !== window || event.origin !== location.origin) return;
  const data = event.data as { source?: string; type?: string; code?: unknown } | null;
  if (!data || data.source !== "tradevault-app") return;
  if (data.type === "tv-ext-ping") {
    chrome.runtime
      .sendMessage({ type: "status" })
      .then((status) => post({ type: "tv-ext-status", status }))
      .catch(() => post({ type: "tv-ext-status", status: null }));
  }
  if (data.type === "tv-ext-pair" && typeof data.code === "string" && data.code.length <= 64) {
    chrome.runtime
      .sendMessage({ type: "pair", code: data.code })
      .then((result) => post({ type: "tv-ext-pair-result", result }))
      .catch(() =>
        post({ type: "tv-ext-pair-result", result: { ok: false, error: "extension_unavailable" } }),
      );
  }
});

post({ type: "tv-ext-ready", version: VERSION });
