import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  ArrowRight,
  AudioLines,
  Bell,
  BellOff,
  Check,
  CheckCheck,
  Database,
  Eye,
  EyeOff,
  History,
  Loader2,
  Palette,
  Pause,
  Play,
  RefreshCw,
  Repeat2,
  RotateCcw,
  Search,
  Settings,
  SlidersHorizontal,
  User,
  Volume2,
  VolumeX,
  X,
} from "@/shared/ui/icons";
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
import type { AppNotification } from "@/modules/notifications/types";
import { CATEGORY_LABEL, notificationTarget } from "../features/inbox/notificationMeta";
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
  fetchSpotifyForYou,
  fetchSpotifyProfile,
  getSpotifyClientId,
  loadSpotifyEmbedApi,
  searchSpotifyTracks,
  setSpotifyClientId,
  spotifyConfigured,
  spotifyRedirectUri,
  useSpotifyAuth,
  type SpotifyEmbedController,
  type SpotifyProfile,
} from "./spotify";
import {
  loadSoundCloudApi,
  normalizeSoundCloudUrl,
  soundCloudBrowseUrl,
  soundCloudTitle,
  type SoundCloudWidget,
} from "./soundcloud";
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

const SEVERITY_DOT: Record<AppNotification["severity"], string> = {
  info: "var(--tv-highlight)",
  success: "var(--tv-chart-green)",
  warning: "#f59e0b",
  error: "var(--tv-chart-red)",
};

