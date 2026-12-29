import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useT } from "@/app/i18n/LanguageContext";
import { useTheme } from "@/app/contexts/ThemeContext";
import { formatMoney } from "@/shared/currency";
import { formatAxisMoney } from "@/app/trading/chartTheme";
import type { ProjectionBand, StrategyProjection } from "@/modules/probability/strategy";
import { InfoTip } from "@/shared/ui";
import { fanScale, sliceAt, type ProjectionView } from "./monteCarloViz";

export interface ProjectionBaseline {
  capital: ProjectionBand[];
  drawdowns: ProjectionBand[];
  objectives: ProjectionBand[];
  config: StrategyProjection["config"];
  profitProbability: number;
  medianPnl: number;
  drawdown95: number;
  passProbability: number;
}

const PAD = { left: 62, top: 14, bottom: 30 };
const PLOT_HEIGHT = 400;
const SLICE_BINS = 44;
/** La tranche : le vide avant elle, ses barres, puis la place des montants. */
const SLICE = { gap: 10, bars: 124, labels: 74 };
const SLICE_NARROW = { gap: 6, bars: 46, labels: 0 };

/** Trois montants au bord de l'éventail, écartés s'ils se touchent. */
function edgeLabels(rows: { key: string; y: number }[]) {
  const [high, mid, low] = rows;
  const clear = 17;
  return {
    [high.key]: Math.min(high.y, mid.y - clear),
    [mid.key]: mid.y,
    [low.key]: Math.max(low.y, mid.y + clear),
  };
}

/**
 * L'ÉVENTAIL ET SA TRANCHE (TV-028). À gauche, les 10 000 trajectoires et leur
 * médiane ; à droite, sur le MÊME axe, combien d'entre elles passent à chaque
 * montant au trade pointé. Une perte est hachurée, un gain est plein.
 */
