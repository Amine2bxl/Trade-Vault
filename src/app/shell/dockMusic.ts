/**
 * LA MUSIQUE DU DOCK - de vrais titres, sans compte à créer (D-067).
 *
 * Source : le catalogue public d'Apple (API iTunes Search, CORS ouvert, sans
 * clé ni connexion). Chaque résultat porte sa couverture 600 px et un extrait
 * AAC haute qualité jouable directement dans un `<audio>`. L'API est
 * interrogée en direct : les titres proposés et les recherches suivent le
 * catalogue réel. Limite connue de cette API publique : l'extrait dure ~30 s
 * (pas le morceau entier) ; un abonnement Apple Music/Spotify n'est pas requis.
 *
 * L'historique et la dernière piste écoutée vivent en `localStorage` : ils
 * survivent au rechargement, sans compte ni serveur.
 */

export interface DockTrack {
  id: string;
  /** Source de lecture : extrait iTunes (audio) ou lecteur Spotify intégré. */
  provider?: "itunes" | "spotify" | "soundcloud";
  /** URI Spotify (`spotify:track:…`) quand `provider === "spotify"`. */
  spotifyUri?: string;
  title: string;
  artist: string;
  album: string;
  artwork: string;
  previewUrl: string;
  duration: number;
  genre: string;
  /** Page du titre sur Apple Music (crédit / écoute complète). */
  sourceUrl: string;
}

export interface DockHistoryEntry {
  track: DockTrack;
  playedAt: number;
}

export interface MusicMood {
  id: string;
  /** Titres réels recherchés un par un dans le catalogue (artiste + titre). */
  queries: readonly string[];
  labelKey: "dock.moodFocus" | "dock.moodChill" | "dock.moodElectronic" | "dock.moodJazz";
}

/**
 * Les ambiances proposées dans le panneau. Chaque entrée est un vrai titre du
 * catalogue : la requête ne fait que rafraîchir ses métadonnées, sa couverture
 * et son extrait (aucune piste inventée, aucune playlist locale).
 */
export const MUSIC_MOODS: readonly MusicMood[] = [
  {
    id: "focus",
    labelKey: "dock.moodFocus",
    queries: [
      "Weightless Marconi Union",
      "Time Hans Zimmer",
      "Experience Ludovico Einaudi",
      "Clair de Lune Debussy",
      "An Ending Ascent Brian Eno",
      "Sunset Lover Petit Biscuit",
    ],
  },
  {
    id: "chill",
    labelKey: "dock.moodChill",
    queries: [
      "Breathe Telepopmusik",
      "Intro The xx",
      "Bloom ODESZA",
      "Best Part Daniel Caesar",
      "Location Khalid",
      "Pink + White Frank Ocean",
    ],
  },
  {
    id: "electronic",
    labelKey: "dock.moodElectronic",
    queries: [
      "Strobe deadmau5",
      "Midnight City M83",
      "Teardrop Massive Attack",
      "Opus Eric Prydz",
      "Innerbloom Rufus Du Sol",
      "Veridis Quo Daft Punk",
    ],
  },
  {
    id: "jazz",
    labelKey: "dock.moodJazz",
    queries: [
      "So What Miles Davis",
      "Take Five Dave Brubeck",
      "Feeling Good Nina Simone",
      "My Favorite Things John Coltrane",
      "Round Midnight Thelonious Monk",
      "Cantaloupe Island Herbie Hancock",
    ],
  },
];

const HISTORY_KEY = "tv:music-history";
const CURRENT_KEY = "tv:music-current";
const CACHE_PREFIX = "tv:music-cache:";
const CACHE_TTL = 10 * 60 * 1000;
const MAX_HISTORY = 24;

const ITUNES = "https://itunes.apple.com/search";

interface ItunesResult {
  trackId?: number;
  trackName?: string;
  artistName?: string;
  collectionName?: string;
  artworkUrl100?: string;
  previewUrl?: string;
  trackTimeMillis?: number;
  primaryGenreName?: string;
  trackViewUrl?: string;
  kind?: string;
}

function upgradeArtwork(url: string): string {
  // L'API renvoie du 100×100 ; la même image existe en 600×600.
  return url.replace(/\/100x100bb\.(jpg|png|webp)$/i, "/600x600bb.$1");
}

function mapResult(r: ItunesResult): DockTrack | null {
  if (!r.previewUrl || !r.trackName || !r.artistName) return null;
  const artwork = r.artworkUrl100 ? upgradeArtwork(r.artworkUrl100) : "";
  return {
    id: String(r.trackId ?? `${r.artistName}-${r.trackName}`),
    provider: "itunes",
    title: r.trackName,
    artist: r.artistName,
    album: r.collectionName ?? "",
    artwork,
    previewUrl: r.previewUrl,
    duration: Math.round((r.trackTimeMillis ?? 30000) / 1000),
    genre: r.primaryGenreName ?? "",
    sourceUrl: r.trackViewUrl ?? "",
  };
}

