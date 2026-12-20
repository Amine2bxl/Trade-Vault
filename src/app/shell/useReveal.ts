import { useEffect, type RefObject } from "react";

/**
 * L'APPARITION AU DÉFILEMENT (D-024) — le geste d'Orbita, sur la cascade
 * existante.
 *
 * Chaque bloc de l'app entre déjà avec `lu-rise` (`.animate-fade-in-up`),
 * mais tous jouaient au montage : ce qui était sous la ligne de flottaison
 * montait dans le vide, et le trader arrivait sur des blocs déjà posés.
 * Ici, un bloc armé attend (animation en pause, état de départ) d'entrer à
 * l'écran ; la cascade `stagger-N` est conservée, elle part à l'arrivée.
 *
 * Un seul `IntersectionObserver` pour toute la fenêtre de contenu, un
 * `MutationObserver` pour les blocs montés plus tard (changement de page,
 * morceaux paresseux). Rien sans `IntersectionObserver` ni sous
 * `prefers-reduced-motion` : le contenu reste visible sans JavaScript.
 */
const SELECTOR = ".animate-fade-in-up";
const ARMED = "data-lu-armed";

export function useReveal(rootRef: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const root = rootRef.current;
    if (!root || typeof IntersectionObserver === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.classList.add("lu-in");
          io.unobserve(entry.target);
        }
      },
      { root, rootMargin: "0px 0px -4% 0px" },
    );

    const arm = (node: Element) => {
      if (node.hasAttribute(ARMED)) return;
      node.setAttribute(ARMED, "");
      io.observe(node);
    };
    const scan = (node: Element) => {
      if (node.matches(SELECTOR)) arm(node);
      node.querySelectorAll(SELECTOR).forEach(arm);
    };

    document.documentElement.classList.add("lu-reveal");
    scan(root);
    const mo = new MutationObserver((mutations) => {
      for (const m of mutations) {
        m.addedNodes.forEach((n) => {
          if (n.nodeType === 1) scan(n as Element);
        });
      }
    });
    mo.observe(root, { childList: true, subtree: true });

    return () => {
      io.disconnect();
      mo.disconnect();
      document.documentElement.classList.remove("lu-reveal");
    };
  }, [rootRef]);
}
