import { useEffect, useCallback, useRef, useState, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { X, ChevronLeft, ChevronRight, Plus, Minus, RotateCcw } from "@/shared/ui/icons";
import { pushOverlay } from "@/shared/ui/overlayStack";
import { useT } from "../i18n/LanguageContext";
import { useScreenshotUrls } from "../hooks/useScreenshotUrls";
import { ScreenshotImage } from "./ScreenshotImage";

interface LightboxProps {
  /** Chemins des captures (stockage ou `data:`) : les liens sont résolus ici,
   *  et re-signés s'ils expirent pendant qu'on regarde. */
  paths: string[];
  index: number;
  onClose: () => void;
  onIndexChange: (i: number) => void;
}

interface Size {
  w: number;
  h: number;
}
interface Pan {
  x: number;
  y: number;
}

/** Facteur d'un cran de zoom (boutons, double-clic). */
const STEP = 1.5;
/** Zoom maximal : au moins 3× l'ajustement, et jamais moins que les pixels réels. */
const MIN_MAX_ZOOM = 3;
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/**
 * LA CAPTURE EN PLEIN ÉCRAN — nette à tous les zooms.
 *
 * L'image est dimensionnée explicitement à partir de sa résolution réelle
 * (`naturalWidth × naturalHeight`) : à chaque cran, le navigateur rééchantillonne
 * la source pleine résolution (4K) vers la taille affichée, au lieu d'agrandir
 * une image déjà réduite. Jusqu'à 100 % (un pixel source = un pixel écran), la
 * capture reste parfaitement nette.
 *
 * Zoom : molette (centré sur le pointeur), pincement à deux doigts, double-clic
 * ou double-tap (ajusté ↔ 2×), boutons − / % / + et clavier (+ − 0), glisser
 * pour déplacer quand la capture dépasse l'écran. Un changement de capture
 * remet le zoom à l'ajustement.
 */
export default function Lightbox({ paths, index, onClose, onIndexChange }: LightboxProps) {
  const { t } = useT();
  const urls = useScreenshotUrls(paths);
  const hasMultiple = paths.length > 1;
  const path = paths[index];

  const [natural, setNatural] = useState<Size | null>(null);
  const [vp, setVp] = useState<Size>({ w: 0, h: 0 });
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<Pan>({ x: 0, y: 0 });
  const stageRef = useRef<HTMLDivElement | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{
    dist: number;
    zoom: number;
    mid: { x: number; y: number };
    pan: Pan;
  } | null>(null);
  const drag = useRef<{ x: number; y: number; pan: Pan; moved: boolean } | null>(null);
  const lastTap = useRef(0);
  // Un glisser ou un pincement ne doit jamais fermer la capture au relâcher.
  const suppressClick = useRef(false);
  // Dernières valeurs de zoom et de décalage, lisibles sans attendre le rendu
  // (molette et pincement enchaînent plusieurs changements dans la même image).
  const view = useRef({ zoom: 1, pan: { x: 0, y: 0 } as Pan });

  // Au-dessus de la fiche ou du formulaire qui l'ouvre : Échap ferme la capture,
  // pas la fenêtre d'en dessous.
  const layer = useRef({});
  useEffect(() => pushOverlay(layer.current), []);

  const prev = useCallback(() => {
    onIndexChange((index - 1 + paths.length) % paths.length);
  }, [index, paths.length, onIndexChange]);

  const next = useCallback(() => {
    onIndexChange((index + 1) % paths.length);
  }, [index, paths.length, onIndexChange]);

  // Nouvelle capture : nouvelles dimensions, zoom remis à l'ajustement.
  useEffect(() => {
    setNatural(null);
    view.current = { zoom: 1, pan: { x: 0, y: 0 } };
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [path]);

  // Dimensions de la zone d'affichage (marges déduites).
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => setVp({ w: el.clientWidth, h: el.clientHeight });
    measure();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Ajustement : la capture tient dans la zone, sans jamais être agrandie
  // au-delà de ses pixels réels (pas de flou inutile sur une petite image).
  const fit = natural && vp.w > 0 && vp.h > 0 ? Math.min(1, vp.w / natural.w, vp.h / natural.h) : 0;
  const maxZoom = fit > 0 ? Math.max(MIN_MAX_ZOOM, 1 / fit) : MIN_MAX_ZOOM;
  const base: Size | null =
    natural && fit > 0
      ? { w: Math.max(1, Math.round(natural.w * fit)), h: Math.max(1, Math.round(natural.h * fit)) }
      : null;

  /** Garde l'image dans le cadre quand elle est déplacée. */
  const clampPan = useCallback(
    (p: Pan, z: number): Pan => {
      if (!base) return { x: 0, y: 0 };
      const maxX = Math.max(0, (base.w * z - vp.w) / 2);
      const maxY = Math.max(0, (base.h * z - vp.h) / 2);
      return { x: clamp(p.x, -maxX, maxX), y: clamp(p.y, -maxY, maxY) };
    },
    [base, vp.w, vp.h],
  );

  /** Change le zoom en gardant stable le point de la zone situé en `anchor`
   *  (coordonnées relatives au centre de la zone ; par défaut le centre). */
  const zoomTo = useCallback(
    (target: number, anchor: { x: number; y: number } = { x: 0, y: 0 }) => {
      const zPrev = view.current.zoom;
      const pPrev = view.current.pan;
      const z = clamp(target, 1, maxZoom);
      const ratio = z / zPrev;
      const moved = {
        x: anchor.x - (anchor.x - pPrev.x) * ratio,
        y: anchor.y - (anchor.y - pPrev.y) * ratio,
      };
      const p = z <= 1.001 ? { x: 0, y: 0 } : clampPan(moved, z);
      view.current = { zoom: z, pan: p };
      setZoom(z);
      setPan(p);
    },
    [maxZoom, clampPan],
  );

  const zoomBy = useCallback(
    (factor: number, anchor?: { x: number; y: number }) =>
      zoomTo(view.current.zoom * factor, anchor),
    [zoomTo],
  );

  const resetZoom = useCallback(() => {
    view.current = { zoom: 1, pan: { x: 0, y: 0 } };
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  /** Coordonnées d'un pointeur relatives au centre de la zone. */
  const fromCenter = (clientX: number, clientY: number) => {
    const el = stageRef.current;
    if (!el) return { x: 0, y: 0 };
    const r = el.getBoundingClientRect();
    return { x: clientX - (r.left + r.width / 2), y: clientY - (r.top + r.height / 2) };
  };

  // Clavier : Échap ferme, flèches changent de capture, + − 0 zoome.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowLeft" && hasMultiple) prev();
      else if (e.key === "ArrowRight" && hasMultiple) next();
      else if (e.key === "+" || e.key === "=") {
        e.preventDefault();
        zoomBy(STEP);
      } else if (e.key === "-" || e.key === "_") {
        e.preventDefault();
        zoomBy(1 / STEP);
      } else if (e.key === "0") {
        e.preventDefault();
        resetZoom();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, prev, next, hasMultiple, zoomBy, resetZoom]);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  // Molette : zoom centré sur le pointeur (écouteur natif non passif).
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (!base) return;
      const factor = Math.exp(-e.deltaY * 0.0022);
      zoomBy(factor, fromCenter(e.clientX, e.clientY));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [zoomBy, base]);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      // Pincement : on retient la distance et l'état de départ.
      const [a, b] = [...pointers.current.values()];
      pinch.current = {
        dist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
        zoom: view.current.zoom,
        mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
        pan: view.current.pan,
      };
      drag.current = null;
      suppressClick.current = true;
    } else if (pointers.current.size === 1) {
      drag.current = { x: e.clientX, y: e.clientY, pan: view.current.pan, moved: false };
      if (zoom > 1) e.currentTarget.classList.add("cursor-grabbing");
    }
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const p = pinch.current;
      const target = clamp(p.zoom * (dist / p.dist), 1, maxZoom);
      const p2 = clampPan(
        {
          x: p.pan.x + ((a.x + b.x) / 2 - p.mid.x),
          y: p.pan.y + ((a.y + b.y) / 2 - p.mid.y),
        },
        target,
      );
      view.current = { zoom: target, pan: p2 };
      setZoom(target);
      setPan(p2);
      return;
    }
    if (drag.current && zoom > 1) {
      const dx = e.clientX - drag.current.x;
      const dy = e.clientY - drag.current.y;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) drag.current.moved = true;
      const p = clampPan({ x: drag.current.pan.x + dx, y: drag.current.pan.y + dy }, zoom);
      view.current = { zoom, pan: p };
      setPan(p);
    }
  };

  const endPointer = (e: PointerEvent<HTMLDivElement>) => {
    const wasSingle = pointers.current.size === 1;
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    if (pointers.current.size === 0) {
      e.currentTarget.classList.remove("cursor-grabbing");
      const d = drag.current;
      drag.current = null;
      if (d?.moved) suppressClick.current = true;
      // Double-clic / double-tap : ajusté ↔ 2× (au point touché).
      if (wasSingle && d && !d.moved) {
        const now = Date.now();
        if (now - lastTap.current < 320) {
          lastTap.current = 0;
          if (zoom > 1.01) resetZoom();
          else zoomTo(2, fromCenter(e.clientX, e.clientY));
          return;
        }
        lastTap.current = now;
      }
    }
  };

  if (!path) return null;

  const disp: Size | null = base ? { w: base.w * zoom, h: base.h * zoom } : null;
  const zoomed = zoom > 1.01;
  const percent = natural && disp ? Math.round((disp.w / natural.w) * 100) : 0;

  return createPortal(
    <div
      className="fixed inset-0 z-[var(--tv-z-top)] bg-black/90 animate-fade-in"
      onClick={onClose}
    >
      {/* Commandes ancrées à l'écran, pas à l'image : elles ne bougent pas avec
          le format ou le zoom de la capture. */}
      <button
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
        aria-label={t("common.close")}
        className="absolute top-[max(1rem,env(safe-area-inset-top))] right-4 md:top-6 md:right-6 w-12 h-12 md:w-11 md:h-11 rounded-full glass-strong border border-white/10 text-white flex items-center justify-center hover:bg-white/10 active:scale-90 transition z-20"
      >
        <X className="w-5 h-5" />
      </button>

      {hasMultiple && !zoomed && (
        <>
          <button
            onClick={(e) => {
              e.stopPropagation();
              prev();
            }}
            aria-label={t("common.previous")}
            className="absolute left-3 md:left-6 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full glass-strong border border-white/10 text-white flex items-center justify-center hover:bg-white/10 hover:scale-105 transition z-20"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation();
              next();
            }}
            aria-label={t("common.next")}
            className="absolute right-3 md:right-6 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full glass-strong border border-white/10 text-white flex items-center justify-center hover:bg-white/10 hover:scale-105 transition z-20"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
          <div className="tv-figure tv-figure-secondary absolute top-[max(1.25rem,env(safe-area-inset-top))] left-1/2 -translate-x-1/2 px-3 py-1 rounded-full glass-strong border border-white/10 text-[11px] text-slate-300 z-20">
            {index + 1} / {paths.length}
          </div>
        </>
      )}

      {/* Zone d'affichage : les marges sont hors du cadre mesuré. */}
      <div className="absolute inset-0 p-3 pb-20 md:p-6 md:pb-20">
        <div
          ref={stageRef}
          role="group"
          aria-label={t("common.zoomControls")}
          onClick={(e) => {
            // Toujours arrêter ici : le voile derrière ne doit pas se fermer
            // sous le doigt. Un clic dans le vide (autour de l'image) ferme ;
            // un clic sur l'image ou la fin d'un glisser ne ferment pas.
            e.stopPropagation();
            if (suppressClick.current) {
              suppressClick.current = false;
              return;
            }
            if (e.target === e.currentTarget) onClose();
          }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endPointer}
          onPointerCancel={endPointer}
          className="relative flex h-full w-full touch-none select-none items-center justify-center overflow-hidden"
        >
          {natural && disp ? (
            <div
              className="relative shrink-0 overflow-hidden rounded-2xl border border-white/[0.08] shadow-2xl shadow-black/60"
              style={{
                width: disp.w,
                height: disp.h,
                transform: `translate3d(${pan.x}px, ${pan.y}px, 0)`,
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <ScreenshotImage
                path={path}
                url={urls[path] ?? ""}
                alt={`Screenshot ${index + 1}`}
                boxClassName="absolute inset-0"
                className="block h-full w-full"
                style={{ maxWidth: "none", maxHeight: "none" }}
                // L'image remplit exactement la boîte (pas de recadrage, pas de
                // déformation) : la source pleine résolution est rééchantillonnée
                // à la taille affichée.
                onLoad={(img) =>
                  setNatural({
                    w: img.naturalWidth || img.width,
                    h: img.naturalHeight || img.height,
                  })
                }
              />
            </div>
          ) : (
            <ScreenshotImage
              path={path}
              url={urls[path] ?? ""}
              alt={`Screenshot ${index + 1}`}
              boxClassName="h-40 w-64 rounded-2xl border border-white/[0.08] bg-black/40"
              className="max-w-full max-h-full object-contain rounded-2xl"
              onLoad={(img) =>
                setNatural({ w: img.naturalWidth || img.width, h: img.naturalHeight || img.height })
              }
            />
          )}
        </div>
      </div>

      {/* Barre de zoom, toujours accessible (souris, doigt, clavier). */}
      <div
        className="absolute bottom-[max(1rem,env(safe-area-inset-bottom))] left-1/2 z-20 flex -translate-x-1/2 items-center gap-1 rounded-full glass-strong border border-white/10 px-1.5 py-1 text-white"
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={() => zoomBy(1 / STEP)}
          disabled={zoom <= 1.001}
          aria-label={t("common.zoomOut")}
          title={t("common.zoomOut")}
          className="grid h-10 w-10 place-items-center rounded-full transition hover:bg-white/10 disabled:opacity-35"
        >
          <Minus className="h-4 w-4" />
        </button>
        <span
          className="tv-num min-w-[52px] text-center text-xs font-semibold text-slate-200"
          aria-live="polite"
          aria-label={t("common.zoomLevel")}
        >
          {natural ? `${percent} %` : "—"}
        </span>
        <button
          type="button"
          onClick={() => zoomBy(STEP)}
          disabled={zoom >= maxZoom - 0.001}
          aria-label={t("common.zoomIn")}
          title={t("common.zoomIn")}
          className="grid h-10 w-10 place-items-center rounded-full transition hover:bg-white/10 disabled:opacity-35"
        >
          <Plus className="h-4 w-4" />
        </button>
        <span className="mx-0.5 h-5 w-px bg-white/10" aria-hidden />
        <button
          type="button"
          onClick={resetZoom}
          disabled={!zoomed}
          aria-label={t("common.zoomFit")}
          title={t("common.zoomFit")}
          className="grid h-10 w-10 place-items-center rounded-full transition hover:bg-white/10 disabled:opacity-35"
        >
          <RotateCcw className="h-4 w-4" />
        </button>
      </div>
    </div>,
    document.body,
  );
}
