import {
  forwardRef,
  useEffect,
  useRef,
  useState,
  type AnchorHTMLAttributes,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { ArrowRight } from "./iconsPublic";
import { cn } from "./cn";

/**
 * LiquidCta — le CTA « Liquid » repris de LiquidJournal (voir
 * `liquid-cta.css` pour la matière et les gestes).
 *
 * Un seul composant, deux formes : un `<button>` par défaut, un `<a>` dès que
 * `href` est fourni. Il porte lui-même :
 *   • son entrée en flou + translation (`data-shown` posé après la première
 *     image, pour que la transition se voie) ;
 *   • le suivi du curseur (`--mx` / `--my`) qui allume le halo et le liseré ;
 *   • le disque de flèche optionnel (`arrow`) ;
 *   • la variante calme sombre (`variant="quiet"`), sœur de la pilule verte.
 *
 * Ce qui est visuel Vit ici ; les couleurs viennent de `--tv-accent` / CTA.
 */
type Commun = {
  variant?: "primary" | "quiet";
  size?: "sm" | "md" | "lg";
  /** Le disque de flèche à droite du libellé. */
  arrow?: boolean;
  /** Retard d'entrée, en secondes (la lumière du balayage suit +0,3 s). */
  appearDelay?: number;
  /** Icône du disque si la flèche par défaut ne convient pas. */
  icon?: ReactNode;
  className?: string;
  children: ReactNode;
};

type PropsBouton = Commun &
  Omit<ButtonHTMLAttributes<HTMLButtonElement>, keyof Commun | "href"> & {
    href?: undefined;
  };

type PropsLien = Commun &
  Omit<AnchorHTMLAttributes<HTMLAnchorElement>, keyof Commun | "href"> & {
    href: string;
  };

export type LiquidCtaProps = PropsBouton | PropsLien;

/** La forme interne : les deux branches du type union partagent le même rendu. */
type Interne = Commun & {
  href?: string;
  style?: CSSProperties;
  disabled?: boolean;
  type?: "button" | "submit" | "reset";
  onClick?: (e: MouseEvent<HTMLElement>) => void;
  onPointerMove?: (e: ReactPointerEvent<HTMLElement>) => void;
  onPointerLeave?: (e: ReactPointerEvent<HTMLElement>) => void;
  [cle: string]: unknown;
};

type ElementRef = HTMLButtonElement | HTMLAnchorElement;

export const LiquidCta = forwardRef<ElementRef, LiquidCtaProps>(function LiquidCta(props, ref) {
  const {
    variant = "primary",
    size = "md",
    arrow = false,
    appearDelay = 0,
    icon,
    className,
    children,
    href,
    style,
    onPointerMove,
    onPointerLeave,
    ...reste
  } = props as Interne;

  const interne = useRef<ElementRef | null>(null);
  const [montre, setMontre] = useState(false);

  /* L'entrée part après la première image : sans ce délai, le navigateur
     peindrait déjà l'état final et la transition n'existerait pas. */
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setMontre(true);
      return;
    }
    let raf = requestAnimationFrame(() => {
      raf = requestAnimationFrame(() => setMontre(true));
    });
    return () => cancelAnimationFrame(raf);
  }, []);

  const poserRef = (el: ElementRef | null) => {
    interne.current = el;
    if (typeof ref === "function") ref(el);
    else if (ref) (ref as { current: ElementRef | null }).current = el;
  };

  const suivre = (e: ReactPointerEvent<HTMLElement>) => {
    const el = e.currentTarget;
    const r = el.getBoundingClientRect();
    el.style.setProperty("--mx", `${Math.round(e.clientX - r.left)}px`);
    el.style.setProperty("--my", `${Math.round(e.clientY - r.top)}px`);
    onPointerMove?.(e);
  };

  const quitter = (e: ReactPointerEvent<HTMLElement>) => {
    e.currentTarget.style.setProperty("--mx", "50%");
    e.currentTarget.style.setProperty("--my", "0%");
    onPointerLeave?.(e);
  };

  const classes = cn(
    "lj-cta",
    variant === "quiet" && "lj-cta--quiet",
    size === "lg" && "lj-cta--lg",
    size === "sm" && "lj-cta--sm",
    className,
  );

  const communs = {
    ref: poserRef as never,
    className: classes,
    "data-shown": montre ? "oui" : undefined,
    style: { "--appear-delay": `${appearDelay}s`, ...style } as CSSProperties,
    onPointerMove: suivre,
    onPointerLeave: quitter,
  };

  const contenu = (
    <>
      <span className="lj-cta-sweep" aria-hidden />
      <span className="lj-cta-label">
        {children}
        {arrow && (
          <span className="lj-cta-disc" aria-hidden>
            {icon ?? <ArrowRight />}
          </span>
        )}
      </span>
    </>
  );

  if (href !== undefined) {
    return (
      <a {...(reste as AnchorHTMLAttributes<HTMLAnchorElement>)} href={href} {...communs}>
        {contenu}
      </a>
    );
  }

  const { type, ...attributsBouton } = reste as ButtonHTMLAttributes<HTMLButtonElement>;
  return (
    <button type={type ?? "button"} {...attributsBouton} {...communs}>
      {contenu}
    </button>
  );
});
