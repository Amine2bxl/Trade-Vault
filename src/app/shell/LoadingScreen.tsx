import { BrandWord } from "@/shared/ui";
import { GlassIconReveal } from "@/shared/ui/liquid-glass-logo-reveal";
import { LuneaSymbol } from "@/shared/ui/LuneaSymbol";
import { useT } from "../i18n/LanguageContext";

export default function LoadingScreen({ message }: { message?: string }) {
  const { t } = useT();
  return (
    <div
      className="relative h-dvh w-full overflow-hidden flex flex-col items-center justify-center gap-6 px-6"
      style={{ background: "var(--tv-bg)" }}
    >
      <div className="flex items-center justify-center gap-2.5">
        <LuneaSymbol className="h-[34px] w-[34px]" />
        <BrandWord className="text-[0.95rem] text-white" />
      </div>
      <div className="flex items-center justify-center">
        <GlassIconReveal logo="/icon-192.png" speed={0.45} tileSize={160} />
      </div>
      <div className="w-full max-w-sm">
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
        <p className="text-center text-sm text-slate-400">{message ?? t("common.loading")}</p>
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
