import { useRef, useState } from "react";
import { Image as ImageIcon, ImagePlus, Trash2 } from "@/shared/ui/icons";
import { Button, Toggle } from "@/shared/ui";
import { useT } from "@/app/i18n/LanguageContext";
import { useTheme } from "@/app/contexts/ThemeContext";
import { useToast } from "@/app/contexts/ToastContext";
import { cn } from "@/shared/ui/cn";
import {
  prepareWallpaper,
  saveWallpaper,
  WALLPAPER_DIM_MAX,
  WALLPAPER_DIM_MIN,
} from "@/app/utils/wallpaper";

/**
 * LE FOND D'ÉCRAN PERSONNEL — une photo choisie par le trader, assombrie et
 * mélangée aux étoiles de l'application. Le réglage s'applique en direct
 * derrière la page ; rien n'est envoyé, la photo reste sur cet appareil.
 */
export default function WallpaperSection() {
  const { t } = useT();
  const { toast } = useToast();
  const { wallpaper, setWallpaper } = useTheme();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const onFile = async (file: File | null | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      let image = await prepareWallpaper(file);
      // On vérifie que l'image tient dans le stockage avant de l'afficher :
      // une photo trop lourde laissait un fond vide au rechargement suivant.
      // Si elle dépasse le quota, on retente en définition plus légère.
      if (!saveWallpaper({ ...wallpaper, image })) {
        image = await prepareWallpaper(file, true);
        if (!saveWallpaper({ ...wallpaper, image })) {
          toast(t("appearance.wallpaperTooBig"), "error");
          return;
        }
      }
      setWallpaper({ image });
    } catch {
      toast(t("appearance.wallpaperError"), "error");
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const remove = () => {
    setWallpaper({ image: null });
    saveWallpaper({ ...wallpaper, image: null });
  };

  return (
    <section
      aria-label={t("appearance.wallpaper")}
      className="rounded-3xl border border-[var(--tv-border)] bg-[var(--tv-plate-1)] p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-[var(--tv-plate-3)] text-[var(--tv-highlight)]">
            <ImageIcon className="h-4.5 w-4.5" aria-hidden />
          </span>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-white">{t("appearance.wallpaper")}</h2>
            <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
              {t("appearance.wallpaperHint")}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <input
            ref={inputRef}
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={(e) => void onFile(e.target.files?.[0])}
          />
          <Button
            variant="subtle"
            size="sm"
            disabled={busy}
            onClick={() => inputRef.current?.click()}
          >
            <ImagePlus className="h-3.5 w-3.5" aria-hidden />
            {busy
              ? t("common.loading")
              : wallpaper.image
                ? t("appearance.wallpaperChange")
                : t("appearance.wallpaperAdd")}
          </Button>
          {wallpaper.image && (
            <Button variant="subtle" size="sm" onClick={remove}>
              <Trash2 className="h-3.5 w-3.5" aria-hidden />
              <span className="hidden sm:inline">{t("appearance.wallpaperRemove")}</span>
            </Button>
          )}
        </div>
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] sm:items-center">
        <div
          className={cn(
            "relative flex aspect-[16/8] min-h-[104px] items-center justify-center overflow-hidden rounded-2xl border",
            wallpaper.image
              ? "border-[var(--tv-border-strong)]"
              : "border-dashed border-white/[0.10] bg-white/[0.02]",
          )}
          style={
            wallpaper.image
              ? {
                  backgroundImage: `linear-gradient(rgb(var(--tv-bg-rgb) / ${wallpaper.dim}), rgb(var(--tv-bg-rgb) / ${Math.min(1, wallpaper.dim + 0.12)})), url("${wallpaper.image}")`,
                  backgroundSize: "cover",
                  backgroundPosition: "center",
                }
              : undefined
          }
        >
          {wallpaper.image ? (
            wallpaper.stars && <span aria-hidden className="tv-wallpaper-preview-stars" />
          ) : (
            <span className="px-4 text-center text-[11.5px] leading-relaxed text-slate-500">
              {t("appearance.wallpaperEmpty")}
            </span>
          )}
        </div>

        <div className="space-y-3.5">
          <label className="block">
            <span className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-300">
              {t("appearance.wallpaperDim")}
              <span className="tv-figure tv-figure-secondary text-[11px] text-slate-500">
                {Math.round(wallpaper.dim * 100)}%
              </span>
            </span>
            <input
              type="range"
              min={WALLPAPER_DIM_MIN}
              max={WALLPAPER_DIM_MAX}
              step={0.01}
              value={wallpaper.dim}
              onChange={(e) => setWallpaper({ dim: Number(e.target.value) })}
              aria-label={t("appearance.wallpaperDim")}
              title={t("appearance.wallpaperDimHint")}
              className="mt-2 w-full"
            />
          </label>
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <span className="block text-xs font-semibold text-slate-300">
                {t("appearance.wallpaperStars")}
              </span>
              <span className="mt-0.5 block text-[11px] leading-relaxed text-slate-500">
                {t("appearance.wallpaperStarsHint")}
              </span>
            </div>
            <Toggle
              on={wallpaper.stars}
              onChange={(stars) => setWallpaper({ stars })}
              label={t("appearance.wallpaperStars")}
            />
          </div>
        </div>
      </div>
    </section>
  );
}
