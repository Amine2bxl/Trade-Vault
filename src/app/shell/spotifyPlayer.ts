import { useSyncExternalStore } from "react";
import {
  getSpotifyAccessToken,
  getSpotifyAuth,
  spotifyApi,
  spotifyHasPlaybackScope,
} from "./spotify";

/**
 * LE LECTEUR SPOTIFY DANS LE NAVIGATEUR — Web Playback SDK officiel.
 *
 * Le SDK crée un appareil Spotify Connect local (« TradeVault ») : la musique
 * sort directement dans l'onglet, en qualité complète, avec le compte Premium
 * de l'utilisateur. La lecture est pilotée par l'API Web Spotify
 * (`PUT /me/player/play?device_id=…`) et l'état revient par
 * `player_state_changed` (pause, position, durée, titre).
 *
 * Le SDK exige un compte Premium et le scope `streaming`. Quand il n'est pas
 * disponible (compte gratuit, navigateur sans DRM, jeton ancien sans scope),
 * le module passe en état `unavailable` et le dock bascule sur le lecteur
 * officiel intégré (Embed IFrame API).
 */

export type SpotifyPlayerStatus = "idle" | "loading" | "ready" | "unavailable";
export type SpotifyPlayerReason = "" | "reconnect" | "premium" | "unsupported";

export interface SpotifyPlayerSnapshot {
  status: SpotifyPlayerStatus;
  reason: SpotifyPlayerReason;
  deviceId: string;
  paused: boolean;
  position: number;
  duration: number;
  trackUri: string;
  error: string;
  revision: number;
}

interface SdkTrack {
  uri?: string;
  id?: string;
  name?: string;
}

interface SdkState {
  paused: boolean;
  position: number;
  duration: number;
  track_window?: { current_track?: SdkTrack };
}

interface SdkPlayer {
  connect(): Promise<boolean>;
  disconnect(): void;
  addListener(event: string, cb: (payload: unknown) => void): void;
  removeListener?(event: string, cb: (payload: unknown) => void): void;
  pause(): Promise<void>;
  resume(): Promise<void>;
  togglePlay(): Promise<void>;
  seek(positionMs: number): Promise<void>;
  setVolume(volume: number): Promise<void>;
  activateElement?(): Promise<void>;
  nextTrack?(): Promise<void>;
  previousTrack?(): Promise<void>;
}

interface SdkPlayerCtor {
  new (options: {
    name: string;
    getOAuthToken: (cb: (token: string) => void) => void;
    volume?: number;
  }): SdkPlayer;
}

declare global {
  interface Window {
    Spotify?: { Player: SdkPlayerCtor };
    onSpotifyWebPlaybackSDKReady?: () => void;
  }
}

const INITIAL: SpotifyPlayerSnapshot = {
  status: "idle",
  reason: "",
  deviceId: "",
  paused: true,
  position: 0,
  duration: 0,
  trackUri: "",
  error: "",
  revision: 0,
};

let snapshot: SpotifyPlayerSnapshot = INITIAL;
const listeners = new Set<() => void>();

function notify() {
  for (const l of listeners) l();
}

function setSnapshot(patch: Partial<SpotifyPlayerSnapshot>) {
  snapshot = { ...snapshot, ...patch, revision: snapshot.revision + 1 };
  notify();
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function getSpotifyPlayerSnapshot(): SpotifyPlayerSnapshot {
  return snapshot;
}

/** État vivant du lecteur Spotify (SDK navigateur). */
export function useSpotifyPlayer(): SpotifyPlayerSnapshot {
  return useSyncExternalStore(subscribe, getSpotifyPlayerSnapshot, () => INITIAL);
}

let sdkPromise: Promise<void> | null = null;

/** Charge le script officiel du Web Playback SDK une seule fois. */
function loadSpotifySdk(): Promise<void> {
  if (typeof window === "undefined") return Promise.reject(new Error("spotify_sdk_window"));
  if (window.Spotify?.Player) return Promise.resolve();
  if (sdkPromise) return sdkPromise;
  sdkPromise = new Promise<void>((resolve, reject) => {
    let settled = false;
    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      if (err) {
        sdkPromise = null;
        reject(err);
      } else {
        resolve();
      }
    };
    const timer = window.setTimeout(() => finish(new Error("spotify_sdk_timeout")), 12_000);
    window.onSpotifyWebPlaybackSDKReady = () => finish();
    if (!document.querySelector('script[data-tv-spotify-sdk="1"]')) {
      const script = document.createElement("script");
      script.src = "https://sdk.scdn.co/spotify-player.js";
      script.async = true;
      script.dataset.tvSpotifySdk = "1";
      script.onerror = () => finish(new Error("spotify_sdk_script"));
      document.body.appendChild(script);
    }
  });
  return sdkPromise;
}

