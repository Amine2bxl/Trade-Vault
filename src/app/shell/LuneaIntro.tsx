import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { BrandWord } from "@/shared/ui/Brand";
import { createLuneaLogoRenderer } from "@/shared/ui/lunea-logo-3d";
import {
  getLuneaIntroServerSnapshot,
  getLuneaIntroSnapshot,
  introCanLeave,
  introSeenThisTab,
  markIntroSeen,
  subscribeLuneaIntro,
} from "./luneaIntroStore";

/**
 * L'INTRO LUNEA — l'écran d'entrée de l'application, du premier pixel à
 * l'arrivée sur la page.
 *
 * Avant, trois écrans se relayaient : le voile pré-hydratation (une image
 * fixe), l'écran de chargement React (un autre rendu, une autre taille), puis
 * l'application, apparue d'un coup. Chaque relais était un saut. Désormais :
 *
 *   1. le serveur rend cet écran CACHÉ ; le script du voile le montre dès la
 *      première peinture (`#lunea-intro-on`) — une graine de lumière, le
 *      mot LUNEA et la barre qui avance déjà ;
 *   2. à l'hydratation, React reprend le MÊME nœud : le noyau 3D naît de la
 *      graine, les anneaux arrivent en tournant puis se mettent en orbite ;
 *   3. tant qu'une porte de chargement est montée (`holdLuneaIntro`), l'écran
 *      reste ; dès qu'elles sont toutes levées et le symbole construit, la
 *      barre file à 100 % depuis sa valeur courante, puis on « entre » dans le
 *      symbole pendant que le ciel s'ouvre sur l'application.
 */

type Phase = "idle" | "loading" | "leaving" | "done";

/* Présence minimale et attente du symbole : `introCanLeave` (luneaIntroStore). */
/** Durée de la sortie (zoom + ouverture du ciel), alignée sur `lunea-intro.css`. */
const LEAVE_MS = 920;
const BAR_FINISH_MS = 380;

