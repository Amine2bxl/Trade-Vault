import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useT } from "@/app/i18n/LanguageContext";
import { AudioLines } from "@/shared/ui/icons";
import { Button, SettingsAction, SettingsGroup, SettingsRow } from "@/shared/ui";
import {
  beginSpotifyLogin,
  disconnectSpotify,
  finishSpotifyLogin,
  isSpotifyConfigured,
  readSpotifyProfile,
  type SpotifyProfile,
} from "@/shared/spotify";

/**
 * SPOTIFY — une rangée dans Compte, comme les autres connexions.
 *
 * Sans Client ID configuré, la section n'existe pas : rien à cliquer qui
 * échouerait. Sinon : « Connecter Spotify » redirige chez Spotify ; le retour
 * arrive sur `/settings?code=…&state=…`, échange le code une seule fois
 * (`finishSpotifyLogin`), puis la rangée montre le compte connecté et
 * « Déconnecter ».
 */
export default function SpotifySection() {
  const { t } = useT();
  const [profile, setProfile] = useState<SpotifyProfile | null>(() => readSpotifyProfile());
  const [connecting, setConnecting] = useState(false);
  // StrictMode rejoue l'effet au montage : le code ne doit être échangé qu'une fois.
  const handledRef = useRef(false);

  useEffect(() => {
    if (!isSpotifyConfigured()) return;
    const params = new URLSearchParams(window.location.search);
    if (!params.has("code") || !params.has("state")) return;
    if (handledRef.current) return;
    handledRef.current = true;
    setConnecting(true);
    finishSpotifyLogin()
      .then((tokens) => {
        if (tokens) {
          setProfile(readSpotifyProfile());
          toast.success(t("spotify.connectedToast"));
        } else {
          toast.error(t("spotify.failedToast"));
        }
      })
      .catch(() => toast.error(t("spotify.failedToast")))
      .finally(() => setConnecting(false));
  }, [t]);

  if (!isSpotifyConfigured()) return null;

  const connect = async () => {
    setConnecting(true);
    try {
      const started = await beginSpotifyLogin();
      if (!started) setConnecting(false);
    } catch {
      setConnecting(false);
      toast.error(t("spotify.failedToast"));
    }
  };

  const disconnect = () => {
    disconnectSpotify();
    setProfile(null);
    toast.success(t("spotify.disconnectedToast"));
  };

  const name = profile?.name || t("spotify.account");

  return (
    <SettingsGroup title={t("spotify.title")}>
      {connecting && !profile ? (
        <SettingsRow label={t("spotify.connecting")} />
      ) : profile ? (
        <SettingsRow
          label={t("spotify.connectedAs").replace("{name}", name)}
          hint={t("spotify.connectedHint")}
        >
          <Button variant="subtle" size="sm" onClick={disconnect}>
            {t("spotify.disconnect")}
          </Button>
        </SettingsRow>
      ) : (
        <SettingsAction
          icon={<AudioLines className="h-4 w-4" />}
          label={t("spotify.connect")}
          hint={t("spotify.connectHint")}
          onClick={() => void connect()}
        />
      )}
    </SettingsGroup>
  );
}
