import {
  Children,
  cloneElement,
  forwardRef,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from "react";
import { motion, useReducedMotion, type HTMLMotionProps } from "motion/react";
import { SPRING_PRESS, TextMorph } from "@/components/ui/beui-lock-toggle";
import { cn } from "./cn";

/**
 * Button - the single button contract. `primary` and `ghost` map to the
 * existing `.btn-primary` / `.btn-ghost` CSS (defined in styles.css) so they
 * render pixel-identically to today's buttons; `subtle` and `danger` compose
 * the ad-hoc Tailwind patterns already used across the app into named variants.
 *
 * Tous les boutons ont le « squish » beUI au clic (`whileTap`) et un libellé
 * texte simple morphé lettre par lettre par `TextMorph` quand son texte change
 * (filtres, exports, libellés dynamiques). `className` est fusionné en dernier
 * (twMerge), donc la surcharge de l'appelant gagne toujours.
 */

export type ButtonVariant = "primary" | "ghost" | "subtle" | "danger" | "accent" | "entry";
export type ButtonSize = "md" | "sm";

const VARIANT: Record<ButtonVariant, string> = {
  // Reuse the existing global classes verbatim - identical output.
  primary: "btn-primary",
  entry: "btn-primary tv-entry-button",
  ghost: "btn-ghost",
  // Named versions of the recurring inline styles - désormais des boutons
  // PLEINS : fond opaque et remplissage au pointeur (`.btn-fill`).
  subtle:
    "btn-fill btn-subtle inline-flex items-center justify-center gap-1.5 rounded-[10px] " +
    "font-medium text-white",
  danger:
    "btn-fill btn-danger inline-flex items-center justify-center gap-1.5 rounded-[10px] font-medium text-white",
  /* LE BARREAU DU MILIEU.
     Entre `subtle` (filet gris, texte gris) et `primary` (vert plein, texte
     blanc), il manquait la marche : un bouton qui se lit comme l'action
     principale de SA page sans être le bloc vert du produit. `accent` la tenait
     déjà par la couleur, mais avec un fond transparent il ressemblait à un
     contour posé à côté de vrais boutons - il se fondait trop.
     Il a maintenant un fond, faible mais présent : la même forme et le même
     poids que `subtle`, la teinte de l'accent en plus. Un écran peut donc
     porter un seul vert plein (l'action du produit) et plusieurs actions de
     page identifiées, sans que trois verts se disputent. */
  accent:
    "btn-fill btn-accent inline-flex items-center justify-center gap-1.5 rounded-[10px] " +
    "font-semibold text-white",
};

// Composed variants get Tailwind sizing; the CSS-class variants (`.btn-*`)
// carry their own padding, so `sm` swaps in the shared `.btn-sm` modifier
// instead of fighting the cascade with utilities.
const SIZE: Record<ButtonSize, string> = {
  md: "h-9 px-3.5 text-[13px]",
  sm: "h-7 px-2.5 text-[11.5px]",
};

export interface ButtonProps extends Omit<HTMLMotionProps<"button">, "children"> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  children?: ReactNode;
}

/** Applique le morph aux libellés texte, y compris ceux enveloppés dans un seul <span>. */
function renderLabel(children: ReactNode): ReactNode {
  return Children.map(children, (child) => {
    if (typeof child === "string") {
      return child.trim().length > 0 ? <TextMorph>{child}</TextMorph> : child;
    }
    if (
      isValidElement<{ children?: ReactNode }>(child) &&
      child.type === "span" &&
      typeof child.props.children === "string" &&
      child.props.children.trim().length > 0
    ) {
      return cloneElement(child as ReactElement<{ children?: ReactNode }>, {
        children: <TextMorph>{child.props.children}</TextMorph>,
      });
    }
    return child;
  });
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "primary", size = "md", type = "button", className, children, ...rest },
  ref,
) {
  const reduce = useReducedMotion();
  const composed = variant === "subtle" || variant === "danger" || variant === "accent";
  return (
    <motion.button
      ref={ref}
      type={type}
      whileTap={reduce ? undefined : { scale: 0.95 }}
      transition={SPRING_PRESS}
      className={cn(VARIANT[variant], composed ? SIZE[size] : size === "sm" && "btn-sm", className)}
      {...rest}
    >
      {renderLabel(children)}
    </motion.button>
  );
});
