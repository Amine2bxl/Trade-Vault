import { useSyncExternalStore } from "react";
import type { DockTrack } from "./dockMusic";

/**
 * LA CONNEXION SPOTIFY — OAuth PKCE côté navigateur, sans secret serveur (D-068).
 *
 * Prérequis : une application Spotify Developer avec le Client ID dans
 * `VITE_SPOTIFY_CLIENT_ID` et l'URL de redirection exacte
 * `${window.location.origin}/spotify/callback` déclarée dans le tableau de
 * bord Spotify. Le retour doit rester sur l'origine qui lance la connexion :
 * le vérificateur PKCE et l'état vivent dans son `sessionStorage`. Un
 * `VITE_SPOTIFY_REDIRECT_URI` pointant vers un autre site (localhost en
 * production, domaine de production sur une préversion Vercel) est ignoré.
 * Le Client ID est public par nature ; aucun client secret n'est utilisé.
 *
 * Une fois connecté : le profil, les titres préférés (top + écoutés
 * récemment + titres enregistrés), les albums et la recherche passent par
 * l'API Web Spotify. La lecture complète se fait dans le navigateur par le
 * Web Playback SDK officiel (compte Premium), avec repli sur le lecteur
 * officiel intégré (Embed IFrame API) quand le SDK n'est pas disponible.
 * L'historique local du dock reste alimenté par les écoutes.
 */

const ENV_CLIENT_ID = String(import.meta.env.VITE_SPOTIFY_CLIENT_ID ?? "").trim();
const CLIENT_ID_KEY = "tv:spotify-client-id";
const AUTH_KEY = "tv:spotify-auth";
const VERIFIER_KEY = "tv:spotify-verifier";
const STATE_KEY = "tv:spotify-state";

export const SPOTIFY_SCOPES = [
  "user-read-private",
  "user-read-email",
  "user-library-read",
  "user-top-read",
  "user-read-recently-played",
  "playlist-read-private",
  // Lecture complète dans le navigateur (Web Playback SDK).
  "streaming",
  "user-modify-playback-state",
  "user-read-playback-state",
  "user-read-currently-playing",
] as const;
const SCOPES = SPOTIFY_SCOPES.join(" ");
const PLAYBACK_SCOPES = [
  "streaming",
  "user-modify-playback-state",
  "user-read-playback-state",
] as const;

/** Vrai si le jeton accordé porte les droits de lecture dans le navigateur. */
export function spotifyHasPlaybackScope(scope?: string): boolean {
  if (!scope) return false;
  const granted = new Set(scope.split(/\s+/).filter(Boolean));
  return PLAYBACK_SCOPES.every((s) => granted.has(s));
}

/** Client ID Spotify : saisi dans le dock (localStorage) ou fourni au build. */
export function getSpotifyClientId(): string {
  if (typeof window !== "undefined") {
    try {
      const stored = window.localStorage.getItem(CLIENT_ID_KEY);
      if (stored && stored.trim()) return stored.trim();
    } catch {
      /* privé */
    }
  }
  return ENV_CLIENT_ID;
}

export function setSpotifyClientId(id: string): void {
  if (typeof window === "undefined") return;
  try {
    const clean = id.trim();
    if (clean) window.localStorage.setItem(CLIENT_ID_KEY, clean);
    else window.localStorage.removeItem(CLIENT_ID_KEY);
  } catch {
    /* privé */
  }
}

export function spotifyConfigured(): boolean {
  return getSpotifyClientId().length > 0;
}

/**
 * L'URI de redirection Spotify pour l'origine qui lance la connexion.
 *
 * Spotify exige la MÊME adresse, au caractère près, à l'autorisation et à
 * l'échange du code. Elle doit aussi rester sur l'origine de la page : le
 * vérificateur PKCE et l'état sont stockés dans le `sessionStorage` de cette
 * origine. Un `VITE_SPOTIFY_REDIRECT_URI` qui pointe vers un autre site
 * (localhost ou domaine de production depuis une préversion Vercel) renvoie
 * donc le retour sur une autre application, sans état ni vérificateur : la
 * connexion échoue. On ne garde la valeur d'environnement que si elle partage
 * l'origine courante ; sinon on revient sur `${origine}/spotify/callback`.
 */
export const SPOTIFY_CALLBACK_PATH = "/spotify/callback";