let player: SdkPlayer | null = null;
let initializing: Promise<void> | null = null;
let desiredVolume = 0.8;
let generation = 0;

function fail(reason: SpotifyPlayerReason) {
  try {
    player?.disconnect();
  } catch {
    /* déjà déconnecté */
  }
  player = null;
  setSnapshot({ status: "unavailable", reason, deviceId: "", error: "" });
}

/** Prépare l'appareil Spotify Connect local (une seule fois). */
export function ensureSpotifyPlayer(): Promise<void> {
  if (initializing) return initializing;
  initializing = initPlayer().finally(() => {
    initializing = null;
  });
  return initializing;
}

async function initPlayer(): Promise<void> {
  if (typeof window === "undefined") return;
  const auth = getSpotifyAuth();
  if (!auth) {
    stopSpotifyPlayer();
    return;
  }
  if (!spotifyHasPlaybackScope(auth.scope)) {
    if (snapshot.status !== "unavailable" || snapshot.reason !== "reconnect") {
      setSnapshot({ status: "unavailable", reason: "reconnect", deviceId: "" });
    }
    return;
  }
  if (snapshot.status === "unavailable") return;
  if (player && (snapshot.status === "ready" || snapshot.status === "loading")) return;

  const myGen = ++generation;
  setSnapshot({ status: "loading", reason: "", deviceId: "", error: "" });
  try {
    await loadSpotifySdk();
  } catch {
    if (myGen === generation) fail("unsupported");
    return;
  }
  if (myGen !== generation) return;
  const Ctor = window.Spotify?.Player;
  if (!Ctor) {
    fail("unsupported");
    return;
  }

  const p = new Ctor({
    name: "TradeVault",
    getOAuthToken: (cb) => {
      void getSpotifyAccessToken()
        .then((token) => cb(token))
        .catch(() => {
          if (myGen === generation) fail("reconnect");
        });
    },
    volume: desiredVolume,
  });
  player = p;

  p.addListener("ready", (payload: unknown) => {
    if (myGen !== generation) return;
    const deviceId = String((payload as { device_id?: string } | null)?.device_id ?? "");
    setSnapshot({ status: "ready", reason: "", deviceId, error: "" });
    if (deviceId && desiredVolume >= 0 && desiredVolume <= 1) {
      void p.setVolume(desiredVolume).catch(() => {});
    }
  });
  p.addListener("not_ready", () => {
    if (myGen !== generation) return;
    setSnapshot({ status: "loading", deviceId: "" });
  });
  p.addListener("account_error", () => {
    if (myGen === generation) fail("premium");
  });
  p.addListener("initialization_error", () => {
    if (myGen === generation) fail("unsupported");
  });
  p.addListener("authentication_error", () => {
    if (myGen === generation) fail("reconnect");
  });
  p.addListener("autoplay_failed", () => {
    if (myGen !== generation) return;
    setSnapshot({ error: "autoplay" });
  });
  p.addListener("playback_error", (payload: unknown) => {
    if (myGen !== generation) return;
    const message =
      String((payload as { message?: string } | null)?.message ?? "").trim() || "playback";
    setSnapshot({ error: message });
  });
  p.addListener("player_state_changed", (state: unknown) => {
    if (myGen !== generation || !state) return;
    const s = state as SdkState;
    const cur = s.track_window?.current_track;
    setSnapshot({
      paused: !!s.paused,
      position: Math.max(0, (s.position ?? 0) / 1000),
      duration: Math.max(0, (s.duration ?? 0) / 1000),
      trackUri: cur?.uri ?? snapshot.trackUri,
    });
  });

  try {
    const connected = await p.connect();
    if (!connected && myGen === generation) fail("unsupported");
  } catch {
    if (myGen === generation) fail("unsupported");
  }
}

