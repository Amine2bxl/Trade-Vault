import { BrandWord } from "@/shared/ui";
import { GlassIconReveal } from "@/shared/ui/liquid-glass-logo-reveal";
import { LuneaSymbol } from "@/shared/ui/LuneaSymbol";
import { useT } from "../i18n/LanguageContext";

export default function LoadingScreen({ message }: { message?: string }) {
  const { t } = useT();
  return (
    <div
      className="relative h-dvh w-full overflow-hidden flex items-center justify-center px-6"
      style={{ background: "var(--tv-bg)" }}
    >
      {/* Intro glassmorphisme */}
      <div className="relative z-10 w-full max-w-sm rounded-2xl border border-white/10 bg-white/[0.04] backdrop-blur-xl px-8 py-10 text-center shadow-[0_20px_60px_-30px_rgba(0,0,0,0.6)]">
        <div className="flex items-center justify-center gap-2.5 mb-6">
          <LuneaSymbol className="h-[34px] w-[34px]" />
          <BrandWord className="text-[0.95rem] text-white" />
        </div>
        <div className="mb-6 flex items-center justify-center">
          <GlassIconReveal logo="/icon-192.png" speed={0.45} tileSize={160} />
        </div>
        {/* Barre de chargement fluide chrome */}
        <div className="mx-auto mb-4 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
          <div
            className="h-full w-1/3 rounded-full"
            style={{
              background:
                "linear-gradient(90deg, rgba(255,255,255,0.2), rgba(255,255,255,0.95), rgba(255,255,255,0.2))",
              animation: "tv-chrome-bar 1.6s ease-in-out infinite",
            }}
          />
        </div>
        <p className="text-sm text-slate-400">{message ?? t("common.loading")}</p>
      </div>
      <style>{`
        @keyframes tv-chrome-bar {
          0% { transform: translateX(-120%); }
          100% { transform: translateX(320%); }
        }
      `}</style>
    </div>
  );
}
