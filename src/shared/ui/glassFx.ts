import { useEffect } from "react";

/**
 * LUNEA — la lumière du verre suit le curseur.
 *
 * Un seul écouteur délégué sur `document` écrit `--lg-x` / `--lg-y` (en px)
 * sur la surface glass la plus proche : la feuille `liquid-glass.css` s'en
 * sert pour le reflet spéculaire et le liseré réfracté des cartes, boutons,
 * barre du haut et onglets. Aucun composant à modifier côté appelants.
 */
const TARGET = [
  ".glass",
  ".glass-strong",
  ".stat-card",
  ".stat-card-elevated",
  ".panel",
  ".dash-panel",
  ".dash-kpi",
  ".macro-panel",
  ".ff-table",
  ".ff-next",
  ".ff-week",
  ".card-premium",
  ".tv-subnav",
  ".tv-subnav-item",
  ".section-tab",
  ".macro-region",
  ".btn-primary",
  ".btn-ghost",
  ".btn-fill",
  ".btn-accent",
  ".btn-subtle",
  ".btn-danger",
  ".top-nav-dock",
  ".top-nav-dock-item",
  ".top-nav-tool",
  ".top-nav-brand",
  ".top-nav-scope",
  ".top-nav-cta",
].join(",");

export function useGlassFx(): void {
  useEffect(() => {
    if (typeof document === "undefined") return;
    let raf = 0;
    let last: PointerEvent | null = null;

    const apply = () => {
      raf = 0;
      const e = last;
      if (!e) return;
      const target = e.target;
      if (!(target instanceof Element)) return;
      const el = target.closest<HTMLElement>(TARGET);
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      el.style.setProperty("--lg-x", `${x.toFixed(1)}px`);
      el.style.setProperty("--lg-y", `${y.toFixed(1)}px`);
      el.style.setProperty("--lg-px", `${(x / rect.width).toFixed(3)}`);
      el.style.setProperty("--lg-py", `${(y / rect.height).toFixed(3)}`);
    };

    const onMove = (e: PointerEvent) => {
      last = e;
      if (!raf) raf = requestAnimationFrame(apply);
    };
    document.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      document.removeEventListener("pointermove", onMove);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);
}
