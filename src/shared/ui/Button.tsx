import { forwardRef, type ButtonHTMLAttributes } from "react";
import { cn } from "./cn";

/**
 * Button — the single button contract. `primary` and `ghost` map to the
 * existing `.btn-primary` / `.btn-ghost` CSS (defined in styles.css) so they
 * render pixel-identically to today's buttons; `subtle` and `danger` compose
 * the ad-hoc Tailwind patterns already used across the app into named variants.
 *
 * `className` is merged last (twMerge), so any caller override wins.
 */

export type ButtonVariant = "primary" | "ghost" | "subtle" | "danger" | "accent" | "entry";
export type ButtonSize = "md" | "sm";

const VARIANT: Record<ButtonVariant, string> = {
  // Reuse the existing global classes verbatim — identical output.
  primary: "btn-primary",
  entry: "btn-primary tv-entry-button",
  ghost: "btn-ghost",
  // Named versions of the recurring inline styles — désormais des boutons
  // PLEINS : fond opaque et remplissage au pointeur (`.btn-fill`).
  subtle:
    "btn-fill inline-flex items-center justify-center gap-1.5 rounded-[10px] border border-[var(--tv-border-strong)] " +
    "bg-[var(--tv-plate-3)] font-medium text-white transition " +
    "hover:bg-[var(--tv-surface-hover)]",
  danger:
    "btn-fill inline-flex items-center justify-center gap-1.5 rounded-[10px] border border-transparent " +
    "bg-red-600 font-medium text-white transition hover:bg-red-500",
  /* LE BARREAU DU MILIEU.
     Entre `subtle` (filet gris, texte gris) et `primary` (vert plein, texte
     blanc), il manquait la marche : un bouton qui se lit comme l'action
     principale de SA page sans être le bloc vert du produit. `accent` la tenait
     déjà par la couleur, mais avec un fond transparent il ressemblait à un
     contour posé à côté de vrais boutons — il se fondait trop.
     Il a maintenant un fond, faible mais présent : la même forme et le même
     poids que `subtle`, la teinte de l'accent en plus. Un écran peut donc
     porter un seul vert plein (l'action du produit) et plusieurs actions de
     page identifiées, sans que trois verts se disputent. */
  accent:
    "btn-fill inline-flex items-center justify-center gap-1.5 rounded-[10px] border border-transparent " +
    "bg-[var(--tv-cta)] font-semibold text-white transition hover:bg-[var(--tv-cta-hover)]",
};

// Composed variants get Tailwind sizing; the CSS-class variants (`.btn-*`)
// carry their own padding, so `sm` swaps in the shared `.btn-sm` modifier
// instead of fighting the cascade with utilities.
const SIZE: Record<ButtonSize, string> = {
  md: "h-9 px-3.5 text-[13px]",
  sm: "h-7 px-2.5 text-[11.5px]",
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "primary", size = "md", type = "button", className, ...rest },
  ref,
) {
  const composed = variant === "subtle" || variant === "danger" || variant === "accent";
  return (
    <button
      ref={ref}
      type={type}
      className={cn(VARIANT[variant], composed ? SIZE[size] : size === "sm" && "btn-sm", className)}
      {...rest}
    />
  );
});
