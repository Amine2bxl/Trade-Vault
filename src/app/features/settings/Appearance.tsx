import { useMemo, useState } from "react";
import { Palette } from "@/shared/ui/icons";
import { useT } from "@/app/i18n/LanguageContext";
import { useTheme } from "@/app/contexts/ThemeContext";
import ThemeSettings from "./ThemeSettings";
import ThemeStudioModal from "./ThemeStudioModal";
import SceneSection from "./SceneSection";
import WallpaperSection from "./WallpaperSection";
import CursorSection from "./CursorSection";
import { PageContainer, Button, ScrollArea, SettingsHero } from "@/shared/ui";
import { usePageActions } from "@/app/contexts/PageActionsContext";

export default function Appearance() {
  const { t } = useT();
  const { createTheme, active } = useTheme();

  const [studioId, setStudioId] = useState<string | null>(null);

  /**
   * Le CTA ouvre le STUDIO, il ne fabrique plus un thème violet en dur.
   *
   * Il part de l'identité actuelle (`active`) plutôt que d'une palette
   * arbitraire : personnaliser, c'est ajuster ce qu'on a sous les yeux, pas
   * repartir d'un thème inconnu qu'il faudrait d'abord défaire.
   */
  const handleCreateTheme = () => {
    const id = createTheme({
      name: t("studio.defaultName"),
      primary: active.primary,
      secondary: active.secondary,
      highlight: active.highlight,
      background: active.background,
      text: active.text,
    });
    setStudioId(id);
  };

  const actions = useMemo(
    () => (
      <Button variant="accent" size="sm" onClick={handleCreateTheme} className="shrink-0">
        <Palette className="h-3.5 w-3.5" />
        <span className="sr-only sm:not-sr-only sm:whitespace-nowrap">{t("studio.create")}</span>
      </Button>
    ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [t],
  );
  usePageActions(actions);

  return (
    <PageContainer measure="settings" className="space-y-6">
      {/* La carte héros commune aux réglages : le thème actif, ses trois
          couleurs dans le disque. */}
      <SettingsHero
        media={
          <span
            aria-hidden
            className="block h-full w-full rounded-full"
            style={{
              background: `conic-gradient(${active.primary} 0 33%, ${active.secondary} 0 66%, ${active.highlight} 0)`,
            }}
          />
        }
        eyebrow={t("appearance.active")}
        title={active.name}
      />
      {/* La grille des thèmes défile dans la colonne ; le thème actif reste
          en tête. */}
      <ScrollArea className="animate-fade-in-up stagger-1">
        <div className="space-y-5 pb-2">
          {/* Très large (2xl) : environnement et curseur à gauche, photo à
              droite — une rangée au lieu de trois (D-028). */}
          <div className="grid gap-5 2xl:grid-cols-2">
            <div className="space-y-5">
              <SceneSection />
              {/* Un écran tactile n'a pas de curseur à choisir. */}
              <div className="[@media(hover:none)]:hidden">
                <CursorSection />
              </div>
            </div>
            <WallpaperSection />
          </div>
          <ThemeSettings />
        </div>
      </ScrollArea>
      {/* `draft` : ouvert depuis « créer un thème », donc annulable pour de
          vrai — la fenêtre supprime le thème si le trader renonce. */}
      {studioId && <ThemeStudioModal themeId={studioId} draft onClose={() => setStudioId(null)} />}
    </PageContainer>
  );
}
