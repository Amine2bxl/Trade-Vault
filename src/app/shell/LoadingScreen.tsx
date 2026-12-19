import { Loader2 } from "@/shared/ui/icons";
import { BrandWord } from "@/shared/ui";
import { LuneaSymbol } from "@/shared/ui/LuneaSymbol";
import { useT } from "../i18n/LanguageContext";

/**
 * L'écran d'attente de l'application connectée.
 *
 * La marque y reprend exactement celle du rail et de la vitrine : le symbole
 * LUNEA (`LuneaSymbol`) puis le mot « LUNEA » d'un seul tenant (`BrandWord`).
 */
export default function LoadingScreen({ message }: { message?: string }) {
  const { t } = useT();
  return (
    <div
      className="relative h-dvh w-full overflow-hidden flex items-center justify-center px-6"
      style={{
        background: "var(--tv-bg)",
      }}
    >
      <div className="relative z-10 text-center animate-fade-in-up">
        <div className="flex items-center justify-center gap-2.5 mb-8">
          <LuneaSymbol className="h-[34px] w-[34px]" />
          <BrandWord className="text-[0.95rem] text-white" />
        </div>
        <Loader2 className="w-6 h-6 animate-spin text-cyan-400 mx-auto" />
        <p className="mt-4 text-sm text-slate-500">{message ?? t("common.loading")}</p>
      </div>
    </div>
  );
}
