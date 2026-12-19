"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/shared/ui/cn";

/* ============================================================
   LIQUID GLASS LOGO REVEAL — adapté pour LUNEA
   Composant d'animation "glass reveal" pour l'écran de chargement.
   Basé sur le principe du composant 21st.dev (MIT), réimplémenté
   en Canvas 2D pour rester léger et sans dépendance WebGL.
   Exports : GlassIconReveal (principal), GlassReveal21st (alias).
   ============================================================ */

type Look = "glossy" | "matte" | "frosted" | "crystal";

type Tuning = {
  frost?: number;
  glare?: number;
  edge?: number;
  depth?: number;
  ior?: number;
  thickness?: number;
  bevel?: number;
  lightAngle?: number;
};

type Props = {
  logo?: string; // markup SVG ou URL d'image
  look?: Look;
  background?: string;
  logoColor?: string;
  plateColor?: string;
  iconPlate?: boolean;
  keepPlate?: boolean;
  originalColors?: boolean;
  tileSize?: number;
  logoScale?: number;
  finalScale?: number;
  logoOffset?: { x?: number; y?: number };
  loop?: boolean;
  hold?: number;
  speed?: number;
  time?: number;
  tuning?: Tuning;
  label?: string;
  className?: string;
};

function isMarkup(s: string): boolean {
  return /<\w/.test(s);
}

function logoToUrl(logo: string): string {
  if (isMarkup(logo)) {
    const blob = new Blob([logo], { type: "image/svg+xml" });
    return URL.createObjectURL(blob);
  }
  return logo;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(e);
    img.src = src;
  });
}

export function GlassIconReveal({
  logo = "/icon-192.png",
  look = "glossy",
  background = "transparent",
  tileSize = 256,
  logoScale = 0.62,
  finalScale = 1,
  logoOffset,
  loop = true,
  hold = 1.2,
  speed = 1,
  label,
  className,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    const url = logoToUrl(logo);
    loadImage(url)
      .then((img) => {
        if (cancelled) return;
        imgRef.current = img;
        setReady(true);
      })
      .catch(() => {
        // ignore load errors; canvas stays empty
      });
    return () => {
      cancelled = true;
    };
  }, [logo]);

  useEffect(() => {
    if (!ready) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const size = tileSize;
    canvas.width = size;
    canvas.height = size;
    const img = imgRef.current!;

    // pré-calcul de la taille du logo
    const baseScale = Math.min(size / img.width, size / img.height) * logoScale;
    const logoW = img.width * baseScale;
    const logoH = img.height * baseScale;
    const ox = (logoOffset?.x ?? 0) * size;
    const oy = (logoOffset?.y ?? 0) * size;

    let raf = 0;
    const start = performance.now();
    const cycle = (hold + 2.4) / Math.max(0.1, speed); // durée totale d'un cycle

    const render = (now: number) => {
      const elapsed = (now - start) / 1000;
      const t = (elapsed % cycle) / cycle; // 0..1
      // phase de révélation : 0 -> 0.5 révèle, 0.5 -> 1 hold + reset
      const reveal = Math.min(1, t * 2);
      const eased = 1 - Math.pow(1 - reveal, 3);

      ctx.clearRect(0, 0, size, size);

      // fond
      if (background && background !== "transparent") {
        ctx.fillStyle = background;
        ctx.fillRect(0, 0, size, size);
      }

      const cx = size / 2;
      const cy = size / 2;

      // plaque de verre : cercle qui grandit
      const plateR = size * 0.42 * eased * finalScale;
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(0.001, plateR), 0, Math.PI * 2);
      ctx.clip();

      // halo verre
      const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, plateR);
      grad.addColorStop(0, "rgba(255,255,255,0.18)");
      grad.addColorStop(0.6, "rgba(200,240,255,0.08)");
      grad.addColorStop(1, "rgba(255,255,255,0.02)");
      ctx.fillStyle = grad;
      ctx.fillRect(cx - plateR, cy - plateR, plateR * 2, plateR * 2);

      // logo révélé
      const logoAlpha = eased;
      ctx.globalAlpha = logoAlpha;
      const s = eased * finalScale;
      ctx.drawImage(
        img,
        cx - (logoW * s) / 2 + ox,
        cy - (logoH * s) / 2 + oy,
        logoW * s,
        logoH * s,
      );
      ctx.globalAlpha = 1;
      ctx.restore();

      // rebord brillant
      if (eased > 0.05) {
        ctx.beginPath();
        ctx.arc(cx, cy, plateR, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(255,255,255,${0.35 * eased})`;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      // brillance (glare) qui traverse
      if (eased > 0.2) {
        const glareX = cx - plateR + plateR * 2 * ((t * 1.4) % 1);
        const g = ctx.createLinearGradient(glareX - 20, cy - plateR, glareX + 20, cy + plateR);
        g.addColorStop(0, "rgba(255,255,255,0)");
        g.addColorStop(0.5, `rgba(255,255,255,${0.25 * eased})`);
        g.addColorStop(1, "rgba(255,255,255,0)");
        ctx.fillStyle = g;
        ctx.fillRect(cx - plateR, cy - plateR, plateR * 2, plateR * 2);
      }

      raf = requestAnimationFrame(render);
    };

    raf = requestAnimationFrame(render);
    return () => cancelAnimationFrame(raf);
  }, [
    ready,
    logo,
    look,
    background,
    tileSize,
    logoScale,
    finalScale,
    logoOffset,
    loop,
    hold,
    speed,
  ]);

  return (
    <div
      className={cn("relative inline-flex items-center justify-center", className)}
      aria-label={label}
    >
      <canvas
        ref={canvasRef}
        className="block"
        style={{ width: tileSize, height: tileSize, maxWidth: "100%" }}
      />
    </div>
  );
}

export const GlassReveal21st = GlassIconReveal;

export default GlassIconReveal;
