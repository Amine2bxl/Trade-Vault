import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { BrandWord } from "@/shared/ui/Brand";
import { TradeVaultChromeScene } from "./TradeVaultChromeScene";
import {
  getTradeVaultIntroServerSnapshot,
  getTradeVaultIntroSnapshot,
  introCanLeave,
  introSeenThisTab,
  markIntroSeen,
  subscribeTradeVaultIntro,
} from "./tradevaultIntroStore";

/**
 * L'INTRO TradeVault - l'écran d'entrée de l'application, du premier pixel à
 * l'arrivée sur la page.
 *
 * Avant, trois écrans se relayaient : le voile pré-hydratation (une image
 * fixe), l'écran de chargement React (un autre rendu, une autre taille), puis
 * l'application, apparue d'un coup. Chaque relais était un saut. Désormais :
 *
 *   1. le serveur rend cet écran CACHÉ ; le script du voile le montre dès la
 *      première peinture (`#tradevault-intro-on`) - une graine de lumière, le
 *      mot TradeVault et la barre qui avance déjà ;
 *   2. à l'hydratation, React reprend le MÊME nœud : l'ancien logo TradeVault
 *      (chrome et particules, D-046) et le mot TradeVault s'y trouvent déjà ;
 *   3. tant qu'une porte de chargement est montée (`holdTradeVaultIntro`), l'écran
 *      reste ; dès qu'elles sont toutes levées, la barre file à 100 % depuis sa
 *      valeur courante, puis on « entre » dans la marque pendant que le ciel
 *      s'ouvre sur l'application.
 */

type Phase = "idle" | "loading" | "leaving" | "done";

/* Présence minimale et attente du symbole : `introCanLeave` (tradevaultIntroStore). */
/** Durée de la sortie (zoom + ouverture du ciel), alignée sur `tradevault-intro.css`. */
const LEAVE_MS = 920;
const BAR_FINISH_MS = 380;

/** Lit l'échelle horizontale courante de la barre (matrice CSS calculée). */
function currentScaleX(el: HTMLElement): number {
  const m = getComputedStyle(el).transform;
  const match = /matrix\(([^,]+)/.exec(m);
  const v = match ? parseFloat(match[1]) : NaN;
  return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0.94;
}

export function TradeVaultIntro() {
  const { holds, message } = useSyncExternalStore(
    subscribeTradeVaultIntro,
    getTradeVaultIntroSnapshot,
    getTradeVaultIntroServerSnapshot,
  );
  const [phase, setPhase] = useState<Phase>("idle");
  const barRef = useRef<HTMLSpanElement>(null);
  const pctRef = useRef<HTMLSpanElement>(null);
  const footRef = useRef<HTMLDivElement>(null);
  const shownAt = useRef(0);

  // La perle de mercure suit la tete de la barre (variable CSS lue par le CSS).
  const syncProgress = () => {
    const el = barRef.current;
    if (!el) return;
    const v = currentScaleX(el);
    footRef.current?.style.setProperty("--tv-progress", v.toFixed(4));
  };

  // Hydratation : si le voile a déjà montré l'écran, on le reprend tel quel.
  // L'horloge part du début de la navigation - le temps passé avant React
  // compte dans la présence minimale.
  useLayoutEffect(() => {
    if (document.getElementById("tradevault-intro-on")) {
      shownAt.current = 0;
      setPhase("loading");
    }
  }, []);

  // Une porte de chargement apparaît alors que l'écran est caché : on le montre.
  useLayoutEffect(() => {
    if (holds > 0 && (phase === "idle" || phase === "done")) {
      shownAt.current = performance.now();
      setPhase("loading");
    }
  }, [holds, phase]);

  const active = phase === "loading" || phase === "leaving";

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
      const pct = pctRef.current;
      const anim = bar.animate([{ transform: `scaleX(${from})` }, { transform: "scaleX(1)" }], {
        duration: BAR_FINISH_MS,
        easing: "cubic-bezier(0.33, 1, 0.68, 1)",
        fill: "forwards",
      });
      // Le pourcentage suit la barre jusqu'à 100 %, sans saut.
      let follow = 0;
      const step = () => {
        if (pct) pct.textContent = `${Math.round(currentScaleX(bar) * 100)} %`;
        footRef.current?.style.setProperty("--tv-progress", currentScaleX(bar).toFixed(4));
        follow = requestAnimationFrame(step);
      };
      follow = requestAnimationFrame(step);
      anim.finished.then(
        () => {
          cancelAnimationFrame(follow);
          if (pct) pct.textContent = "100 %";
          go();
        },
        () => {
          cancelAnimationFrame(follow);
          go();
        },
      );
    };

    const tick = () => {
      if (cancelled || finishing) return;
      const free =
        getTradeVaultIntroSnapshot().holds === 0 && !document.getElementById("tv-session-veil");
      const ready = introCanLeave({
        free,
        elapsedMs: performance.now() - shownAt.current,
        built: true,
        seen,
      });
      if (ready) {
        finish();
      } else {
        const pct = pctRef.current;
        if (pct) {
          const el = barRef.current;
          if (el) pct.textContent = `${Math.round(currentScaleX(el) * 100)} %`;
        }
        syncProgress();
        raf = requestAnimationFrame(tick);
      }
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
    document.getElementById("tradevault-intro-on")?.remove();
    const id = window.setTimeout(() => setPhase("done"), LEAVE_MS);
    return () => window.clearTimeout(id);
  }, [phase]);

  // Un champ d'étoiles déterministe - l'« astra » de l'intro, qui scintille.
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
    <div className="tradevault-intro" data-phase={phase} aria-busy={active || undefined}>
      <div className="tradevault-intro__sky" aria-hidden />
      <svg
        className="tradevault-intro__astra"
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        aria-hidden
      >
        {stars.map((s, i) => (
          <circle key={i} cx={s.x} cy={s.y} r={s.r} fill="#ffffff" opacity={s.o} />
        ))}
      </svg>
      <div className="tradevault-intro__stage" aria-hidden>
        <div className="tradevault-intro__logo">
          <img
            className="tradevault-intro__poster"
            src="/branding/tradevault-mark.webp"
            alt=""
            draggable={false}
            decoding="async"
          />
          <TradeVaultChromeScene />
        </div>
        <BrandWord className="tradevault-intro__word" />
      </div>
      <div ref={footRef} className="tradevault-intro__foot" aria-hidden>
        <div className="tradevault-intro__rail">
          <div className="tradevault-intro__track">
            <span ref={barRef} className="tradevault-intro__bar">
              <span className="tradevault-intro__shine" />
            </span>
          </div>
          <span className="tradevault-intro__bead" />
          <span className="tradevault-intro__halo" />
        </div>
        {/* Vide au rendu serveur : le premier pourcentage écrit par React est
            déjà la valeur réelle de la barre (pas de faux 0 % avant l'hydratation). */}
        <span ref={pctRef} className="tradevault-intro__pct" />
      </div>
      <p className="sr-only" role="status" aria-live="polite">
        {message}
      </p>
    </div>
  );
}
