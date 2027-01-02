import type { ReactNode } from "react";
import { cn } from "@/shared/ui";
import { formatMoney } from "@/shared/currency";
import { countLabel, pctText, signedR } from "./JournalUI";
import type { BucketRow, SessionKey } from "@/domain/journalAnalytics";

import { ExecutionMatrixCard } from "./ExecutionMatrixCard";

/* ── Helpers de rendu ─────────────────────────────────────────────────────── */

export function moneyText(
  v: number,
  hidden: boolean,
  opts: { signed?: boolean; compact?: boolean } = {},
) {
  if (hidden) return "••••";
  return formatMoney(v, {
    signed: opts.signed ?? true,
    compact: opts.compact,
    whole: true,
  });
}

export function pnlTone(v: number): "is-pos" | "is-neg" | "is-flat" {
  if (v > 0) return "is-pos";
  if (v < 0) return "is-neg";
  return "is-flat";
}

export function clampRatio(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

export function maxAbs(rows: { pnl: number }[]): number {
  return Math.max(1, ...rows.map((r) => Math.abs(r.pnl)));
}

export function RankedRow({
  label,
  sub,
  value,
  secondary,
  ratio,
  tone = "neutral",
  valueTone,
  hidden = false,
  onClick,
}: {
  label: ReactNode;
  sub?: ReactNode;
  value: ReactNode;
  secondary?: ReactNode;
  ratio: number;
  tone?: "neutral" | "is-pos" | "is-neg" | "is-flat";
  valueTone?: string;
  hidden?: boolean;
  onClick?: () => void;
}) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      {...(onClick ? { type: "button" as const, onClick } : {})}
      className={cn("lj-rank-row", onClick && "is-clickable")}
    >
      <div className="lj-rank-main">
        <span className="lj-rank-label">{label}</span>
        {sub && <span className="lj-rank-sub">{sub}</span>}
      </div>
      <div className="lj-rank-bar" aria-hidden="true">
        <span
          className={cn("lj-rank-fill", tone)}
          style={{ width: `${hidden ? 0 : clampRatio(ratio) * 100}%` }}
        />
      </div>
      <div className="lj-rank-end">
        <b className={cn(valueTone)}>{value}</b>
        {secondary && <span>{secondary}</span>}
      </div>
    </Tag>
  );
}

export function BucketRowView({
  row,
  max,
  hidden,
  mode = "pnl",
  onClick,
}: {
  row: BucketRow;
  max: number;
  hidden: boolean;
  mode?: "pnl" | "winrate";
  onClick?: () => void;
}) {
  const ratio = mode === "winrate" ? (row.winRate ?? 0) : Math.abs(row.pnl) / max;
  return (
    <RankedRow
      label={row.key}
      sub={
        mode === "winrate"
          ? `${countLabel(row.count)}${row.avgR !== null ? ` · avg ${signedR(row.avgR)}` : ""}`
          : `${countLabel(row.count)} · ${pctText(row.winRate)} win${row.avgR !== null ? ` · avg ${signedR(row.avgR)}` : ""}`
      }
      value={
        mode === "winrate"
          ? pctText(row.winRate)
          : hidden
            ? "••••"
            : formatMoney(row.pnl, { signed: true, whole: true })
      }
      secondary={
        mode === "winrate"
          ? hidden
            ? "••••"
            : formatMoney(row.pnl, { signed: true, compact: true })
          : `WR ${pctText(row.winRate)}`
      }
      ratio={ratio}
      tone={mode === "winrate" ? "neutral" : pnlTone(row.pnl)}
      valueTone={mode === "winrate" ? "lj-val" : `lj-val ${pnlTone(row.pnl)}`}
      hidden={hidden}
      onClick={onClick}
    />
  );
}

export function EmptyMini({ children }: { children: ReactNode }) {
  return <p className="lj-inline-empty">{children}</p>;
}

/* ── PERFORMANCE ──────────────────────────────────────────────────────────── */

export const SESSION_LABEL: Record<SessionKey, string> = {
  asia: "Asia",
  london: "London",
  ny_am: "NY AM",
  ny_pm: "NY PM",
};

export const CLOCK_SEGMENTS: { key: SessionKey; left: number; width: number }[] = [
  { key: "asia", left: 0, width: 8.333 },
  { key: "london", left: 8.333, width: 25 },
  { key: "ny_am", left: 33.333, width: 16.667 },
  { key: "ny_pm", left: 50, width: 25 },
  { key: "asia", left: 75, width: 25 },
];

export function sessionToFilter(key: SessionKey): "asia" | "london" | "newyork" {
  if (key === "asia") return "asia";
  if (key === "london") return "london";
  return "newyork";
}
