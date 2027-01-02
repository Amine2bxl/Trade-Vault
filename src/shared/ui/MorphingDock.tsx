import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ChevronUp, X } from "@/shared/ui/icons";
import { cn } from "./cn";

/**
 * LE DOCK QUI SE MORPHE - adaptation TradeVault du « Morphing Dock » React Bits
 * Pro (D-064, refait D-067 à partir de la démo de base : shella graphite en
 * pilule, panneau encastré dans la coque, icône qui voyage dans l'en-tête,
 * chevron à sa place, ressort stiffness 380 / damping 34).
 *
 * Dans l'app, le dock vit dans la barre du haut, juste avant le CTA « Add
 * trade » : même hauteur (30 px), même matière graphite, même rayon de pilule.
 * Le panneau s'ouvre vers le BAS pour ne jamais recouvrir la barre.
 */
export interface MorphingDockItem {
  id: string;
  /** Nom accessible et titre du panneau. */
  label: string;
  icon: ReactNode;
  content: ReactNode;
  /** Largeur propre du panneau (sinon `panelWidth`). */
  width?: number;
  /** Pastille d'accent sur l'icône (non lue, lecture en cours…). */
  badge?: boolean | number | string;
  /** Classe d'état du bouton (ex. lecture en cours). */
  buttonClassName?: string;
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
  /** Rayon de la coque fermée (9 = même forme que le CTA « Add trade »). */
  restRadius?: number;
  stiffness?: number;
  damping?: number;
  blur?: number;
  swapIcon?: boolean;
  tooltips?: boolean;
  closeOnOutsideClick?: boolean;
  /** Sous cette largeur, le dock ouvert descend sous la barre du haut. */
  avoidNavbarBelowWidth?: number;
  ariaLabel?: string;
  className?: string;
  style?: CSSProperties;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/* Géométrie partagée entre le ressort de la coque et le voyage de l'icône. */
const PAD_X = 6;
const PAD_Y = 3;
const PANEL_INSET = 4;
const HEADER_H = 46;
const HEADER_ICON_X = 27;

export function MorphingDock({
  items,
  value,
  defaultValue = null,
  onValueChange,
  panelWidth = 370,
  maxPanelHeight = 450,
  buttonSize = 24,
  gap = 2,
  radius = 18,
  restRadius = 15,
  stiffness = 380,
  damping = 34,
  blur = 7,
  swapIcon = true,
  tooltips = true,
  closeOnOutsideClick = true,
  avoidNavbarBelowWidth = 1280,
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
  const [navOffset, setNavOffset] = useState(0);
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
      // Distance à appliquer pour poser le dock OUVERT juste sous la barre du
      // haut (mobile et largeurs intermédiaires) : la navbar reste visible.
      const root = rootRef.current;
      const nav = root?.closest(".top-nav");
      if (root && nav) {
        const r = root.getBoundingClientRect();
        const n = nav.getBoundingClientRect();
        setNavOffset(Math.max(0, Math.round(n.bottom - r.top + 4)));
      } else setNavOffset(0);
    };
    measure();
    window.addEventListener("resize", measure);
    window.addEventListener("orientationchange", measure);
    return () => {
      window.removeEventListener("resize", measure);
      window.removeEventListener("orientationchange", measure);
    };
  }, []);

  // La boîte d'icônes tient dans la largeur visible (mobile compris).
  const available = Math.max(16, viewportW - 24);
  const btn = clamp(buttonSize, 22, 68);
  const toolbarH = btn + PAD_Y * 2;
  const toolbarW = Math.min(
    Math.max(available, 16),
    count * btn + (count - 1) * Math.max(0, gap) + PAD_X * 2,
  );
  const buttonW = clamp((toolbarW - PAD_X * 2) / count, 0, btn);
  const gapW = count === 1 ? 0 : (toolbarW - PAD_X * 2 - buttonW) / (count - 1);
  const panelW = Math.min(available - 8, Math.max(toolbarW, active?.width ?? panelWidth));
  const frameW = active ? panelW : toolbarW;
  const measuredH = active ? contentH : 0;
  const radiusClamped = clamp(radius, 12, 46);
  const spring = reduced
    ? { duration: 0 }
    : { type: "spring" as const, stiffness, damping, mass: 0.9 };
  // L'icône de l'onglet ouvert et sa pastille ont leur propre ressort, un peu
  // moins amorti : elles ondulent doucement au lieu de suivre la coque au
  // millimètre. Rien n'est codé en dur, la durée sort de la physique.
  const iconSpring = reduced
    ? { duration: 0 }
    : { type: "spring" as const, stiffness: 420, damping: 21, mass: 0.7 };
  const pillSpring = reduced
    ? { duration: 0 }
    : { type: "spring" as const, stiffness: 520, damping: 18, mass: 0.6 };
  const roving = items.find((it) => it.id === focused) ?? active ?? items[0];
  const compact = viewportW < avoidNavbarBelowWidth;
  const dropY = active && compact ? navOffset : 0;
  const maxH = Math.min(maxPanelHeight, Math.max(150, viewportH - (compact ? 104 : 66)));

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
    "--md-icon": `${Math.round(btn * 0.58)}px`,
    "--md-radius": `${Math.max(6, radiusClamped - PANEL_INSET - 1)}px`,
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
          height: toolbarH + measuredH + (active ? PANEL_INSET : 0),
          borderRadius: active ? radiusClamped : restRadius,
          y: dropY,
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
          style={{ height: toolbarH, width: toolbarW, padding: `0 ${PAD_X}px` }}
        >
          {items.map((item, index) => {
            const isActive = index === activeIndex;
            const travels = isActive && swapIcon;
            const badge = item.badge;
            // La barre d'icônes reste collée au bord DROIT de la coque (voir
            // `.tv-dock-toolbar`) : les onglets fermés ne bougent jamais.
            // `gapW` est l'écart entre deux CENTRES de bouton (justify-between).
            const slotCenterX = frameW - toolbarW + PAD_X + buttonW / 2 + index * gapW;
            // L'onglet ouvert se déplie vers la droite : son icône rejoint
            // l'en-tête du panneau, à droite.
            const headerIconX = frameW - PANEL_INSET - HEADER_ICON_X;
            const travelX = headerIconX - slotCenterX;
            const travelY = toolbarH / 2 + HEADER_H / 2;
            return (
              <button
                key={item.id}
                ref={(el) => {
                  buttonsRef.current[index] = el;
                }}
                type="button"
                className={cn("tv-dock-btn", item.buttonClassName)}
                style={{
                  width: buttonW,
                  height: btn,
                  borderRadius: Math.min(buttonW / 2, radiusClamped - 5),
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
                  animate={{
                    scale: isActive ? 1 : 0.55,
                    scaleX: isActive ? 1 : 0.82,
                    opacity: isActive ? 1 : 0,
                  }}
                  transition={pillSpring}
                  style={{ transformOrigin: "left center" }}
                  aria-hidden
                >
                  {swapIcon && <ChevronUp size={14} strokeWidth={2.4} />}
                </motion.span>
                {/* L'icône : elle voyage dans l'en-tête du panneau ouvert. */}
                <motion.span
                  className="tv-dock-icon"
                  aria-hidden
                  style={{ zIndex: travels ? 3 : 2 }}
                  initial={false}
                  animate={{
                    x: travels ? travelX : 0,
                    y: travels ? travelY : 0,
                    scale: travels ? 0.82 : reduced || hovered !== item.id ? 1 : 1.12,
                  }}
                  transition={iconSpring}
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
                      initial={reduced ? false : { opacity: 0, y: -3, scale: 0.94 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -2, scale: 0.95 }}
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

        {/* Le panneau encastré : sous le dock, largeur et hauteur morphées. */}
        <div
          className="tv-dock-panels"
          style={{ inset: `${toolbarH}px ${PANEL_INSET}px ${PANEL_INSET}px` }}
        >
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
                  y: reduced ? 0 : isActive ? 0 : -10,
                  scale: reduced || isActive ? 1 : 0.97,
                  filter: isActive || reduced ? "blur(0px)" : `blur(${blur}px)`,
                  visibility: isActive ? "visible" : "hidden",
                }}
                transition={{
                  duration: reduced ? 0 : isActive ? 0.26 : 0.15,
                  ease: [0.22, 1, 0.36, 1],
                  delay: reduced || !isActive ? 0 : 0.04,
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
                    width:
                      Math.min(available - 8, Math.max(toolbarW, item.width ?? panelWidth)) -
                      PANEL_INSET * 2 -
                      2,
                    maxHeight: maxH,
                  }}
                >
                  <div className="tv-dock-panel-head" style={{ height: HEADER_H }}>
                    <button
                      type="button"
                      className="tv-dock-close"
                      aria-label="Fermer le panneau"
                      onClick={closeAndFocus}
                    >
                      <X size={13} strokeWidth={2.3} />
                    </button>
                    <span className="tv-dock-panel-title">{item.label}</span>
                    {!swapIcon && (
                      <span className="tv-dock-panel-icon" aria-hidden>
                        <span className="tv-dock-icon tv-dock-icon-static">{item.icon}</span>
                      </span>
                    )}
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
