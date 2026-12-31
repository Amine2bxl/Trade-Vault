import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { CheckCircle2, Loader2, XCircle } from "lucide-react";
import { TradeVaultSymbol } from "@/shared/ui/TradeVaultSymbol";
import {
  beginSpotifyConnect,
  completeSpotifyAuth,
  fetchSpotifyProfile,
  getSpotifyAuth,
  spotifyConfigured,
  type SpotifyProfile,
} from "@/app/shell/spotify";

export const Route = createFileRoute("/spotify/callback")({
  head: () => ({
    meta: [{ name: "robots", content: "noindex,nofollow" }],
  }),
  component: SpotifyCallbackPage,
});

/**
 * LA PAGE DE RETOUR SPOTIFY — l'utilisateur approuve l'autorisation dans
 * Spotify, puis revient ici. La page échange le code PKCE, affiche le compte
 * TradeVault relié et le conduit directement au panneau Musique.
 */

const COPY = {
  en: {
    title: "Connecting TradeVault to Spotify",
    sub: "Approve the access in Spotify to link your account.",
    working: "Checking your Spotify authorization…",
    doneTitle: "Spotify is connected to TradeVault",
    doneSub: "Your tracks, albums and playback are ready in the music panel.",
    openMusic: "Open the music panel",
    home: "Back to TradeVault",
    errorTitle: "Spotify connection failed",
    denied: "You declined the Spotify authorization.",
    token: "TradeVault could not finish the Spotify sign-in. Try again.",
    noRequest: "There is no Spotify authorization to finish here.",
    retry: "Try again",
  },
  fr: {
    title: "Connexion de TradeVault à Spotify",
    sub: "Approuve l'accès dans Spotify pour relier ton compte.",
    working: "Vérification de l'autorisation Spotify…",
    doneTitle: "Spotify est connecté à TradeVault",
    doneSub: "Tes titres, tes albums et la lecture sont prêts dans le panneau Musique.",
    openMusic: "Ouvrir le panneau Musique",
    home: "Retour à TradeVault",
    errorTitle: "La connexion Spotify a échoué",
    denied: "Tu as refusé l'autorisation Spotify.",
    token: "TradeVault n'a pas pu terminer la connexion Spotify. Réessaie.",
    noRequest: "Aucune autorisation Spotify à terminer ici.",
    retry: "Réessayer",
  },
} as const;

type Phase = "working" | "done" | "error";
type Copy = Record<keyof (typeof COPY)["en"], string>;

function readLang(): "en" | "fr" {
  try {
    const stored = window.localStorage.getItem("tv.lang");
    if (stored === "fr") return "fr";
  } catch {
    /* stockage indisponible */
  }
  return "en";
}

function errorMessage(code: string, copy: Copy): string {
  if (code === "access_denied") return copy.denied;
  if (code === "spotify_token") return copy.token;
  return copy.noRequest;
}

