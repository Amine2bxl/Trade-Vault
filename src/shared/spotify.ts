/**
 * Spotify — connexion OAuth (Authorization Code + PKCE), côté client seulement.
 *
 * Pour activer : créer une app sur https://developer.spotify.com/dashboard,
 * y déclarer l'adresse de retour exacte (`<origine>/settings` — le domaine de
 * l'app, l'alias de la PR sur Vercel, et `http://127.0.0.1:8080/settings` en
 * dev), puis poser `VITE_SPOTIFY_CLIENT_ID` dans Vercel (Preview + Production)
 * et dans `.env` en local. Sans cet ID, `isSpotifyConfigured()` reste faux et
 * la section Spotify des réglages ne s'affiche pas.
 *
 * `import.meta.env.VITE_SPOTIFY_CLIENT_ID` est inliné au build par Vite. Le
 * `Client ID` est public par nature ; aucun secret n'est stocké ici (PKCE
 * remplace le `client_secret`, qui ne doit jamais atteindre le navigateur).
 *
 * La session vit dans `localStorage` (`tv:spotify:tokens` et
 * `tv:spotify:profile`) : elle survit à un rechargement, comme la session
 * Supabase. Le retour de Spotify arrive sur `/settings` avec `code` et `state`.
 */

const CLIENT_ID = import.meta.env.VITE_SPOTIFY_CLIENT_ID as string | undefined;

const AUTHORIZE_URL = "https://accounts.spotify.com/authorize";
const TOKEN_URL = "https://accounts.spotify.com/api/token";
const PROFILE_URL = "https://api.spotify.com/v1/me";
const VERIFIER_KEY = "tv:spotify:pkce_verifier";
const STATE_KEY = "tv:spotify:oauth_state";
const REDIRECT_KEY = "tv:spotify:redirect_uri";
const TOKENS_KEY = "tv:spotify:tokens";
const PROFILE_KEY = "tv:spotify:profile";

/** Scopes demandés par défaut : profil de base, rien qui écrive chez Spotify. */
export const SPOTIFY_SCOPES = ["user-read-private", "user-read-email"];

export type SpotifyTokens = {
  accessToken: string;
  expiresIn: number;
  refreshToken?: string;
};

export type SpotifyProfile = {
  id: string;
  name: string;
};

/** Vrai si un Client ID est configuré au build. */
export function isSpotifyConfigured(): boolean {
  return Boolean(CLIENT_ID);
}

/**
 * Adresse de retour à déclarer à l'identique dans le dashboard Spotify.
 * `/settings` : on revient directement là où vit la section Spotify.
 */
export function spotifyRedirectUri(origin?: string): string {
  const base = origin ?? (typeof window !== "undefined" ? window.location.origin : "");
  return `${base.replace(/\/+$/, "")}/settings`;
}

function base64Url(bytes: ArrayBuffer): string {
  let binary = "";
  for (const b of new Uint8Array(bytes)) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function randomToken(length = 64): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~";
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  let out = "";
  for (const b of bytes) out += alphabet[b % alphabet.length];
  return out;
}

async function challengeFor(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return base64Url(digest);
}

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* stockage indisponible (navigation privée) : la session reste en mémoire */
  }
}

/**
 * Redirige vers la page de connexion Spotify. Renvoie `false` sans Client ID.
 * Au retour, `finishSpotifyLogin()` échange le code contre des jetons.
 */
export async function beginSpotifyLogin(options?: {
  scopes?: string[];
  redirectUri?: string;
}): Promise<boolean> {
  if (!CLIENT_ID || typeof window === "undefined") return false;

  const redirectUri = options?.redirectUri ?? spotifyRedirectUri();
  const verifier = randomToken(64);
  const state = randomToken(24);
  sessionStorage.setItem(VERIFIER_KEY, verifier);
  sessionStorage.setItem(STATE_KEY, state);
  // L'adresse d'aller doit être renvoyée au caractère près à l'échange.
  sessionStorage.setItem(REDIRECT_KEY, redirectUri);

  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    response_type: "code",
    redirect_uri: redirectUri,
    scope: (options?.scopes ?? SPOTIFY_SCOPES).join(" "),
    state,
    code_challenge_method: "S256",
    code_challenge: await challengeFor(verifier),
  });

  window.location.assign(`${AUTHORIZE_URL}?${params.toString()}`);
  return true;
}

type SpotifyMe = { id?: string; display_name?: string };

async function fetchProfile(accessToken: string): Promise<SpotifyProfile | null> {
  try {
    const res = await fetch(PROFILE_URL, { headers: { Authorization: `Bearer ${accessToken}` } });
    if (!res.ok) return null;
    const data = (await res.json()) as SpotifyMe;
    if (!data.id) return null;
    return { id: data.id, name: data.display_name || data.id };
  } catch {
    return null;
  }
}

/**
 * Échange le `code` présent dans l'URL contre des jetons, puis enregistre la
 * session. Renvoie `null` si l'URL ne porte pas de retour Spotify valide (état
 * inconnu, code absent ou échange refusé). En cas de succès, retire `code` et
 * `state` de l'adresse.
 */
export async function finishSpotifyLogin(): Promise<SpotifyTokens | null> {
  if (!CLIENT_ID || typeof window === "undefined") return null;

  const url = new URL(window.location.href);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const storedState = sessionStorage.getItem(STATE_KEY);
  const verifier = sessionStorage.getItem(VERIFIER_KEY);
  if (!code || !state || !storedState || state !== storedState || !verifier) return null;

  const redirectUri = sessionStorage.getItem(REDIRECT_KEY) ?? spotifyRedirectUri();
  sessionStorage.removeItem(STATE_KEY);
  sessionStorage.removeItem(VERIFIER_KEY);
  sessionStorage.removeItem(REDIRECT_KEY);

  let res: Response;
  try {
    res = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: CLIENT_ID,
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectUri,
        code_verifier: verifier,
      }),
    });
  } catch {
    return null;
  }
  if (!res.ok) return null;

  const data = (await res.json()) as {
    access_token: string;
    expires_in: number;
    refresh_token?: string;
  };

  url.searchParams.delete("code");
  url.searchParams.delete("state");
  window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);

  const tokens: SpotifyTokens = {
    accessToken: data.access_token,
    expiresIn: data.expires_in,
    refreshToken: data.refresh_token,
  };
  writeJson(TOKENS_KEY, { ...tokens, expiresAt: Date.now() + data.expires_in * 1000 });

  const profile = (await fetchProfile(tokens.accessToken)) ?? { id: "", name: "" };
  writeJson(PROFILE_KEY, profile);

  return tokens;
}

/** Profil connecté, ou `null` si aucune session Spotify n'est enregistrée. */
export function readSpotifyProfile(): SpotifyProfile | null {
  if (typeof window === "undefined") return null;
  const tokens = readJson<SpotifyTokens>(TOKENS_KEY);
  if (!tokens?.accessToken) return null;
  return readJson<SpotifyProfile>(PROFILE_KEY) ?? { id: "", name: "" };
}

/** Ferme la session Spotify locale (jetons et profil). */
export function disconnectSpotify(): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(TOKENS_KEY);
    localStorage.removeItem(PROFILE_KEY);
    sessionStorage.removeItem(STATE_KEY);
    sessionStorage.removeItem(VERIFIER_KEY);
    sessionStorage.removeItem(REDIRECT_KEY);
  } catch {
    /* stockage indisponible */
  }
}
