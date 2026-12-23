import { useState } from "react";
import { radioKeys } from "@/shared/ui/radioKeys";
import { useT } from "@/app/i18n/LanguageContext";
import { cn } from "@/shared/ui/cn";
import {
  CURSOR_STYLES,
  readCursorStyle,
  writeCursorStyle,
  type CursorStyle,
} from "@/shared/ui/cursorPref";
import type { TKey } from "@/app/i18n/translations";

/**
 * LE CURSEUR — quatre styles, gardés sur l'appareil (comme la scène).
 *
 * Choisir remplace le curseur en direct : pas de rechargement. La sphère 3D
 * (défaut) remplace le pointeur système ; la traînée et le halo s'y ajoutent.
 */
const LABEL: Record<CursorStyle, TKey> = {
  trail: "appearance.cursor.trail",
  orb3d: "appearance.cursor.orbit",
  glow: "appearance.cursor.glow",
  off: "appearance.cursor.off",
};
export default function CursorSection() {
  const { t } = useT();
  const [style, setStyle] = useState<CursorStyle>(() => readCursorStyle());

  const pick = (next: CursorStyle) => {
    setStyle(next);
    writeCursorStyle(next);
  };

  return (
    <section aria-label={t("appearance.cursor")} className="glass rounded-3xl p-4 sm:p-5">
      <h2 className="text-sm font-semibold text-white">{t("appearance.cursor")}</h2>
      <div
        className="lu-cursor-grid mt-3"
        role="radiogroup"
        onKeyDown={radioKeys}
        aria-label={t("appearance.cursor")}
      >
        {CURSOR_STYLES.map((id) => {
          const on = id === style;
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={on}
              tabIndex={on ? 0 : -1}
              onClick={() => pick(id)}
              className={cn("lu-cursor-card", on && "lu-cursor-card-on")}
            >
              <span className="lu-cursor-prev" data-cursor-prev={id} aria-hidden="true">
                <span className="lu-cursor-prev-mark" />
              </span>
              <span className="lu-cursor-name">{t(LABEL[id])}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
