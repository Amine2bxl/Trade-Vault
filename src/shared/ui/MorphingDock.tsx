import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ChevronDown, X, ChevronUp } from "@/shared/ui/icons";
import { cn } from "./cn";

/**
 * LE DOCK QUI SE MORPHE — adaptation TradeVault du « Morphing Dock » React Bits
 * Pro (D-064).
 *
 * Une rangée d'icônes en haut à droite de la barre. Cliquer un bouton ouvre
 * son panneau SOUS le dock : la coque s'élargit et s'allonge par ressort
 * (`stiffness` / `damping`, masse 0.9), l'icône choisie voyage jusque dans
 * l'en-tête du panneau et laisse un chevron pour replier, les autres panneaux
 * restent montés pour garder leur état et entrent/sortent en fondu + flou +
 * léger glissement. Re-cliquer, Échap ou cliquer dehors referme.
 *
 * Différences avec la démo d'origine : la barre d'icônes est EN HAUT (le
 * panneau s'ouvre vers le bas), la coque est ancrée à droite pour vivre dans
 * la navbar, et les couleurs viennent des jetons TradeVault.
 */
export interface MorphingDockItem {
  id: string;
  /** Nom accessible et titre du panneau. */
  label: string;
  icon: ReactNode;
  content: ReactNode;
  /** Largeur propre du panneau (sinon `panelWidth`). */
  width?: number;
  /** Pastille d'accent sur l'icône (non lue, etc.). */
  badge?: boolean | number | string;
}

