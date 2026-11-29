import { positionFigures } from "../../../src/modules/platforms/snapshot";
import {
  initialRiskOf,
  positionToTradeRows,
  realizedOf,
} from "../../../src/modules/platforms/toTrade";
import { platformLabel } from "../../../src/modules/platforms/types";
import type { PendingReview, PendingShot } from "../storage/db";
import type { LedgerEntry } from "../storage/ledger";

/**
 * LA CARTE D'UN TRADE À VALIDER — ce que la fenêtre de revue affiche.
 *
 * Les chiffres sont ceux que TradeVault enregistrera : mêmes fonctions que le
 * serveur (`positionToTradeRows`, `initialRiskOf`, `realizedOf`). Ce qui est
 * inconnu reste `null` et la carte le dit ; rien n'est complété à la main.
 */

export interface ReviewCard {
  key: string;
  platform: string;
  platformLabel: string;
  symbol: string;
  contract: string | null;
  direction: "long" | "short";
  quantity: number;
  entryPrice: number | null;
  exitPrice: number | null;
  /** « 2023-03-14 09:31 » dans le fuseau de la plateforme. */
  entryTime: string;
  exitTime: string | null;
  timeZone: string;
  netPnl: number | null;
  pnlSource: string;
  risk: number | null;
  r: number | null;
  /** Désaccord entre sources, en clair (« Platform −41.24, fills −40.00 »). */
  discrepancy: string | null;
  shots: {
    entry: { data: string | null; note: string | null };
    exit: { data: string | null; note: string | null };
  };
  /** Trade connu de TradeVault ? */
  sync: "pending" | "synced" | "error";
  review: { quality: number; plan: "yes" | "no"; notes: string; sync: string } | null;
}

const SKIP_NOTE: Record<string, string> = {
  tab_hidden: "Not captured: the platform tab was not visible",
  window_minimized: "Not captured: the window was minimized",
  blank_frame: "Not captured: the page was not rendered",
  too_large: "Not captured: image too large",
};

function localStamp(iso: string, timeZone: string): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(iso));
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
    return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")}`;
  } catch {
    return iso.slice(0, 16).replace("T", " ");
  }
}

const money = (n: number) => `${n >= 0 ? "+" : "−"}$${Math.abs(n).toFixed(2)}`;

export function buildCard(
  entry: LedgerEntry,
  shots: { entry?: PendingShot; exit?: PendingShot },
  review: PendingReview | undefined,
  encode: (shot: PendingShot | undefined) => string | null,
): ReviewCard {
  const s = entry.snapshot;
  const figures = positionFigures(s.direction, s.legs);
  const rows = positionToTradeRows(s);
  const { pnl } = realizedOf(s);
  const risk = initialRiskOf(s);
  const closedAt = s.status === "closed" ? s.legs[s.legs.length - 1].at : null;
  const d = s.discrepancies?.[0];
  const note = (shot: PendingShot | undefined, kind: "entry" | "exit") => {
    if (shot?.blob) return null;
    if (shot?.skipped) return SKIP_NOTE[shot.skipped] ?? `Not captured: ${shot.skipped}`;
    return kind === "exit" && s.status !== "closed" ? null : "No screenshot";
  };
  return {
    key: entry.key,
    platform: s.platform,
    platformLabel: platformLabel(s.platform),
    symbol: s.symbol,
    contract: s.contract ?? null,
    direction: s.direction,
    quantity: figures.maxQuantity,
    entryPrice: figures.avgEntryPrice,
    exitPrice: figures.avgExitPrice,
    entryTime: localStamp(s.legs[0].at, s.sourceTimezone),
    exitTime: closedAt ? localStamp(closedAt, s.sourceTimezone) : null,
    timeZone: s.sourceTimezone,
    netPnl: rows.ok ? (rows.update.pnl as number) : pnl,
    pnlSource: s.provenance?.netPnl ?? (s.netPnl != null ? "dom" : "calculated"),
    risk,
    r: risk && pnl !== null ? Math.round((pnl / risk) * 100) / 100 : null,
    discrepancy: d
      ? `${d.field === "netPnl" ? "P&L" : d.field}: platform ${money(d.kept)}, fills ${money(d.other)}`
      : null,
    shots: {
      entry: { data: encode(shots.entry), note: note(shots.entry, "entry") },
      exit: { data: encode(shots.exit), note: note(shots.exit, "exit") },
    },
    sync: entry.sync,
    review: review
      ? { quality: review.quality, plan: review.plan, notes: review.notes, sync: review.sync }
      : null,
  };
}

/** Une image en `data:` pour la page (pas de réseau, pas de CSP `img-src`). */
export async function blobToDataUrl(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return `data:${blob.type || "image/jpeg"};base64,${btoa(binary)}`;
}
