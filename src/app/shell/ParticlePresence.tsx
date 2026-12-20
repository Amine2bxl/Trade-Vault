import { Suspense, lazy, useEffect, useState, useSyncExternalStore } from "react";
import type { BustMode } from "@/shared/ui/particle/ParticleAgent";
import type { Page } from "@/app/types";

/**
 * LA PRÉSENCE — le personnage en particules, posé dans le fond de l'app.
 *
 * Il habite le bord droit de chaque page, derrière le contenu (les blocs n'ont
 * plus de plaque : il se devine à travers). Il est VIVANT sans rien demander :
 *   • sa tête suit le curseur partout dans la fenêtre ;
 *   • chaque clic envoie un anneau de lumière dans son torse ;
 *   • à chaque changement de page, il prend un geste propre à l'écran
 *     (il écrit sur le Journal, écoute sur Préparation, analyse sur
 *     Analyses…), puis revient à sa respiration.
 *
 * Il n'affiche RIEN qui ressemble à une information : aucun mode ne « dit »
 * quelque chose sur le trader — ce sont des gestes d'accompagnement.
 *
 * Absent là où un personnage existe déjà (Jarvis, la carte des erreurs) et
 * sous 1024 px (CSS) : sur téléphone, la place va au contenu.
 */

const ParticleAgent = lazy(() => import("@/shared/ui/particle/ParticleAgent"));

/** Le geste de chaque écran, tenu quelques secondes à l'arrivée. */
const GESTURE: Partial<Record<Page, BustMode>> = {
  dashboard: "understanding",
  journal: "writing",
  checklist: "listening",
  calendar: "review",
  library: "review",
  analytics: "analyse",
  missed: "revising",
  news: "understanding",
  reports: "analyse",
  seasonality: "analyse",
  montecarlo: "thinking",
  goals: "listening",
  tradingplan: "writing",
  inbox: "listening",
};

/** Pages qui portent déjà leur propre personnage. */
const HIDDEN_ON = new Set<Page>(["insights", "mistakes"]);

const GESTURE_MS = 3400;

/* Sous 1024 px, rien n'est monté (ni code WebGL téléchargé, ni canevas) :
   la règle CSS seule laisserait le module se charger pour rien. */
const WIDE_QUERY = "(min-width: 1024px)";
function subscribeWide(onChange: () => void) {
  const query = window.matchMedia(WIDE_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

export function ParticlePresence({ page }: { page: Page }) {
  const [mode, setMode] = useState<BustMode>("breathing");
  const wide = useSyncExternalStore(
    subscribeWide,
    () => window.matchMedia(WIDE_QUERY).matches,
    () => false,
  );

  useEffect(() => {
    const gesture = GESTURE[page];
    if (!gesture) {
      setMode("breathing");
      return;
    }
    setMode(gesture);
    const id = window.setTimeout(() => setMode("breathing"), GESTURE_MS);
    return () => window.clearTimeout(id);
  }, [page]);

  if (!wide || HIDDEN_ON.has(page)) return null;

  return (
    <div className="tv-presence" aria-hidden>
      <Suspense fallback={null}>
        <ParticleAgent state={mode} auto={false} windowPointer className="h-full w-full" />
      </Suspense>
    </div>
  );
}
