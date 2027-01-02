import { useEffect, useRef, useState, type ReactNode } from "react";
import { ALL_NAV_PAGES } from "./navPages";

/**
 * Perceived-performance primitives.
 *
 * Two problems this file solves, both of which made TradeVault *feel* slow
 * without actually being slow:
 *
 *  1. THE SKELETON FLASH. Every page navigation rendered a full-page skeleton
 *     through `<Suspense>`. Since `pageModules` preloads the likely-next pages
 *     and the sidebar preloads on hover, the lazy chunk is usually already in
 *     memory and resolves in 20-80ms. The skeleton therefore appeared and
 *     disappeared inside a couple of frames - a grey strobe. A user reads that
 *     as "the app had to go and fetch something", which is the exact opposite
 *     of what happened. `DeferredFallback` shows nothing at all for the first
 *     `delay` ms; only a genuinely slow load ever gets a skeleton.
 *
 *  2. THE COLLAPSE. Rendering nothing while waiting would drop `<main>` to zero
 *     height, killing the scrollbar and shifting the whole shell. So "nothing"
 *     is a reserved box of the same height the content will occupy.
 */

/**
 * Renders `children` only if the wait outlasts `delay`.
 *
 * Mount it with `key={page}` so each navigation gets its own timer.
 *
 * @param delay ms of silence before the fallback is allowed to appear. 320ms is
 *   just past the threshold where a delay stops reading as "instant" and starts
 *   reading as "waiting" - below it a loader costs more than it explains.
 */
export function DeferredFallback({
  children,
  delay = 320,
  reserve = "min-h-[70vh]",
}: {
  children: ReactNode;
  delay?: number;
  /** Height to hold during the silent window. Match the content it stands in
   *  for: a full page reserves a viewport, an inline section reserves its own
   *  box. Getting this wrong is how a "no skeleton" fix reintroduces the very
   *  layout shift it was meant to remove. */
  reserve?: string;
}) {
  const [show, setShow] = useState(false);

  useEffect(() => {
    const id = window.setTimeout(() => setShow(true), delay);
    return () => window.clearTimeout(id);
  }, [delay]);

  if (!show) {
    // Reserved space, not emptiness: the scroll container keeps its height, so
    // the sidebar, the scrollbar and the mobile dock never move while we wait.
    return <div className={reserve} aria-hidden="true" />;
  }
  return <>{children}</>;
}

/**
 * PageTransition - the shell's one page-change animation.
 *
 * The wrapper element is deliberately **never remounted** (no `key={page}`):
 * remounting would throw away every page's scroll offset, filter state and
 * expanded rows, and would cost a full re-render on each navigation. Instead
 * the animation is restarted imperatively on the same DOM node - remove the
 * class, force a reflow, add it back - which is the only reliable way to replay
 * a CSS animation without touching React's tree.
 *
 * Bascule entre deux pages de la barre du haut : la nouvelle page glisse dans
 * le sens du déplacement de la pilule (droite si la pilule est à droite,
 * gauche sinon) avec un fin retour élastique (`tv-page-switch`, `TopAccount.css`),
 * en `transform` + `opacité` seulement - pas de capture d'écran, pas de flou,
 * pas de halo. Hors barre (réglages, compte), le geste par espace d'avant
 * (`.page-in`, `data-enter`) reste.
 */
/**
 * L'ARRIVÉE D'UNE PAGE CHANGE DE GESTE SELON L'ESPACE (2026-12-21).
 *
 * Un seul geste pour tout le site finit par ne plus se voir. Chaque famille
 * de pages a donc son arrivée, toujours en `transform` + `opacité`, ≤ 300 ms :
 *
 *   rise  - Dashboard, Jarvis : la page monte (le geste d'origine)
 *   slide - Journal, Calendrier, Bibliothèque, Setups manqués : elle glisse de la gauche
 *   zoom  - Analytics, Erreurs, Rapports, Monte-Carlo, Saisonnalité : elle se pose
 *   drop  - Checklist, Plan, Objectifs, News, Calculateur : elle descend
 *   fade  - Réglages, compte : fondu seul
 *
 * Les pages dont les blocs portent déjà `.dash-arrive` reçoivent le geste sur
 * ces blocs (le voile ne fait que fondre, jamais deux voyages superposés).
 */
