import { TREND_STROKE } from "@/app/trading/chartTheme";
import type { ReactNode } from "react";
import { Card, InfoTip, cn } from "@/shared/ui";

/**
 * LA CARTE DE GRAPHIQUE — une seule coque pour tous les graphes d'Analyse.
 *
 * Même titre, même mention, même légende, même rythme vertical : un graphe se
 * lit comme le voisin du dessus. La légende vit dans l'en-tête (à droite sur
 * largeur suffisante), donc le graphique garde toute sa hauteur.
 */
export type ChartLegendKind = "pnl" | "dot" | "line" | "dash";

export interface ChartLegendItem {
  label: string;
  kind: ChartLegendKind;
  /** Couleur explicite ; sinon le jeton de la série (vert P&L, gris secondaire). */
  color?: string;
}

export function ChartCard({
  title,
  hint,
  legend,
  action,
  className,
  children,
}: {
  title: string;
  hint?: string;
  legend?: ChartLegendItem[];
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Card className={cn("p-3 md:p-4 animate-fade-in-up", className)}>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="min-w-0">
          <h3 className="tv-title flex items-center gap-1.5">
            {title}
            {hint && <InfoTip text={hint} />}
          </h3>
        </div>
        {(legend?.length || action) && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {legend?.map((item) => (
              <span key={item.label} className="flex items-center gap-1.5">
                <LegendSwatch kind={item.kind} color={item.color} />
                <span className="text-[11px] text-slate-500">{item.label}</span>
              </span>
            ))}
            {action}
          </div>
        )}
      </div>
      {children}
    </Card>
  );
}

function LegendSwatch({ kind, color }: { kind: ChartLegendKind; color?: string }) {
  if (kind === "pnl") {
    return (
      <span className="flex items-center gap-0.5" aria-hidden>
        <span className="h-2 w-2 rounded-sm" style={{ background: "var(--tv-chart-green)" }} />
        <span className="h-2 w-2 rounded-sm" style={{ background: "var(--tv-chart-red)" }} />
      </span>
    );
  }
  if (kind === "line") {
    return (
      <span
        className="h-0.5 w-4 rounded-full"
        style={{ background: color ?? TREND_STROKE }}
        aria-hidden
      />
    );
  }
  if (kind === "dash") {
    return (
      <span
        className="w-4 border-t border-dashed"
        style={{ borderColor: color ?? "var(--tv-text-secondary)" }}
        aria-hidden
      />
    );
  }
  return (
    <span
      className="h-2 w-2 rounded-full"
      style={{ background: color ?? "var(--tv-text-secondary)" }}
      aria-hidden
    />
  );
}

export function ChartEmpty({ label, className }: { label: string; className?: string }) {
  return (
    <div className={cn("flex h-40 items-center justify-center text-sm text-slate-600", className)}>
      {label}
    </div>
  );
}