export function resolveSpotifyRedirectUri(currentOrigin: string, configured?: string): string {
  const origin = currentOrigin.trim().replace(/\/+$/, "");
  const env = (configured ?? "").trim();
  const fallback = `${origin}${SPOTIFY_CALLBACK_PATH}`;
  if (!origin) return env;
  if (!env) return fallback;
  const absolute = /^[a-z][a-z0-9+.-]*:\/\//i.test(env);
  if (!absolute && !env.startsWith("/")) return fallback;
  try {
    const url = new URL(env, origin);
    const current = new URL(origin);
    if (url.origin === current.origin)
      return `${url.origin}${url.pathname || SPOTIFY_CALLBACK_PATH}`;
  } catch {
    /* valeur illisible : origine courante */
  }
  return fallback;
}

export function spotifyRedirectUri(): string {
  if (typeof window === "undefined") return "";
  return resolveSpotifyRedirectUri(
    window.location.origin,
    String(import.meta.env.VITE_SPOTIFY_REDIRECT_URI ?? ""),
  );
}

export interface SpotifyAuth {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  scope: string;
}

export interface SpotifyProfile {
  id: string;
  name: string;
  image: string;
  product: string;
}

function readAuth(): SpotifyAuth | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(AUTH_KEY);
    if (!raw) return null;
    const a = JSON.parse(raw) as Partial<SpotifyAuth>;
    if (
      !a ||
      typeof a.accessToken !== "string" ||
      typeof a.refreshToken !== "string" ||
      typeof a.expiresAt !== "number"
    ) {
      return null;
    }
    return {
      accessToken: a.accessToken,
      refreshToken: a.refreshToken,
      expiresAt: a.expiresAt,
      scope: typeof a.scope === "string" ? a.scope : "",
    };
  } catch {
    return null;
  }
}

let auth: SpotifyAuth | null = readAuth();
const listeners = new Set<() => void>();

function notify() {
  for (const l of listeners) l();
}

function setAuth(next: SpotifyAuth | null) {
  auth = next;
  if (typeof window !== "undefined") {
    try {
      if (next) window.localStorage.setItem(AUTH_KEY, JSON.stringify(next));
      else window.localStorage.removeItem(AUTH_KEY);
    } catch {
      /* privé */
    }
  }
  notify();
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function getSpotifyAuth(): SpotifyAuth | null {
  return auth;
}

/** L'état de connexion Spotify (null tant que le compte n'est pas relié). */
export function useSpotifyAuth(): SpotifyAuth | null {
  return useSyncExternalStore(subscribe, getSpotifyAuth, () => null);
}

export function disconnectSpotify(): void {
  setAuth(null);
}

function base64Url(bytes: Uint8Array): string {
  let str = "";
  for (const b of bytes) str += String.fromCharCode(b);
  return btoa(str).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function randomString(length: number): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return base64Url(bytes).slice(0, length);
}

async function sha256Challenge(verifier: string): Promise<string> {
  const data = new TextEncoder().encode(verifier);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return base64Url(new Uint8Array(digest));
}

/** Redirige vers l'écran d'autorisation Spotify (PKCE). Renvoie false si non configuré. */
export async function beginSpotifyConnect(): Promise<boolean> {
  const clientId = getSpotifyClientId();
  if (!clientId) return false;
  const verifier = randomString(64);
  const state = randomString(24);
  try {
    sessionStorage.setItem(VERIFIER_KEY, verifier);
    sessionStorage.setItem(STATE_KEY, state);
  } catch {
    /* privé : l'échange échouera proprement */
  }
  const challenge = await sha256Challenge(verifier);
  const params = new URLSearchParams({
    client_id: clientId,
    response_type: "code",
    redirect_uri: spotifyRedirectUri(),
    code_challenge_method: "S256",
    code_challenge: challenge,
    scope: SCOPES,
    state,
  });
  window.location.assign(`https://accounts.spotify.com/authorize?${params.toString()}`);
  return true;
}

function cleanCallbackUrl() {
  try {
    const url = new URL(window.location.href);
    for (const k of ["code", "state", "error", "error_description"]) url.searchParams.delete(k);
    window.history.replaceState({}, "", url.pathname + (url.search ? url.search : "") + url.hash);
  } catch {
    /* sans effet */
  }
}

/**
 * Termine la connexion si l'URL revient de Spotify. Renvoie `null` si tout va
 * bien (ou s'il n'y a rien à faire), sinon un code d'erreur lisible.
 */
export async function completeSpotifyAuth(): Promise<string | null> {
  if (typeof window === "undefined") return null;
  const params = new URLSearchParams(window.location.search);
  const code = params.get("code");
  const returnedState = params.get("state");
  const error = params.get("error");
  let savedState: string | null = null;
  let verifier: string | null = null;
  try {
    savedState = sessionStorage.getItem(STATE_KEY);
    verifier = sessionStorage.getItem(VERIFIER_KEY);
  } catch {
    /* privé */
  }
  if (error) {
    try {
      sessionStorage.removeItem(STATE_KEY);
      sessionStorage.removeItem(VERIFIER_KEY);
    } catch {
      /* privé */
    }
    cleanCallbackUrl();
    return error;
  }
  if (!savedState) return null;
  if (!code || !returnedState || returnedState !== savedState || !verifier) return null;
  try {
    sessionStorage.removeItem(STATE_KEY);
    sessionStorage.removeItem(VERIFIER_KEY);
  } catch {
    /* privé */
  }
  const body = new URLSearchParams({
    client_id: getSpotifyClientId(),
    grant_type: "authorization_code",
    code,
    redirect_uri: spotifyRedirectUri(),
    code_verifier: verifier,
  });
  try {
    const res = await fetch("https://accounts.spotify.com/api/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
    });
    if (!res.ok) throw new Error(`token ${res.status}`);
    const data = (await res.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      scope?: string;
    };
    if (!data.access_token || !data.refresh_token) throw new Error("token incomplet");
    setAuth({
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
      scope: data.scope ?? SCOPES,
    });
    cleanCallbackUrl();
    return null;
  } catch {
    cleanCallbackUrl();
    return "spotify_token";
  }
}

