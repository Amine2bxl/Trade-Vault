/**
 * SOUNDCLOUD — lecture et navigation réelles sans clé côté application.
 *
 * Le lecteur officiel intégré (`w.soundcloud.com/player`) joue n'importe quel
 * lien public SoundCloud (titre, playlist, profil) sans compte obligatoire ;
 * l'API Widget donne l'état de lecture pour l'îlot dynamique et l'historique.
 * La recherche renvoie vers le site SoundCloud (aucune clé développeur dans
 * le navigateur).
 */

export interface SoundCloudWidget {
  bind(event: string, callback: (data?: unknown) => void): void;
  getDuration(callback: (ms: number) => void): void;
  play(): void;
  pause(): void;
  seekTo(ms: number): void;
  destroy?: () => void;
}

export interface SoundCloudStatic {
  Widget: {
    new (iframe: HTMLIFrameElement): SoundCloudWidget;
    Events: {
      READY: string;
      PLAY: string;
      PAUSE: string;
      FINISH: string;
      PLAY_PROGRESS: string;
    };
  };
}

declare global {
  interface Window {
    SC?: SoundCloudStatic;
  }
}

let apiPromise: Promise<SoundCloudStatic> | null = null;

/** Charge l'API Widget SoundCloud une seule fois, à la demande. */
export function loadSoundCloudApi(): Promise<SoundCloudStatic> {
  if (typeof window === "undefined") return Promise.reject(new Error("soundcloud_window"));
  if (window.SC?.Widget) return Promise.resolve(window.SC);
  if (apiPromise) return apiPromise;
  apiPromise = new Promise<SoundCloudStatic>((resolve, reject) => {
    const done = () => {
      if (window.SC?.Widget) resolve(window.SC);
      else {
        apiPromise = null;
        reject(new Error("soundcloud_api"));
      }
    };
    const existing = document.querySelector<HTMLScriptElement>('script[data-tv-sc-api="1"]');
    if (existing) {
      existing.addEventListener("load", done, { once: true });
      existing.addEventListener(
        "error",
        () => {
          apiPromise = null;
          reject(new Error("soundcloud_script"));
        },
        { once: true },
      );
      return;
    }
    const script = document.createElement("script");
    script.src = "https://w.soundcloud.com/player/api.js";
    script.async = true;
    script.dataset.tvScApi = "1";
    script.onload = done;
    script.onerror = () => {
      apiPromise = null;
      reject(new Error("soundcloud_script"));
    };
    document.body.appendChild(script);
  });
  return apiPromise;
}

/** Normalise un lien SoundCloud collé par l'utilisateur. */
export function normalizeSoundCloudUrl(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  const withScheme = /^https?:\/\//i.test(value) ? value : `https://${value}`;
  try {
    const url = new URL(withScheme);
    if (!/(^|\.)soundcloud\.com$/i.test(url.hostname)) return null;
    return url.toString();
  } catch {
    return null;
  }
}

/** Titre lisible déduit du lien SoundCloud (slug de l'URL). */
export function soundCloudTitle(url: string): string {
  try {
    const parts = new URL(url).pathname.split("/").filter(Boolean);
    const slug = parts[parts.length - 1] ?? "SoundCloud";
    return decodeURIComponent(slug).replace(/[-_]+/g, " ").trim() || "SoundCloud";
  } catch {
    return "SoundCloud";
  }
}

/** Lien de navigation réelle vers SoundCloud (recherche ou découverte). */
export function soundCloudBrowseUrl(query: string): string {
  const q = query.trim();
  return q
    ? `https://soundcloud.com/search?q=${encodeURIComponent(q)}`
    : "https://soundcloud.com/discover";
}
