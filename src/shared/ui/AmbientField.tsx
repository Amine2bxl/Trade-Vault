import { useEffect, useRef } from "react";
import { cn } from "./cn";
import { deviceBudget } from "./deviceBudget";

/**
 * LE CHAMP D'AMBIANCE - la couche vivante de l'environnement (D-024).
 *
 * Quatre choses, une seule boucle :
 *  - la PIÈCE de la scène (crêtes, métal liquide, halo - peinte en CSS par
 *    `html[data-scene]`) suit le pointeur de quelques pixels et remonte un peu
 *    quand la page descend : une parallaxe en `transform`, aucun repeint ;
 *  - le CIEL (la tuile d'étoiles, `.tv-ambient__sky`) suit le défilement de
 *    `<main>` à mi-vitesse (D-025) : la page descend, le fond la suit, plus
 *    loin - la profondeur sans bloquer la page ;
 *  - la POUSSIÈRE d'argent (canvas 2D) dérive lentement, plus ou moins dense
 *    selon la scène (aucune sur Obsidienne) et selon l'appareil, et glisse
 *    avec le ciel selon sa profondeur ;
 *  - une ÉTOILE FILANTE, petite et lente, toutes les dix secondes environ,
 *    seulement dans les scènes étoilées.
 *
 * Performance : la boucle ne tourne que s'il y a de la poussière à animer, une
 * étoile filante en vol ou une parallaxe qui n'a pas fini de rejoindre sa
 * cible ; elle s'arrête onglet caché. Le défilement est écouté en passif et
 * ne fait que réveiller la boucle. DPR plafonné par le budget de l'appareil.
 * `prefers-reduced-motion` : une image fixe, aucune parallaxe, aucun météore ;
 * le ciel suit alors le défilement sans inertie.
 */

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Grain {
  x: number;
  y: number;
  r: number;
  a: number;
  vx: number;
  vy: number;
  tw: number;
  ts: number;
  depth: number;
  /** Grain teinté du cyan glacé de TradeVault (#9CE1FF). */
  cool: boolean;
}

/** Densité de poussière propre à chaque scène (voir `argent.css`). */
const SCENE_DUST: Record<string, number> = {
  cosmos: 1,
  eclipse: 0.7,
  horizon: 0.5,
  mercury: 0.35,
  obsidian: 0,
};

/** Amplitude de la parallaxe de la pièce, en pixels. */
const PARALLAX_X = 14;
const PARALLAX_Y = 9;

/** Le ciel suit la page à mi-vitesse ; la pièce, à peine, plafonnée. */
const SKY_RATE = 0.5;
const SKY_TILE = 720;
const SCENE_RATE = 0.06;
const SCENE_MAX = 48;

/** Les étoiles filantes : une toutes les 9 à 13 s, ~1,7 s de vol - un peu
 *  plus longues, aussi discrètes (même luminosité, traînée en fondu doux). */
const METEOR_EVERY = 9000;
const METEOR_JITTER = 4000;
const METEOR_LIFE = 1700;

/* Le décalage du ciel survit au changement de page (le champ est remonté
   avec l'en-tête de chaque page) : les étoiles ne sautent pas. */
let skyOffset = 0;

interface Meteor {
  x: number;
  y: number;
  dx: number;
  dy: number;
  len: number;
  born: number;
  alpha: number;
}