function readCache(key: string): DockTrack[] | null {
  try {
    const raw = sessionStorage.getItem(CACHE_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { at: number; tracks: DockTrack[] };
    if (!parsed || Date.now() - parsed.at > CACHE_TTL || !Array.isArray(parsed.tracks)) return null;
    return parsed.tracks;
  } catch {
    return null;
  }
}

function writeCache(key: string, tracks: DockTrack[]): void {
  try {
    sessionStorage.setItem(CACHE_PREFIX + key, JSON.stringify({ at: Date.now(), tracks }));
  } catch {
    /* stockage indisponible : on refera la requête */
  }
}

/**
 * Cherche de vrais titres dans le catalogue public. Lève en cas de panne
 * réseau ou de réponse illisible : l'appelant affiche l'erreur et propose de
 * réessayer. Résultats mis en cache 10 min par requête (session seulement).
 */
export async function searchDockTracks(
  term: string,
  limit = 14,
  signal?: AbortSignal,
): Promise<DockTrack[]> {
  const q = term.trim();
  if (!q) return [];
  const cacheKey = `${q.toLowerCase()}:${limit}`;
  const cached = readCache(cacheKey);
  if (cached) return cached;

  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort();
  if (signal) {
    if (signal.aborted) ctrl.abort();
    else signal.addEventListener("abort", onAbort, { once: true });
  }
  const timer = setTimeout(() => ctrl.abort(), 9000);
  try {
    const url =
      `${ITUNES}?term=${encodeURIComponent(q)}` +
      `&media=music&entity=song&limit=${Math.min(25, Math.max(limit, limit * 2))}` +
      `&country=US&lang=en_us`;
    const res = await fetch(url, { signal: ctrl.signal, headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error(`itunes ${res.status}`);
    const data = (await res.json()) as { results?: ItunesResult[] };
    const seen = new Set<string>();
    const titleCount = new Map<string, number>();
    const tracks: DockTrack[] = [];
    for (const raw of data.results ?? []) {
      const t = mapResult(raw);
      if (!t || seen.has(t.id)) continue;
      // Évite les rafales de titres homonymes (« Lofi » × 8) : deux au plus.
      const titleKey = t.title.trim().toLowerCase();
      const count = titleCount.get(titleKey) ?? 0;
      if (count >= 2) continue;
      titleCount.set(titleKey, count + 1);
      seen.add(t.id);
      tracks.push(t);
      if (tracks.length >= limit) break;
    }
    if (tracks.length) writeCache(cacheKey, tracks);
    return tracks;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

/**
 * Charge une ambiance : un appel par titre (en parallèle), puis on garde les
 * vrais résultats qui ont un extrait et une couverture. Le cache de session
 * évite de refaire six requêtes à chaque ouverture du panneau.
 */
export async function loadMoodTracks(mood: MusicMood, limit = 12): Promise<DockTrack[]> {
  const cacheKey = `mood:${mood.id}:v2`;
  const cached = readCache(cacheKey);
  if (cached) return cached;
  const settled = await Promise.allSettled(mood.queries.map((q) => searchDockTracks(q, 1)));
  const seenTitles = new Set<string>();
  const out: DockTrack[] = [];
  for (const res of settled) {
    if (res.status !== "fulfilled") continue;
    const t = res.value[0];
    if (!t || !t.previewUrl || !t.artwork) continue;
    const key = `${t.title.toLowerCase()}|${t.artist.toLowerCase()}`;
    if (seenTitles.has(key)) continue;
    seenTitles.add(key);
    out.push(t);
    if (out.length >= limit) break;
  }
  if (!out.length) throw new Error("music feed unavailable");
  writeCache(cacheKey, out);
  return out;
}

export function loadMusicHistory(): DockHistoryEntry[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as DockHistoryEntry[];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (e) =>
          e &&
          typeof e.playedAt === "number" &&
          e.track &&
          typeof e.track.id === "string" &&
          typeof e.track.previewUrl === "string",
      )
      .slice(0, MAX_HISTORY);
  } catch {
    return [];
  }
}

export function saveMusicHistory(entries: DockHistoryEntry[]): void {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(entries.slice(0, MAX_HISTORY)));
  } catch {
    /* privé */
  }
}

export function pushMusicHistory(track: DockTrack, prev: DockHistoryEntry[]): DockHistoryEntry[] {
  const next = [{ track, playedAt: Date.now() }, ...prev.filter((e) => e.track.id !== track.id)];
  const sliced = next.slice(0, MAX_HISTORY);
  saveMusicHistory(sliced);
  return sliced;
}

export function clearMusicHistory(): void {
  try {
    localStorage.removeItem(HISTORY_KEY);
  } catch {
    /* privé */
  }
}

export function loadCurrentTrack(): DockTrack | null {
  try {
    const raw = localStorage.getItem(CURRENT_KEY);
    if (!raw) return null;
    const t = JSON.parse(raw) as DockTrack;
    if (!t || typeof t.id !== "string" || typeof t.previewUrl !== "string") return null;
    return t;
  } catch {
    return null;
  }
}

export function saveCurrentTrack(track: DockTrack | null): void {
  try {
    if (!track) localStorage.removeItem(CURRENT_KEY);
    else localStorage.setItem(CURRENT_KEY, JSON.stringify(track));
  } catch {
    /* privé */
  }
}