let refreshPromise: Promise<string> | null = null;

async function refreshAccessToken(): Promise<string> {
  if (refreshPromise) return refreshPromise;
  const current = auth;
  const clientId = getSpotifyClientId();
  if (!clientId) throw new Error("spotify_not_configured");
  if (!current?.refreshToken) throw new Error("spotify_not_connected");
  refreshPromise = (async () => {
    const body = new URLSearchParams({
      client_id: clientId,
      grant_type: "refresh_token",
      refresh_token: current.refreshToken,
    });
    const res = await fetch("https://accounts.spotify.com/api/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
    });
    if (!res.ok) throw new Error(`spotify_refresh_${res.status}`);
    const data = (await res.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      scope?: string;
    };
    if (!data.access_token) throw new Error("spotify_refresh_empty");
    const next: SpotifyAuth = {
      accessToken: data.access_token,
      refreshToken: data.refresh_token ?? current.refreshToken,
      expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
      scope: data.scope ?? current.scope,
    };
    setAuth(next);
    return next.accessToken;
  })().finally(() => {
    refreshPromise = null;
  });
  return refreshPromise;
}

/** Jeton d'accès valide (rafraîchi s'il approche de l'expiration). */
export async function getSpotifyAccessToken(): Promise<string> {
  const current = auth;
  if (!current) throw new Error("spotify_not_connected");
  if (!current.accessToken || Date.now() > current.expiresAt - 60_000) return refreshAccessToken();
  return current.accessToken;
}

export class SpotifyApiError extends Error {
  status: number;
  constructor(status: number, message?: string) {
    super(message || `spotify_${status}`);
    this.name = "SpotifyApiError";
    this.status = status;
  }
}

/** Appel authentifié à l'API Web Spotify (JSON, jeton rafraîchi sur 401). */
export async function spotifyApi<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
  if (!auth) throw new Error("spotify_not_connected");
  const call = async (token: string) => {
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${token}`);
    if (!headers.has("Accept")) headers.set("Accept", "application/json");
    if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
    return fetch(`https://api.spotify.com/v1${path}`, { ...init, headers });
  };
  let res = await call(await getSpotifyAccessToken());
  if (res.status === 401) {
    const token = await refreshAccessToken();
    res = await call(token);
  }
  if (!res.ok) {
    let detail = "";
    try {
      detail = await res.text();
    } catch {
      /* corps illisible */
    }
    throw new SpotifyApiError(res.status, detail || `spotify_${res.status}`);
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  if (!text) return undefined as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error("spotify_invalid_json");
  }
}

