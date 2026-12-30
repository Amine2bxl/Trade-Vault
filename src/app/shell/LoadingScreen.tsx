import { useLayoutEffect } from "react";
import { useT } from "../i18n/LanguageContext";
import { holdTradeVaultIntro } from "./tradevaultIntroStore";

/**
 * La porte de chargement de l'application connectée.
 *
 * Elle ne dessine plus d'écran à elle : elle RETIENT l'intro TradeVault
 * (`TradeVaultIntro`, montée une seule fois à la racine) tant qu'elle est montée.
 * Vérification du compte, chargement de l'onboarding… toutes ces étapes se
 * succèdent sous le même symbole 3D, qui ne se démonte jamais entre deux :
 * plus de saut d'un écran de chargement à l'autre. Le fond noir rendu ici
 * n'est qu'un plancher, sous l'intro.
 */
export default function LoadingScreen({ message }: { message?: string }) {
  const { t } = useT();
  const label = message ?? t("common.loading");
  useLayoutEffect(() => holdTradeVaultIntro(label), [label]);
  return <div className="h-dvh w-full bg-black" aria-busy="true" />;
}
