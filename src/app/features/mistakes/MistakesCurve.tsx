import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { lazyPage } from "@/shared/lazy-page";
import type { Trade } from "@/app/types";
import { computeStats, formatPct, formatPnl } from "@/domain/tradeCalcs";
import { formatMoney } from "@/shared/currency";
import { cn } from "@/shared/ui/cn";
import { Check } from "@/shared/ui/icons";
import { useT } from "@/app/i18n/LanguageContext";
import { Kpi } from "@/shared/ui";

/* Le moteur en particules (WebGL) part dans son propre morceau. */
const ParticleEquityCurve = lazyPage(() =>
  import("@/shared/ui/particle/ParticleEquityCurve").then((m) => ({
    default: m.ParticleEquityCurve,
  })),
);

/* Même repère que `ParticleEquityCurve` : la courbe occupe X −1,2..1,2 et
   Y −0,66..0,62 dans l'espace de forme, centré sur la toile. Les repères des
   erreurs se posent ainsi sur les grains, sans dépendre du moteur WebGL. */
const BASE_Y = -0.66;
const TOP_Y = 0.62;
const X_MIN = -1.2;
const X_MAX = 1.2;
const MAX_MARKS = 12;

interface Mark {
  date: string;
  tx: number;
  equity: number;
  pnl: number;
  count: number;
  names: string[];
  x: number;
  y: number;
}

/**
 * LA COURBE, AU BAS DES ERREURS.
 *
 * Après la carte des erreurs, le trader voit où elles l'ont mené : sa courbe
 * d'equity en poussière (les creux sous le plus haut virent au rouge), puis
 * cinq chiffres lus dans le moteur de calcul — rien n'est recalculé ici.
 *
 * Les journées où une erreur a été cochée portent un repère posé sur la
 * courbe : au survol, la date, le P&L de ces trades et les erreurs cochées.
 * Sans aucune erreur, la page le dit d'un mot au lieu de laisser le vide.
 */