async function spotifyGet<T>(path: string): Promise<T> {
  return spotifyApi<T>(path, { method: "GET" });
}

interface SpotifyImage {
  url?: string;
}
interface SpotifyTrackObject {
  id?: string;
  uri?: string;
  name?: string;
  artists?: { name?: string }[];
  album?: { name?: string; images?: SpotifyImage[] };
  duration_ms?: number;
  external_urls?: { spotify?: string };
}

function mapSpotifyTrack(t: SpotifyTrackObject): DockTrack | null {
  if (!t || !t.id || !t.uri || !t.name) return null;
  const images = t.album?.images ?? [];
  return {
    id: `sp:${t.id}`,
    provider: "spotify",
    spotifyUri: t.uri,
    title: t.name,
    artist: (t.artists ?? [])
      .map((a) => a.name ?? "")
      .filter(Boolean)
      .join(", "),
    album: t.album?.name ?? "",
    artwork: images[0]?.url ?? images[1]?.url ?? "",
    previewUrl: "",
    duration: Math.round((t.duration_ms ?? 0) / 1000),
    genre: "",
    sourceUrl: t.external_urls?.spotify ?? "",
  };
}

function mapTracks(list: SpotifyTrackObject[] | undefined, limit: number): DockTrack[] {
  const out: DockTrack[] = [];
  const seen = new Set<string>();
  for (const raw of list ?? []) {
    const t = mapSpotifyTrack(raw);
    if (!t || seen.has(t.id)) continue;
    seen.add(t.id);
    out.push(t);
    if (out.length >= limit) break;
  }
  return out;
}

export async function fetchSpotifyProfile(): Promise<SpotifyProfile> {
  const me = await spotifyGet<{
    id?: string;
    display_name?: string;
    product?: string;
    images?: SpotifyImage[];
  }>("/me");
  return {
    id: me.id ?? "",
    name: me.display_name || me.id || "Spotify",
    image: me.images?.[0]?.url ?? "",
    product: me.product ?? "",
  };
}

export async function searchSpotifyTracks(q: string, limit = 8): Promise<DockTrack[]> {
  const query = q.trim();
  if (!query || !auth) return [];
  const data = await spotifyGet<{ tracks?: { items?: SpotifyTrackObject[] } }>(
    `/search?q=${encodeURIComponent(query)}&type=track&limit=${Math.min(20, Math.max(1, limit))}`,
  );
  return mapTracks(data.tracks?.items, limit);
}

/* ── Albums ─────────────────────────────────────────────────────────────── */

interface SpotifyAlbumObject {
  id?: string;
  uri?: string;
  name?: string;
  images?: SpotifyImage[];
  artists?: { name?: string }[];
  release_date?: string;
  total_tracks?: number;
  external_urls?: { spotify?: string };
  tracks?: { items?: SpotifyTrackObject[] };
}

export interface SpotifyAlbum {
  id: string;
  uri: string;
  name: string;
  artists: string;
  artwork: string;
  releaseYear: string;
  trackCount: number;
  sourceUrl: string;
}

function mapSpotifyAlbum(a: SpotifyAlbumObject): SpotifyAlbum | null {
  if (!a?.id || !a.name) return null;
  const images = a.images ?? [];
  return {
    id: a.id,
    uri: a.uri ?? `spotify:album:${a.id}`,
    name: a.name,
    artists: (a.artists ?? [])
      .map((x) => x.name ?? "")
      .filter(Boolean)
      .join(", "),
    artwork: images[0]?.url ?? images[1]?.url ?? "",
    releaseYear: (a.release_date ?? "").slice(0, 4),
    trackCount: a.total_tracks ?? 0,
    sourceUrl: a.external_urls?.spotify ?? "",
  };
}

function mapAlbums(list: SpotifyAlbumObject[] | undefined, limit: number): SpotifyAlbum[] {
  const out: SpotifyAlbum[] = [];
  const seen = new Set<string>();
  for (const raw of list ?? []) {
    const album = mapSpotifyAlbum(raw);
    if (!album || seen.has(album.id)) continue;
    seen.add(album.id);
    out.push(album);
    if (out.length >= limit) break;
  }
  return out;
}

