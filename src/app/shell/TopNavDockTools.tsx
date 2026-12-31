import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import {
  ArrowRight,
  AudioLines,
  Bell,
  BellOff,
  Brain,
  Calendar,
  Check,
  CheckCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Database,
  Disc3,
  Eye,
  EyeOff,
  Goal,
  History,
  Lightbulb,
  Loader2,
  LogOut,
  Palette,
  Pause,
  Play,
  RefreshCw,
  Repeat2,
  RotateCcw,
  Search,
  Settings,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Star,
  TrendingDown,
  User,
  Volume2,
  VolumeX,
  X,
} from "@/shared/ui/icons";
import { numericText } from "@/shared/ui/NumericText";
import { MorphingDock, type MorphingDockItem } from "@/shared/ui/MorphingDock";
import { cn } from "@/shared/ui/cn";
import { useT } from "../i18n/LanguageContext";
import { useAuth } from "../contexts/AuthContext";
import { useAccounts } from "../contexts/AccountContext";
import { useTheme } from "../contexts/ThemeContext";
import {
  flashMoneySwap,
  formatMoney,
  getFiguresHidden,
  setFiguresHidden,
  useCurrency,
  useFiguresHidden,
} from "@/shared/currency";
import { SCENES, applyScene, type Scene } from "../utils/wallpaper";
import { setSoundEnabled, soundEnabled } from "../features/onboarding/onboardingSound";
import { useUnreadCount } from "../features/inbox/useUnreadCount";
import { useLiveTable } from "../hooks/useLiveTable";
import {
  groupRepeats,
  loadNotifications,
  markAllNotificationsRead,
  markNotificationsRead,
} from "@/modules/notifications";
import type { AppNotification, NotificationCategory } from "@/modules/notifications/types";
import { CATEGORY_LABEL, notificationTarget } from "../features/inbox/notificationMeta";
import { loadMissedOpportunities } from "../store";
import { missedReminder, type MissedReminder } from "../features/checklist/sessionPlan";
import { cachedInbox, rememberInbox } from "../features/inbox/inboxCache";
import { TYPE_LABEL_KEY, getAccountIcon } from "./accountVisuals";
import type { Page } from "../types";
import type { TKey } from "../i18n/translations";
import {
  MUSIC_MOODS,
  clearMusicHistory,
  loadCurrentTrack,
  loadMoodTracks,
  loadMusicHistory,
  pushMusicHistory,
  saveCurrentTrack,
  searchDockTracks,
  type DockHistoryEntry,
  type DockTrack,
  type MusicMood,
} from "./dockMusic";
import {
  beginSpotifyConnect,
  completeSpotifyAuth,
  disconnectSpotify,
  fetchSpotifyAlbumTracks,
  fetchSpotifyForYou,
  fetchSpotifyPlaylistTracks,
  fetchSpotifyPlaylists,
  fetchSpotifyProfile,
  fetchSpotifyRecentlyPlayed,
  fetchSpotifySavedAlbums,
  fetchSpotifySavedTracks,
  fetchSpotifyTopTracks,
  getSpotifyAuth,
  getSpotifyClientId,
  loadSpotifyEmbedApi,
  searchSpotify,
  setSpotifyClientId,
  spotifyConfigured,
  spotifyHasPlaybackScope,
  spotifyRedirectUri,
  useSpotifyAuth,
  type SpotifyAlbum,
  type SpotifyEmbedController,
  type SpotifyPlaylist,
  type SpotifyProfile,
  type SpotifySource,
} from "./spotify";
import {
  activateSpotifyElement,
  ensureSpotifyPlayer,
  spotifySdkPause,
  spotifySdkPlayContext,
  spotifySdkPlayTrack,
  spotifySdkResume,
  spotifySdkSeek,
  spotifySdkSetVolume,
  stopSpotifyPlayer,
  useSpotifyPlayer,
} from "./spotifyPlayer";
import "./TopNavDock.css";

export interface DockSearchItem {
  id: string;
  title: string;
  group?: string;
  keywords?: string[];
  icon?: ReactNode;
}

interface TopNavDockToolsProps {
  page: Page;
  onNavigate: (page: Page) => void;
  searchItems: DockSearchItem[];
  suggestionItems: DockSearchItem[];
}

const SCENE_LABEL: Record<Scene, TKey> = {
  cosmos: "appearance.scene.cosmos",
  obsidian: "appearance.scene.obsidian",
  horizon: "appearance.scene.horizon",
  mercury: "appearance.scene.mercury",
  eclipse: "appearance.scene.eclipse",
};

