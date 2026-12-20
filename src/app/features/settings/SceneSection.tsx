import { useEffect, useRef } from "react";
import { useT } from "@/app/i18n/LanguageContext";
import { useTheme } from "@/app/contexts/ThemeContext";
import { cn } from "@/shared/ui/cn";
import { SCENES, applyScene, type Scene } from "@/app/utils/wallpaper";
import type { TKey } from "@/app/i18n/translations";

/**
 * L'ENVIRONNEMENT — le sol de toute l'application (D-024).
 *
 * Cinq scènes procédurales. Survoler (ou parcourir au clavier) une vignette
 * pose la scène sur TOUTE l'app, en direct, sans rien enregistrer : on juge
 * un fond sur ses vraies pages, pas sur une vignette. Quitter la grille rend
 * la scène retenue ; cliquer la garde. Sur un écran tactile, l'appui choisit.
 */
const LABEL: Record<Scene, TKey> = {
  cosmos: "appearance.scene.cosmos",
  obsidian: "appearance.scene.obsidian",
  horizon: "appearance.scene.horizon",
  mercury: "appearance.scene.mercury",
  eclipse: "appearance.scene.eclipse",
};
const DESC: Record<Scene, TKey> = {
  cosmos: "appearance.scene.cosmos.desc",
  obsidian: "appearance.scene.obsidian.desc",
  horizon: "appearance.scene.horizon.desc",
  mercury: "appearance.scene.mercury.desc",
  eclipse: "appearance.scene.eclipse.desc",
};

export default function SceneSection() {
  const { t } = useT();
  const { wallpaper, setWallpaper } = useTheme();
  const kept = wallpaper.scene;
  // La scène retenue, lue par les gestionnaires sans les recréer.
  const keptRef = useRef(kept);
  keptRef.current = kept;

  // Un aperçu ne survit jamais à la page : en partant, on rend la scène retenue.
  useEffect(() => () => applyScene(keptRef.current), []);

  const restore = () => applyScene(keptRef.current);

  return (
    <section aria-label={t("appearance.scene")} className="glass rounded-3xl p-4 sm:p-5">
      <h2 className="text-sm font-semibold text-white">{t("appearance.scene")}</h2>
      <p className="mt-0.5 text-xs leading-relaxed text-slate-500">{t("appearance.sceneHint")}</p>
      <div
        className="lu-scene-grid mt-4"
        onPointerLeave={restore}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) restore();
        }}
      >
        {SCENES.map((id) => {
          const on = id === kept;
          return (
            <button
              key={id}
              type="button"
              aria-pressed={on}
              onPointerEnter={(e) => {
                if (e.pointerType === "mouse") applyScene(id);
              }}
              onFocus={() => applyScene(id)}
              onClick={() => setWallpaper({ scene: id })}
              className={cn("lu-scene-card", on && "lu-scene-card-on")}
            >
              <span data-scene={id} className="lu-scene-thumb" aria-hidden />
              <span className="lu-scene-name">{t(LABEL[id])}</span>
              <span className="lu-scene-desc">{t(DESC[id])}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