export interface MorphingDockProps {
  items: readonly MorphingDockItem[];
  value?: string | null;
  defaultValue?: string | null;
  onValueChange?: (id: string | null) => void;
  panelWidth?: number;
  maxPanelHeight?: number;
  buttonSize?: number;
  gap?: number;
  radius?: number;
  stiffness?: number;
  damping?: number;
  blur?: number;
  swapIcon?: boolean;
  tooltips?: boolean;
  closeOnOutsideClick?: boolean;
  ariaLabel?: string;
  className?: string;
  style?: CSSProperties;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function MorphingDock({
  items,
  value,
  defaultValue = null,
  onValueChange,
  panelWidth = 370,
  maxPanelHeight = 440,
  buttonSize = 34,
  gap = 6,
  radius = 26,
  stiffness = 380,
  damping = 34,
  blur = 7,
  swapIcon = true,
  tooltips = true,
  closeOnOutsideClick = true,
  ariaLabel = "Dock",
  className,
  style,
}: MorphingDockProps) {
  const uid = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const buttonsRef = useRef<(HTMLButtonElement | null)[]>([]);
  const panelRef = useRef<HTMLDivElement>(null);
  const [inner, setInner] = useState<string | null>(defaultValue);
  const [hovered, setHovered] = useState<string | null>(null);
  const [viewportW, setViewportW] = useState(1440);
  const [viewportH, setViewportH] = useState(900);
  const [contentH, setContentH] = useState(0);
  const [focused, setFocused] = useState<string | null>(null);
  const reduced = useReducedMotion() ?? false;

  const controlled = value !== undefined;
  const activeId = controlled ? value : inner;
  const activeIndex = items.findIndex((it) => it.id === activeId);
  const active = items[activeIndex];
  const empty = items.length === 0;
  const count = Math.max(1, items.length);

  useEffect(() => {
    const measure = () => {
      setViewportW(window.innerWidth);
      setViewportH(window.innerHeight);
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  // La boîte d'icônes tient dans la largeur visible (mobile compris).
  const available = Math.max(16, viewportW - 24);
  const btn = clamp(buttonSize, 28, 68);
  const toolbarH = btn + 8;
  const toolbarW = Math.min(
    Math.max(available, 16),
    count * btn + (count - 1) * Math.max(0, gap) + 16,
  );
  const buttonW = clamp((toolbarW - 16) / count, 0, btn);
  const gapW = count === 1 ? 0 : (toolbarW - 16 - buttonW) / (count - 1);
  const panelW = Math.min(available, Math.max(toolbarW, active?.width ?? panelWidth));
  const frameW = active ? panelW : toolbarW;
  const measuredH = active ? contentH : 0;
  const radiusClamped = clamp(radius, 12, 46);
  const spring = reduced
    ? { duration: 0 }
    : { type: "spring" as const, stiffness, damping, mass: 0.9 };
  const roving = items.find((it) => it.id === focused) ?? active ?? items[0];
  const maxH = Math.min(maxPanelHeight, Math.max(160, viewportH - 74));

  const setActive = useCallback(
    (next: string | null) => {
      setHovered(null);
      if (!controlled) setInner(next);
      onValueChange?.(next);
    },
    [controlled, onValueChange],
  );

  const closeAndFocus = useCallback(() => {
    buttonsRef.current[activeIndex]?.focus({ preventScroll: true });
    setActive(null);
  }, [activeIndex, setActive]);

  // Mesure du panneau actif : la coque prend la hauteur réelle du contenu.
  useLayoutEffect(() => {
    const el = panelRef.current;
    if (!el) return;
    const measure = () => setContentH(el.offsetHeight);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [activeId, panelW, maxH]);

  // Clic en dehors : le dock se replie.
  useEffect(() => {
    if (!active || !closeOnOutsideClick) return;
    const onDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setActive(null);
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [active, closeOnOutsideClick, setActive]);

  const vars = {
    "--md-frame": "var(--tv-plate-2)",
    "--md-panel": "var(--tv-plate-0)",
    "--md-ink": "var(--tv-text-primary)",
    "--md-faint": "var(--tv-text-secondary)",
    "--md-wash": "rgb(255 255 255 / 0.085)",
    "--md-accent": "var(--tv-highlight)",
    "--md-icon": `${Math.round(btn * 0.56)}px`,
    "--md-radius": `${Math.max(6, radiusClamped - 5)}px`,
    "--md-shadow":
      "inset 0 1px 0 rgb(255 255 255 / 0.08), 0 0 0 1px rgb(255 255 255 / 0.09), 0 18px 40px -12px rgb(0 0 0 / 0.7), 0 40px 80px -24px rgb(0 0 0 / 0.6)",
    ...style,
  } as CSSProperties;

  if (empty) return null;

  return (
    <div
      ref={rootRef}
      style={{
        ...vars,
        width: toolbarW,
        height: toolbarH,
      }}
      className={cn("tv-dock-root", className)}
    >
      <motion.div
        ref={frameRef}
        className="tv-dock-frame"
        initial={false}
        animate={{
          width: frameW,
          height: toolbarH + measuredH + (active ? 5 : 0),
          borderRadius: active ? radiusClamped : Math.min(toolbarH / 2, radiusClamped),
        }}
        transition={spring}
        onKeyDown={(event) => {
          if (event.key === "Escape" && active && !event.defaultPrevented) {
            event.preventDefault();
            event.stopPropagation();
            closeAndFocus();
          }
        }}
      >
        <div
          role="toolbar"
          aria-label={ariaLabel}
          className="tv-dock-toolbar"
          style={{ height: toolbarH, width: toolbarW }}
        >
          {items.map((item, index) => {
            const isActive = index === activeIndex;
            const travels = isActive && swapIcon;
            const badge = item.badge;
            return (
              <button
                key={item.id}
                ref={(el) => {
                  buttonsRef.current[index] = el;
                }}
                type="button"
                className="tv-dock-btn"
                style={{
                  width: buttonW,
                  height: btn,
                  borderRadius: Math.min(buttonW / 2, radiusClamped - 6),
                }}
                tabIndex={item.id === roving?.id ? 0 : -1}
                aria-label={item.label}
                aria-controls={`${uid}-${index}`}
                aria-expanded={isActive}
                onClick={() => setActive(isActive ? null : item.id)}
                onKeyDown={(event) => {
                  const next = (
                    {
                      ArrowRight: (index + 1) % count,
                      ArrowLeft: (index + count - 1) % count,
                      Home: 0,
                      End: count - 1,
                    } as Record<string, number>
                  )[event.key];
                  if (next !== undefined) {
                    event.preventDefault();
                    buttonsRef.current[next]?.focus({ preventScroll: true });
                  }
                }}
                onFocus={(event) => {
                  setFocused(item.id);
                  if (event.currentTarget.matches(":focus-visible")) setHovered(item.id);
                }}
                onBlur={() => {
                  setFocused(null);
                  setHovered((h) => (h === item.id ? null : h));
                }}
                onPointerEnter={(event) => {
                  if (event.pointerType === "mouse") setHovered(item.id);
                }}
                onPointerLeave={() => setHovered((h) => (h === item.id ? null : h))}
              >
                {/* La pastille du bouton actif, avec le chevron de repli. */}
                <motion.span
                  className="tv-dock-pill"
                  initial={false}
                  animate={{ scale: isActive ? 1 : 0.6, opacity: isActive ? 1 : 0 }}
                  transition={spring}
                  aria-hidden
                >
                  {swapIcon && <ChevronUp size={16} strokeWidth={2.2} />}
                </motion.span>
                {/* L'icône : elle voyage dans l'en-tête du panneau ouvert. */}
                <motion.span
                  className="tv-dock-icon"
                  aria-hidden
                  style={{ zIndex: travels ? 3 : 2 }}
                  initial={false}
                  animate={{
                    x: travels ? -frameW / 2 + 5 + 29 - (index - (count - 1) / 2) * gapW : 0,
                    y: travels ? toolbarH / 2 + 28 : 0,
                    scale: travels ? 0.85 : reduced || hovered !== item.id ? 1 : 1.1,
                  }}
                  transition={spring}
                >
                  {item.icon}
                  {badge ? (
                    <span className="tv-dock-badge">
                      {typeof badge === "string" || typeof badge === "number" ? badge : null}
                    </span>
                  ) : null}
                </motion.span>
                {/* L'étiquette au survol / focus quand le dock est fermé. */}
                <AnimatePresence>
                  {tooltips && !active && hovered === item.id && (
                    <motion.span
                      aria-hidden
                      className="tv-dock-tip"
                      initial={reduced ? false : { opacity: 0, y: -4, scale: 0.92 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -3, scale: 0.94 }}
                      transition={{ duration: reduced ? 0 : 0.14 }}
                    >
                      {item.label}
                    </motion.span>
                  )}
                </AnimatePresence>
              </button>
            );
          })}
        </div>

        {/* Le panneau : sous le dock, largeur et hauteur morphées par ressort. */}
        <div className="tv-dock-panels" style={{ inset: `${toolbarH}px 5px 5px` }}>
          {items.map((item, index) => {
            const isActive = index === activeIndex;
            return (
              <motion.div
                key={item.id}
                id={`${uid}-${index}`}
                role="region"
                aria-label={item.label}
                inert={!isActive}
                aria-hidden={!isActive}
                className="tv-dock-region"
                initial={false}
                animate={{
                  opacity: isActive ? 1 : 0,
                  y: reduced ? 0 : isActive ? 0 : -14,
                  scale: reduced || isActive ? 1 : 0.96,
                  filter: isActive || reduced ? "blur(0px)" : `blur(${blur}px)`,
                  visibility: isActive ? "visible" : "hidden",
                }}
                transition={{
                  duration: reduced ? 0 : isActive ? 0.28 : 0.15,
                  ease: [0.22, 1, 0.36, 1],
                  delay: reduced || !isActive ? 0 : 0.05,
                }}
                style={{
                  zIndex: isActive ? 1 : 0,
                  pointerEvents: isActive ? "auto" : "none",
                }}
              >
                <div
                  ref={isActive ? panelRef : undefined}
                  className="tv-dock-panel"
                  style={{
                    width: Math.min(available, Math.max(toolbarW, item.width ?? panelWidth)) - 10,
                    maxHeight: maxH,
                  }}
                >
                  <div className="tv-dock-panel-head">
                    {!swapIcon && (
                      <span className="tv-dock-panel-icon" aria-hidden>
                        <span className="tv-dock-icon tv-dock-icon-static">{item.icon}</span>
                      </span>
                    )}
                    <span className="tv-dock-panel-title">{item.label}</span>
                    <button
                      type="button"
                      className="tv-dock-close"
                      aria-label="Fermer le panneau"
                      onClick={closeAndFocus}
                    >
                      <X size={15} strokeWidth={2.25} />
                    </button>
                  </div>
                  <div className="tv-dock-panel-scroll">{item.content}</div>
                </div>
              </motion.div>
            );
          })}
        </div>
      </motion.div>
    </div>
  );
}

export default MorphingDock;