/** Le signe SoundCloud (nuage + ondes), dessiné localement. */
function SoundCloudMark({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M1.5 15.6c0-1.1.6-2 1.5-2.4.2-.1.4.1.4.3-.1.4-.1.8 0 1.2.1.2.4.1.4-.1.1-1.6 1.4-2.9 3-2.9.4 0 .8.1 1.1.2.2.1.4.3.3.5-.1.4-.1.8 0 1.2.1.2.4.2.5 0 .2-1.4 1.4-2.4 2.8-2.4.3 0 .5.1.7.2.2.1.3.3.3.5.2-.2.5-.3.8-.3 1.7 0 3.1 1.3 3.3 3h.4c1.8 0 3.3 1.3 3.5 3 .1.7-.1 1.3-.6 1.8-.4.4-1 .6-1.6.6H4.2c-1.5-.1-2.7-1.3-2.7-2.8v-.5Z" />
    </svg>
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

  /* ── Réglages rapides (dans l'onglet Musique) : DND, répétition, sons ── */
  const [dnd, setDnd] = useState(false);
  const [repeat, setRepeat] = useState(false);
  const [sfx, setSfx] = useState(true);
  useEffect(() => {
    setDnd(readBool("tv:dnd", false));
    setRepeat(readBool("tv:repeat-track", false));
    setSfx(soundEnabled());
  }, []);
  const toggleDnd = () => {
    setDnd((v) => {
      writeBool("tv:dnd", !v);
      return !v;
    });
  };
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
  const spotifyConnected = !!spotifyAuth;
  const [spotifyProfile, setSpotifyProfile] = useState<SpotifyProfile | null>(null);
  const [spotifyNotice, setSpotifyNotice] = useState<string | null>(null);
  const [spotifyBusy, setSpotifyBusy] = useState(false);
  const [spotifySetupOpen, setSpotifySetupOpen] = useState(false);
  const [spotifyClientInput, setSpotifyClientInput] = useState("");
  const [scInput, setScInput] = useState("");
  const [scNotice, setScNotice] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement>(null);
  const spotifyEmbedHostRef = useRef<HTMLDivElement>(null);
  const spotifyCtrlRef = useRef<SpotifyEmbedController | null>(null);
  const soundcloudHostRef = useRef<HTMLDivElement>(null);
  const soundcloudWidgetRef = useRef<SoundCloudWidget | null>(null);
  const spotifyWasPlayingRef = useRef(false);
  const shouldPlayRef = useRef(false);
  const [track, setTrack] = useState<DockTrack | null>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.8);
  const [audioError, setAudioError] = useState(false);
  const isSpotifyTrack = track?.provider === "spotify";
  const isSoundCloudTrack = track?.provider === "soundcloud";
  const isEmbedTrack = isSpotifyTrack || isSoundCloudTrack;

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
    completeSpotifyAuth()
      .then((err) => {
        if (alive && err) setSpotifyNotice(t("dock.spotifyAuthError"));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
    if (!spotifyConnected && feedMood === "spotify") {
      feedSeq.current++;
      setFeedMood(MUSIC_MOODS[0].id);
      setTracks([]);
      setFeedError(false);
      setFeedLoading(false);
    }
  }, [spotifyConnected, feedMood]);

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
    const id = window.setTimeout(() => {
      try {
        localStorage.setItem("tv:music-volume", String(volume));
      } catch {
        /* privé */
      }
    }, 150);
    return () => window.clearTimeout(id);
  }, [volume]);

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

  const loadSpotifyFeed = useCallback(() => {
    const seq = ++feedSeq.current;
    setFeedMood("spotify");
    setFeedLoading(true);
    setFeedError(false);
    fetchSpotifyForYou(12)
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

  // La liste « Pour vous » est chargée en direct à la première ouverture.
  useEffect(() => {
    if (open !== "music") return;
    if (tracks.length === 0 && !feedLoading && !feedError) loadMood(MUSIC_MOODS[0]);
  }, [open, tracks.length, feedLoading, feedError, loadMood]);

  useEffect(() => {
    if (!track && tracks.length) setTrack(tracks[0]);
  }, [track, tracks]);

  // Recherche live : iTunes toujours, Spotify en plus quand le compte est relié.
  useEffect(() => {
    const q = musicQuery.trim();
    if (!q) {
      searchSeq.current++;
      setSearchResults([]);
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
        spotifyConnected ? searchSpotifyTracks(q, 8) : Promise.resolve<DockTrack[]>([]),
      ]).then(([itRes, spRes]) => {
        if (seq !== searchSeq.current) return;
        const it = itRes.status === "fulfilled" ? itRes.value : [];
        const sp = spRes.status === "fulfilled" ? spRes.value : [];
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
        if (!merged.length && (itRes.status === "rejected" || spRes.status === "rejected")) {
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

  const playTrack = useCallback((next: DockTrack) => {
    shouldPlayRef.current = true;
    setAudioError(false);
    setTime(0);
    setDuration(next.duration || 0);
    if (next.provider !== "itunes") audioRef.current?.pause();
    setTrack(next);
    saveCurrentTrack(next);
  }, []);

  const togglePlay = useCallback(() => {
    if (!track) return;
    if (track.provider === "soundcloud") {
      const widget = soundcloudWidgetRef.current;
      if (!widget) {
        shouldPlayRef.current = true;
        return;
      }
      if (playing) widget.pause();
      else widget.play();
      return;
    }
    if (track.provider === "spotify") {
      const ctrl = spotifyCtrlRef.current;
      if (!ctrl) {
        shouldPlayRef.current = true;
        return;
      }
      if (playing) ctrl.pause();
      else ctrl.play();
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
  }, [track, playing]);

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

  // Piste Spotify : le lecteur officiel intégré devient le moteur de lecture.
  useEffect(() => {
    if (track?.provider !== "spotify" || !track.spotifyUri) return;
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
  }, [track?.id, track?.provider]);

  // Piste SoundCloud : lecteur officiel intégré (iframe + API Widget).
  useEffect(() => {
    if (track?.provider !== "soundcloud" || !track.sourceUrl) return;
    const host = soundcloudHostRef.current;
    if (!host) return;
    let disposed = false;
    let widget: SoundCloudWidget | null = null;
    host.innerHTML = "";
    const iframe = document.createElement("iframe");
    iframe.title = "SoundCloud";
    iframe.setAttribute("scrolling", "no");
    iframe.setAttribute("frameborder", "no");
    iframe.setAttribute("allow", "autoplay");
    iframe.height = "166";
    iframe.src = `https://w.soundcloud.com/player/?url=${encodeURIComponent(
      track.sourceUrl,
    )}&color=%23c8cdd4&auto_play=false&hide_related=true&show_comments=false&show_user=true&show_reposts=false&visual=false`;
    host.appendChild(iframe);
    loadSoundCloudApi()
      .then((SC) => {
        if (disposed) return;
        const w = new SC.Widget(iframe);
        widget = w;
        soundcloudWidgetRef.current = w;
        w.bind(SC.Widget.Events.READY, () => {
          w.getDuration((ms) => {
            if (!disposed && Number.isFinite(ms) && ms > 0) setDuration(ms / 1000);
          });
          if (shouldPlayRef.current) {
            shouldPlayRef.current = false;
            w.play();
          }
        });
        w.bind(SC.Widget.Events.PLAY, () => {
          if (disposed) return;
          setPlaying(true);
          setAudioError(false);
          setHistory((prev) => pushMusicHistory(track, prev));
          saveCurrentTrack(track);
        });
        w.bind(SC.Widget.Events.PAUSE, () => {
          if (!disposed) setPlaying(false);
        });
        w.bind(SC.Widget.Events.FINISH, () => {
          if (!disposed) setPlaying(false);
        });
        w.bind(SC.Widget.Events.PLAY_PROGRESS, (data) => {
          if (disposed) return;
          const pos = (data as { currentPosition?: number } | undefined)?.currentPosition;
          if (typeof pos === "number") setTime(pos / 1000);
        });
      })
      .catch(() => {
        /* API Widget indisponible : le lecteur intégré reste utilisable */
      });
    return () => {
      disposed = true;
      try {
        widget?.destroy?.();
      } catch {
        /* déjà retiré */
      }
      soundcloudWidgetRef.current = null;
      host.innerHTML = "";
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track?.id, track?.provider]);

  // Métadonnées système (Dynamic Island / centre de contrôle du téléphone).
  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator) || !track) return;
    try {
      if (typeof MediaMetadata !== "undefined") {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: track.title,
          artist: track.artist,
          album:
            track.album ||
            (track.provider === "spotify"
              ? "Spotify"
              : track.provider === "soundcloud"
                ? "SoundCloud"
                : "Apple Music"),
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

  const playSoundCloud = (e: React.FormEvent) => {
    e.preventDefault();
    const url = normalizeSoundCloudUrl(scInput);
    if (!url) {
      setScNotice(t("dock.soundcloudInvalid"));
      return;
    }
    setScNotice(null);
    const title = soundCloudTitle(url);
    playTrack({
      id: `sc:${url}`,
      provider: "soundcloud",
      title,
      artist: "SoundCloud",
      album: "",
      artwork: "",
      previewUrl: "",
      duration: 0,
      genre: "",
      sourceUrl: url,
    });
  };

  const handleSpotifyDisconnect = () => {
    disconnectSpotify();
    setSpotifyProfile(null);
    setSpotifyNotice(null);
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
      if (track?.provider === "soundcloud") {
        const widget = soundcloudWidgetRef.current;
        if (widget) {
          widget.seekTo(0);
          widget.play();
        }
        return;
      }
      if (track?.provider === "spotify") {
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
    if (track?.provider === "soundcloud") {
      const widget = soundcloudWidgetRef.current;
      if (!widget) return;
      const next = Math.max(0, Math.min(duration || 0, time + delta));
      widget.seekTo(next * 1000);
      setTime(next);
      return;
    }
    if (track?.provider === "spotify") {
      const ctrl = spotifyCtrlRef.current;
      if (!ctrl) return;
      const next = Math.max(0, Math.min(duration || 0, time + delta));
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
  const notifGroups = useMemo(() => groupRepeats(notifs).slice(0, 14), [notifs]);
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
        <div className="tv-dk-notifs">
          <div className="tv-dk-toolbar">
            <span className="tv-dk-count">
              {unreadTotal > 0 ? `${unreadTotal} ${t("dock.unread")}` : t("inbox.allRead")}
            </span>
            {unreadTotal > 0 && (
              <button type="button" className="tv-dk-pillbtn" onClick={markAllRead}>
                <CheckCheck size={13} />
                {t("inbox.markAllRead")}
              </button>
            )}
          </div>
          {notifLoading ? (
            <p className="tv-dk-empty">
              <Loader2 size={17} className="tv-dk-spin" />
              {t("common.loading")}
            </p>
          ) : notifFailed ? (
            <div className="tv-dk-empty">
              <p>{t("inbox.loadError")}</p>
              <button type="button" className="tv-dk-pillbtn" onClick={reloadNotifs}>
                <RefreshCw size={13} />
                {t("error.retry")}
              </button>
            </div>
          ) : notifGroups.length === 0 ? (
            <div className="tv-dk-empty">
              <span className="tv-dk-emptyicon">
                <BellOff size={18} />
              </span>
              <p>{t("inbox.caughtUpTitle")}</p>
            </div>
          ) : (
            <div className="tv-dk-list">
              {notifGroups.map(({ n, earlier }) => {
                const isUnread = !n.readAt;
                return (
                  <div key={n.id} className={cn("tv-dk-notif", isUnread && "is-unread")}>
                    <button
                      type="button"
                      className="tv-dk-notif-main"
                      onClick={() => openNotification(n, earlier)}
                    >
                      <span
                        className="tv-dk-notif-dot"
                        style={{ background: SEVERITY_DOT[n.severity] ?? SEVERITY_DOT.info }}
                        aria-hidden
                      />
                      <span className="tv-dk-row-main">
                        <span className="tv-dk-row-title">{n.title}</span>
                        {n.body && (
                          <span className="tv-dk-row-meta tv-dk-notif-body">{n.body}</span>
                        )}
                        <span className="tv-dk-notif-meta">
                          {t(CATEGORY_LABEL[n.category])} · {whenLabel(n.createdAt)}
                          {earlier.length > 0 ? ` · ×${earlier.length + 1}` : ""}
                        </span>
                      </span>
                    </button>
                    <span className="tv-dk-notif-actions">
                      {!!n.data?.ctaLabel && (
                        <button
                          type="button"
                          className="tv-dk-iconbtn"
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
                          className="tv-dk-iconbtn"
                          aria-label={t("inbox.markRead")}
                          title={t("inbox.markRead")}
                          onClick={() =>
                            markRead([n.id, ...earlier.filter((e) => !e.readAt).map((e) => e.id)])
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
                  {isSpotifyTrack
                    ? t("dock.spotifyPlayError")
                    : isSoundCloudTrack
                      ? t("dock.soundcloudPlayError")
                      : t("dock.playError")}
                </span>
              )}
              {track?.sourceUrl && (isSpotifyTrack || isSoundCloudTrack) && (
                <a
                  className="tv-dk-spotify-link"
                  href={track.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  {isSoundCloudTrack ? t("dock.soundcloudOpen") : t("dock.spotifyOpen")}
                </a>
              )}
            </div>
          </div>

          {isSpotifyTrack && <div className="tv-dk-spotify-embed" ref={spotifyEmbedHostRef} />}
          {isSoundCloudTrack && (
            <div className="tv-dk-spotify-embed tv-dk-sc-embed" ref={soundcloudHostRef} />
          )}

          {!isEmbedTrack && (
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
                    const audio = audioRef.current;
                    const next = Number(e.target.value);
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
                aria-checked={dnd}
                className={cn("tv-dk-qtile", dnd && "is-on")}
                onClick={toggleDnd}
              >
                <BellOff size={14} />
                <span className="tv-dk-qtile-label">{t("dock.doNotDisturb")}</span>
                <span className={cn("tv-dk-switch tv-dk-switch-sm", dnd && "is-on")} aria-hidden>
                  <span className="tv-dk-knob" />
                </span>
              </button>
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

          <div
            className={cn(
              "tv-dk-spotify",
              spotifyConnected && "is-connected",
              spotifySetupOpen && !spotifyConnected && "is-setup",
            )}
          >
            <span className="tv-dk-spotify-brand">
              <SpotifyMark size={14} />
              Spotify
            </span>
            {spotifyConnected ? (
              <>
                <span className="tv-dk-spotify-name">
                  {spotifyProfile?.name ?? t("dock.spotifyConnected")}
                </span>
                <button type="button" className="tv-dk-more" onClick={handleSpotifyDisconnect}>
                  {t("dock.spotifyDisconnect")}
                </button>
              </>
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
                className="tv-dk-pillbtn tv-dk-spotify-btn"
                onClick={() => void handleSpotifyConnect()}
                disabled={spotifyBusy}
              >
                {t("dock.spotifyConnect")}
              </button>
            )}
          </div>
          {spotifyNotice && <p className="tv-dk-warn tv-dk-spotify-note">{spotifyNotice}</p>}

          <form className="tv-dk-sc" onSubmit={playSoundCloud}>
            <span className="tv-dk-sc-brand">
              <SoundCloudMark size={14} />
              SoundCloud
            </span>
            <input
              className="tv-dk-sc-input"
              value={scInput}
              onChange={(e) => {
                setScInput(e.target.value);
                if (scNotice) setScNotice(null);
              }}
              placeholder={t("dock.soundcloudPaste")}
              aria-label={t("dock.soundcloudPaste")}
              autoComplete="off"
              spellCheck={false}
            />
            <button
              type="submit"
              className="tv-dk-iconbtn"
              aria-label={t("dock.soundcloudPlay")}
              title={t("dock.soundcloudPlay")}
              disabled={!scInput.trim()}
            >
              <Play size={13} />
            </button>
          </form>
          <div className="tv-dk-sc-foot">
            <a
              className="tv-dk-spotify-link"
              href={soundCloudBrowseUrl(musicQuery)}
              target="_blank"
              rel="noreferrer"
            >
              {t("dock.soundcloudBrowse")}
            </a>
            {scNotice && <span className="tv-dk-warn">{scNotice}</span>}
          </div>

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
                {spotifyConnected && (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={feedMood === "spotify" && musicTab === "discover"}
                    className={cn(
                      "tv-dk-mood tv-dk-mood-spotify",
                      feedMood === "spotify" && musicTab === "discover" && "is-active",
                    )}
                    onClick={() => {
                      setMusicTab("discover");
                      if (feedMood !== "spotify" || feedError || !tracks.length) loadSpotifyFeed();
                    }}
                  >
                    <SpotifyMark size={11} />
                    {t("dock.spotifyMood")}
                  </button>
                )}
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
                  } else if (feedMood === "spotify") loadSpotifyFeed();
                  else loadMood(mood);
                }}
              >
                <RefreshCw size={13} />
                {t("error.retry")}
              </button>
            </div>
          ) : listTracks.length === 0 ? (
            <div className="tv-dk-empty">
              <span className="tv-dk-emptyicon">
                <AudioLines size={18} />
              </span>
              <p>
                {musicQuery.trim()
                  ? t("dock.noTracks")
                  : musicTab === "history"
                    ? t("dock.noHistory")
                    : t("dock.noTracks")}
              </p>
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
