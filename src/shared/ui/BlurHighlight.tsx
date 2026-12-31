import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useReducedMotion } from "motion/react";
import { cn } from "./cn";
import "./blur-highlight.css";

/**
 * BLUR HIGHLIGHT - adaptation locale du composant React Bits Pro.
 *
 * Le composant d'origine fait entrer un paragraphe du flou vers le net, puis
 * surligne les phrases clés. Ici il porte un passage surligné d'une note :
 * le texte s'éclaircit (flou → net), puis le fond se peint de gauche à droite
 * avec un léger décalage par phrase. Le paragraphe entier suit la même entrée
 * via `.tv-blurhl-para` sur le conteneur (`RichTextView`).
 *
 * L'animation ne part qu'une fois, quand le passage entre dans l'écran. En
 * mouvement réduit, le texte est net et surligné tout de suite.
 */
export function BlurHighlight({
  text,
  className,
  delay = 0,
}: {
  text: string;
  className?: string;
  /** Décalage du balayage, en secondes (pour échelonner plusieurs phrases). */
  delay?: number;
}) {
  const reduce = useReducedMotion() ?? false;
  const ref = useRef<HTMLElement | null>(null);
  const [on, setOn] = useState(false);

  useEffect(() => {
    if (reduce) {
      setOn(true);
      return;
    }
    const el = ref.current;
    if (!el) {
      setOn(true);
      return;
    }
    if (typeof IntersectionObserver === "undefined") {
      setOn(true);
      return;
    }
    let timer: ReturnType<typeof setTimeout> | null = null;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          // Un souffle après l'entrée du paragraphe : le flou se dissipe
          // d'abord, le surlignage se peint ensuite.
          timer = setTimeout(() => setOn(true), 240);
          io.disconnect();
        }
      },
      { threshold: 0.25 },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      if (timer) clearTimeout(timer);
    };
  }, [reduce]);

  return (
    <mark
      ref={ref}
      data-on={on ? "" : undefined}
      className={cn("tv-blurhl", className)}
      style={{ "--tv-blurhl-delay": `${delay}s` } as CSSProperties}
    >
      <span className="tv-blurhl-ink">{text}</span>
    </mark>
  );
}

export default BlurHighlight;