/** Recherche unifiée : titres et albums du compte relié. */
export async function searchSpotify(
  q: string,
  limit = 8,
): Promise<{ tracks: DockTrack[]; albums: SpotifyAlbum[] }> {
  const query = q.trim();
  if (!query || !auth) return { tracks: [], albums: [] };
  const lim = Math.min(20, Math.max(1, limit));
  const data = await spotifyGet<{
    tracks?: { items?: SpotifyTrackObject[] };
    albums?: { items?: SpotifyAlbumObject[] };
  }>(`/search?q=${encodeURIComponent(query)}&type=track,album&limit=${lim}`);
  return {
    tracks: mapTracks(data.tracks?.items, limit),
    albums: mapAlbums(data.albums?.items, Math.min(6, limit)),
  };
}

/** Les albums enregistrés (« Ma bibliothèque ») du compte relié. */
export async function fetchSpotifySavedAlbums(limit = 24): Promise<SpotifyAlbum[]> {
  const data = await spotifyGet<{ items?: { album?: SpotifyAlbumObject }[] }>(
    `/me/albums?limit=${Math.min(50, Math.max(1, limit))}`,
  );
  return mapAlbums(
    (data.items ?? []).map((i) => i?.album ?? {}),
    limit,
  );
}

/** Les titres d'un album (l'album porte la couverture et le nom). */
export async function fetchSpotifyAlbumTracks(albumId: string, limit = 50): Promise<DockTrack[]> {
  const id = encodeURIComponent(albumId);
  const lim = Math.min(50, Math.max(1, limit));
  const album = await spotifyGet<SpotifyAlbumObject>(`/albums/${id}?limit=${lim}`);
  const items = (album.tracks?.items ?? []).map((t) => ({
    ...t,
    album: { name: album.name ?? "", images: album.images ?? [] },
  }));
  return mapTracks(items, limit);
}

/** Les choix de musique du compte relié (onglets du dock). */
export type SpotifySource =
  | "saved"
  | "forYou"
  | "top"
  | "recent"
  | "playlists"
  | "playlist"
  | "albums"
  | "album";

export interface SpotifyPlaylist {
  id: string;
  name: string;
  image: string;
  owner: string;
  trackCount: number;
  sourceUrl: string;
  uri: string;
}

/** Les titres enregistrés (« Titres aimés ») du compte relié. */
export async function fetchSpotifySavedTracks(limit = 24): Promise<DockTrack[]> {
  const data = await spotifyGet<{ items?: { track?: SpotifyTrackObject }[] }>(
    `/me/tracks?limit=${Math.min(50, Math.max(1, limit))}`,
  );
  return mapTracks(
    (data.items ?? []).map((i) => i?.track ?? {}),
    limit,
  );
}

/** Les titres préférés de l'utilisateur (classement Spotify, 6 derniers mois). */
export async function fetchSpotifyTopTracks(limit = 24): Promise<DockTrack[]> {
  const data = await spotifyGet<{ items?: SpotifyTrackObject[] }>(
    `/me/top/tracks?limit=${Math.min(50, Math.max(1, limit))}&time_range=medium_term`,
  );
  return mapTracks(data.items, limit);
}

/** Les titres écoutés récemment sur Spotify. */
export async function fetchSpotifyRecentlyPlayed(limit = 24): Promise<DockTrack[]> {
  const data = await spotifyGet<{ items?: { track?: SpotifyTrackObject }[] }>(
    `/me/player/recently-played?limit=${Math.min(50, Math.max(1, limit))}`,
  );
  return mapTracks(
    (data.items ?? []).map((i) => i?.track ?? {}),
    limit,
  );
}

/** Les playlists du compte (les siennes et celles qu'il suit). */
export async function fetchSpotifyPlaylists(limit = 24): Promise<SpotifyPlaylist[]> {
  const data = await spotifyGet<{
    items?: {
      id?: string;
      name?: string;
      uri?: string;
      images?: SpotifyImage[];
      owner?: { display_name?: string };
      tracks?: { total?: number };
      external_urls?: { spotify?: string };
    }[];
  }>(`/me/playlists?limit=${Math.min(50, Math.max(1, limit))}`);
  const out: SpotifyPlaylist[] = [];
  for (const p of data.items ?? []) {
    if (!p?.id || !p.name) continue;
    out.push({
      id: p.id,
      name: p.name,
      image: p.images?.[0]?.url ?? "",
      owner: p.owner?.display_name ?? "",
      trackCount: p.tracks?.total ?? 0,
      sourceUrl: p.external_urls?.spotify ?? "",
      uri: p.uri ?? `spotify:playlist:${p.id}`,
    });
  }
  return out;
}