const fmtTime = (s: number) =>
  Number.isFinite(s)
    ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`
    : "0:00";

function readBool(key: string, fallback: boolean): boolean {
  try {
    const v = localStorage.getItem(key);
    return v === null ? fallback : v === "1";
  } catch {
    return fallback;
  }
}
function writeBool(key: string, value: boolean) {
  try {
    localStorage.setItem(key, value ? "1" : "0");
  } catch {
    /* privé */
  }
}

const LOCALE_MAP: Record<string, string> = {
  en: "en-US",
  fr: "fr-FR",
  es: "es-ES",
  pt: "pt-PT",
  de: "de-DE",
  it: "it-IT",
  nl: "nl-NL",
  ru: "ru-RU",
  zh: "zh-CN",
  ja: "ja-JP",
  ar: "ar-SA",
  hi: "hi-IN",
};

/** L'icône d'une notification suit sa CATÉGORIE ; la couleur suit sa sévérité. */
const NOTIF_ICON: Record<NotificationCategory, typeof Bell> = {
  discipline: ShieldAlert,
  goals: Goal,
  risk: TrendingDown,
  jarvis: Brain,
  economic: Calendar,
  activity: Clock,
  system: Bell,
};

/** Une ligne du centre de notifications, avec ses répétitions précédentes. */
type NotifGroup = { n: AppNotification; earlier: AppNotification[] };

/** Les tranches de temps du centre de notifications, dans l'ordre d'affichage. */
const NOTIF_GROUPS = [
  { max: 0, label: "inbox.groupToday" },
  { max: 1, label: "inbox.groupYesterday" },
  { max: 6, label: "inbox.groupThisWeek" },
  { max: 29, label: "inbox.groupThisMonth" },
  { max: Infinity, label: "inbox.groupOlder" },
] as const satisfies readonly { max: number; label: TKey }[];

function daysAgo(date: Date): number {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const target = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.floor((today.getTime() - target.getTime()) / 86_400_000);
}

function notifGroupIndex(date: Date): number {
  const days = daysAgo(date);
  return Math.max(
    0,
    NOTIF_GROUPS.findIndex((g) => days <= g.max),
  );
}

/** Le signe Spotify (trois arcs), dessiné localement pour rester dans la DA. */
function SpotifyMark({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm4.6 14.4a.7.7 0 0 1-1 .2c-2.6-1.6-5.9-2-9.8-1.1a.7.7 0 1 1-.3-1.4c4.2-.9 7.9-.5 10.9 1.3.3.2.4.7.2 1Zm1.2-2.8a.85.85 0 0 1-1.2.3c-3-1.8-7.5-2.4-11-1.3a.85.85 0 1 1-.5-1.6c4-1.2 9-.6 12.4 1.5.4.2.5.8.3 1.1Zm.1-2.9C14.3 8.6 8.7 8.4 5.3 9.4a1 1 0 1 1-.6-1.9c3.9-1.2 10.1-1 14.1 1.4a1 1 0 0 1-1 1.7Z" />
    </svg>
  );
}

/** Le cœur des « Titres aimés », dessiné localement comme le signe Spotify. */
function HeartMark({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M12 21s-7.2-4.35-9.6-8.55C.65 9.4 2.2 5.5 5.7 4.6c2-.5 4 .25 5.2 1.9.2.27.6.27.8 0 1.2-1.65 3.2-2.4 5.2-1.9 3.5.9 5.05 4.8 3.3 7.85C19.2 16.65 12 21 12 21Z" />
    </svg>
  );
}

/** Les choix Spotify du dock : titres aimés d'abord, puis les autres sources. */
const SPOTIFY_SOURCES = [
  { id: "saved", labelKey: "dock.spotifySourceSaved", Icon: HeartMark },
  { id: "forYou", labelKey: "dock.spotifySourceForYou", Icon: Sparkles },
  { id: "top", labelKey: "dock.spotifySourceTop", Icon: Star },
  { id: "recent", labelKey: "dock.spotifySourceRecent", Icon: Clock },
  { id: "albums", labelKey: "dock.spotifySourceAlbums", Icon: Disc3 },
  { id: "playlists", labelKey: "dock.spotifySourcePlaylists", Icon: AudioLines },
] as const;

export default function TopNavDockTools({
  page,
  onNavigate,
  searchItems,
  suggestionItems,
}: TopNavDockToolsProps) {
  const { t, lang } = useT();
  const { user } = useAuth();
  const { accounts, activeAccount, mainAccount, switchAccount } = useAccounts();
  const { themes, activeId, setActive, setWallpaper } = useTheme();
  const hideFigures = useFiguresHidden();
  const unread = useUnreadCount(user?.id);
  useCurrency();
  // Le masque des montants se pose sur <html>, comme le faisait la barre.
  useEffect(() => {
    document.documentElement.dataset.hideFigures = hideFigures ? "true" : "";
  }, [hideFigures]);

  const [open, setOpen] = useState<string | null>(null);
  const close = useCallback(() => setOpen(null), []);
  const openSettings = useCallback(
    (pane: string) => {
      if (page === "settings") {
        if (pane) document.getElementById(`settings-${pane}`)?.scrollIntoView({ block: "start" });
        close();
        return;
      }
      const url = new URL(window.location.href);
      if (pane) url.searchParams.set("pane", pane);
      else url.searchParams.delete("pane");
      window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}`);
      onNavigate("settings");
      close();
    },
    [page, onNavigate, close],
  );

  /* ── Réglages rapides (dans l'onglet Musique) : répétition, sons ── */
  const [dnd, setDnd] = useState(false);
  const [repeat, setRepeat] = useState(false);
  const [sfx, setSfx] = useState(true);
  useEffect(() => {
    setDnd(readBool("tv:dnd", false));
    setRepeat(readBool("tv:repeat-track", false));
    setSfx(soundEnabled());
    const onDnd = (e: Event) => {
      const detail = (e as CustomEvent<boolean>).detail;
      setDnd(typeof detail === "boolean" ? detail : readBool("tv:dnd", false));
    };
    window.addEventListener("tv:dnd-change", onDnd);
    return () => window.removeEventListener("tv:dnd-change", onDnd);
  }, []);

  const toggleRepeat = () => {
    setRepeat((v) => {
      writeBool("tv:repeat-track", !v);
      return !v;
    });
  };
  const toggleSfx = () => {
    setSfx((v) => {
      setSoundEnabled(!v);
      return !v;
    });
  };

  /* ── Le lecteur de musique : catalogue iTunes + compte Spotify ── */
  const spotifyAuth = useSpotifyAuth();
  const spotifyPlayer = useSpotifyPlayer();
  const spotifyConnected = !!spotifyAuth;
  const spotifySdkReady = spotifyConnected && spotifyPlayer.status === "ready";
  const spotifyEmbedFallback = spotifyConnected && spotifyPlayer.status === "unavailable";
  const spotifyNeedsReconnect =
    spotifyConnected && !spotifyHasPlaybackScope(spotifyAuth?.scope ?? "");
  const [spotifyProfile, setSpotifyProfile] = useState<SpotifyProfile | null>(null);
  const [spotifyNotice, setSpotifyNotice] = useState<string | null>(null);
  const [spotifyBusy, setSpotifyBusy] = useState(false);
  const [spotifySetupOpen, setSpotifySetupOpen] = useState(false);
  const [spotifyClientInput, setSpotifyClientInput] = useState("");
  const [spotifySource, setSpotifySource] = useState<SpotifySource>("saved");
  const [spotifyPlaylists, setSpotifyPlaylists] = useState<SpotifyPlaylist[]>([]);
  const [activePlaylist, setActivePlaylist] = useState<SpotifyPlaylist | null>(null);
  const [spotifyAlbums, setSpotifyAlbums] = useState<SpotifyAlbum[]>([]);
  const [activeAlbum, setActiveAlbum] = useState<SpotifyAlbum | null>(null);
  const [albumResults, setAlbumResults] = useState<SpotifyAlbum[]>([]);
  const [spotifySuccess, setSpotifySuccess] = useState(false);
  const audioRef = useRef<HTMLAudioElement>(null);
  const spotifyEmbedHostRef = useRef<HTMLDivElement>(null);
  const spotifyCtrlRef = useRef<SpotifyEmbedController | null>(null);
  const spotifyWasPlayingRef = useRef(false);
  const shouldPlayRef = useRef(false);
  // Suivi fiable : URI demandée à Spotify en attente de confirmation par le
  // SDK (`player_state_changed`). Tant qu'elle n'est pas confirmée, les états
  // de l'ancienne piste (arrivés en retard) sont ignorés.
  const pendingSdkUriRef = useRef<string | null>(null);
  const pendingSdkTimerRef = useRef<number | null>(null);
  // Album demandé avant que l'appareil SDK soit prêt : lancé dès qu'il l'est.
  const pendingAlbumRef = useRef<{ contextUri: string; firstUri: string } | null>(null);
  const [track, setTrack] = useState<DockTrack | null>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.8);
  const [audioError, setAudioError] = useState(false);
  const isSpotifyTrack = track?.provider === "spotify";

  const [feedMood, setFeedMood] = useState<string>(MUSIC_MOODS[0].id);
  const [tracks, setTracks] = useState<DockTrack[]>([]);
  const [feedLoading, setFeedLoading] = useState(false);
  const [feedError, setFeedError] = useState(false);
  const feedSeq = useRef(0);

  const [musicQuery, setMusicQuery] = useState("");
  const [searchResults, setSearchResults] = useState<DockTrack[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState(false);
  const searchSeq = useRef(0);

  const [musicTab, setMusicTab] = useState<"discover" | "history">("discover");
  const [history, setHistory] = useState<DockHistoryEntry[]>([]);

  // Retour de Spotify (OAuth PKCE) : échange le code une seule fois.
  useEffect(() => {
    let alive = true;
    setSpotifyBusy(false);
    const wasConnected = !!getSpotifyAuth();
    completeSpotifyAuth()
      .then((err) => {
        if (!alive) return;
        if (err) {
          setSpotifyNotice(t("dock.spotifyAuthError"));
          return;
        }
        if (!wasConnected && getSpotifyAuth()) {
          setSpotifyNotice(null);
          setSpotifySuccess(true);
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // La confirmation « Spotify connecté » s'efface après quelques secondes.
  useEffect(() => {
    if (!spotifySuccess) return;
    const id = window.setTimeout(() => setSpotifySuccess(false), 7000);
    return () => window.clearTimeout(id);
  }, [spotifySuccess]);

  // Profil Spotify du compte relié (nom affiché dans le panneau).
  useEffect(() => {
    if (!spotifyAuth) {
      setSpotifyProfile(null);
      return;
    }
    let alive = true;
    fetchSpotifyProfile()
      .then((p) => {
        if (alive) setSpotifyProfile(p);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [spotifyAuth]);

  // Spotify déconnecté pendant l'onglet Spotify : retour aux ambiances iTunes.
  useEffect(() => {
    if (!spotifyConnected) {
      setAlbumResults([]);
      if (feedMood === "spotify") {
        feedSeq.current++;
        setFeedMood(MUSIC_MOODS[0].id);
        setTracks([]);
        setFeedError(false);
        setFeedLoading(false);
        setSpotifyPlaylists([]);
        setActivePlaylist(null);
        setSpotifyAlbums([]);
        setActiveAlbum(null);
        setSpotifySource("saved");
      }
    }
  }, [spotifyConnected, feedMood]);

  // Attente de confirmation d'une piste par le SDK (garde-fou si aucun état
  // n'arrive : la connexion perdue ou l'erreur de lecture libère l'attente).
  const expectSdkTrack = useCallback((uri: string) => {
    pendingSdkUriRef.current = uri;
    if (pendingSdkTimerRef.current !== null) window.clearTimeout(pendingSdkTimerRef.current);
    pendingSdkTimerRef.current = window.setTimeout(() => {
      pendingSdkTimerRef.current = null;
      if (pendingSdkUriRef.current === uri) pendingSdkUriRef.current = null;
    }, 8000);
  }, []);

  const clearSdkPending = useCallback(() => {
    pendingSdkUriRef.current = null;
    if (pendingSdkTimerRef.current !== null) {
      window.clearTimeout(pendingSdkTimerRef.current);
      pendingSdkTimerRef.current = null;
    }
  }, []);

  useEffect(
    () => () => {
      if (pendingSdkTimerRef.current !== null) window.clearTimeout(pendingSdkTimerRef.current);
    },
    [],
  );

  // Le lecteur navigateur (Web Playback SDK) se prépare dès que Spotify est
  // relié : le clic sur Lire n'attend pas le chargement de l'appareil.
  useEffect(() => {
    if (!spotifyConnected) {
      stopSpotifyPlayer();
      clearSdkPending();
      pendingAlbumRef.current = null;
      return;
    }
    void ensureSpotifyPlayer();
  }, [spotifyConnected, clearSdkPending]);

  // Album demandé pendant le chargement du SDK : lecture du contexte aussitôt.
  useEffect(() => {
    if (!spotifySdkReady) return;
    const pending = pendingAlbumRef.current;
    if (!pending) return;
    pendingAlbumRef.current = null;
    expectSdkTrack(pending.firstUri);
    void spotifySdkPlayContext(pending.contextUri).catch(() => {
      clearSdkPending();
      setPlaying(false);
      setAudioError(true);
    });
  }, [spotifySdkReady, expectSdkTrack, clearSdkPending]);

  // Retour de la page /spotify/callback : le panneau Musique s'ouvre seul.
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.get("spotify") !== "connected") return;
      setOpen("music");
      url.searchParams.delete("spotify");
      window.history.replaceState(
        window.history.state,
        "",
        url.pathname + (url.search ? url.search : "") + url.hash,
      );
    } catch {
      /* adresse illisible */
    }
  }, []);

  // Préférences, dernière piste et historique : relus au montage.
  useEffect(() => {
    try {
      const raw = localStorage.getItem("tv:music-volume");
      const v = raw === null ? NaN : Number(raw);
      if (Number.isFinite(v) && v >= 0 && v <= 1) setVolume(v);
    } catch {
      /* privé */
    }
    setHistory(loadMusicHistory());
    setTrack(loadCurrentTrack());
  }, []);

  useEffect(() => {
    const audio = audioRef.current;
    if (audio) audio.volume = volume;
    if (spotifySdkReady) void spotifySdkSetVolume(volume);
    const id = window.setTimeout(() => {
      try {
        localStorage.setItem("tv:music-volume", String(volume));
      } catch {
        /* privé */
      }
    }, 150);
    return () => window.clearTimeout(id);
  }, [volume, spotifySdkReady]);

  useEffect(() => {
    const audio = audioRef.current;
    if (audio) audio.loop = repeat;
  }, [repeat]);

  const loadMood = useCallback((mood: MusicMood) => {
    const seq = ++feedSeq.current;
    setFeedMood(mood.id);
    setFeedLoading(true);
    setFeedError(false);
    loadMoodTracks(mood, 12)
      .then((list) => {
        if (seq !== feedSeq.current) return;
        setTracks(list);
        if (!list.length) setFeedError(true);
      })
      .catch(() => {
        if (seq !== feedSeq.current) return;
        setTracks([]);
        setFeedError(true);
      })
      .finally(() => {
        if (seq === feedSeq.current) setFeedLoading(false);
      });
  }, []);

  const loadSpotifySource = useCallback(
    async (source: SpotifySource, playlist?: SpotifyPlaylist | null) => {
      const seq = ++feedSeq.current;
      setFeedMood("spotify");
      setMusicTab("discover");
      setSpotifySource(source);
      setActivePlaylist(source === "playlist" ? (playlist ?? null) : null);
      setActiveAlbum(null);
      setFeedLoading(true);
      setFeedError(false);
      try {
        if (source === "playlists") {
          const list = await fetchSpotifyPlaylists(24);
          if (seq !== feedSeq.current) return;
          setSpotifyPlaylists(list);
          setTracks([]);
        } else if (source === "albums") {
          const list = await fetchSpotifySavedAlbums(24);
          if (seq !== feedSeq.current) return;
          setSpotifyAlbums(list);
          setTracks([]);
        } else {
          let list: DockTrack[];
          if (source === "saved") list = await fetchSpotifySavedTracks(24);
          else if (source === "top") list = await fetchSpotifyTopTracks(24);
          else if (source === "recent") list = await fetchSpotifyRecentlyPlayed(24);
          else if (source === "playlist") {
            list = playlist ? await fetchSpotifyPlaylistTracks(playlist.id, 40) : [];
          } else list = await fetchSpotifyForYou(24);
          if (seq !== feedSeq.current) return;
          setTracks(list);
        }
      } catch {
        if (seq !== feedSeq.current) return;
        if (source === "playlists") setSpotifyPlaylists([]);
        else if (source === "albums") setSpotifyAlbums([]);
        else setTracks([]);
        setFeedError(true);
      } finally {
        if (seq === feedSeq.current) setFeedLoading(false);
      }
    },
    [],
  );

  // Ouvre un album (depuis la bibliothèque ou la recherche) et charge ses titres.
  const openSpotifyAlbum = useCallback(async (album: SpotifyAlbum) => {
    const seq = ++feedSeq.current;
    setMusicQuery("");
    setAlbumResults([]);
    setMusicTab("discover");
    setFeedMood("spotify");
    setSpotifySource("album");
    setActivePlaylist(null);
    setActiveAlbum(album);
    setFeedLoading(true);
    setFeedError(false);
    try {
      const list = await fetchSpotifyAlbumTracks(album.id, 50);
      if (seq !== feedSeq.current) return;
      setTracks(list);
    } catch {
      if (seq !== feedSeq.current) return;
      setTracks([]);
      setFeedError(true);
    } finally {
      if (seq === feedSeq.current) setFeedLoading(false);
    }
  }, []);

  // Dès que Spotify se connecte, on charge ses titres aimés par défaut.
  const wasSpotifyConnected = useRef(spotifyConnected);
  useEffect(() => {
    if (spotifyConnected && !wasSpotifyConnected.current) loadSpotifySource("saved");
    wasSpotifyConnected.current = spotifyConnected;
  }, [spotifyConnected, loadSpotifySource]);

  // À la première ouverture, on charge le choix par défaut : les titres aimés
  // du compte Spotify s'il est connecté, sinon la première ambiance iTunes.
  useEffect(() => {
    if (open !== "music") return;
    if (spotifyConnected) {
      if (feedMood !== "spotify" && tracks.length === 0 && !feedLoading && !feedError) {
        void loadSpotifySource("saved");
      }
      return;
    }
    if (tracks.length === 0 && !feedLoading && !feedError) loadMood(MUSIC_MOODS[0]);
  }, [
    open,
    spotifyConnected,
    feedMood,
    tracks.length,
    feedLoading,
    feedError,
    loadMood,
    loadSpotifySource,
  ]);

  useEffect(() => {
    if (!track && tracks.length) setTrack(tracks[0]);
  }, [track, tracks]);

  // Recherche live : iTunes toujours, Spotify en plus quand le compte est relié.
  useEffect(() => {
    const q = musicQuery.trim();
    if (!q) {
      searchSeq.current++;
      setSearchResults([]);
      setAlbumResults([]);
      setSearchLoading(false);
      setSearchError(false);
      return;
    }
    setSearchLoading(true);
    setSearchError(false);
    const seq = ++searchSeq.current;
    const id = window.setTimeout(() => {
      void Promise.allSettled([
        searchDockTracks(q, 12),
        spotifyConnected
          ? searchSpotify(q, 8)
          : Promise.resolve({ tracks: [] as DockTrack[], albums: [] as SpotifyAlbum[] }),
      ]).then(([itRes, spRes]) => {
        if (seq !== searchSeq.current) return;
        const it = itRes.status === "fulfilled" ? itRes.value : [];
        const sp = spRes.status === "fulfilled" ? spRes.value.tracks : [];
        const spAlbums = spRes.status === "fulfilled" ? spRes.value.albums : [];
        setAlbumResults(spotifyConnected ? spAlbums : []);
        const seen = new Set<string>();
        const merged: DockTrack[] = [];
        for (const t of [...sp, ...it]) {
          const primaryArtist = t.artist
            .toLowerCase()
            .split(/[,&]|feat\.?/)[0]
            .trim();
          const key = `${t.title.toLowerCase()}|${primaryArtist}`;
          if (seen.has(key)) continue;
          seen.add(key);
          merged.push(t);
        }
        setSearchResults(merged.slice(0, 14));
        if (
          !merged.length &&
          !spAlbums.length &&
          (itRes.status === "rejected" || spRes.status === "rejected")
        ) {
          setSearchError(true);
        }
        setSearchLoading(false);
      });
    }, 350);
    return () => window.clearTimeout(id);
  }, [musicQuery, spotifyConnected]);

  // La file de lecture suit ce qui est affiché : résultats de recherche,
  // historique ou sélection de l'ambiance.
  const historyTracks = useMemo(() => history.map((h) => h.track), [history]);
  const queueTracks = useMemo(() => {
    if (musicQuery.trim()) return searchResults;
    return musicTab === "history" ? historyTracks : tracks;
  }, [musicQuery, searchResults, musicTab, historyTracks, tracks]);

  // Options de lecture Spotify pour une piste : album/playlist en contexte,
  // sinon la liste affichée comme file (pour « suivant » et l'avance auto).
  const spotifyPlayOptions = useCallback(
    (target: DockTrack): { contextUri?: string; queue?: string[] } => {
      if (!target.spotifyUri) return {};
      if (spotifySource === "album" && activeAlbum && tracks.some((x) => x.id === target.id)) {
        return { contextUri: activeAlbum.uri };
      }
      if (
        spotifySource === "playlist" &&
        activePlaylist &&
        tracks.some((x) => x.id === target.id)
      ) {
        return { contextUri: activePlaylist.uri };
      }
      const list = queueTracks.some((x) => x.id === target.id) ? queueTracks : tracks;
      const queue = list
        .filter((x) => x.provider === "spotify" && x.spotifyUri)
        .map((x) => x.spotifyUri as string);
      if (queue.length > 1 && queue.includes(target.spotifyUri)) return { queue };
      return {};
    },
    [spotifySource, activeAlbum, activePlaylist, tracks, queueTracks],
  );

  const playTrack = useCallback(
    (next: DockTrack) => {
      shouldPlayRef.current = true;
      spotifyWasPlayingRef.current = false;
      setAudioError(false);
      setTime(0);
      setDuration(next.duration || 0);
      if (next.provider !== "itunes") audioRef.current?.pause();
      if (next.provider === "spotify" && spotifySdkReady) {
        // Geste utilisateur : autorise l'audio avant tout appel asynchrone.
        activateSpotifyElement();
        if (next.spotifyUri) expectSdkTrack(next.spotifyUri);
      }
      setTrack(next);
      saveCurrentTrack(next);
    },
    [spotifySdkReady, expectSdkTrack],
  );

  // Lecture d'un album entier (contexte Spotify) quand le SDK est prêt.
  const playAlbum = useCallback(
    (album: SpotifyAlbum, list: DockTrack[]) => {
      const first = list[0];
      if (!first?.spotifyUri) return;
      activateSpotifyElement();
      setAudioError(false);
      spotifyWasPlayingRef.current = false;
      shouldPlayRef.current = false;
      setTime(0);
      setDuration(first.duration || 0);
      setTrack(first);
      saveCurrentTrack(first);
      if (spotifySdkReady) {
        expectSdkTrack(first.spotifyUri);
        void spotifySdkPlayContext(album.uri).catch(() => {
          clearSdkPending();
          setPlaying(false);
          setAudioError(true);
        });
        return;
      }
      if (spotifyEmbedFallback) {
        shouldPlayRef.current = true;
        return;
      }
      // SDK encore en préparation : l'album partira dès qu'il sera prêt.
      pendingAlbumRef.current = { contextUri: album.uri, firstUri: first.spotifyUri };
      expectSdkTrack(first.spotifyUri);
    },
    [spotifySdkReady, spotifyEmbedFallback, expectSdkTrack, clearSdkPending],
  );

  const togglePlay = useCallback(() => {
    if (!track) return;
    if (track.provider === "spotify") {
      if (spotifySdkReady) {
        activateSpotifyElement();
        // Aucune lecture active sur cet appareil (piste restaurée au
        // démarrage) : on lance la piste, sinon on pilote pause/lecture.
        if (!spotifyPlayer.trackUri || spotifyPlayer.trackUri !== track.spotifyUri) {
          if (!track.spotifyUri) return;
          spotifyWasPlayingRef.current = false;
          expectSdkTrack(track.spotifyUri);
          const opts = spotifyPlayOptions(track);
          shouldPlayRef.current = false;
          void spotifySdkPlayTrack(track.spotifyUri, opts).catch(() => {
            clearSdkPending();
            setPlaying(false);
            setAudioError(true);
          });
          return;
        }
        void (playing ? spotifySdkPause() : spotifySdkResume()).catch(() => {
          setPlaying(false);
          setAudioError(true);
        });
        return;
      }
      if (spotifyEmbedFallback) {
        const ctrl = spotifyCtrlRef.current;
        if (!ctrl) {
          shouldPlayRef.current = true;
          return;
        }
        if (playing) ctrl.pause();
        else ctrl.play();
        return;
      }
      // Lecteur navigateur en cours de préparation : la lecture démarre dès
      // que l'appareil Spotify est prêt.
      shouldPlayRef.current = true;
      return;
    }
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      void audio.play().catch(() => {
        setPlaying(false);
        setAudioError(true);
      });
    } else {
      audio.pause();
    }
  }, [
    track,
    playing,
    spotifySdkReady,
    spotifyEmbedFallback,
    spotifyPlayer.trackUri,
    spotifyPlayOptions,
    expectSdkTrack,
    clearSdkPending,
  ]);

  // Changement de piste iTunes : charge la source puis démarre si demandé.
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !track || track.provider !== "itunes") return;
    audio.volume = volume;
    audio.loop = repeat;
    if (shouldPlayRef.current) {
      shouldPlayRef.current = false;
      void audio
        .play()
        .then(() => setAudioError(false))
        .catch(() => {
          setPlaying(false);
          setAudioError(true);
        });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track?.id]);

  // État de lecture renvoyé par le Web Playback SDK (pause, position, durée).
  // Ignoré tant que l'état ne correspond pas à la piste demandée : les
  // événements en retard de l'ancienne piste ne salissent plus l'affichage.
  useEffect(() => {
    if (!spotifySdkReady || track?.provider !== "spotify") return;
    if (pendingSdkUriRef.current && spotifyPlayer.trackUri !== pendingSdkUriRef.current) return;
    if (spotifyPlayer.trackUri && track.spotifyUri && spotifyPlayer.trackUri !== track.spotifyUri)
      return;
    setTime(spotifyPlayer.position);
    if (spotifyPlayer.duration > 0) setDuration(spotifyPlayer.duration);
    const isPaused = spotifyPlayer.paused;
    setPlaying(!isPaused);
    if (!isPaused) {
      if (!spotifyWasPlayingRef.current) {
        spotifyWasPlayingRef.current = true;
        setAudioError(false);
        setHistory((prev) => pushMusicHistory(track, prev));
        saveCurrentTrack(track);
      }
    } else {
      spotifyWasPlayingRef.current = false;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    spotifySdkReady,
    spotifyPlayer.revision,
    spotifyPlayer.paused,
    spotifyPlayer.position,
    spotifyPlayer.duration,
    spotifyPlayer.trackUri,
    track?.id,
    track?.provider,
    track?.spotifyUri,
  ]);

  // Suivi des pistes : accepte le changement d'URI dès que Spotify le confirme.
  // Une demande en cours est confirmée par l'URI attendue ; une fois confirmée,
  // l'avance automatique (album, file) et les sauts changent la piste tout de suite.
  useEffect(() => {
    if (!spotifySdkReady || track?.provider !== "spotify") return;
    const uri = spotifyPlayer.trackUri;
    if (!uri) return;
    if (pendingSdkUriRef.current) {
      if (uri !== pendingSdkUriRef.current) return;
      clearSdkPending();
    }
    if (uri === track.spotifyUri) return;
    const pool = [...queueTracks, ...tracks];
    const match = pool.find((x) => x.provider === "spotify" && x.spotifyUri === uri);
    if (!match) return;
    spotifyWasPlayingRef.current = true;
    setTrack(match);
    saveCurrentTrack(match);
    setHistory((prev) => pushMusicHistory(match, prev));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    spotifySdkReady,
    spotifyPlayer.trackUri,
    track?.id,
    track?.provider,
    track?.spotifyUri,
    queueTracks,
    tracks,
  ]);

  // Piste Spotify : Web Playback SDK d'abord (Premium), sinon lecteur intégré.
  useEffect(() => {
    if (track?.provider !== "spotify" || !track.spotifyUri) return;
    if (spotifySdkReady) {
      if (!shouldPlayRef.current) return;
      shouldPlayRef.current = false;
      spotifyWasPlayingRef.current = false;
      setAudioError(false);
      const uri = track.spotifyUri;
      const opts = spotifyPlayOptions(track);
      expectSdkTrack(uri);
      void spotifySdkPlayTrack(uri, opts).catch(() => {
        clearSdkPending();
        setPlaying(false);
        setAudioError(true);
      });
      return;
    }
    if (!spotifyEmbedFallback) return;
    const host = spotifyEmbedHostRef.current;
    if (!host) return;
    let disposed = false;
    let ctrl: SpotifyEmbedController | null = null;
    spotifyWasPlayingRef.current = false;
    host.innerHTML = "";
    loadSpotifyEmbedApi()
      .then((api) => {
        if (disposed) return;
        api.createController(host, { uri: track.spotifyUri, width: "100%", height: 80 }, (c) => {
          if (disposed) {
            c.destroy?.();
            return;
          }
          ctrl = c;
          spotifyCtrlRef.current = c;
          const tryStart = () => {
            if (!shouldPlayRef.current) return;
            try {
              shouldPlayRef.current = false;
              c.play();
            } catch {
              shouldPlayRef.current = true;
            }
          };
          c.addListener("ready", tryStart);
          // Lancement immédiat demandé par le clic : certains navigateurs
          // émettent « ready » avant même le rappel de création.
          tryStart();
          c.addListener("playback_update", (e) => {
            const d = e.data ?? {};
            const pos = (d.position ?? 0) / 1000;
            const dur = (d.duration ?? track.duration * 1000) / 1000;
            const paused = !!d.isPaused;
            setTime(Number.isFinite(pos) ? pos : 0);
            if (Number.isFinite(dur) && dur > 0) setDuration(dur);
            setPlaying(!paused);
            if (!paused) {
              if (!spotifyWasPlayingRef.current) {
                spotifyWasPlayingRef.current = true;
                setAudioError(false);
                setHistory((prev) => pushMusicHistory(track, prev));
                saveCurrentTrack(track);
              }
            } else {
              spotifyWasPlayingRef.current = false;
            }
          });
          c.addListener("playback_error", () => {
            setPlaying(false);
            setAudioError(true);
          });
        });
      })
      .catch(() => {
        if (disposed) return;
        setPlaying(false);
        setAudioError(true);
      });
    return () => {
      disposed = true;
      try {
        ctrl?.destroy?.();
      } catch {
        /* déjà retiré */
      }
      spotifyCtrlRef.current = null;
      host.innerHTML = "";
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track?.id, track?.provider, spotifySdkReady, spotifyEmbedFallback]);

  // Métadonnées système (Dynamic Island / centre de contrôle du téléphone).
  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator) || !track) return;
    try {
      if (typeof MediaMetadata !== "undefined") {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: track.title,
          artist: track.artist,
          album: track.album || (track.provider === "spotify" ? "Spotify" : "Apple Music"),
          artwork: track.artwork
            ? [{ src: track.artwork, sizes: "600x600", type: "image/jpeg" }]
            : [],
        });
      }
    } catch {
      /* API absente : sans effet */
    }
  }, [track]);

  const handleSpotifyConnect = async () => {
    setSpotifyNotice(null);
    if (!spotifyConfigured()) {
      setSpotifyClientInput(getSpotifyClientId());
      setSpotifySetupOpen(true);
      return;
    }
    setSpotifyBusy(true);
    try {
      const started = await beginSpotifyConnect();
      if (!started) {
        setSpotifyBusy(false);
        setSpotifySetupOpen(true);
      }
    } catch {
      setSpotifyBusy(false);
      setSpotifyNotice(t("dock.spotifyAuthError"));
    }
  };

  const submitSpotifySetup = async (e: React.FormEvent) => {
    e.preventDefault();
    const id = spotifyClientInput.trim();
    if (!id) {
      setSpotifyNotice(t("dock.spotifyClientMissing"));
      return;
    }
    setSpotifyNotice(null);
    setSpotifyClientId(id);
    setSpotifyBusy(true);
    try {
      const started = await beginSpotifyConnect();
      if (!started) {
        setSpotifyBusy(false);
        setSpotifyNotice(t("dock.spotifyClientMissing"));
      }
    } catch {
      setSpotifyBusy(false);
      setSpotifyNotice(t("dock.spotifyAuthError"));
    }
  };

  const handleSpotifyDisconnect = () => {
    disconnectSpotify();
    stopSpotifyPlayer();
    clearSdkPending();
    pendingAlbumRef.current = null;
    setPlaying(false);
    setSpotifyProfile(null);
    setSpotifyNotice(null);
    setSpotifySuccess(false);
    setSpotifyPlaylists([]);
    setActivePlaylist(null);
    setSpotifyAlbums([]);
    setActiveAlbum(null);
    setAlbumResults([]);
    setSpotifySource("saved");
  };

  const selectTrack = (next: DockTrack) => {
    if (next.id === track?.id) {
      togglePlay();
      return;
    }
    playTrack(next);
  };

  const stepTrack = (dir: 1 | -1) => {
    let list = queueTracks;
    if (!list.length || !list.some((x) => x.id === track?.id)) list = tracks;
    if (!list.length) return;
    const idx = list.findIndex((x) => x.id === track?.id);
    const next = list[(idx + dir + list.length) % list.length];
    if (!next) return;
    if (next.id === track?.id) {
      if (track?.provider === "spotify") {
        if (spotifySdkReady) {
          void spotifySdkSeek(0)
            .then(() => (spotifyPlayer.paused ? spotifySdkResume() : undefined))
            .catch(() => setAudioError(true));
          return;
        }
        const ctrl = spotifyCtrlRef.current;
        if (ctrl) {
          ctrl.seek(0);
          ctrl.play();
        }
        return;
      }
      const audio = audioRef.current;
      if (audio) {
        audio.currentTime = 0;
        void audio.play().catch(() => setAudioError(true));
      }
      return;
    }
    playTrack(next);
  };

  const seekBy = (delta: number) => {
    if (track?.provider === "spotify") {
      const next = Math.max(0, Math.min(duration || 0, time + delta));
      if (spotifySdkReady) {
        void spotifySdkSeek(next).catch(() => {});
        setTime(next);
        return;
      }
      const ctrl = spotifyCtrlRef.current;
      if (!ctrl) return;
      ctrl.seek(next);
      setTime(next);
      return;
    }
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = Math.min(
      duration || audio.duration || 0,
      Math.max(0, audio.currentTime + delta),
    );
    setTime(audio.currentTime);
  };

  const clearHistory = () => {
    setHistory([]);
    clearMusicHistory();
    if (musicTab === "history" && !musicQuery.trim()) setMusicTab("discover");
  };

  /* ── Le centre de notifications ── */
  const [notifs, setNotifs] = useState<AppNotification[]>([]);
  useEffect(() => {
    setNotifs(cachedInbox(user?.id) ?? []);
  }, [user?.id]);
  const [notifLoading, setNotifLoading] = useState(false);
  const [notifFailed, setNotifFailed] = useState(false);
  const reloadNotifs = useCallback(() => {
    if (!user?.id) return;
    setNotifFailed(false);
    loadNotifications(user.id)
      .then((list) => {
        rememberInbox(user.id, list);
        setNotifs(list);
      })
      .catch(() => setNotifFailed(true))
      .finally(() => setNotifLoading(false));
  }, [user?.id]);
  useEffect(() => {
    if (open !== "notifications" || !user?.id) return;
    setNotifLoading(!cachedInbox(user?.id));
    reloadNotifs();
  }, [open, user?.id, reloadNotifs]);
  useLiveTable(
    "notifications",
    () => {
      if (user?.id) reloadNotifs();
    },
    { enabled: !!user?.id },
  );
  useEffect(() => {
    const handler = () => reloadNotifs();
    window.addEventListener("tv:notif-updated", handler);
    return () => window.removeEventListener("tv:notif-updated", handler);
  }, [reloadNotifs]);
  const unreadTotal = useMemo(() => notifs.filter((n) => !n.readAt).length, [notifs]);
  const notifGroups = useMemo<NotifGroup[]>(() => groupRepeats(notifs).slice(0, 40), [notifs]);
  // Onglets Toutes / Non lues + sections par jour (Aujourd'hui, Hier…).
  const [notifTab, setNotifTab] = useState<"all" | "unread">("all");
  const notifSections = useMemo(() => {
    const rows = notifGroups.filter(({ n }) => (notifTab === "all" ? true : !n.readAt));
    const buckets = new Map<number, { label: TKey; rows: NotifGroup[] }>();
    for (const g of rows) {
      const index = notifGroupIndex(new Date(g.n.createdAt));
      const bucket = buckets.get(index);
      if (bucket) bucket.rows.push(g);
      else buckets.set(index, { label: NOTIF_GROUPS[index].label, rows: [g] });
    }
    return [...buckets.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v);
  }, [notifGroups, notifTab]);

  /* Le « la prochaine fois » du dernier setup manqué : relu dans le centre de
     notifications (il vivait avant sur la page Préparation). */
  const [reminder, setReminder] = useState<MissedReminder | null>(null);
  const reloadReminder = useCallback(() => {
    if (!user?.id) {
      setReminder(null);
      return;
    }
    void loadMissedOpportunities(user.id)
      .then((list) => setReminder(missedReminder(list)))
      .catch(() => {});
  }, [user?.id]);
  useEffect(() => {
    reloadReminder();
  }, [reloadReminder]);
  useEffect(() => {
    if (open === "notifications") reloadReminder();
  }, [open, reloadReminder]);
  const markRead = useCallback(
    (ids: string[]) => {
      if (!user?.id) return;
      const now = new Date().toISOString();
      setNotifs((prev) =>
        prev.map((n) => (!n.readAt && ids.includes(n.id) ? { ...n, readAt: now } : n)),
      );
      void markNotificationsRead(user.id, ids).catch(() => {});
      window.dispatchEvent(new CustomEvent("tv:notif-updated"));
    },
    [user?.id],
  );
  const markAllRead = useCallback(() => {
    if (!user?.id) return;
    const now = new Date().toISOString();
    setNotifs((prev) => prev.map((n) => (n.readAt ? n : { ...n, readAt: now })));
    void markAllNotificationsRead(user.id).catch(() => {});
    window.dispatchEvent(new CustomEvent("tv:notif-updated"));
  }, [user?.id]);
  const whenLabel = useCallback(
    (iso: string) => {
      const d = new Date(iso);
      const diff = Date.now() - d.getTime();
      const rtf = new Intl.RelativeTimeFormat(LOCALE_MAP[lang] || "en-US", {
        numeric: "auto",
        style: "short",
      });
      if (diff < 60_000) return t("inbox.justNow");
      if (diff < 3_600_000) return rtf.format(-Math.round(diff / 60_000), "minute");
      if (diff < 86_400_000) return rtf.format(-Math.round(diff / 3_600_000), "hour");
      return d.toLocaleDateString(LOCALE_MAP[lang] || "en-US", { day: "numeric", month: "short" });
    },
    [lang, t],
  );
  const dayLabel = useCallback(
    (iso: string) =>
      new Date(`${iso}T12:00:00`).toLocaleDateString(LOCALE_MAP[lang] || "en-US", {
        day: "numeric",
        month: "short",
      }),
    [lang],
  );
  const openNotification = (n: AppNotification, earlier: AppNotification[]) => {
    const before = earlier.filter((e) => !e.readAt).map((e) => e.id);
    if (before.length) markRead(before);
    window.dispatchEvent(new CustomEvent("tv:open-notification", { detail: { notification: n } }));
    close();
  };
  const actNotification = (n: AppNotification, earlier: AppNotification[]) => {
    markRead([n.id, ...earlier.map((e) => e.id)]);
    const target = notificationTarget(n);
    const targetPage = (target.page === "inbox" ? "dashboard" : target.page) as Page;
    onNavigate(targetPage);
    close();
  };

  /* ── La recherche intégrée ── */
  const [query, setQuery] = useState("");
  const [searchActive, setSearchActive] = useState(0);
  const searchInputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (open !== "search") return;
    const id = window.setTimeout(() => searchInputRef.current?.focus({ preventScroll: true }), 180);
    return () => window.clearTimeout(id);
  }, [open]);
  const trimmed = query.trim();
  const searchResultsPages = useMemo(() => {
    if (!trimmed) return suggestionItems;
    const q = trimmed.toLocaleLowerCase();
    return searchItems
      .filter(
        (it) =>
          it.title.toLocaleLowerCase().includes(q) ||
          (it.group ?? "").toLocaleLowerCase().includes(q) ||
          (it.keywords ?? []).some((k) => k.toLocaleLowerCase().includes(q)),
      )
      .slice(0, 8);
  }, [trimmed, searchItems, suggestionItems]);
  useEffect(() => setSearchActive(0), [query, open]);
  const chooseSearch = (item: DockSearchItem) => {
    onNavigate(item.id as Page);
    close();
  };

  // Lit l'état COURANT du module, pas la valeur capturée au rendu : des clics
  // rapides ne perdent aucun basculement.
  const toggleFigures = () => {
    flashMoneySwap();
    setFiguresHidden(!getFiguresHidden());
  };

  const orderedAccounts = mainAccount
    ? [mainAccount, ...accounts.filter((a) => a.id !== mainAccount.id)]
    : accounts;
  const initials = (name: string) => {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return "A";
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  };

  const hasUnread = unread > 0 && !dnd;
  const mood = MUSIC_MOODS.find((m) => m.id === feedMood) ?? MUSIC_MOODS[0];
  const listTracks = musicQuery.trim()
    ? searchResults
    : musicTab === "history"
      ? historyTracks
      : tracks;
  const listLoading = musicQuery.trim() ? searchLoading : feedLoading && musicTab === "discover";
  const listError = musicQuery.trim() ? searchError : feedError && musicTab === "discover";
  const showSpotifyPlaylists =
    spotifyConnected &&
    feedMood === "spotify" &&
    spotifySource === "playlists" &&
    musicTab === "discover" &&
    !musicQuery.trim();
  const showSpotifyPlaylistTracks =
    spotifyConnected &&
    feedMood === "spotify" &&
    spotifySource === "playlist" &&
    musicTab === "discover" &&
    !musicQuery.trim();
  const showSpotifyAlbums =
    spotifyConnected &&
    feedMood === "spotify" &&
    spotifySource === "albums" &&
    musicTab === "discover" &&
    !musicQuery.trim();
  const showSpotifyAlbumTracks =
    spotifyConnected &&
    feedMood === "spotify" &&
    spotifySource === "album" &&
    musicTab === "discover" &&
    !musicQuery.trim();
  const showSearchAlbums = !!musicQuery.trim() && albumResults.length > 0;
  const emptyListText = musicQuery.trim()
    ? t("dock.noTracks")
    : musicTab === "history"
      ? t("dock.noHistory")
      : feedMood === "spotify" && spotifySource === "saved"
        ? t("dock.spotifySavedEmpty")
        : feedMood === "spotify" && spotifySource === "recent"
          ? t("dock.spotifyRecentEmpty")
          : feedMood === "spotify" && (spotifySource === "albums" || spotifySource === "album")
            ? t("dock.spotifyAlbumsEmpty")
            : t("dock.noTracks");

  const items: MorphingDockItem[] = [
    {
      id: "search",
      label: t("dock.search"),
      width: 392,
      icon: <Search size={18} />,
      content: (
        <div className="tv-dk-search">
          <div className="tv-dk-search-field">
            <Search size={15} />
            <input
              ref={searchInputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("nav.search")}
              aria-label={t("nav.search")}
              autoComplete="off"
              spellCheck={false}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setSearchActive((i) =>
                    searchResultsPages.length ? (i + 1) % searchResultsPages.length : 0,
                  );
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setSearchActive((i) =>
                    searchResultsPages.length
                      ? (i - 1 + searchResultsPages.length) % searchResultsPages.length
                      : 0,
                  );
                } else if (e.key === "Enter") {
                  const item = searchResultsPages[searchActive] ?? searchResultsPages[0];
                  if (item) {
                    e.preventDefault();
                    chooseSearch(item);
                  }
                }
              }}
            />
            {query && (
              <button
                type="button"
                className="tv-dk-fieldclear"
                aria-label={t("common.clear")}
                onClick={() => setQuery("")}
              >
                <X size={12} />
              </button>
            )}
          </div>
          {trimmed && !searchResultsPages.length ? (
            <p className="tv-dk-empty">{t("dock.noResults")}</p>
          ) : (
            <div role="listbox" aria-label={t("nav.search")}>
              <div className="tv-dk-group">{t("nav.groupNavigate")}</div>
              <div className="tv-dk-list">
                {searchResultsPages.map((item, i) => (
                  <button
                    key={item.id}
                    type="button"
                    role="option"
                    aria-selected={i === searchActive}
                    className={cn("tv-dk-row", i === searchActive && "is-active")}
                    onMouseEnter={() => setSearchActive(i)}
                    onClick={() => chooseSearch(item)}
                  >
                    <span className="tv-dk-row-icon">{item.icon ?? <Search size={15} />}</span>
                    <span className="tv-dk-row-main">
                      <span className="tv-dk-row-title">{item.title}</span>
                      {item.group && <span className="tv-dk-row-meta">{item.group}</span>}
                    </span>
                    {item.id === page && <Check size={14} className="tv-dk-check" />}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      ),
    },
    {
      id: "notifications",
      label: t("nav.inbox"),
      width: 364,
      badge: hasUnread ? true : undefined,
      icon: <Bell size={18} />,
      content: (
        <div className="tv-dk-inbox">
          <div className="tv-dk-inbox-bar">
            <div className="tv-dk-inbox-tabs">
              <button
                type="button"
                className="tv-dk-inbox-tab"
                aria-pressed={notifTab === "all"}
                onClick={() => setNotifTab("all")}
              >
                {t("inbox.filterAll")}
                <span className="tv-dk-inbox-tabcount tv-num">{notifs.length}</span>
              </button>
              <button
                type="button"
                className="tv-dk-inbox-tab"
                aria-pressed={notifTab === "unread"}
                onClick={() => setNotifTab("unread")}
              >
                {t("inbox.filterUnread")}
                <span className="tv-dk-inbox-tabcount tv-num">{unreadTotal}</span>
              </button>
            </div>
            <button
              type="button"
              className="tv-dk-iconbtn tv-dk-inbox-readall"
              onClick={markAllRead}
              disabled={unreadTotal === 0}
              aria-label={t("inbox.markAllRead")}
              title={t("inbox.markAllRead")}
            >
              <CheckCheck size={15} />
            </button>
          </div>

          {reminder && (
            <button
              type="button"
              className="tv-dk-inbox-reminder"
              onClick={() => {
                close();
                onNavigate("missed");
              }}
            >
              <span className="tv-dk-inbox-reminder-icon" aria-hidden>
                <Lightbulb size={15} />
              </span>
              <span className="tv-dk-inbox-reminder-copy">
                <span className="tv-dk-inbox-reminder-label">
                  {t(reminder.kind === "next" ? "chk.missedNext" : "chk.missedLesson").replace(
                    "{date}",
                    dayLabel(reminder.date),
                  )}
                </span>
                <span className="tv-dk-inbox-reminder-text">
                  {numericText(t("chk.quoted").replace("{text}", reminder.text))}
                </span>
              </span>
              <ChevronRight size={14} className="tv-dk-inbox-reminder-go" aria-hidden />
            </button>
          )}

          {notifLoading ? (
            <div className="tv-dk-inbox-skel" aria-hidden>
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="tv-dk-inbox-skrow">
                  <span className="tv-dk-inbox-skicon" />
                  <span className="tv-dk-inbox-skline" />
                </div>
              ))}
            </div>
          ) : notifFailed ? (
            <div className="tv-dk-empty">
              <p>{t("inbox.loadError")}</p>
              <button type="button" className="tv-dk-pillbtn" onClick={reloadNotifs}>
                <RefreshCw size={13} />
                {t("error.retry")}
              </button>
            </div>
          ) : notifSections.length === 0 ? (
            <div className="tv-dk-empty">
              <span className="tv-dk-emptyicon">
                <BellOff size={18} />
              </span>
              <p>
                {notifTab === "unread" && notifs.length > 0
                  ? t("inbox.allRead")
                  : t("inbox.caughtUpTitle")}
              </p>
            </div>
          ) : (
            <div className="tv-dk-inbox-scroll">
              {notifSections.map((section) => (
                <section
                  key={section.label}
                  className="tv-dk-inbox-section"
                  aria-label={t(section.label)}
                >
                  <h4 className="tv-dk-inbox-group">{t(section.label)}</h4>
                  <div className="tv-dk-inbox-list">
                    {section.rows.map(({ n, earlier }, index) => {
                      const isUnread = !n.readAt;
                      const Icon = NOTIF_ICON[n.category] ?? Bell;
                      return (
                        <div
                          key={n.id}
                          className="tv-dk-nrow"
                          data-unread={isUnread || undefined}
                          data-severity={n.severity}
                          style={{ "--d": `${Math.min(index, 8) * 35}ms` } as CSSProperties}
                        >
                          <button
                            type="button"
                            className="tv-dk-nrow-main"
                            onClick={() => openNotification(n, earlier)}
                          >
                            <span className="tv-dk-nrow-icon" aria-hidden>
                              <Icon size={15} />
                            </span>
                            <span className="tv-dk-nrow-copy">
                              <span className="tv-dk-nrow-title">{numericText(n.title)}</span>
                              {n.body && (
                                <span className="tv-dk-nrow-body">{numericText(n.body)}</span>
                              )}
                              <span className="tv-dk-nrow-meta">
                                <span>{t(CATEGORY_LABEL[n.category])}</span>
                                <span aria-hidden>·</span>
                                <time className="tv-num" dateTime={n.createdAt}>
                                  {whenLabel(n.createdAt)}
                                </time>
                                {earlier.length > 0 && (
                                  <span className="tv-dk-nrow-repeats">×{earlier.length + 1}</span>
                                )}
                              </span>
                            </span>
                            {isUnread && <span className="tv-dk-nrow-dot" aria-hidden />}
                          </button>
                          <span className="tv-dk-nrow-actions">
                            {!!n.data?.ctaLabel && (
                              <button
                                type="button"
                                className="tv-dk-nrow-act"
                                aria-label={String(n.data.ctaLabel)}
                                title={String(n.data.ctaLabel)}
                                onClick={() => actNotification(n, earlier)}
                              >
                                <ArrowRight size={14} />
                              </button>
                            )}
                            {isUnread && (
                              <button
                                type="button"
                                className="tv-dk-nrow-act"
                                aria-label={t("inbox.markRead")}
                                title={t("inbox.markRead")}
                                onClick={() =>
                                  markRead([
                                    n.id,
                                    ...earlier.filter((e) => !e.readAt).map((e) => e.id),
                                  ])
                                }
                              >
                                <Check size={14} />
                              </button>
                            )}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          )}
        </div>
      ),
    },
    {
      id: "appearance",
      label: t("dock.appearance"),
      width: 360,
      icon: <Palette size={18} />,
      content: (
        <div className="tv-dk-appearance">
          <button
            type="button"
            className="tv-dk-switchrow"
            onClick={toggleFigures}
            aria-pressed={hideFigures}
          >
            <span className="tv-dk-switchrow-label">
              {hideFigures ? <EyeOff size={16} /> : <Eye size={16} />}
              {t("dock.hideFigures")}
            </span>
            <span className={cn("tv-dk-switch", hideFigures && "is-on")} aria-hidden>
              <span className="tv-dk-knob" />
            </span>
          </button>
          <div className="tv-dk-group">{t("dock.scenes")}</div>
          <div className="tv-dk-scenes">
            {SCENES.map((id) => (
              <button
                key={id}
                type="button"
                className="tv-dk-scene"
                title={t(SCENE_LABEL[id])}
                aria-label={t(SCENE_LABEL[id])}
                aria-pressed={false}
                onPointerEnter={(e) => {
                  if (e.pointerType === "mouse") applyScene(id);
                }}
                onPointerLeave={() => applyScene(id)}
                onFocus={() => applyScene(id)}
                onClick={() => {
                  applyScene(id);
                  setWallpaper({ scene: id });
                }}
              >
                <span data-scene={id} className="lu-scene-thumb" aria-hidden />
              </button>
            ))}
          </div>
          <div className="tv-dk-group">{t("dock.themes")}</div>
          <div className="tv-dk-themes">
            {themes.map((theme) => (
              <button
                key={theme.id}
                type="button"
                className={cn("tv-dk-theme", theme.id === activeId && "is-active")}
                aria-pressed={theme.id === activeId}
                onClick={() => setActive(theme.id)}
              >
                <span
                  className="tv-dk-theme-dot"
                  style={{
                    background: `conic-gradient(${theme.primary} 0 33%, ${theme.secondary} 0 66%, ${theme.highlight} 0)`,
                  }}
                  aria-hidden
                />
                <span className="tv-dk-theme-name">{theme.name}</span>
                {theme.id === activeId && <Check size={13} className="tv-dk-check" />}
              </button>
            ))}
          </div>
          <div className="tv-dk-foot">
            <button
              type="button"
              className="tv-dk-more"
              onClick={() => {
                onNavigate("appearance");
                close();
              }}
            >
              {t("nav.appearanceAll")}
            </button>
          </div>
        </div>
      ),
    },
    {
      id: "account",
      label: t("account.title"),
      width: 332,
      icon: <User size={18} />,
      content: (
        <div className="tv-dk-account">
          {activeAccount && (
            <div className="tv-dk-account-head">
              <span className="tv-dk-avatar">{initials(activeAccount.name)}</span>
              <span className="tv-dk-row-main">
                <span className="tv-dk-row-title">{activeAccount.name}</span>
                <span className="tv-dk-row-meta">
                  {t(TYPE_LABEL_KEY[activeAccount.type])} ·{" "}
                  <span className="tv-num">
                    {formatMoney(activeAccount.startingBalance, { whole: true, unit: "money" })}
                  </span>
                </span>
              </span>
            </div>
          )}
          <div className="tv-dk-group">{t("dock.subAccounts")}</div>
          <div className="tv-dk-list">
            {orderedAccounts.map((a) => {
              const Icon = getAccountIcon(a);
              const isActive = a.id === activeAccount?.id;
              return (
                <button
                  key={a.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={isActive}
                  className={cn("tv-dk-row", isActive && "is-active")}
                  onClick={() => {
                    switchAccount(a.id);
                    close();
                  }}
                >
                  <span className="tv-dk-row-icon">
                    <Icon size={15} />
                  </span>
                  <span className="tv-dk-row-main">
                    <span className="tv-dk-row-title">
                      {a.name}
                      {a.id === mainAccount?.id && (
                        <em className="tv-dk-tag">{t("account.mainBadge")}</em>
                      )}
                    </span>
                    <span className="tv-dk-row-meta">{t(TYPE_LABEL_KEY[a.type])}</span>
                  </span>
                  <span className="tv-dk-row-value tv-figure">
                    {formatMoney(a.startingBalance, { whole: true, unit: "money" })}
                  </span>
                  {isActive && <Check size={14} className="tv-dk-check" />}
                </button>
              );
            })}
          </div>
          <div className="tv-dk-foot">
            <button
              type="button"
              className="tv-dk-more"
              onClick={() => {
                onNavigate("settings");
                close();
              }}
            >
              {t("dock.manageAccounts")}
            </button>
            <button
              type="button"
              className="tv-dk-more"
              onClick={() => {
                onNavigate("profile");
                close();
              }}
            >
              {t("nav.profile")}
            </button>
          </div>
        </div>
      ),
    },
    {
      id: "settings",
      label: t("nav.settings"),
      width: 300,
      icon: <Settings size={18} />,
      content: (
        <div className="tv-dk-list" role="menu" aria-label={t("nav.settings")}>
          {(
            [
              { pane: "", label: t("settings.preferences"), icon: <SlidersHorizontal size={15} /> },
              { pane: "account", label: t("settings.paneAccount"), icon: <User size={15} /> },
              { pane: "notifications", label: t("dock.notifications"), icon: <Bell size={15} /> },
              { pane: "data", label: t("settings.data"), icon: <Database size={15} /> },
            ] as const
          ).map((row) => (
            <button
              key={row.pane || "general"}
              type="button"
              role="menuitem"
              className="tv-dk-row"
              onClick={() => openSettings(row.pane)}
            >
              <span className="tv-dk-row-icon">{row.icon}</span>
              <span className="tv-dk-row-main">
                <span className="tv-dk-row-title">{row.label}</span>
              </span>
              <ArrowRight size={14} className="tv-dk-check" aria-hidden />
            </button>
          ))}
        </div>
      ),
    },
    {
      id: "music",
      label: t("dock.music"),
      width: 360,
      icon: (
        <span className={cn("tv-dk-musicicon", playing && "is-playing")}>
          <AudioLines size={18} />
          {spotifyConnected && <span className="tv-dk-spotify-dot" aria-hidden />}
        </span>
      ),
      buttonClassName: playing ? "is-playing" : undefined,
      content: (
        <div className="tv-dk-music">
          <div className="tv-dk-now">
            <div className={cn("tv-dk-art", playing && "is-playing")}>
              {track?.artwork ? (
                <img src={track.artwork} alt="" loading="lazy" draggable={false} />
              ) : (
                <AudioLines size={24} aria-hidden />
              )}
            </div>
            <div className="tv-dk-now-meta">
              <span className="tv-dk-eyebrow">
                {playing ? (
                  <>
                    <span className="tv-dk-live" aria-hidden />
                    {t("dock.nowPlaying")}
                  </>
                ) : (
                  t("dock.music")
                )}
              </span>
              <div className="tv-dk-now-title">{track?.title ?? t("dock.pickTrack")}</div>
              <div className="tv-dk-now-artist">{track ? track.artist : t("dock.musicSource")}</div>
              {audioError && (
                <span className="tv-dk-warn">
                  {isSpotifyTrack ? t("dock.spotifyPlayError") : t("dock.playError")}
                </span>
              )}
              {track?.sourceUrl && isSpotifyTrack && (
                <a
                  className="tv-dk-spotify-link"
                  href={track.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  {t("dock.spotifyOpen")}
                </a>
              )}
            </div>
          </div>

          {isSpotifyTrack && spotifyEmbedFallback && (
            <div className="tv-dk-spotify-embed" ref={spotifyEmbedHostRef} />
          )}
          {isSpotifyTrack && !spotifySdkReady && !spotifyEmbedFallback && (
            <p className="tv-dk-spotify-loading" role="status">
              <Loader2 size={14} className="tv-dk-spin" aria-hidden />
              {t("dock.spotifyPlayerLoading")}
            </p>
          )}

          {(!isSpotifyTrack || spotifySdkReady) && (
            <>
              <div className="tv-dk-progress">
                <span className="tv-num">{fmtTime(time)}</span>
                <input
                  type="range"
                  min={0}
                  max={duration || 0.01}
                  step={0.1}
                  value={Math.min(time, duration || 0)}
                  aria-label={t("dock.progress")}
                  disabled={!track}
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    if (track?.provider === "spotify") {
                      if (spotifySdkReady) {
                        void spotifySdkSeek(next).catch(() => {});
                        setTime(next);
                      }
                      return;
                    }
                    const audio = audioRef.current;
                    if (audio) audio.currentTime = next;
                    setTime(next);
                  }}
                />
                <span className="tv-num">{fmtTime(duration)}</span>
              </div>

              <div className="tv-dk-controls">
                <button
                  type="button"
                  className="tv-dk-ctrl"
                  aria-label={t("dock.back10")}
                  title={t("dock.back10")}
                  onClick={() => seekBy(-10)}
                >
                  <RotateCcw size={15} />
                </button>
                <button
                  type="button"
                  className="tv-dk-ctrl"
                  aria-label={t("dock.prev")}
                  title={t("dock.prev")}
                  onClick={() => stepTrack(-1)}
                >
                  <span className="tv-dk-ctrl-text">‹</span>
                </button>
                <button
                  type="button"
                  className="tv-dk-play"
                  aria-label={playing ? t("dock.pause") : t("dock.play")}
                  title={playing ? t("dock.pause") : t("dock.play")}
                  onClick={togglePlay}
                  disabled={!track}
                >
                  {playing ? <Pause size={18} /> : <Play size={18} />}
                </button>
                <button
                  type="button"
                  className="tv-dk-ctrl"
                  aria-label={t("dock.next")}
                  title={t("dock.next")}
                  onClick={() => stepTrack(1)}
                >
                  <span className="tv-dk-ctrl-text">›</span>
                </button>
                <button
                  type="button"
                  className={cn("tv-dk-ctrl", repeat && "is-active")}
                  aria-label={t("dock.repeatTrack")}
                  title={t("dock.repeatTrack")}
                  aria-pressed={repeat}
                  onClick={toggleRepeat}
                >
                  <Repeat2 size={15} />
                </button>
              </div>

              <div className="tv-dk-volume">
                <button
                  type="button"
                  className="tv-dk-iconbtn"
                  aria-label={volume === 0 ? t("dock.unmute") : t("dock.mute")}
                  onClick={() => setVolume(volume === 0 ? 0.8 : 0)}
                >
                  {volume === 0 ? <VolumeX size={16} /> : <Volume2 size={16} />}
                </button>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={volume}
                  aria-label={t("dock.volume")}
                  onChange={(e) => setVolume(Number(e.target.value))}
                />
                <span className="tv-dk-vol-pct tv-num">{Math.round(volume * 100)}%</span>
              </div>
            </>
          )}

          <div className="tv-dk-quickrow" role="group" aria-label={t("dock.quickSettings")}>
            <span className="tv-dk-sronly">{t("dock.quickSettings")}</span>
            <div className="tv-dk-qtiles">
              <button
                type="button"
                role="switch"
                aria-checked={sfx}
                className={cn("tv-dk-qtile", sfx && "is-on")}
                onClick={toggleSfx}
              >
                <Volume2 size={14} />
                <span className="tv-dk-qtile-label">{t("dock.sound")}</span>
                <span className={cn("tv-dk-switch tv-dk-switch-sm", sfx && "is-on")} aria-hidden>
                  <span className="tv-dk-knob" />
                </span>
              </button>
            </div>
          </div>

          <section
            className={cn("tv-dk-spotify", spotifyConnected && "is-connected")}
            aria-label={t("dock.spotifyCardTitle")}
          >
            <div className="tv-dk-spotify-top">
              <span className="tv-dk-spotify-mark" aria-hidden>
                <SpotifyMark size={20} />
              </span>
              <div className="tv-dk-spotify-copy">
                <span className="tv-dk-spotify-title">
                  {spotifyConnected ? t("dock.spotifyConnectedTitle") : t("dock.spotifyCardTitle")}
                  {spotifyConnected && (
                    <span className="tv-dk-spotify-badge">
                      <CheckCircle2 size={11} aria-hidden />
                      {t("dock.spotifyConnected")}
                    </span>
                  )}
                </span>
                <span className="tv-dk-spotify-sub">
                  {spotifyConnected
                    ? t("dock.spotifyConnectedSubtitle")
                    : t("dock.spotifyCardSubtitle")}
                </span>
              </div>
              {spotifyConnected && spotifyProfile?.image && (
                <img
                  className="tv-dk-spotify-avatar"
                  src={spotifyProfile.image}
                  alt=""
                  loading="lazy"
                  draggable={false}
                />
              )}
            </div>
            {spotifyConnected ? (
              <div className="tv-dk-spotify-foot">
                <span className="tv-dk-spotify-name">
                  {spotifyProfile?.name ?? t("dock.spotifyConnected")}
                </span>
                <div className="tv-dk-spotify-actions">
                  {spotifyNeedsReconnect && (
                    <button
                      type="button"
                      className="tv-dk-spotify-ghost is-accent"
                      onClick={() => void handleSpotifyConnect()}
                      disabled={spotifyBusy}
                    >
                      <RefreshCw size={12} aria-hidden />
                      {t("dock.spotifyReconnect")}
                    </button>
                  )}
                  <button
                    type="button"
                    className="tv-dk-spotify-ghost"
                    onClick={handleSpotifyDisconnect}
                  >
                    <LogOut size={12} aria-hidden />
                    {t("dock.spotifyDisconnect")}
                  </button>
                </div>
              </div>
            ) : spotifySetupOpen ? (
              <form className="tv-dk-spotify-setup" onSubmit={(e) => void submitSpotifySetup(e)}>
                <input
                  className="tv-dk-spotify-input"
                  value={spotifyClientInput}
                  onChange={(e) => setSpotifyClientInput(e.target.value)}
                  placeholder={t("dock.spotifyClientId")}
                  aria-label={t("dock.spotifyClientId")}
                  autoComplete="off"
                  spellCheck={false}
                />
                <button
                  type="submit"
                  className="tv-dk-pillbtn tv-dk-spotify-btn"
                  disabled={spotifyBusy}
                >
                  {t("dock.spotifySaveConnect")}
                </button>
                <code className="tv-dk-spotify-redirect" title={spotifyRedirectUri()}>
                  {spotifyRedirectUri()}
                </code>
                <p className="tv-dk-spotify-help">
                  {t("dock.spotifySetupHelp")}{" "}
                  <a
                    href="https://developer.spotify.com/dashboard"
                    target="_blank"
                    rel="noreferrer"
                    className="tv-dk-spotify-dash"
                  >
                    {t("dock.spotifyDashboard")}
                  </a>
                </p>
              </form>
            ) : (
              <button
                type="button"
                className="tv-dk-spotify-connect"
                onClick={() => void handleSpotifyConnect()}
                disabled={spotifyBusy}
              >
                <SpotifyMark size={14} aria-hidden />
                {t("dock.spotifyConnect")}
              </button>
            )}
            {spotifySuccess && spotifyConnected && (
              <p className="tv-dk-spotify-success" role="status">
                <CheckCircle2 size={13} aria-hidden />
                {t("dock.spotifySuccess")}
              </p>
            )}
          </section>
          {spotifyNotice && <p className="tv-dk-warn tv-dk-spotify-note">{spotifyNotice}</p>}
          {spotifyConnected && spotifyNeedsReconnect && (
            <p className="tv-dk-warn tv-dk-spotify-note">{t("dock.spotifyNeedReconnect")}</p>
          )}
          {spotifyConnected && !spotifyNeedsReconnect && spotifyPlayer.status === "unavailable" && (
            <p className="tv-dk-spotify-note">
              {spotifyPlayer.reason === "premium"
                ? t("dock.spotifyNeedPremium")
                : t("dock.spotifyPlayerUnsupported")}
            </p>
          )}

          <div className="tv-dk-search-field tv-dk-music-search">
            <Search size={15} />
            <input
              value={musicQuery}
              onChange={(e) => setMusicQuery(e.target.value)}
              placeholder={t("dock.searchMusic")}
              aria-label={t("dock.searchMusic")}
              autoComplete="off"
              spellCheck={false}
            />
            {musicQuery && (
              <button
                type="button"
                className="tv-dk-fieldclear"
                aria-label={t("common.clear")}
                onClick={() => setMusicQuery("")}
              >
                <X size={12} />
              </button>
            )}
          </div>

          {!musicQuery.trim() && (
            <>
              {spotifyConnected && (
                <div className="tv-dk-picker">
                  <span className="tv-dk-picker-label">{t("dock.spotifySources")}</span>
                  <div
                    className="tv-dk-moods tv-dk-spotify-sources"
                    role="tablist"
                    aria-label={t("dock.spotifySources")}
                  >
                    {SPOTIFY_SOURCES.map((s) => {
                      const active =
                        feedMood === "spotify" && spotifySource === s.id && musicTab === "discover";
                      return (
                        <button
                          key={s.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          className={cn("tv-dk-mood tv-dk-mood-spotify", active && "is-active")}
                          onClick={() => void loadSpotifySource(s.id)}
                        >
                          <s.Icon size={11} />
                          {t(s.labelKey)}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
              <div className="tv-dk-picker">
                <span className="tv-dk-picker-label">{t("dock.moods")}</span>
                <div className="tv-dk-moods" role="tablist" aria-label={t("dock.moodLabel")}>
                  {MUSIC_MOODS.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      role="tab"
                      aria-selected={feedMood === m.id && musicTab === "discover"}
                      className={cn(
                        "tv-dk-mood",
                        feedMood === m.id && musicTab === "discover" && "is-active",
                      )}
                      onClick={() => {
                        setMusicTab("discover");
                        if (m.id !== feedMood || feedError || !tracks.length) loadMood(m);
                      }}
                    >
                      {t(m.labelKey)}
                    </button>
                  ))}
                </div>
              </div>
              <div className="tv-dk-seg">
                <button
                  type="button"
                  className={cn("tv-dk-segbtn", musicTab === "discover" && "is-active")}
                  onClick={() => setMusicTab("discover")}
                >
                  {t("dock.discover")}
                </button>
                <button
                  type="button"
                  className={cn("tv-dk-segbtn", musicTab === "history" && "is-active")}
                  onClick={() => setMusicTab("history")}
                >
                  <History size={12} />
                  {t("dock.history")}
                  {history.length > 0 && <span className="tv-dk-segcount">{history.length}</span>}
                </button>
              </div>
            </>
          )}

          {listLoading ? (
            <p className="tv-dk-empty">
              <Loader2 size={16} className="tv-dk-spin" />
              {t("dock.loadingMusic")}
            </p>
          ) : listError ? (
            <div className="tv-dk-empty">
              <p>{t("dock.musicError")}</p>
              <button
                type="button"
                className="tv-dk-pillbtn"
                onClick={() => {
                  if (musicQuery.trim()) {
                    // Relance la même recherche en repassant par l'effet.
                    setMusicQuery((q) => q + " ");
                    window.setTimeout(() => setMusicQuery((q) => q.trim()), 0);
                  } else if (feedMood === "spotify") {
                    if (spotifySource === "album" && activeAlbum) {
                      void openSpotifyAlbum(activeAlbum);
                    } else {
                      void loadSpotifySource(spotifySource, activePlaylist);
                    }
                  } else loadMood(mood);
                }}
              >
                <RefreshCw size={13} />
                {t("error.retry")}
              </button>
            </div>
          ) : showSpotifyAlbums ? (
            spotifyAlbums.length === 0 ? (
              <div className="tv-dk-empty">
                <span className="tv-dk-emptyicon">
                  <Disc3 size={18} />
                </span>
                <p>{t("dock.spotifyAlbumsEmpty")}</p>
              </div>
            ) : (
              <div className="tv-dk-tracks">
                {spotifyAlbums.map((al) => (
                  <button
                    key={al.id}
                    type="button"
                    className="tv-dk-track"
                    onClick={() => void openSpotifyAlbum(al)}
                    aria-label={`${al.name} - ${al.artists}`}
                  >
                    <span className="tv-dk-track-art">
                      {al.artwork ? (
                        <img src={al.artwork} alt="" loading="lazy" draggable={false} />
                      ) : (
                        <Disc3 size={15} aria-hidden />
                      )}
                    </span>
                    <span className="tv-dk-row-main">
                      <span className="tv-dk-row-title">{al.name}</span>
                      <span className="tv-dk-row-meta">
                        {al.artists}
                        {al.releaseYear ? ` · ${al.releaseYear}` : ""}
                      </span>
                    </span>
                    <ChevronRight size={14} className="tv-dk-check" aria-hidden />
                  </button>
                ))}
              </div>
            )
          ) : showSpotifyPlaylists ? (
            spotifyPlaylists.length === 0 ? (
              <div className="tv-dk-empty">
                <span className="tv-dk-emptyicon">
                  <AudioLines size={18} />
                </span>
                <p>{t("dock.spotifyPlaylistsEmpty")}</p>
              </div>
            ) : (
              <div className="tv-dk-tracks">
                {spotifyPlaylists.map((pl) => (
                  <button
                    key={pl.id}
                    type="button"
                    className="tv-dk-track"
                    onClick={() => void loadSpotifySource("playlist", pl)}
                    aria-label={`${pl.name} - ${t("dock.spotifySourcePlaylists")}`}
                  >
                    <span className="tv-dk-track-art">
                      {pl.image ? (
                        <img src={pl.image} alt="" loading="lazy" draggable={false} />
                      ) : (
                        <AudioLines size={15} aria-hidden />
                      )}
                    </span>
                    <span className="tv-dk-row-main">
                      <span className="tv-dk-row-title">{pl.name}</span>
                      <span className="tv-dk-row-meta">
                        {pl.owner}
                        {pl.trackCount > 0
                          ? `${pl.owner ? " · " : ""}${t("dock.spotifyPlaylistTracks").replace("{count}", String(pl.trackCount))}`
                          : ""}
                      </span>
                    </span>
                    <ChevronRight size={14} className="tv-dk-check" aria-hidden />
                  </button>
                ))}
              </div>
            )
          ) : (
            <>
              {showSpotifyAlbumTracks && activeAlbum && (
                <div className="tv-dk-plhead">
                  <button
                    type="button"
                    className="tv-dk-plback"
                    onClick={() => void loadSpotifySource("albums")}
                  >
                    <ChevronLeft size={13} aria-hidden />
                    {t("dock.spotifyBackAlbums")}
                  </button>
                  <span className="tv-dk-plname">{activeAlbum.name}</span>
                </div>
              )}
              {showSpotifyAlbumTracks && activeAlbum && tracks.length > 0 && (
                <div className="tv-dk-albumplayrow">
                  <button
                    type="button"
                    className="tv-dk-pillbtn tv-dk-albumplay"
                    onClick={() => playAlbum(activeAlbum, tracks)}
                  >
                    <Play size={12} aria-hidden />
                    {t("dock.spotifyPlayAlbum")}
                  </button>
                  <span className="tv-dk-row-meta">{activeAlbum.artists}</span>
                </div>
              )}
              {showSpotifyPlaylistTracks && activePlaylist && (
                <div className="tv-dk-plhead">
                  <button
                    type="button"
                    className="tv-dk-plback"
                    onClick={() => void loadSpotifySource("playlists")}
                  >
                    <ChevronLeft size={13} aria-hidden />
                    {t("dock.spotifyBackPlaylists")}
                  </button>
                  <span className="tv-dk-plname">{activePlaylist.name}</span>
                </div>
              )}
              {showSearchAlbums && (
                <div className="tv-dk-albums">
                  <span className="tv-dk-picker-label">{t("dock.spotifySourceAlbums")}</span>
                  <div className="tv-dk-tracks">
                    {albumResults.map((al) => (
                      <button
                        key={al.id}
                        type="button"
                        className="tv-dk-track"
                        onClick={() => void openSpotifyAlbum(al)}
                        aria-label={`${al.name} - ${al.artists}`}
                      >
                        <span className="tv-dk-track-art">
                          {al.artwork ? (
                            <img src={al.artwork} alt="" loading="lazy" draggable={false} />
                          ) : (
                            <Disc3 size={15} aria-hidden />
                          )}
                        </span>
                        <span className="tv-dk-row-main">
                          <span className="tv-dk-row-title">{al.name}</span>
                          <span className="tv-dk-row-meta">
                            {al.artists}
                            {al.releaseYear ? ` · ${al.releaseYear}` : ""}
                          </span>
                        </span>
                        <ChevronRight size={14} className="tv-dk-check" aria-hidden />
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {listTracks.length === 0 && !showSearchAlbums ? (
                <div className="tv-dk-empty">
                  <span className="tv-dk-emptyicon">
                    <AudioLines size={18} />
                  </span>
                  <p>{emptyListText}</p>
                </div>
              ) : (
                <div className="tv-dk-tracks">
                  {listTracks.map((tr) => {
                    const current = tr.id === track?.id;
                    return (
                      <button
                        key={tr.id}
                        type="button"
                        className={cn("tv-dk-track", current && "is-active")}
                        onClick={() => selectTrack(tr)}
                        aria-label={`${tr.title} - ${tr.artist}`}
                      >
                        <span className="tv-dk-track-art">
                          {tr.artwork ? (
                            <img src={tr.artwork} alt="" loading="lazy" draggable={false} />
                          ) : (
                            <AudioLines size={15} aria-hidden />
                          )}
                          {current && (
                            <span
                              className={cn("tv-dk-track-veil", playing && "is-playing")}
                              aria-hidden
                            >
                              {playing ? <AudioLines size={14} /> : <Play size={13} />}
                            </span>
                          )}
                        </span>
                        <span className="tv-dk-row-main">
                          <span className="tv-dk-row-title">{tr.title}</span>
                          <span className="tv-dk-row-meta">
                            {tr.artist}
                            {tr.album ? ` · ${tr.album}` : ""}
                          </span>
                        </span>
                        <span className="tv-dk-track-time tv-num">{fmtTime(tr.duration)}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {musicTab === "history" && !musicQuery.trim() && history.length > 0 && (
            <div className="tv-dk-historyfoot">
              <button type="button" className="tv-dk-more" onClick={clearHistory}>
                {t("dock.clearHistory")}
              </button>
            </div>
          )}

          <div className="tv-dk-source">
            {spotifyConnected ? t("dock.musicSourceSpotify") : t("dock.musicSource")}
          </div>
        </div>
      ),
    },
  ];

  return (
    <>
      <audio
        ref={audioRef}
        src={track?.provider === "spotify" ? undefined : track?.previewUrl}
        preload="metadata"
        onPlay={() => {
          setPlaying(true);
          setAudioError(false);
          if (track) {
            setHistory((prev) => pushMusicHistory(track, prev));
            saveCurrentTrack(track);
          }
        }}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          if (!repeat) stepTrack(1);
        }}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => {
          setDuration(e.currentTarget.duration || 0);
          e.currentTarget.volume = volume;
        }}
        onError={() => {
          setPlaying(false);
          if (track && track.provider !== "spotify") setAudioError(true);
        }}
      />
      <MorphingDock
        items={items}
        value={open}
        onValueChange={setOpen}
        defaultValue={null}
        ariaLabel={t("dock.aria")}
        buttonSize={24}
        gap={2}
        panelWidth={360}
        maxPanelHeight={420}
        radius={13}
        restRadius={9}
      />
    </>
  );
}