/** Déconnecte l'appareil local et remet l'état à zéro. */
export function stopSpotifyPlayer(): void {
  generation++;
  if (!player && snapshot.status === "idle") return;
  try {
    player?.disconnect();
  } catch {
    /* déjà déconnecté */
  }
  player = null;
  snapshot = { ...INITIAL, revision: snapshot.revision + 1 };
  notify();
}

async function waitForDevice(timeoutMs = 10_000): Promise<SpotifyPlayerSnapshot> {
  const initial = getSpotifyPlayerSnapshot();
  if (initial.status === "ready" && initial.deviceId) return initial;
  if (initial.status === "unavailable") {
    throw new Error(`spotify_player_${initial.reason || "unavailable"}`);
  }
  void ensureSpotifyPlayer();
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const current = getSpotifyPlayerSnapshot();
    if (current.status === "ready" && current.deviceId) return current;
    if (current.status === "unavailable") {
      throw new Error(`spotify_player_${current.reason || "unavailable"}`);
    }
    await new Promise((resolve) => window.setTimeout(resolve, 120));
  }
  throw new Error("spotify_player_timeout");
}

async function startPlayback(body: Record<string, unknown>): Promise<void> {
  const snap = await waitForDevice();
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await spotifyApi(`/me/player/play?device_id=${encodeURIComponent(snap.deviceId)}`, {
        method: "PUT",
        body: JSON.stringify(body),
      });
      return;
    } catch (err) {
      lastError = err;
      const status = (err as { status?: number }).status;
      if (status === 404 && attempt < 2) {
        await new Promise((resolve) => window.setTimeout(resolve, 350));
        continue;
      }
      throw err;
    }
  }
  throw lastError ?? new Error("spotify_play_failed");
}

/**
 * Autorise la lecture audio dans le navigateur. À appeler SYNCHRONEMENT dans le
 * gestionnaire de clic : sans cela, Safari et Chrome bloquent l'autoplay
 * (`autoplay_failed`) et la piste reste en pause.
 */
export function activateSpotifyElement(): void {
  if (!player?.activateElement) return;
  try {
    void player.activateElement().catch(() => {});
  } catch {
    /* API absente : sans effet */
  }
}

/**
 * Lance un titre dans le navigateur.
 * - `contextUri` : album ou playlist, avec offset sur le titre.
 * - `queue` : file de titres (URLs `spotify:track:…`) avec offset sur le titre ;
 *   Spotify garde la suite pour « suivant » et l'avance automatique.
 */
export async function spotifySdkPlayTrack(
  uri: string,
  options?: { contextUri?: string; positionMs?: number; queue?: string[] },
): Promise<void> {
  const body: Record<string, unknown> = { position_ms: options?.positionMs ?? 0 };
  if (options?.contextUri) {
    body.context_uri = options.contextUri;
    body.offset = { uri };
  } else if (options?.queue && options.queue.length > 1 && options.queue.includes(uri)) {
    body.uris = options.queue.slice(0, 100);
    body.offset = { uri };
  } else {
    body.uris = [uri];
  }
  await startPlayback(body);
}

/** Lance un contexte Spotify (album, playlist) depuis le début. */
export async function spotifySdkPlayContext(contextUri: string, offsetPosition = 0): Promise<void> {
  await startPlayback({ context_uri: contextUri, offset: { position: offsetPosition } });
}

export async function spotifySdkToggle(): Promise<void> {
  if (!player) throw new Error("spotify_player_not_ready");
  await player.togglePlay();
}

export async function spotifySdkPause(): Promise<void> {
  if (!player) return;
  await player.pause();
}

export async function spotifySdkResume(): Promise<void> {
  if (!player) return;
  await player.resume();
}

export async function spotifySdkSeek(seconds: number): Promise<void> {
  if (!player) return;
  await player.seek(Math.max(0, seconds) * 1000);
}

export async function spotifySdkSetVolume(value: number): Promise<void> {
  desiredVolume = Math.max(0, Math.min(1, value));
  if (!player) return;
  try {
    await player.setVolume(desiredVolume);
  } catch {
    /* volume indisponible : sans effet */
  }
}