export type PageEnter = "rise" | "slide" | "zoom" | "drop" | "fade";

const ENTER_BY_PAGE: Record<string, PageEnter> = {
  dashboard: "rise",
  jarvis: "rise",
  journal: "slide",
  calendar: "slide",
  library: "slide",
  missed: "slide",
  analytics: "zoom",
  mistakes: "zoom",
  reports: "zoom",
  montecarlo: "zoom",
  seasonality: "zoom",
  checklist: "drop",
  tradingplan: "drop",
  goals: "drop",
  news: "drop",
  calculator: "drop",
  settings: "fade",
  profile: "fade",
  appearance: "fade",
  subscription: "fade",
  accounts: "fade",
  brokers: "fade",
  platforms: "fade",
  onboarding: "fade",
};

/** Pages dont les blocs portent `.dash-arrive` (le geste vit sur les blocs). */
const BLOCK_PAGES = new Set([
  "dashboard",
  "jarvis",
  "journal",
  "library",
  "analytics",
  "mistakes",
  "montecarlo",
  "seasonality",
  "settings",
  "subscription",
  "checklist",
]);

export function PageTransition({ page, children }: { page: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  const previous = useRef<string>(page);
  const [veil, setVeil] = useState(0);

  useEffect(() => {
    // No entrance on the very first paint: on a cold load (F5) the content must
    // be there instantly. The transition exists to connect two views, and on the
    // first view there is nothing to connect from.
    if (first.current) {
      first.current = false;
      previous.current = page;
      return;
    }
    const el = ref.current;
    if (!el) return;
    // Bascule entre deux pages de la barre (pilule du haut) : la nouvelle page
    // glisse dans le sens du déplacement (droite si la pilule est à droite,
    // gauche sinon), avec un fin retour élastique. C'est un geste interne à la
    // zone de contenu : transform + opacité seulement, aucune capture d'écran,
    // aucun flou, aucun halo. Hors barre (réglages, compte), le geste par
    // espace d'avant (`.page-in`) reste.
    const from = ALL_NAV_PAGES.indexOf(previous.current as (typeof ALL_NAV_PAGES)[number]);
    const to = ALL_NAV_PAGES.indexOf(page as (typeof ALL_NAV_PAGES)[number]);
    previous.current = page;
    if (from >= 0 && to >= 0 && from !== to) {
      el.classList.remove("page-in", "tv-page-switch");
      el.dataset.navDir = to < from ? "prev" : "next";
      void el.offsetWidth;
      el.classList.add("tv-page-switch");
      return;
    }
    el.classList.remove("tv-page-switch");
    delete el.dataset.navDir;
    el.classList.remove("page-in");
    // Reading a layout property flushes the style change, so re-adding the class
    // is seen by the browser as a new animation rather than a no-op.
    void el.offsetWidth;
    el.classList.add("page-in");
    // Un voile par navigation : la clé force un nouveau nœud, donc une nouvelle
    // animation, sans jamais remonter la page elle-même.
    setVeil((n) => n + 1);
  }, [page]);

  return (
    <>
      <div
        ref={ref}
        data-enter={ENTER_BY_PAGE[page] ?? "fade"}
        data-enter-scope={BLOCK_PAGES.has(page) ? "blocks" : "page"}
      >
        {children}
      </div>
      {veil > 0 && <span key={veil} className="tv-page-veil" aria-hidden="true" />}
    </>
  );
}

/**
 * PageLoader - ce qu'on voit quand une page tarde VRAIMENT (plus de 320 ms).
 *
 * Il remplace les squelettes de page (décision du propriétaire, 2026-11-15 :
 * « pas de chargement squelette, des pages en un temps »). Un squelette peint
 * une fausse page grise, puis la vraie par-dessus : deux temps, à chaque fois.
 * Ici, rien pendant 320 ms - la place est réservée, rien ne bouge - puis, si
 * l'attente dure, un seul anneau menthe qui tourne au centre, en fondu. La
 * page arrive ensuite d'un seul geste (`.page-in`).
 */
export function PageLoader({ delay = 320 }: { delay?: number }) {
  return (
    <DeferredFallback delay={delay}>
      <div className="tv-page-loader" role="status" aria-busy="true">
        <span className="tv-page-loader-ring" aria-hidden="true" />
      </div>
    </DeferredFallback>
  );
}