export function StrategyChart({
  result,
  view,
  baseline,
  cloud,
}: {
  result: StrategyProjection;
  view: ProjectionView;
  baseline: ProjectionBaseline | null;
  cloud: boolean;
}) {
  const { t } = useT();
  const { active } = useTheme();
  const uid = useId().replace(/:/g, "");
  const root = useRef<HTMLDivElement>(null),
    cloudImage = useRef<HTMLImageElement>(null);
  const [width, setWidth] = useState(700),
    [at, setAt] = useState<number | null>(null);
  const { points, config: c } = result;
  const dd = view === "drawdown";
  const bands = view === "capital" ? result.capital : dd ? result.drawdowns : result.objectives;
  const baseBands =
    baseline && baseline.config.trades === c.trades
      ? view === "capital"
        ? baseline.capital
        : dd
          ? baseline.drawdowns
          : baseline.objectives
      : undefined;
  const {
    top: hi,
    bottom: lo,
    ticks,
  } = useMemo(() => {
    const all = [...bands, ...(baseBands ?? [])];
    const limits = dd
      ? [c.lossLimit]
      : view === "objective"
        ? [c.balance, c.balance + c.target, c.balance - c.lossLimit]
        : [c.balance];
    return fanScale([...limits, ...all.map((p) => p.p5), ...all.map((p) => p.p95)], view);
  }, [bands, baseBands, c, dd, view]);
  const narrow = width < 560;
  const left = narrow ? 48 : PAD.left;
  const side = narrow ? SLICE_NARROW : SLICE;
  const plotWidth = Math.max(1, width - left - side.gap - side.bars - side.labels),
    plotHeight = PLOT_HEIGHT - PAD.top - PAD.bottom;
  const plotRight = left + plotWidth,
    sliceLeft = plotRight + side.gap;
  const x = useCallback(
    (step: number) => left + (step / c.trades) * plotWidth,
    [left, c.trades, plotWidth],
  );
  const y = useCallback(
    (value: number) => PAD.top + ((hi - value) / (hi - lo)) * plotHeight,
    [hi, lo, plotHeight],
  );
  const path = (key: "p5" | "p25" | "p50" | "p75" | "p95", rows = bands) =>
    rows.map((p, i) => `${i ? "L" : "M"}${x(p.step).toFixed(2)},${y(p[key]).toFixed(2)}`).join(" ");
  const area = (low: "p5" | "p25", high: "p95" | "p75") =>
    `${path(high)} ${[...bands]
      .reverse()
      .map((p) => `L${x(p.step).toFixed(2)},${y(p[low]).toFixed(2)}`)
      .join(" ")} Z`;

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.max(200, entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const el = cloudImage.current;
    if (!el) return;
    const raster = document.createElement("canvas");
    const ctx = raster.getContext("2d");
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const pixelWidth = Math.round(width * dpr),
      pixelHeight = Math.round(PLOT_HEIGHT * dpr);
    el.style.visibility = "hidden";
    el.removeAttribute("src");
    if (!cloud) return;
    el.onload = () => {
      el.style.visibility = "visible";
    };
    // Le navigateur résout aussi bien une couleur hex que les tokens oklch.
    ctx.fillStyle = getComputedStyle(el).getPropertyValue("--tv-accent").trim();
    ctx.fillRect(0, 0, 1, 1);
    const color = Array.from(ctx.getImageData(0, 0, 1, 1).data);
    ctx.clearRect(0, 0, pixelWidth, pixelHeight);
    let worker: Worker | null = null;
    let imageUrl: string | null = null;
    try {
      worker = new Worker(new URL("./cloud.worker.ts", import.meta.url), { type: "module" });
      worker.onmessage = (event: MessageEvent<{ blob: Blob }>) => {
        imageUrl = URL.createObjectURL(event.data.blob);
        el.src = imageUrl;
        worker?.terminate();
      };
      worker.onerror = () => worker?.terminate();
      worker.postMessage({
        matrix: dd ? result.drawdownPaths : result.paths,
        points,
        stops: result.objectiveStops,
        endBalances: result.objectiveBalances,
        runs: result.runs,
        width: pixelWidth,
        height: pixelHeight,
        left: left * dpr,
        top: PAD.top * dpr,
        plotWidth: plotWidth * dpr,
        plotHeight: plotHeight * dpr,
        lo,
        hi,
        trades: c.trades,
        objective: view === "objective",
        color,
      });
    } catch {
      /* Les bandes et la médiane restent utilisables sans le nuage. */
    }
    return () => {
      worker?.terminate();
      el.onload = null;
      if (imageUrl) URL.revokeObjectURL(imageUrl);
    };
  }, [result, view, cloud, width, lo, hi, left, plotWidth, plotHeight, c, points, dd, active]);

  const selected = at === null ? bands.length - 1 : Math.min(at, bands.length - 1),
    point = bands[selected];
  const slice = useMemo(
    () => sliceAt(result, view, selected, { top: hi, bottom: lo }, SLICE_BINS),
    [result, view, selected, hi, lo],
  );
  const pct = (slice.share * 100).toFixed(1) + "%";
  const selectAt = (clientX: number) => {
    const box = root.current?.getBoundingClientRect();
    if (!box) return;
    setAt(
      Math.round(
        Math.max(0, Math.min(1, (clientX - box.left - left) / plotWidth)) * (points.length - 1),
      ),
    );
  };
  const label =
    view === "objective" ? t("lab.reachedBy") : dd ? t("lab.currentDip") : t("lab.positiveAt");
  const labels = edgeLabels(
    dd
      ? [
          { key: "p5", y: y(point.p5) },
          { key: "p50", y: y(point.p50) },
          { key: "p95", y: y(point.p95) },
        ]
      : [
          { key: "p95", y: y(point.p95) },
          { key: "p50", y: y(point.p50) },
          { key: "p5", y: y(point.p5) },
        ],
  );
  const caption = t(
    view === "capital"
      ? "lab.capitalCaption"
      : dd
        ? "lab.ddCaption"
        : c.drawdownType === "static"
          ? "lab.objectiveCaption"
          : "lab.trailingCaption",
  );
  return (
    <div className="mc-chart-shell">
      <div className="mc-readout" aria-live="off">
        <span className="tv-figure mc-readout-step">
          {t("lab.tradeAt").replace("{n}", String(point.step))}
        </span>
        <span>
          {t("lab.median")} <strong className="tv-figure">{formatMoney(point.p50)}</strong>
        </span>
        <span>
          {label} <strong className="tv-figure">{pct}</strong>
        </span>
      </div>
      <div ref={root} className="mc-chart" style={{ height: PLOT_HEIGHT }}>
        <img ref={cloudImage} alt="" aria-hidden="true" className="mc-cloud" />
        <svg
          className="mc-chart-svg"
          viewBox={`0 0 ${width} ${PLOT_HEIGHT}`}
          width="100%"
          height={PLOT_HEIGHT}
          role="slider"
          tabIndex={0}
          aria-label={t("lab.chartAccessible")}
          aria-valuemin={0}
          aria-valuemax={c.trades}
          aria-valuenow={point.step}
          aria-valuetext={`${point.step}: ${formatMoney(point.p5)} — ${formatMoney(point.p50)} — ${formatMoney(point.p95)}`}
          onPointerMove={(e) => selectAt(e.clientX)}
          onPointerDown={(e) => selectAt(e.clientX)}
          onPointerLeave={() => setAt(null)}
          onKeyDown={(e) => {
            if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
            e.preventDefault();
            setAt((i) =>
              e.key === "Home"
                ? 0
                : e.key === "End"
                  ? bands.length - 1
                  : Math.max(
                      0,
                      Math.min(
                        bands.length - 1,
                        (i ?? bands.length - 1) + (e.key === "ArrowRight" ? 1 : -1),
                      ),
                    ),
            );
          }}
        >
          <defs>
            <clipPath id={`${uid}-clip`}>
              <rect x={left} y={PAD.top} width={plotWidth} height={plotHeight} />
            </clipPath>
            {/* En unités du dessin : une médiane parfaitement plate n'a pas de
                boîte, et un dégradé relatif ne la peindrait pas. */}
            <linearGradient
              id={`${uid}-metal`}
              gradientUnits="userSpaceOnUse"
              x1={left}
              x2={plotRight}
              y1={0}
              y2={0}
            >
              <stop offset="0%" stopColor="#8b9199" />
              <stop offset="38%" stopColor="#f6f7f9" />
              <stop offset="62%" stopColor="#b4bac2" />
              <stop offset="100%" stopColor="#ffffff" />
            </linearGradient>
            <radialGradient id={`${uid}-bead`} cx="0.36" cy="0.3" r="0.8">
              <stop offset="0%" stopColor="#ffffff" />
              <stop offset="45%" stopColor="#c3c8cf" />
              <stop offset="78%" stopColor="#5d636b" />
              <stop offset="100%" stopColor="#d9dde2" />
            </radialGradient>
            <pattern
              id={`${uid}-hatch`}
              width={4}
              height={4}
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(45)"
            >
              <rect width={4} height={4} className="mc-hatch-ground" />
              <rect width={2} height={4} className="mc-hatch-line" />
            </pattern>
          </defs>
          {ticks.map((value) => (
            <g key={value}>
              <line className="mc-grid" x1={left} x2={plotRight} y1={y(value)} y2={y(value)} />
              <text className="mc-axis" x={left - 9} y={y(value) + 4} textAnchor="end">
                {narrow ? formatAxisMoney(value) : formatMoney(value, { whole: true })}
              </text>
            </g>
          ))}
          {(narrow ? [0, 0.5, 1] : [0, 0.25, 0.5, 0.75, 1]).map((q) => (
            <text
              key={q}
              className="mc-axis"
              x={x(c.trades * q)}
              y={PLOT_HEIGHT - 8}
              textAnchor="middle"
            >
              {Math.round(c.trades * q)}
            </text>
          ))}
          <g clipPath={`url(#${uid}-clip)`}>
            <path d={area("p5", "p95")} className="mc-band-90" />
            <path d={area("p25", "p75")} className="mc-band" />
            <path d={path("p5")} className="mc-edge" />
            <path d={path("p95")} className="mc-edge" />
            {!dd && (
              <line
                x1={left}
                x2={plotRight}
                y1={y(c.balance)}
                y2={y(c.balance)}
                className="mc-start"
              />
            )}
            {(dd || (view === "objective" && c.drawdownType === "static")) && (
              <line
                x1={left}
                x2={plotRight}
                y1={y(dd ? c.lossLimit : c.balance - c.lossLimit)}
                y2={y(dd ? c.lossLimit : c.balance - c.lossLimit)}
                className="mc-limit"
              />
            )}
            {view === "objective" && (
              <line
                x1={left}
                x2={plotRight}
                y1={y(c.balance + c.target)}
                y2={y(c.balance + c.target)}
                className="mc-target"
              />
            )}
            {baseBands && <path d={path("p50", baseBands)} className="mc-baseline" />}
            <path d={path("p50")} className="mc-median" stroke={`url(#${uid}-metal)`} />
          </g>
          {at !== null && (
            <line
              x1={x(point.step)}
              x2={x(point.step)}
              y1={PAD.top}
              y2={PLOT_HEIGHT - PAD.bottom}
              className="mc-crosshair"
            />
          )}
          <circle cx={x(point.step)} cy={y(point.p50)} r={5} fill={`url(#${uid}-bead)`} />
          {/* La tranche au trade pointé. */}
          <g className="mc-slice">
            <line
              x1={sliceLeft}
              x2={sliceLeft}
              y1={PAD.top}
              y2={PLOT_HEIGHT - PAD.bottom}
              className="mc-slice-axis"
            />
            {slice.bins.map((bin) => {
              const top = Math.min(y(bin.from), y(bin.to)),
                height = Math.max(1, Math.abs(y(bin.from) - y(bin.to)) - 1.5);
              let from = sliceLeft + 1;
              return (["loss", "neutral", "gain"] as const).map((tone) => {
                if (!bin[tone]) return null;
                const w = Math.max(1, (bin[tone] / slice.peak) * (side.bars - 1));
                const start = from;
                from += w;
                return (
                  <rect
                    key={`${bin.from}-${tone}`}
                    x={start}
                    y={top}
                    width={w}
                    height={height}
                    className={`is-${tone}`}
                    fill={tone === "loss" ? `url(#${uid}-hatch)` : undefined}
                  />
                );
              });
            })}
            {side.labels > 0 &&
              (["p95", "p50", "p5"] as const).map((key) => (
                <text
                  key={key}
                  x={width - 2}
                  y={labels[key] + 4}
                  textAnchor="end"
                  className={key === "p50" ? "mc-slice-mid" : "mc-slice-end"}
                >
                  {formatMoney(point[key], { whole: true })}
                </text>
              ))}
          </g>
        </svg>
      </div>
      <div className="mc-legend">
        <span>
          <i className="mc-key-line" />
          {t("lab.median")}
        </span>
        <span>
          <i className="mc-key-band" />
          {t("lab.middle50")}
        </span>
        <span>
          <i className="mc-key-edge" />
          {t("lab.middle90")}
        </span>
        {baseBands && (
          <span>
            <i className="mc-key-baseline" />
            {t("lab.reference")}
          </span>
        )}
        {/* La lecture du graphe, en infobulle au bout de la légende. */}
        <InfoTip text={caption} />
      </div>
      {narrow && (
        <div className="mc-range">
          <span>
            {t("lab.lower5")} <strong className="tv-figure">{formatMoney(point.p5)}</strong>
          </span>
          <span>
            {t("lab.upper5")} <strong className="tv-figure">{formatMoney(point.p95)}</strong>
          </span>
        </div>
      )}
    </div>
  );
}