export function MistakesCurve({ trades }: { trades: Trade[] }) {
  const { t, lang } = useT();
  const stats = useMemo(() => computeStats(trades), [trades]);
  // Le point de départ (0) d'abord : la courbe part du compte vierge.
  const values = useMemo(() => [0, ...stats.equityCurve.map((p) => p.equity)], [stats.equityCurve]);
  const flagged = useMemo(() => trades.some((tr) => tr.mistakes.length > 0), [trades]);

  const stageRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const read = () => {
      const r = el.getBoundingClientRect();
      setSize({ w: r.width, h: r.height });
    };
    read();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const [active, setActive] = useState<string | null>(null);

  /* Les repères : une journée de la courbe dont au moins un trade porte une
     erreur. On garde les douze plus lourdes — au-delà, la courbe devient un
     semis de points et ne se lit plus. */
  const marks = useMemo<Mark[]>(() => {
    if (!flagged || values.length < 3) return [];
    const byDate = new Map<string, { pnl: number; count: number; names: Set<string> }>();
    for (const tr of trades) {
      if (tr.mistakes.length === 0) continue;
      const cur = byDate.get(tr.date) ?? { pnl: 0, count: 0, names: new Set<string>() };
      cur.pnl += tr.pnl;
      cur.count += 1;
      for (const m of tr.mistakes) cur.names.add(m);
      byDate.set(tr.date, cur);
    }
    const n = stats.equityCurve.length;
    if (n < 1) return [];
    let lo = Infinity;
    let hi = -Infinity;
    for (const v of values) {
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    const span = hi - lo || Math.max(1, Math.abs(hi) || 1);
    const pad = span * 0.1;
    const withPad = span + pad * 2;
    const unit = Math.max(1, Math.min(size.w / 2.75, size.h / 1.7));
    const yOf = (v: number) => BASE_Y + ((v - (lo - pad)) / withPad) * (TOP_Y - BASE_Y);
    const list: Mark[] = [];
    stats.equityCurve.forEach((p, i) => {
      const hit = byDate.get(p.date);
      if (!hit) return;
      const tx = (i + 1) / n;
      const xShape = X_MIN + tx * (X_MAX - X_MIN);
      list.push({
        date: p.date,
        tx,
        equity: p.equity,
        pnl: hit.pnl,
        count: hit.count,
        names: [...hit.names],
        x: size.w / 2 + xShape * unit,
        y: size.h / 2 - yOf(p.equity) * unit,
      });
    });
    return list
      .sort((a, b) => Math.abs(b.pnl) - Math.abs(a.pnl))
      .slice(0, MAX_MARKS)
      .sort((a, b) => a.tx - b.tx);
  }, [flagged, trades, stats.equityCurve, values, size.w, size.h]);

  const dateFmt = useMemo(
    () => new Intl.DateTimeFormat(lang, { day: "numeric", month: "short" }),
    [lang],
  );

  if (values.length < 3) return null;

  const pnlTone = stats.totalPnl >= 0 ? "pos" : "neg";

  return (
    <section className="tv-mistakes-curve dash-arrive" aria-labelledby="mistakes-curve-title">
      <header className="tv-section-head">
        <h2 id="mistakes-curve-title" className="tv-section-title">
          {t("mistakes.curveTitle")}
        </h2>
        <p className="tv-section-sub">{t("mistakes.curveSub")}</p>
      </header>

      <div className="tv-mistakes-curve-stage" ref={stageRef}>
        <Suspense fallback={null}>
          <ParticleEquityCurve values={values} grid={false} className="relative h-full w-full" />
        </Suspense>

        {!flagged && (
          <div className="mst-clean" role="status">
            <Check className="h-3.5 w-3.5" aria-hidden />
            <span>{t("mistakes.noMistakesGreat")}</span>
          </div>
        )}

        {marks.map((m) => (
          <button
            key={m.date}
            type="button"
            className={cn("mst-mark", m.pnl < 0 && "is-neg", active === m.date && "is-on")}
            style={{ left: m.x, top: m.y }}
            aria-label={`${dateFmt.format(new Date(`${m.date}T12:00:00`))} · ${m.names.join(", ")} · ${formatPnl(m.pnl)}`}
            onMouseEnter={() => setActive(m.date)}
            onMouseLeave={() => setActive(null)}
            onFocus={() => setActive(m.date)}
            onBlur={() => setActive(null)}
            onClick={() => setActive((a) => (a === m.date ? null : m.date))}
          >
            <span className="mst-mark-ring" aria-hidden />
            <span className="mst-mark-arrow" aria-hidden />
            {active === m.date && (
              <span className="mst-mark-pop glass-strong" role="status">
                <span className="mst-mark-pop-head">
                  <span className="mst-mark-pop-date tv-num">
                    {dateFmt.format(new Date(`${m.date}T12:00:00`))}
                  </span>
                  <span className="mst-mark-pop-count">
                    {t("mistakes.curveFlagged")} · {m.count}
                  </span>
                </span>
                <span
                  className={cn("mst-mark-pop-pnl tv-figure", m.pnl >= 0 ? "rp-pos" : "rp-neg")}
                >
                  {formatPnl(m.pnl)}
                </span>
                <span className="mst-mark-pop-names">{m.names.join(", ")}</span>
              </span>
            )}
          </button>
        ))}
      </div>

      <div className="tv-mistakes-curve-metrics">
        <Kpi
          label={t("dashboard.netPnl")}
          value={formatMoney(stats.totalPnl, { signed: true })}
          hint={`${stats.totalTrades} ${t("common.trades")}`}
          tone={pnlTone}
        />
        <Kpi label={t("stats.winRate")} value={formatPct(stats.winRate)} tone="neutral" />
        <Kpi
          label={t("dashboard.profitFactor")}
          value={stats.profitFactor === null ? "—" : stats.profitFactor.toFixed(2)}
          tone="neutral"
        />
        <Kpi
          label={t("dashboard.maxDrawdown")}
          value={stats.maxDrawdown > 0 ? formatMoney(-stats.maxDrawdown) : "—"}
          tone={stats.maxDrawdown > 0 ? "neg" : "neutral"}
        />
        <Kpi label={t("stats.trades")} value={String(stats.totalTrades)} tone="neutral" />
      </div>
    </section>
  );
}
