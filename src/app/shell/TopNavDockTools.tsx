import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  AudioLines,
  Bell,
  BellOff,
  Check,
  CheckCheck,
  Eye,
  EyeOff,
  Palette,
  Pause,
  Play,
  Repeat2,
  RotateCcw,
  RotateCw,
  Search,
  SlidersHorizontal,
  User,
  Volume2,
  VolumeX,
  ArrowRight,
} from "@/shared/ui/icons";
import { MorphingDock } from "@/shared/ui/MorphingDock";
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
import { badgeLabel } from "@/modules/notifications";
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

type Track = { id: string; title: string; artist: string; src: string; cover: string };

const TRACKS: Track[] = [
  {
    id: "focus",
    title: "Focus Loop",
    artist: "TradeVault",
    src: "/audio/focus-loop.wav",
    cover: "linear-gradient(135deg, #1f2937 0%, #0f172a 45%, #0b3b2e 100%)",
  },
  {
    id: "night",
    title: "Night Tape",
    artist: "TradeVault",
    src: "/audio/night-tape.wav",
    cover: "linear-gradient(135deg, #2a1e3f 0%, #141024 50%, #3b1f2b 100%)",
  },
];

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

  /* ── Réglages rapides : son des effets, répétition, ne pas déranger ── */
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

  /* ── Le lecteur de musique (local, en attendant Spotify) ── */
  const audioRef = useRef<HTMLAudioElement>(null);
  const [trackIndex, setTrackIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.8);
  useEffect(() => {
    try {
      const raw = localStorage.getItem("tv:music-volume");
      const v = raw === null ? NaN : Number(raw);
      if (Number.isFinite(v) && v >= 0 && v <= 1) setVolume(v);
    } catch {
      /* privé */
    }
  }, []);
  const track = TRACKS[trackIndex];
  useEffect(() => {
    if (audioRef.current) audioRef.current.volume = volume;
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
    if (!audio) return;
    audio.loop = repeat;
  }, [repeat, trackIndex]);
  const togglePlay = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) void audio.play().catch(() => {});
    else audio.pause();
  };
  const selectTrack = (index: number, play = true) => {
    setTrackIndex(index);
    setTime(0);
    setDuration(0);
    window.setTimeout(() => {
      if (play) void audioRef.current?.play().catch(() => {});
    }, 30);
  };
  const stepTrack = (dir: 1 | -1) => {
    selectTrack((trackIndex + dir + TRACKS.length) % TRACKS.length);
  };
  const seekBy = (delta: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = Math.min(
      duration || audio.duration || 0,
      Math.max(0, audio.currentTime + delta),
    );
    setTime(audio.currentTime);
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
  const searchResults = useMemo(() => {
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

  const items = [
    {
      id: "search",
      label: t("dock.search"),
      width: 404,
      icon: <Search size={20} />,
      content: (
        <div className="tv-dk-search">
          <div className="tv-dk-search-field">
            <Search size={16} />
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
                    searchResults.length ? (i + 1) % searchResults.length : 0,
                  );
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setSearchActive((i) =>
                    searchResults.length
                      ? (i - 1 + searchResults.length) % searchResults.length
                      : 0,
                  );
                } else if (e.key === "Enter") {
                  const item = searchResults[searchActive] ?? searchResults[0];
                  if (item) {
                    e.preventDefault();
                    chooseSearch(item);
                  }
                }
              }}
            />
          </div>
          {trimmed && !searchResults.length ? (
            <p className="tv-dk-empty">{t("dock.noResults")}</p>
          ) : (
            <div role="listbox" aria-label={t("nav.search")}>
              <div className="tv-dk-group">
                {trimmed ? t("nav.groupNavigate") : t("nav.groupNavigate")}
              </div>
              <div className="tv-dk-list">
                {searchResults.map((item, i) => (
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
      width: 380,
      badge: hasUnread ? true : undefined,
      icon: <Bell size={20} />,
      content: (
        <div className="tv-dk-notifs">
          <div className="tv-dk-toolbar">
            <span className="tv-dk-count">
              {unreadTotal > 0 ? `${unreadTotal} ${t("dock.unread")}` : t("inbox.allRead")}
            </span>
            {unreadTotal > 0 && (
              <button type="button" className="tv-dk-ghost" onClick={markAllRead}>
                <CheckCheck size={14} />
                {t("inbox.markAllRead")}
              </button>
            )}
          </div>
          {notifLoading ? (
            <p className="tv-dk-empty">{t("common.loading")}</p>
          ) : notifFailed ? (
            <div className="tv-dk-empty">
              <p>{t("inbox.loadError")}</p>
              <button type="button" className="tv-dk-ghost" onClick={reloadNotifs}>
                {t("error.retry")}
              </button>
            </div>
          ) : notifGroups.length === 0 ? (
            <div className="tv-dk-empty">
              <BellOff size={22} />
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
      id: "account",
      label: t("account.title"),
      width: 336,
      icon: <User size={20} />,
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
      id: "appearance",
      label: t("dock.appearance"),
      width: 372,
      icon: <Palette size={20} />,
      content: (
        <div className="tv-dk-appearance">
          <button
            type="button"
            className="tv-dk-switchrow"
            onClick={toggleFigures}
            aria-pressed={hideFigures}
          >
            <span className="tv-dk-switchrow-label">
              {hideFigures ? <EyeOff size={17} /> : <Eye size={17} />}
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
      id: "music",
      label: t("dock.music"),
      width: 360,
      icon: <AudioLines size={20} />,
      content: (
        <div className="tv-dk-music">
          <div className="tv-dk-cover" style={{ background: track.cover }}>
            <div className={cn("tv-dk-bars", playing && "is-playing")} aria-hidden>
              {Array.from({ length: 22 }, (_, i) => (
                <span key={i} style={{ animationDelay: `${(i % 7) * 0.11}s` }} />
              ))}
            </div>
            <div className="tv-dk-cover-meta">
              <div className="tv-dk-track-title">{track.title}</div>
              <div className="tv-dk-track-artist">{track.artist}</div>
            </div>
          </div>
          <div className="tv-dk-progress">
            <span className="tv-num">{fmtTime(time)}</span>
            <input
              type="range"
              min={0}
              max={duration || 0.01}
              step={0.1}
              value={Math.min(time, duration || 0)}
              aria-label={t("dock.progress")}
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
              <RotateCcw size={17} />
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
            >
              {playing ? <Pause size={20} /> : <Play size={20} />}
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
              <Repeat2 size={17} />
            </button>
          </div>
          <div className="tv-dk-volume">
            <button
              type="button"
              className="tv-dk-iconbtn"
              aria-label={volume === 0 ? t("dock.unmute") : t("dock.mute")}
              onClick={() => setVolume(volume === 0 ? 0.8 : 0)}
            >
              {volume === 0 ? <VolumeX size={17} /> : <Volume2 size={17} />}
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
          <div className="tv-dk-group">{t("dock.playlist")}</div>
          <div className="tv-dk-list">
            {TRACKS.map((tr, i) => (
              <button
                key={tr.id}
                type="button"
                className={cn("tv-dk-row", i === trackIndex && "is-active")}
                onClick={() => selectTrack(i)}
              >
                <span className="tv-dk-row-icon">
                  {i === trackIndex && playing ? <AudioLines size={15} /> : <Play size={14} />}
                </span>
                <span className="tv-dk-row-main">
                  <span className="tv-dk-row-title">{tr.title}</span>
                  <span className="tv-dk-row-meta">{tr.artist}</span>
                </span>
                {i === trackIndex && <Check size={14} className="tv-dk-check" />}
              </button>
            ))}
          </div>
        </div>
      ),
    },
    {
      id: "settings",
      label: t("dock.quickSettings"),
      width: 344,
      icon: <SlidersHorizontal size={20} />,
      content: (
        <div className="tv-dk-quick">
          <div className="tv-dk-volume tv-dk-volume-box">
            <Volume2 size={18} />
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={volume}
              aria-label={t("dock.volume")}
              onChange={(e) => setVolume(Number(e.target.value))}
            />
            <Volume2 size={18} />
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={dnd}
            className="tv-dk-switchrow"
            onClick={toggleDnd}
          >
            <span className="tv-dk-switchrow-label">
              <BellOff size={18} />
              {t("dock.doNotDisturb")}
            </span>
            <span className={cn("tv-dk-switch", dnd && "is-on")} aria-hidden>
              <span className="tv-dk-knob" />
            </span>
          </button>
          <button
            type="button"
            role="switch"
            aria-checked={repeat}
            className="tv-dk-switchrow"
            onClick={toggleRepeat}
          >
            <span className="tv-dk-switchrow-label">
              <Repeat2 size={18} />
              {t("dock.repeatTrack")}
            </span>
            <span className={cn("tv-dk-switch", repeat && "is-on")} aria-hidden>
              <span className="tv-dk-knob" />
            </span>
          </button>
          <button
            type="button"
            role="switch"
            aria-checked={sfx}
            className="tv-dk-switchrow"
            onClick={toggleSfx}
          >
            <span className="tv-dk-switchrow-label">
              <Volume2 size={18} />
              {t("dock.sound")}
            </span>
            <span className={cn("tv-dk-switch", sfx && "is-on")} aria-hidden>
              <span className="tv-dk-knob" />
            </span>
          </button>
          <div className="tv-dk-foot">
            <button
              type="button"
              className="tv-dk-more"
              onClick={() => {
                onNavigate("settings");
                close();
              }}
            >
              {t("dock.allSettings")}
            </button>
          </div>
        </div>
      ),
    },
  ];

  return (
    <>
      <audio
        ref={audioRef}
        src={track.src}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          if (!repeat) selectTrack((trackIndex + 1) % TRACKS.length);
        }}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => {
          setDuration(e.currentTarget.duration || 0);
          e.currentTarget.volume = volume;
        }}
      />
      <MorphingDock
        items={items}
        value={open}
        onValueChange={setOpen}
        defaultValue={null}
        ariaLabel={t("dock.aria")}
        buttonSize={28}
        gap={4}
        panelWidth={372}
        maxPanelHeight={520}
        radius={22}
      />
    </>
  );
}
