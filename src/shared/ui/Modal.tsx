import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "./cn";
import { focusPlace, loopTarget, tabStops } from "./focusLoop";
import { acquireBodyScrollLock } from "./scrollLock";

/**
 * Modal — the single dialog primitive. Replaces the hand-rolled
 * `fixed inset-0` avec un z-index deviné overlays scattered across the app, each of which
 * re-implemented (or skipped) the accessibility plumbing.
 *
 * UN SEUL LANGAGE DE DIALOGUE (`.tv-dialog*` dans styles.css) : la même
 * carte centrée sur mobile comme sur bureau — plus de feuille qui surgit du
 * bas —, le même rayon, la même marge d'écran (safe areas comprises), le même
 * voile, la même entrée (fondu + léger glissement, 200 ms). Les appelants ne
 * passent que ce qui les distingue (largeur, hauteur, mise en page).
 *
 * Adds what the hand-rolled copies lacked: `Esc` to close, background
 * scroll-lock, `role="dialog"` + `aria-modal`, and a focusable panel.
 *
 * LE CLAVIER RESTE DANS LA FENÊTRE : Tab boucle sur ses contrôles, et le focus
 * revient à l'élément d'ouverture quand elle se ferme. Une liste ouverte
 * par-dessus garde son propre clavier (voir `focusLoop`).
 */

/** Les fenêtres ouvertes, de la première à la dernière. Seule celle du dessus
 *  répond au clavier : Échap sur une confirmation ne ferme pas le formulaire
 *  qui l'a demandée. */
const openPanels: HTMLElement[] = [];

export type ModalSize = "sm" | "md" | "lg";

const SIZE: Record<ModalSize, string> = {
  sm: "max-w-md",
  md: "max-w-2xl",
  lg: "max-w-4xl",
};

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  /** Optional convenience max-width. Omit and pass a max-width in `className`
   *  for exact control (used when migrating existing modals verbatim). */
  size?: ModalSize;
  /** Extra classes on the panel (max width/height, overflow, layout). */
  className?: string;
  /** Override the backdrop (e.g. a stronger dim/blur). Merged over the default. */
  backdropClassName?: string;
  /** Override the positioning wrapper (e.g. a different z-index or alignment). */
  wrapperClassName?: string;
  /** id of the title element, for `aria-labelledby`. */
  labelledBy?: string;
  /** Close when the backdrop is clicked (default true). */
  closeOnBackdrop?: boolean;
  /** Lock background scroll while open (default true). */
  lockScroll?: boolean;
  /** Move focus onto the panel on open (default true). Disable when a child
   *  input needs focus instead (e.g. the command palette). */
  focusPanel?: boolean;
  children: ReactNode;
}

export function Modal({
  open,
  onClose,
  size,
  className,
  backdropClassName,
  wrapperClassName,
  labelledBy,
  closeOnBackdrop = true,
  lockScroll = true,
  focusPanel = true,
  children,
}: ModalProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  // Lu par l'effet sans le relancer : beaucoup d'appelants recréent `onClose` à
  // chaque rendu, et un effet relancé pendant la saisie déplacerait le focus.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  // L'élément d'ouverture se lit AVANT le rendu : un `autoFocus` de la fenêtre a
  // déjà pris le focus quand l'effet s'exécute.
  const openerRef = useRef<Element | null>(null);
  const wasOpenRef = useRef(false);
  if (open !== wasOpenRef.current) {
    wasOpenRef.current = open;
    if (open && typeof document !== "undefined") openerRef.current = document.activeElement;
  }

  useEffect(() => {
    const panel = panelRef.current;
    if (!open || !panel) return;
    const opener = openerRef.current;
    openPanels.push(panel);
    const onKey = (e: KeyboardEvent) => {
      if (openPanels[openPanels.length - 1] !== panel) return;
      if (e.key === "Escape") onCloseRef.current();
      if (e.key !== "Tab" || e.defaultPrevented) return;
      const active = document.activeElement as HTMLElement | null;
      const target = loopTarget(tabStops(panel), active, focusPlace(panel, active), e.shiftKey);
      if (!target) return;
      e.preventDefault();
      target.focus();
    };
    document.addEventListener("keydown", onKey);
    const releaseScroll = lockScroll ? acquireBodyScrollLock() : () => {};
    if (focusPanel) panel.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      openPanels.splice(openPanels.indexOf(panel), 1);
      releaseScroll();
      // Rendre le focus, sauf s'il a déjà été placé ailleurs par l'action qui a
      // fermé la fenêtre.
      const active = document.activeElement;
      const lost = !active || active === document.body || panel.contains(active);
      if (lost && opener instanceof HTMLElement && opener.isConnected && opener !== document.body)
        opener.focus({ preventScroll: true });
    };
  }, [open, lockScroll, focusPanel]);

  if (!open) return null;

  // Render via portal so a `fixed` overlay is never trapped inside a parent
  // with `backdrop-filter`/`transform` (which creates a containing block for
  // fixed descendants — the sidebar's `backdrop-blur` trapped sub-account
  // modals on the left side of the screen). SSR returns null (client-only).
  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      className={cn(
        "tv-dialog-wrap fixed inset-0 z-[var(--tv-z-nav)] flex items-center justify-center",
        wrapperClassName,
      )}
    >
      <div
        className={cn("tv-dialog-backdrop absolute inset-0", backdropClassName)}
        onClick={closeOnBackdrop ? onClose : undefined}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        tabIndex={-1}
        className={cn(
          "tv-dialog glass-strong relative w-full outline-none",
          size && SIZE[size],
          className,
        )}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}
