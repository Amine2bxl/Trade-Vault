import type { ReactNode } from "react";
import { cn } from "./cn";

/**
 * Chip — the app's one "bubble": a small, tappable pill used for selectable
 * tags (mistakes, confluences), quick values and inline toggles.
 *
 * La géométrie est celle du rail, en petit : une PILULE pleine (`rounded-full`),
 * largeur naturelle, `px-3 py-1.5`, un liseré d'un pixel, teintée à l'accent
 * quand elle est sélectionnée. Toutes les pastilles bricolées à la main dans le
 * produit passent par ici, pour que taille, forme, espacement et états cessent
 * de diverger d'un écran à l'autre.
 *
 * `CHIP_ROW` is the matching container spacing — chips are always laid out in a
 * `flex-wrap` row with a 8px gutter.
 */

export type ChipTone = "accent" | "danger" | "warning" | "success";

const SELECTED: Record<ChipTone, string> = {
  accent:
    "bg-[rgb(var(--tv-accent-rgb)/0.16)] border-[var(--tv-border-accent)] text-[var(--tv-highlight)]",
  danger: "bg-red-500/15 border-red-500/25 text-red-400",
  warning: "bg-amber-500/15 border-amber-500/25 text-amber-400",
  success: "bg-white/10 border-white/12 text-emerald-400",
};

const IDLE =
  "bg-[var(--tv-plate-2)] border-[var(--tv-border)] text-slate-400 " +
  "hover:bg-[var(--tv-plate-3)] hover:text-slate-200";

/** The one chip geometry. Shared by `Chip` and by chips that wrap extra controls. */
export const CHIP_BASE =
  "inline-flex items-center gap-1.5 rounded-full border text-xs font-medium transition";

/** Standard container for a group of chips. */
export const CHIP_ROW = "flex flex-wrap gap-2";

export function Chip({
  selected = false,
  tone = "accent",
  onClick,
  className,
  children,
  ...rest
}: {
  selected?: boolean;
  tone?: ChipTone;
  onClick?: () => void;
  className?: string;
  children: ReactNode;
} & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "onClick" | "className" | "children">) {
  return (
    <button
      type="button"
      data-selection-chip
      onClick={onClick}
      aria-pressed={selected}
      className={cn(CHIP_BASE, "px-3 py-1.5", selected ? SELECTED[tone] : IDLE, className)}
      {...rest}
    >
      {children}
    </button>
  );
}

/**
 * Same chip, split into a label button and a remove button, for user-created
 * tags. Keeping it here (rather than re-deriving the classes at the call site)
 * is what guarantees a removable chip is pixel-identical to a plain one.
 */
export function RemovableChip({
  selected = false,
  tone = "accent",
  onClick,
  onRemove,
  removeLabel,
  children,
}: {
  selected?: boolean;
  tone?: ChipTone;
  onClick?: () => void;
  onRemove?: () => void;
  removeLabel?: string;
  children: ReactNode;
}) {
  return (
    <div data-selection-chip className={cn("group", CHIP_BASE, selected ? SELECTED[tone] : IDLE)}>
      <button
        type="button"
        onClick={onClick}
        aria-pressed={selected}
        className="pl-3 pr-1.5 py-1.5"
      >
        {children}
      </button>
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          aria-label={removeLabel}
          // Discrète au bureau, où le survol ET le focus la révèlent. Au doigt,
          // ni l'un ni l'autre : elle reste visible, sur 44 px.
          className={cn(
            "grid place-items-center pr-2 py-1.5 text-slate-600 opacity-70 transition-opacity hover:text-red-400",
            "pointer-fine:sm:opacity-0 pointer-fine:sm:group-hover:opacity-100 focus-visible:opacity-100!",
            "pointer-coarse:min-h-[44px] pointer-coarse:min-w-[44px] pointer-coarse:p-0",
          )}
        >
          <svg viewBox="0 0 24 24" className="w-3 h-3" fill="none" stroke="currentColor">
            <path strokeLinecap="round" strokeWidth="2.5" d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      )}
    </div>
  );
}
