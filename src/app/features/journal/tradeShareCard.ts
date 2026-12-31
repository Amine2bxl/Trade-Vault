import type { Trade } from "@/app/types";
import { isBreakEven } from "@/app/types";
import type { TKey } from "@/app/i18n/translations";
import { intlLocale } from "@/app/i18n/locale";
import { createShareCanvas, SHARE_H, SHARE_W } from "@/app/utils/shareImage";
import { measuredR } from "@/domain/trade";
import { formatPnl } from "@/domain/tradeCalcs";
import { SITE_DOMAIN } from "@/shared/site";

export interface TradeCard {
  title: string;
  headline: string;
  tone: "win" | "loss" | "flat";
  line: string;
}

/**
 * CE QU'UNE IMAGE DE TRADE MONTRE - le marché, le sens, la date, le résultat.
 *
 * Par défaut le montant est ABSENT : le résultat s'écrit en R, ou en « Gagnant /
 * Perdant » quand le risque n'est pas connu (jamais un R inventé). Les notes, la
 * stratégie, les erreurs, le compte et la taille n'y figurent jamais : une image
 * partagée ne se reprend pas.
 */
export function tradeCard(
  trade: Trade,
  opts: { amount: boolean; lang: string; t: (key: TKey) => string },
): TradeCard {
  const { amount, lang, t } = opts;
  const flat = isBreakEven(trade);
  const tone = flat ? "flat" : trade.pnl >= 0 ? "win" : "loss";
  const outcome = flat ? "BE" : t(tone === "win" ? "common.win" : "common.loss");
  const r = measuredR(trade);
  const inR = r === null ? null : `${r > 0 ? "+" : r < 0 ? "−" : ""}${Math.abs(r).toFixed(2)}R`;
  const day = new Date(`${trade.date}T12:00:00`).toLocaleDateString(intlLocale(lang), {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const direction =
    trade.direction === "long"
      ? t("common.long")
      : trade.direction === "short"
        ? t("common.short")
        : null;
  return {
    title: [trade.symbol, direction].filter(Boolean).join(" · "),
    headline: amount ? formatPnl(trade.pnl) : (inR ?? outcome),
    tone,
    line: [day, amount ? inR : null].filter(Boolean).join(" · "),
  };
}

const TONE = { win: "#34d399", loss: "#f87171", flat: "#fff" } as const;

export async function drawTradeCard(card: TradeCard): Promise<Blob> {
  const { c, font, toPng } = await createShareCanvas();
  font(600, 44);
  c.fillStyle = "#fff";
  c.fillText(card.title, 64, 250, SHARE_W - 128);
  font(600, 168);
  c.fillStyle = TONE[card.tone];
  c.fillText(card.headline, 56, 420, SHARE_W - 112);
  font(500, 30);
  c.fillStyle = "#cbd5e1";
  c.fillText(card.line, 64, 488, SHARE_W - 128);
  font(500, 22);
  c.fillStyle = "#94a3b8";
  c.textAlign = "right";
  c.fillText(SITE_DOMAIN, SHARE_W - 64, SHARE_H - 48);
  return toPng();
}