export function AmbientField({
  density = 1,
  className,
}: {
  /** Multiplicateur de densité supplémentaire (1 par défaut). */
  density?: number;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<HTMLDivElement>(null);
  const skyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const scene = sceneRef.current;
    const sky = skyRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const budget = deviceBudget();
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    const parallax = !reduce && finePointer && !budget.low;
    const root = document.documentElement;
    // Dans l'app, le ciel quitte `body::after` (fixe) pour la tuile qui suit.
    root.classList.add("tv-ambient-on");
    const scroller = canvas.closest("main");
    let w = 0;
    let h = 0;
    const dpr = Math.min(window.devicePixelRatio || 1, budget.dprCap, 1.5);
    let grains: Grain[] = [];

    const seed = () => {
      const rand = mulberry32(20261219);
      const sceneDust = SCENE_DUST[root.dataset.scene ?? "cosmos"] ?? 1;
      const count = Math.round(
        Math.min(110, Math.max(32, (w * h) / 22000)) *
          Math.max(0.4, density) *
          budget.density *
          sceneDust,
      );
      grains = Array.from({ length: count }, () => ({
        x: rand() * w,
        y: rand() * h,
        r: 0.4 + rand() * 1.5,
        a: 0.07 + rand() * 0.42,
        vx: (rand() - 0.5) * 0.05,
        vy: -(0.015 + rand() * 0.075),
        tw: rand() * Math.PI * 2,
        ts: 0.0006 + rand() * 0.0018,
        depth: 0.35 + rand() * 0.65,
        cool: rand() < 0.24,
      }));
    };

    const resize = () => {
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.max(1, Math.round(w * dpr));
      canvas.height = Math.max(1, Math.round(h * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      seed();
    };

    // Parallaxe douce : la cible suit le pointeur, la valeur la rejoint en
    // quelques images. Aucun re-render React.
    let px = 0;
    let py = 0;
    let tx = 0;
    let ty = 0;
    let raf = 0;
    let last = performance.now();

    /* LE DÉFILEMENT. On accumule les ÉCARTS (et non la position) : un
       changement de page remet `<main>` en haut d'un coup, et le ciel ne doit
       pas sauter pour autant - un écart de plus d'un écran est ignoré. */
    let lastTop = scroller?.scrollTop ?? 0;
    let skyTarget = skyOffset;
    let skyShown = skyOffset;
    let sceneTarget = 0;
    let sceneShown = 0;
    let pendingDust = 0;

    /* LES ÉTOILES FILANTES. Petites (60 à 110 px), lentes, rares ; jamais
       sur un fond personnel sans étoiles, ni avec un appareil modeste. */
    let meteor: Meteor | null = null;
    let nextMeteor = performance.now() + 4000 + Math.random() * 3000;
    const starLevel = () => {
      if (
        root.classList.contains("tv-wallpaper-on") &&
        !root.classList.contains("tv-wallpaper-stars")
      )
        return 0;
      const v = parseFloat(getComputedStyle(root).getPropertyValue("--lu-stars"));
      return Number.isFinite(v) ? v : 1;
    };
    const meteorsOn = !reduce && !budget.low;
    const launch = (now: number) => {
      const level = starLevel();
      nextMeteor = now + METEOR_EVERY + (Math.random() - 0.5) * METEOR_JITTER;
      if (level < 0.5) return;
      // Vers le bas et la gauche, 18 à 30° sous l'horizon. La vitesse baisse
      // avec la durée : la course reste courte et l'étoile glisse doucement.
      const angle = ((18 + Math.random() * 12) * Math.PI) / 180;
      const speed = 0.13 + Math.random() * 0.055; // px par ms
      meteor = {
        x: w * (0.3 + Math.random() * 0.65),
        y: h * (0.04 + Math.random() * 0.34),
        dx: -Math.cos(angle) * speed,
        dy: Math.sin(angle) * speed,
        len: 66 + Math.random() * 54,
        born: now,
        alpha: 0.55 * Math.min(1, level),
      };
    };
    const paintMeteor = (now: number) => {
      const m = meteor;
      if (!m) return;
      const t = (now - m.born) / METEOR_LIFE;
      if (t >= 1) {
        meteor = null;
        return;
      }
      // Entre en fondu, file, s'éteint : jamais d'apparition sèche.
      const fade = Math.min(1, t / 0.12) * Math.min(1, (1 - t) / 0.4);
      const age = now - m.born;
      const hx = m.x + m.dx * age;
      const hy = m.y + m.dy * age;
      const norm = Math.hypot(m.dx, m.dy) || 1;
      const tx = hx - (m.dx / norm) * m.len;
      const ty = hy - (m.dy / norm) * m.len;
      // Traînée en trois paliers : la tête reste fine, la queue s'évapore
      // sans cassure - plus longue à regarder, toujours discrète.
      const grad = ctx.createLinearGradient(hx, hy, tx, ty);
      grad.addColorStop(0, `rgba(255,255,255,${(m.alpha * fade).toFixed(3)})`);
      grad.addColorStop(0.45, `rgba(255,255,255,${(m.alpha * fade * 0.32).toFixed(3)})`);
      grad.addColorStop(1, "rgba(255,255,255,0)");
      ctx.strokeStyle = grad;
      ctx.lineWidth = 1;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(hx, hy);
      ctx.lineTo(tx, ty);
      ctx.stroke();
    };

    const paint = (dt: number, now: number) => {
      ctx.clearRect(0, 0, w, h);
      for (let pass = 0; pass < 2; pass++) {
        const cool = pass === 1;
        ctx.fillStyle = cool ? "rgb(156,225,255)" : "rgb(255,255,255)";
        for (const g of grains) {
          if (g.cool !== cool) continue;
          const twinkle = 0.62 + 0.38 * Math.sin(g.tw);
          ctx.globalAlpha = g.a * twinkle;
          ctx.beginPath();
          ctx.arc(g.x - px * 30 * g.depth, g.y - py * 20 * g.depth, g.r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
      if (meteorsOn) {
        if (!meteor && now >= nextMeteor) launch(now);
        paintMeteor(now);
      }
      if (reduce) return;
      const shift = pendingDust;
      pendingDust = 0;
      for (const g of grains) {
        // La poussière glisse avec le ciel, d'autant plus qu'elle est proche.
        g.y -= shift * g.depth;
        if (g.y > h + 6) g.y -= h + 12;
        g.x += g.vx * dt * 0.06;
        g.y += g.vy * dt * 0.06;
        g.tw += g.ts * dt;
        if (g.y < -6) {
          g.y = h + 6;
          g.x = Math.random() * w;
        }
        if (g.x < -6) g.x = w + 6;
        if (g.x > w + 6) g.x = -6;
      }
    };

    const frame = (now: number) => {
      raf = 0;
      const dt = Math.min(48, now - last);
      last = now;
      px += (tx - px) * 0.05;
      py += (ty - py) * 0.05;
      // Une inertie courte : le fond rejoint la page en quelques images.
      const ease = reduce ? 1 : 1 - Math.pow(1 - 0.2, dt / 16.7);
      const skyStep = (skyTarget - skyShown) * ease;
      skyShown += skyStep;
      sceneShown += (sceneTarget - sceneShown) * ease;
      skyOffset = skyTarget;
      if (sky) {
        const y = -(((skyShown % SKY_TILE) + SKY_TILE) % SKY_TILE);
        sky.style.transform = `translate3d(0, ${y.toFixed(2)}px, 0)`;
      }
      if (scene && (parallax || sceneShown !== 0)) {
        const sx = parallax ? -px * PARALLAX_X : 0;
        const sy = (parallax ? -py * PARALLAX_Y : 0) - sceneShown;
        scene.style.transform = `translate3d(${sx.toFixed(2)}px, ${sy.toFixed(2)}px, 0)`;
      }
      pendingDust += skyStep;
      paint(dt, now);
      const settling =
        Math.abs(tx - px) + Math.abs(ty - py) > 0.0015 ||
        Math.abs(skyTarget - skyShown) > 0.1 ||
        Math.abs(sceneTarget - sceneShown) > 0.1;
      // Sans poussière, la boucle se rendort et un minuteur la réveille pour
      // la prochaine étoile filante.
      if (!document.hidden && !reduce && (grains.length > 0 || settling || meteor)) {
        raf = requestAnimationFrame(frame);
      } else if (!document.hidden && meteorsOn) {
        scheduleMeteor();
      }
    };

    let meteorTimer = 0;
    const wake = () => {
      if (raf || document.hidden) return;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    };
    function scheduleMeteor() {
      window.clearTimeout(meteorTimer);
      meteorTimer = window.setTimeout(wake, Math.max(0, nextMeteor - performance.now()));
    }

    const onScroll = () => {
      if (!scroller) return;
      const top = scroller.scrollTop;
      const delta = top - lastTop;
      lastTop = top;
      if (Math.abs(delta) < scroller.clientHeight) skyTarget += delta * SKY_RATE;
      sceneTarget = Math.min(SCENE_MAX, top * SCENE_RATE);
      wake();
    };

    const onMove = (e: PointerEvent) => {
      tx = e.clientX / Math.max(1, w) - 0.5;
      ty = e.clientY / Math.max(1, h) - 0.5;
      wake();
    };

    resize();
    raf = requestAnimationFrame(frame);
    if (parallax) window.addEventListener("pointermove", onMove, { passive: true });
    scroller?.addEventListener("scroll", onScroll, { passive: true });

    const onVisibility = () => {
      cancelAnimationFrame(raf);
      raf = 0;
      if (!document.hidden) wake();
    };
    const onResize = () => {
      resize();
      wake();
    };
    // Changer de scène (Apparence, aperçu au survol) refait la poussière.
    const sceneWatch = new MutationObserver(() => {
      seed();
      wake();
      if (reduce) requestAnimationFrame(frame);
    });
    sceneWatch.observe(root, { attributes: true, attributeFilter: ["data-scene"] });
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("resize", onResize);

    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(meteorTimer);
      root.classList.remove("tv-ambient-on");
      scroller?.removeEventListener("scroll", onScroll);
      sceneWatch.disconnect();
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [density]);

  return (
    <div className={cn("tv-ambient", className)} aria-hidden="true">
      <div className="tv-ambient__glow" />
      <div className="tv-ambient__sky">
        <div ref={skyRef} className="tv-ambient__sky-tile" />
      </div>
      <div ref={sceneRef} className="tv-ambient__scene" />
      <canvas ref={ref} className="tv-ambient__canvas" />
    </div>
  );
}

export default AmbientField;
