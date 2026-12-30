import { useEffect, useId, useState } from "react";
import type { Trade } from "@/app/types";
import { useT } from "@/app/i18n/LanguageContext";
import { canShareImage, saveImage, shareImage, SHARE_H, SHARE_W } from "@/app/utils/shareImage";
import { SITE_URL } from "@/shared/site";
import { Button, Modal } from "@/shared/ui";
import { Download, Share2, X } from "@/shared/ui/icons";
import { drawTradeCard, tradeCard } from "./tradeShareCard";

/**
 * PARTAGER UN TRADE EN IMAGE. L'aperçu EST l'image envoyée : ce qu'on voit ici
 * est exactement ce qui part. Montant masqué à chaque ouverture, sans mémoire
 * du dernier choix : l'afficher doit rester un geste volontaire.
 */
export default function ShareTradeDialog({
  trade,
  onClose,
}: {
  trade: Trade;
  onClose: () => void;
}) {
  const { t, lang } = useT();
  const titleId = useId();
  const [amount, setAmount] = useState(false);
  const [image, setImage] = useState<{ blob: Blob; url: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const card = tradeCard(trade, { amount, lang, t });
  const alt = `${card.title}, ${card.headline}, ${card.line}`;
  const key = JSON.stringify(card);

  useEffect(() => {
    let live = true;
    let url: string | null = null;
    setFailed(false);
    // L'ancienne image disparaît tout de suite : sinon « Enregistrer », pressé
    // juste après avoir masqué le montant, enverrait celle qui le montre encore.
    setImage(null);
    drawTradeCard(JSON.parse(key))
      .then((blob) => {
        if (!live) return;
        url = URL.createObjectURL(blob);
        setImage({ blob, url });
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [key]);

  // La fiche du trade, dessous, écoute aussi Échap et les flèches : elle se
  // fermerait ou changerait de trade derrière cette fenêtre.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" && e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      e.stopPropagation();
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const share = async () => {
    if (!image) return;
    try {
      setFailed(false);
      await shareImage(image.blob, "tradevault-trade.png", { title: card.title, url: SITE_URL });
    } catch {
      setFailed(true);
    }
  };

  return (
    <Modal open onClose={onClose} size="md" labelledBy={titleId} backdropClassName="bg-black/80">
      <header className="flex items-center justify-between border-b border-white/[0.06] px-4 py-3 md:px-6">
        <h2 id={titleId} className="text-base font-semibold text-white">
          {t("shareTrade.title")}
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label={t("common.close")}
          className="grid h-11 w-11 place-items-center rounded-xl text-slate-400 transition-colors hover:bg-white/5 hover:text-white"
        >
          <X className="h-5 w-5" />
        </button>
      </header>
      <div className="space-y-4 p-4 md:p-6">
        <div
          className="overflow-hidden rounded-xl border border-[var(--tv-border)] bg-black"
          style={{ aspectRatio: `${SHARE_W} / ${SHARE_H}` }}
        >
          {image && <img src={image.url} alt={alt} className="h-full w-full" />}
        </div>
        <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 text-sm text-slate-200">
          <input
            type="checkbox"
            checked={amount}
            onChange={(e) => setAmount(e.target.checked)}
            className="h-4 w-4 accent-white"
          />
          {t("shareTrade.showAmount")}
        </label>
        <p className="text-xs leading-relaxed text-slate-400">{t("shareTrade.privacy")}</p>
        {failed && (
          <p role="alert" className="text-sm text-amber-200">
            {t("shareTrade.failed")}
          </p>
        )}
        <div className="flex gap-2">
          {canShareImage() && (
            <Button className="h-11 flex-1" disabled={!image} onClick={() => void share()}>
              <Share2 className="h-4 w-4" aria-hidden />
              {t("shareTrade.share")}
            </Button>
          )}
          <Button
            variant={canShareImage() ? "ghost" : "primary"}
            className="h-11 flex-1"
            disabled={!image}
            onClick={() => image && saveImage(image.blob, "tradevault-trade.png")}
          >
            <Download className="h-4 w-4" aria-hidden />
            {t("shareTrade.save")}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
