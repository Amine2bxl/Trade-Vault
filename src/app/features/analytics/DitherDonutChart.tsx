/**
 * DONUT EN DITHERING — adapté de DitherDonutChart (21st.dev).
 *
 * Remplace le camembert Recharts de « Win / Loss » dans Analyse : les parts
 * réelles (gains, pertes, neutres) sont dessinées en points sur un canvas,
 * la part qui change glisse d'un état à l'autre, et le taux de réussite vit
 * au centre. Pas de faux filtres ni de données d'exemple : tout vient des
 * trades filtrés par la page. Mouvement réduit et canvas hors écran respectés.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";

export interface DonutSegment {
  name: string;
  value: number;
  /** Couleur pleine (hex) — les couleurs de donnée P&L sont fixes. */
  color: string;
}

interface DitherDonutChartProps {
  segments: DonutSegment[];
  /** Ce qui s'affiche au centre au repos (« 39.2% » ou « — »). */
  centerValue: string;
  centerLabel: string;
}

const smoothstep = (min: number, max: number, value: number) => {
  const x = Math.max(0, Math.min(1, (value - min) / (max - min)));
  return x * x * (3 - 2 * x);
};

const hash = (x: number, y: number) => {
  const h = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return h - Math.floor(h);
};

const hexToRgba = (hex: string, alpha: number) => {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
};

/** Un secteur arrondi du donut, tracé dans le repère logique de 200 × 200. */
const drawRoundedWedge = (
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rIn: number,
  rOut: number,
  aStart: number,
  aEnd: number,
  cr: number,
) => {
  const sweep = aEnd - aStart;
  if (sweep <= 0.001) return;
  const maxCr = Math.min(cr, (rOut - rIn) / 2, (sweep * rIn) / 2);
  const crIn = maxCr;
  const crOut = maxCr;

  const aStartIn = aStart + crIn / rIn;
  const aEndIn = aEnd - crIn / rIn;
  const aStartOut = aStart + crOut / rOut;
  const aEndOut = aEnd - crOut / rOut;

  ctx.moveTo(cx + rIn * Math.cos(aStartIn), cy + rIn * Math.sin(aStartIn));
  ctx.arc(cx, cy, rIn, aStartIn, aEndIn);
  ctx.arcTo(
    cx + rIn * Math.cos(aEnd),
    cy + rIn * Math.sin(aEnd),
    cx + rOut * Math.cos(aEnd),
    cy + rOut * Math.sin(aEnd),
    crIn,
  );
  ctx.arcTo(
    cx + rOut * Math.cos(aEnd),
    cy + rOut * Math.sin(aEnd),
    cx + rOut * Math.cos(aEndOut),
    cy + rOut * Math.sin(aEndOut),
    crOut,
  );
  ctx.arc(cx, cy, rOut, aEndOut, aStartOut, true);
  ctx.arcTo(
    cx + rOut * Math.cos(aStart),
    cy + rOut * Math.sin(aStart),
    cx + rIn * Math.cos(aStart),
    cy + rIn * Math.sin(aStart),
    crOut,
  );
  ctx.arcTo(
    cx + rIn * Math.cos(aStart),
    cy + rIn * Math.sin(aStart),
    cx + rIn * Math.cos(aStartIn),
    cy + rIn * Math.sin(aStartIn),
    crIn,
  );
};

