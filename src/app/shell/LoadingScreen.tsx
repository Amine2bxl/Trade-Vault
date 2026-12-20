import { BrandWord } from "@/shared/ui";
import { GlassIconReveal } from "@/shared/ui/liquid-glass-logo-reveal";
import { useT } from "../i18n/LanguageContext";

/**
 * L'écran d'attente de l'application connectée.
 *
 * Le symbole LUNEA se construit en 3D dans le verre liquide
 * (`GlassLogoReveal`, WebGL) : la classe `lg-logo-reveal--bare` retire la
 * plaque sombre du composant pour que le verre et le symbole flottent sur le
 * fond de la page, sans bords noirs. Le mot de la marque vient dessous.
 */
export default function LoadingScreen({ message }: { message?: string }) {
  const { t } = useT();
  return (
    <div
      className="relative h-dvh w-full overflow-hidden flex flex-col items-center justify-center gap-6 px-6"
      style={{ background: "var(--tv-bg)" }}
    >
      <div className="relative z-10 flex flex-col items-center text-center animate-fade-in-up">
        <GlassIconReveal
          logo="/branding/lunea-symbol.svg"
          speed={1}
          tileSize={220}
          className="lg-logo-reveal--bare"
        />
        <BrandWord className="mt-3 text-[0.95rem] text-white" />
        <div className="mt-8 w-full max-w-sm">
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