/** Les titres d'une playlist. Spotify sert `/items` ; `/tracks` reste en repli. */
export async function fetchSpotifyPlaylistTracks(
  playlistId: string,
  limit = 40,
): Promise<DockTrack[]> {
  const id = encodeURIComponent(playlistId);
  const lim = Math.min(100, Math.max(1, limit));
  type PlaylistItem = { track?: SpotifyTrackObject; item?: SpotifyTrackObject };
  let data: { items?: (PlaylistItem | null)[] };
  try {
    data = await spotifyGet<{ items?: (PlaylistItem | null)[] }>(
      `/playlists/${id}/items?limit=${lim}`,
    );
  } catch {
    data = await spotifyGet<{ items?: (PlaylistItem | null)[] }>(
      `/playlists/${id}/tracks?limit=${lim}`,
    );
  }
  return mapTracks(
    (data.items ?? []).map((i) => i?.track ?? i?.item ?? {}),
    limit,
  );
}

/** Le « Pour vous » Spotify : titres aimés + préférés + écoutés récemment. */
export async function fetchSpotifyForYou(limit = 24): Promise<DockTrack[]> {
  const out: DockTrack[] = [];
  const seen = new Set<string>();
  const push = (list: DockTrack[]) => {
    for (const t of list) {
      if (seen.has(t.id)) continue;
      seen.add(t.id);
      out.push(t);
      if (out.length >= limit) return true;
    }
    return false;
  };
  const chunk = Math.max(4, Math.ceil(limit / 3));
  const loaders: (() => Promise<DockTrack[]>)[] = [
    () => fetchSpotifySavedTracks(chunk),
    () => fetchSpotifyTopTracks(chunk),
    () => fetchSpotifyRecentlyPlayed(chunk),
  ];
  let firstError: unknown = null;
  let ok = 0;
  for (const load of loaders) {
    try {
      const list = await load();
      ok++;
      if (push(list)) return out;
    } catch (err) {
      if (firstError === null) firstError = err;
    }
  }
  if (ok === 0 && firstError) throw firstError;
  return out;
}

/* ── Lecteur officiel Spotify (Embed IFrame API) ───────────────────────── */

export interface SpotifyEmbedController {
  play(): void;
  pause(): void;
  seek(seconds: number): void;
  destroy?: () => void;
  addListener: (event: string, cb: (e: SpotifyPlaybackEvent) => void) => void;
}

export interface SpotifyPlaybackEvent {
  data?: {
    position?: number;
    duration?: number;
    isPaused?: boolean;
    isBuffering?: boolean;
  };
}

interface SpotifyEmbedApi {
  createController(
    element: HTMLElement,
    options: { uri?: string; width?: string | number; height?: string | number },
    callback: (controller: SpotifyEmbedController) => void,
  ): void;
}

declare global {
  interface Window {
    onSpotifyIframeApiReady?: (api: SpotifyEmbedApi) => void;
  }
}

let embedApiPromise: Promise<SpotifyEmbedApi> | null = null;

/** Charge l'API d'intégration Spotify une seule fois, à la demande. */
export function loadSpotifyEmbedApi(): Promise<SpotifyEmbedApi> {
  if (typeof window === "undefined") return Promise.reject(new Error("spotify_embed_window"));
  if (embedApiPromise) return embedApiPromise;
  embedApiPromise = new Promise<SpotifyEmbedApi>((resolve, reject) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      embedApiPromise = null;
      reject(new Error("spotify_embed_timeout"));
    }, 12_000);
    window.onSpotifyIframeApiReady = (api: SpotifyEmbedApi) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(api);
    };
    const script = document.createElement("script");
    script.src = "https://open.spotify.com/embed/iframe-api/v1";
    script.async = true;
    script.onerror = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      embedApiPromise = null;
      reject(new Error("spotify_embed_script"));
    };
    document.body.appendChild(script);
  });
  return embedApiPromise;
}
