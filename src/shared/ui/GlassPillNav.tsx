import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { cn } from "./cn";

export interface GlassPillItem {
  id: string;
  label: string;
  /** Vrai lien : rendu en `<a href>`. Sinon un `<button>`. */
  href?: string;
  active?: boolean;
  onSelect?: () => void;
  onPointerEnter?: () => void;
  onPointerLeave?: () => void;
  onFocus?: () => void;
}

interface GlassPillNavProps {
  items: readonly GlassPillItem[];
  ariaLabel: string;
  className?: string;
}

/**
 * La navigation en capsule de verre, façon Orbita : une face floutée, une
 * pastille claire qui glisse sous le lien survolé, et des liens calmes qui
 * s'éclaircissent au passage. Un seul composant pour la vitrine, les pages
 * publiques et la barre du haut de l'application : la même matière partout.
 */
export function GlassPillNav({ items, ariaLabel, className }: GlassPillNavProps) {
  const navRef = useRef<HTMLElement>(null);
  const dropRef = useRef<HTMLSpanElement>(null);
  const [moved, setMoved] = useState(false);

  const place = useCallback((el: HTMLElement | null) => {
    const nav = navRef.current;
    const drop = dropRef.current;
    if (!nav || !drop) return;
    if (!el) {
      drop.style.opacity = "0";
      return;
    }
    const navRect = nav.getBoundingClientRect();
    const rect = el.getBoundingClientRect();
    drop.style.width = `${rect.width}px`;
    drop.style.transform = `translateX(${rect.left - navRect.left}px)`;
    drop.style.opacity = "1";
  }, []);

  const activeId = items.find((i) => i.active)?.id ?? null;

  const placeActive = useCallback(() => {
    const nav = navRef.current;
    if (!nav) return;
    const target =
      (activeId ? nav.querySelector<HTMLElement>(`[data-pill="${activeId}"]`) : null) ?? null;
    place(target);
  }, [activeId, place]);

  useLayoutEffect(() => {
    placeActive();
  }, [placeActive, items.length]);

  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const onResize = () => placeActive();
    const ro = new ResizeObserver(onResize);
    ro.observe(nav);
    window.addEventListener("resize", onResize);
    // Les polices arrivent après le premier rendu : la largeur du lien actif
    // change alors sans redimensionner la barre.
    const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
    void fonts?.ready?.then(onResize).catch(() => {});
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", onResize);
    };
  }, [placeActive]);

  const onPointerMove = (e: ReactPointerEvent<HTMLElement>) => {
    const target = e.target;
    if (!(target instanceof Element)) return;
    const item = target.closest<HTMLElement>("[data-pill]");
    if (!item) return;
    place(item);
    setMoved(true);
  };

  const onPointerLeave = () => {
    setMoved(false);
    placeActive();
  };

  return (
    <nav
      ref={navRef}
      className={cn("glass-pill inline-flex", className)}
      aria-label={ariaLabel}
      data-moved={moved ? "oui" : undefined}
      onPointerMove={onPointerMove}
      onPointerLeave={onPointerLeave}
    >
      <span aria-hidden="true" className="glass-pill-face" />
      <span aria-hidden="true" ref={dropRef} className="glass-pill-drop" />
      {items.map((item) => {
        const cls = cn("glass-pill-item", item.active && "glass-pill-item-on");
        if (item.href) {
          return (
            <a
              key={item.id}
              href={item.href}
              data-pill={item.id}
              aria-current={item.active ? "page" : undefined}
              className={cls}
              onPointerEnter={item.onPointerEnter}
              onPointerLeave={item.onPointerLeave}
              onFocus={item.onFocus}
            >
              {item.label}
            </a>
          );
        }
        return (
          <button
            key={item.id}
            type="button"
            data-pill={item.id}
            aria-current={item.active ? "page" : undefined}
            className={cls}
            onClick={item.onSelect}
            onPointerEnter={item.onPointerEnter}
            onPointerLeave={item.onPointerLeave}
            onFocus={item.onFocus}
          >
            {item.label}
          </button>
        );
      })}
    </nav>
  );
}
