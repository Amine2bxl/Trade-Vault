import { useEffect, useRef, useState } from "react";
import { Palette } from "@/shared/ui/icons";
import { cn } from "@/shared/ui/cn";
import { useT } from "../i18n/LanguageContext";
import { useTheme } from "../contexts/ThemeContext";
import { SCENES, applyScene, type Scene } from "../utils/wallpaper";
import type { TKey } from "../i18n/translations";
import type { Page } from "../types";

const LABEL: Record<Scene, TKey> = {
  cosmos: "appearance.scene.cosmos",
  obsidian: "appearance.scene.obsidian",
  horizon: "appearance.scene.horizon",
  mercury: "appearance.scene.mercury",
  eclipse: "appearance.scene.eclipse",
};

/**
 * LA PALETTE DE LA BARRE — les cinq environnements à un clic (D-027).
 *
 * Même geste que dans Apparence : survoler une vignette pose la scène sur
 * toute l'app sans rien enregistrer, la quitter rend la scène retenue,
 * cliquer la garde. Le lien du pied mène aux réglages complets (fond perso,
 * thème). Panneau du verre flottant, comme le menu « Plus ».
 */
export default function ScenePicker({ onNavigate }: { onNavigate: (p: Page) => void }) {
  const { t } = useT();
  const { wallpaper, setWallpaper } = useTheme();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const kept = wallpaper.scene;
  const keptRef = useRef(kept);
  keptRef.current = kept;

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
      // Un aperçu ne survit jamais au panneau.
      applyScene(keptRef.current);
    };
  }, [open]);

  const restore = () => applyScene(keptRef.current);

  return (
    <div className="top-nav-palette" ref={ref}>
      <button
        type="button"
        className={cn("top-nav-tool", open && "top-nav-tool-on")}
        aria-label={t("appearance.scene")}
        title={t("appearance.scene")}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <Palette className="h-[16px] w-[16px]" strokeWidth={1.9} aria-hidden />
      </button>
      {open && (
        <div
          className="top-nav-palette-panel glass-strong"
          role="dialog"
          aria-label={t("appearance.scene")}
        >
          <div className="top-nav-palette-head">{t("appearance.scene")}</div>
          <div
            className="top-nav-palette-grid"
            onPointerLeave={restore}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) restore();
            }}
          >
            {SCENES.map((id) => (
              <button
                key={id}
                type="button"
                aria-pressed={id === kept}
                className={cn("top-nav-palette-item", id === kept && "is-on")}
                onPointerEnter={(e) => {
                  if (e.pointerType === "mouse") applyScene(id);
                }}
                onFocus={() => applyScene(id)}
                onClick={() => setWallpaper({ scene: id })}
              >
                <span data-scene={id} className="lu-scene-thumb" aria-hidden />
                <span className="top-nav-palette-name">{t(LABEL[id])}</span>
              </button>
            ))}
          </div>
          <button
            type="button"
            className="top-nav-palette-more"
            onClick={() => {
              setOpen(false);
              onNavigate("appearance");
            }}
          >
            {t("nav.appearanceAll")}
          </button>
        </div>
      )}
    </div>
  );
}