function SpotifyCallbackPage() {
  const [copy] = useState<Copy>(() => COPY[readLang()]);
  const [phase, setPhase] = useState<Phase>("working");
  const [errorCode, setErrorCode] = useState("");
  const [profile, setProfile] = useState<SpotifyProfile | null>(null);

  useEffect(() => {
    let alive = true;
    const run = async () => {
      try {
        const err = await completeSpotifyAuth();
        if (!alive) return;
        if (err) {
          setErrorCode(err);
          setPhase("error");
          return;
        }
        if (!getSpotifyAuth()) {
          setErrorCode("no_request");
          setPhase("error");
          return;
        }
        try {
          const p = await fetchSpotifyProfile();
          if (alive) setProfile(p);
        } catch {
          /* profil indisponible : la connexion reste valide */
        }
        if (alive) setPhase("done");
      } catch {
        if (!alive) return;
        setErrorCode("spotify_token");
        setPhase("error");
      }
    };
    void run();
    return () => {
      alive = false;
    };
  }, []);

  const retry = async () => {
    if (!spotifyConfigured()) {
      window.location.assign("/");
      return;
    }
    setPhase("working");
    try {
      const started = await beginSpotifyConnect();
      if (!started) setPhase("error");
    } catch {
      setErrorCode("spotify_token");
      setPhase("error");
    }
  };

  return (
    <div
      className="tv-public fixed inset-0 flex min-h-screen items-center justify-center overflow-hidden"
      style={{ background: "var(--tv-bg)" }}
    >
      <div className="err-grille" aria-hidden />
      <div className="err-nappe" aria-hidden />
      <div className="err-nappe-2" aria-hidden />
      <div className="relative z-10 mx-4 w-full max-w-md">
        <div className="glass-strong rounded-3xl p-8">
          <div className="mb-7 text-center">
            <div className="relative mx-auto mb-4 flex h-16 w-16 items-center justify-center">
              <TradeVaultSymbol size={56} title="TradeVault" className="relative" />
              <span
                className="absolute -bottom-1 -right-1 grid h-6 w-6 place-items-center rounded-full border border-white/15 bg-[#1ed760] text-[#06130b]"
                aria-hidden
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm4.6 14.4a.7.7 0 0 1-1 .2c-2.6-1.6-5.9-2-9.8-1.1a.7.7 0 1 1-.3-1.4c4.2-.9 7.9-.5 10.9 1.3.3.2.4.7.2 1Zm1.2-2.8a.85.85 0 0 1-1.2.3c-3-1.8-7.5-2.4-11-1.3a.85.85 0 1 1-.5-1.6c4-1.2 9-.6 12.4 1.5.4.2.5.8.3 1.1Zm.1-2.9C14.3 8.6 8.7 8.4 5.3 9.4a1 1 0 1 1-.6-1.9c3.9-1.2 10.1-1 14.1 1.4a1 1 0 0 1-1 1.7Z" />
                </svg>
              </span>
            </div>
            <h1 className="text-2xl font-bold text-white">{copy.title}</h1>
            <p className="mt-1 text-sm text-slate-400">{copy.sub}</p>
          </div>

          {phase === "working" && (
            <p
              className="flex items-center justify-center gap-2 text-sm text-slate-300"
              role="status"
            >
              <Loader2 size={16} className="animate-spin" aria-hidden />
              {copy.working}
            </p>
          )}

          {phase === "done" && (
            <div className="space-y-5 text-center" role="status">
              <div className="flex items-center justify-center gap-2 text-emerald-400">
                <CheckCircle2 size={18} aria-hidden />
                <span className="text-sm font-semibold">{copy.doneTitle}</span>
              </div>
              <div className="flex items-center justify-center gap-3 rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3">
                {profile?.image && (
                  <img
                    src={profile.image}
                    alt=""
                    className="h-10 w-10 rounded-full border border-white/15 object-cover"
                  />
                )}
                <div className="min-w-0 text-left">
                  <div className="truncate text-sm font-semibold text-white">
                    {profile?.name ?? "Spotify"}
                  </div>
                  <div className="text-xs text-slate-400">{copy.doneSub}</div>
                </div>
              </div>
              <a href="/?spotify=connected" className="err-cta inline-flex w-full justify-center">
                {copy.openMusic}
              </a>
              <a
                href="/"
                className="block text-xs text-slate-400 underline underline-offset-2 hover:text-white"
              >
                {copy.home}
              </a>
            </div>
          )}

          {phase === "error" && (
            <div className="space-y-4 text-center">
              <div className="flex items-center justify-center gap-2 text-red-400">
                <XCircle size={18} aria-hidden />
                <span className="text-sm font-semibold">{copy.errorTitle}</span>
              </div>
              <p className="text-sm text-slate-300">{errorMessage(errorCode, copy)}</p>
              <button type="button" onClick={() => void retry()} className="err-cta w-full">
                {copy.retry}
              </button>
              <a
                href="/"
                className="block text-xs text-slate-400 underline underline-offset-2 hover:text-white"
              >
                {copy.home}
              </a>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