/** Lit l'échelle horizontale courante de la barre (matrice CSS calculée). */
function currentScaleX(el: HTMLElement): number {
  const m = getComputedStyle(el).transform;
  const match = /matrix\(([^,]+)/.exec(m);
  const v = match ? parseFloat(match[1]) : NaN;
  return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0.94;
}

export function LuneaIntro() {
  const { holds, message } = useSyncExternalStore(
    subscribeLuneaIntro,
    getLuneaIntroSnapshot,
    getLuneaIntroServerSnapshot,
  );
  const [phase, setPhase] = useState<Phase>("idle");
  const [live, setLive] = useState(false);
  const [fallback, setFallback] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const barRef = useRef<HTMLSpanElement>(null);
  const shownAt = useRef(0);
  const built = useRef(false);

  // Hydratation : si le voile a déjà montré l'écran, on le reprend tel quel.
  // L'horloge part du début de la navigation — le temps passé avant React
  // compte dans la présence minimale.
  useLayoutEffect(() => {
    if (document.getElementById("lunea-intro-on")) {
      shownAt.current = 0;
      built.current = false;
      setPhase("loading");
    }
  }, []);

  // Une porte de chargement apparaît alors que l'écran est caché : on le montre.
  useLayoutEffect(() => {
    if (holds > 0 && (phase === "idle" || phase === "done")) {
      shownAt.current = performance.now();
      built.current = false;
      setPhase("loading");
    }
  }, [holds, phase]);

  // Le moteur 3D vit pendant toute la présence de l'écran (chargement + sortie).
  const active = phase === "loading" || phase === "leaving";
  useEffect(() => {
    if (!active) return;
    const canvas = canvasRef.current;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const renderer =
      canvas && !reduce
        ? createLuneaLogoRenderer(canvas, {
            onFirstFrame: () => setLive(true),
            onBuilt: () => {
              built.current = true;
            },
            onLost: () => {
              built.current = true;
              setLive(false);
              setFallback(true);
            },
          })
        : null;
    if (!renderer) {
      // Pas de WebGL ou mouvement réduit : le symbole vectoriel, fixe.
      built.current = true;
      setFallback(true);
      return;
    }
    renderer.start();
    return () => {
      renderer.destroy();
      setLive(false);
    };
  }, [active]);

  // Le guet de sortie : chaque image, on vérifie que plus rien ne retient
  // l'écran. Les conditions sont lues en direct (store, DOM) plutôt que via
  // l'état React, pour réagir à l'image près.
  useEffect(() => {
    if (phase !== "loading") return;
    let raf = 0;
    let cancelled = false;
    let finishing = false;
    // Lu une fois par passage : déjà vue dans l'onglet, l'intro n'impose rien.
    const seen = introSeenThisTab();

    const finish = () => {
      finishing = true;
      const go = () => {
        if (!cancelled) setPhase("leaving");
      };
      const bar = barRef.current;
      if (!bar || typeof bar.animate !== "function") return go();
      const from = currentScaleX(bar);
      bar.style.animation = "none";
      bar.style.transform = `scaleX(${from})`;
      bar
        .animate([{ transform: `scaleX(${from})` }, { transform: "scaleX(1)" }], {
          duration: BAR_FINISH_MS,
          easing: "cubic-bezier(0.33, 1, 0.68, 1)",
          fill: "forwards",
        })
        .finished.then(go, go);
    };

    const tick = () => {
      if (cancelled || finishing) return;
      const free =
        getLuneaIntroSnapshot().holds === 0 && !document.getElementById("tv-session-veil");
      const ready = introCanLeave({
        free,
        elapsedMs: performance.now() - shownAt.current,
        built: built.current,
        seen,
      });
      if (ready) finish();
      else raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
    };
  }, [phase]);

  // La sortie : le voile n'a plus d'objet, et l'écran se retire à la fin du zoom.
  useEffect(() => {
    if (phase !== "leaving") return;
    markIntroSeen();
    document.getElementById("lunea-intro-on")?.remove();
    const id = window.setTimeout(() => setPhase("done"), LEAVE_MS);
    return () => window.clearTimeout(id);
  }, [phase]);

  // Un champ d'étoiles déterministe — l'« astra » de l'intro, qui scintille.
  const stars = useMemo(() => {
    const out: { x: number; y: number; r: number; o: number }[] = [];
    let s = 1337;
    const rnd = () => {
      s = (s * 9301 + 49297) % 233280;
      return s / 233280;
    };
    for (let i = 0; i < 110; i++) {
      out.push({ x: rnd() * 100, y: rnd() * 100, r: 0.04 + rnd() * 0.22, o: 0.15 + rnd() * 0.7 });
    }
    return out;
  }, []);

  if (phase === "done") return null;

  return (
    <div className="lunea-intro" data-phase={phase} aria-busy={active || undefined}>
      <div className="lunea-intro__sky" aria-hidden />
      <svg
        className="lunea-intro__astra"
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        aria-hidden
      >
        {stars.map((s, i) => (
          <circle key={i} cx={s.x} cy={s.y} r={s.r} fill="#ffffff" opacity={s.o} />
        ))}
      </svg>
      <div className="lunea-intro__stage" aria-hidden>
        <div
          className="lunea-intro__logo"
          data-live={live || undefined}
          data-fallback={fallback || undefined}
        >
          <span className="lunea-intro__seed" />
          <img className="lunea-intro__poster" src="/branding/lunea-symbol.svg" alt="" />
          <canvas ref={canvasRef} className="lunea-intro__canvas" />
        </div>
        <BrandWord className="lunea-intro__word" />
      </div>
      <div className="lunea-intro__foot" aria-hidden>
        <div className="lunea-intro__track">
          <span ref={barRef} className="lunea-intro__bar">
            <span className="lunea-intro__shine" />
          </span>
        </div>
      </div>
      <p className="sr-only" role="status" aria-live="polite">
        {message}
      </p>
    </div>
  );
}