export default function DitherDonutChart({
  segments,
  centerValue,
  centerLabel,
}: DitherDonutChartProps) {
  const reduce = useReducedMotion() ?? false;
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rect = useRef({ width: 0, height: 0 });
  const isVisible = useRef(true);

  const { values, shares, total } = useMemo(() => {
    const vals = segments.map((s) => Math.max(0, s.value));
    const sum = vals.reduce((a, b) => a + b, 0);
    return {
      values: vals,
      shares: vals.map((v) => (sum > 0 ? v / sum : 0)),
      total: sum,
    };
  }, [segments]);

  const segmentsRef = useRef(segments);
  segmentsRef.current = segments;
  const sharesRef = useRef(shares);
  sharesRef.current = shares;
  const hoverRef = useRef(hoverIndex);
  useEffect(() => {
    hoverRef.current = hoverIndex;
  }, [hoverIndex]);

  // Interpolation des parts : le donut glisse d'une répartition à l'autre.
  const timeRef = useRef(0);
  const morphStartRef = useRef(0);
  const fromSharesRef = useRef<number[]>([]);
  const targetSharesRef = useRef<number[]>([]);
  const dispSharesRef = useRef<number[]>([]);

  useEffect(() => {
    if (dispSharesRef.current.length === 0) {
      dispSharesRef.current = [...shares];
      fromSharesRef.current = [...shares];
      targetSharesRef.current = [...shares];
      return;
    }
    fromSharesRef.current = [...dispSharesRef.current];
    targetSharesRef.current = [...shares];
    morphStartRef.current = performance.now();
  }, [shares]);

  // Taille du canvas : un seul observateur, jamais de reflow par frame.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const resize = () => {
      const r = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      rect.current = { width: r.width, height: r.height };
      canvas.width = Math.max(1, Math.round(r.width * dpr));
      canvas.height = Math.max(1, Math.round(r.height * dpr));
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    const io = new IntersectionObserver(
      (entries) => {
        isVisible.current = entries[0]?.isIntersecting ?? true;
      },
      { threshold: 0.05 },
    );
    io.observe(canvas);
    return () => {
      ro.disconnect();
      io.disconnect();
    };
  }, []);

  useEffect(() => {
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      if (!isVisible.current) return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const { width: logW, height: logH } = rect.current;
      if (logW === 0 || logH === 0) return;

      timeRef.current += reduce ? 0 : 0.02;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const size = 200;

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const scaleX = (logW * dpr) / size;
      const scaleY = (logH * dpr) / size;
      ctx.scale(scaleX, scaleY);

      // Progression de la transition entre deux répartitions.
      let t = 1;
      if (!reduce && morphStartRef.current > 0) {
        t = Math.min(1, (performance.now() - morphStartRef.current) / 500);
      }
      const e = 1 - Math.pow(2, -10 * t);
      for (let i = 0; i < targetSharesRef.current.length; i++) {
        const from = fromSharesRef.current[i] ?? 0;
        const to = targetSharesRef.current[i] ?? 0;
        dispSharesRef.current[i] = from + (to - from) * e;
      }

      const segs = segmentsRef.current;
      const currentHover = hoverRef.current;
      let startAngle = -Math.PI / 2;
      const gap = 0.07;

      for (let i = 0; i < dispSharesRef.current.length; i++) {
        const share = dispSharesRef.current[i] ?? 0;
        const seg = segs[i];
        if (share <= 0 || !seg) continue;

        const sweep = share * Math.PI * 2;
        const aStart = startAngle + gap / 2;
        let aEnd = startAngle + sweep - gap / 2;
        if (aEnd < aStart) aEnd = aStart;

        ctx.save();
        const isHovered = currentHover === i;
        const isAnyHovered = currentHover !== null;

        if (isHovered) {
          const mid = (aStart + aEnd) / 2;
          ctx.translate(Math.cos(mid) * 6, Math.sin(mid) * 6);
        }

        ctx.beginPath();
        drawRoundedWedge(ctx, 100, 100, 55, 86, aStart, aEnd, 6);
        ctx.clip();

        ctx.globalAlpha = isHovered ? 1 : isAnyHovered ? 0.3 * 0.72 : 0.72;
        ctx.fillStyle = seg.color;

        if (isHovered) {
          ctx.shadowColor = hexToRgba(seg.color, 0.55);
          ctx.shadowBlur = 5;
        }

        const cell = 4.6;
        const t2 = timeRef.current;
        for (let x = 14; x <= 186; x += cell) {
          for (let y = 14; y <= 186; y += cell) {
            const dx = x - 100;
            const dy = y - 100;
            const dist = Math.sqrt(dx * dx + dy * dy);
            if (dist < 55 - cell || dist > 86 + cell) continue;

            const a = Math.atan2(dy, dx);
            let normalizedA = a - aStart;
            while (normalizedA < 0) normalizedA += Math.PI * 2;
            while (normalizedA >= Math.PI * 2) normalizedA -= Math.PI * 2;
            if (normalizedA > aEnd - aStart) continue;

            const fullness = smoothstep(0.62, 1.0, (dist - 55) / (86 - 55));
            const waveRaw = reduce
              ? 0
              : Math.sin(dist * 0.1 - t2) +
                Math.sin(a * 3 + t2 * 1.5) +
                Math.sin(dx * 0.05 + dy * 0.05 + t2 * 2);
            const wave = smoothstep(-1.5, 1.5, waveRaw);
            const jitter = hash(x, y);

            const dot =
              cell *
              ((isHovered ? 0.46 : 0.34) + 0.36 * fullness + 0.26 * wave) *
              (0.78 + 0.42 * jitter);

            ctx.fillRect(x - dot / 2, y - dot / 2, dot, dot);
          }
        }

        ctx.restore();
        startAngle += sweep;
      }
    };

    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [reduce]);

  const hovered = hoverIndex !== null ? segments[hoverIndex] : null;
  const hoveredShare = hoverIndex !== null ? (shares[hoverIndex] ?? 0) : 0;
  const center = hovered
    ? { value: `${Math.round(hoveredShare * 100)}%`, label: hovered.name }
    : { value: centerValue, label: centerLabel };

  return (
    <div className="flex flex-col items-center gap-3">
      <div className="relative h-40 w-40 shrink-0 md:h-44 md:w-44">
        <canvas ref={canvasRef} className="block h-full w-full" aria-hidden="true" />
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="tv-figure text-xl text-white md:text-2xl">{center.value}</span>
          <span className="max-w-24 truncate text-[10px] text-slate-500">{center.label}</span>
        </div>
      </div>

      {total > 0 && (
        <ul className="w-full space-y-1">
          {segments.map((seg, i) => {
            const isActive = hoverIndex === i;
            const pct = Math.round((shares[i] ?? 0) * 100);
            return (
              <li
                key={seg.name}
                onMouseEnter={() => setHoverIndex(i)}
                onMouseLeave={() => setHoverIndex(null)}
                className={`flex cursor-default items-center justify-between rounded-xl border px-2.5 py-1.5 transition-colors ${
                  isActive
                    ? "border-[var(--tv-border-strong)] bg-white/[0.05]"
                    : "border-transparent"
                }`}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: seg.color }}
                    aria-hidden="true"
                  />
                  <span className="truncate text-xs font-medium text-slate-200">{seg.name}</span>
                </span>
                <span className="flex shrink-0 items-center gap-3">
                  <span className="tv-figure tv-num text-xs text-slate-300">
                    {values[i].toLocaleString()}
                  </span>
                  <span className="tv-num w-9 text-right text-[11px] text-slate-500">{pct}%</span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
