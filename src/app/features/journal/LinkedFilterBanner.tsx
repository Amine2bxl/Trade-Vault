import { useT } from "@/app/i18n/LanguageContext";
import { fill } from "@/shared/plural";
import { X } from "@/shared/ui/icons";
import type { LinkedFilterPart } from "./linkedFilter";

/**
 * UN LIEN A RÉDUIT LA LISTE (page Erreurs, statistiques, Jarvis…). Le journal et
 * la bibliothèque le disent AVANT leurs chiffres, qui ne portent que sur ces
 * trades et se liraient sinon comme ceux du compte.
 */
export function LinkedFilterBanner({
  parts,
  count,
  onClear,
}: {
  parts: LinkedFilterPart[];
  /** Trades qui passent le filtre du lien, avant ceux de la page. */
  count: number;
  onClear: () => void;
}) {
  const { t } = useT();
  if (parts.length === 0) return null;
  return (
    <div
      role="status"
      className="mb-2.5 md:mb-3 flex shrink-0 items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-xs"
    >
      <span className="min-w-0 text-slate-400">
        {parts.map((part) => (
          <span key={`${part.label}${part.value}`}>
            {part.label && `${part.label} `}
            <span className="font-semibold text-white">{part.value}</span>
            {" · "}
          </span>
        ))}
        <span className="tv-num">{fill(t("count.trades"), { n: count })}</span>
      </span>
      <button
        type="button"
        onClick={onClear}
        className="ml-auto flex shrink-0 items-center gap-1 font-semibold text-slate-400 transition-colors hover:text-white pointer-coarse:-my-2 pointer-coarse:min-h-[44px] pointer-coarse:pl-3"
      >
        {t("common.clear")}
        <X className="h-3 w-3" />
      </button>
    </div>
  );
}
