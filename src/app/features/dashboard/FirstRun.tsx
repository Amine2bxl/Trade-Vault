import { ArrowRight, Check, Eye, Plus, Upload, X, type IconComponent } from "@/shared/ui/icons";
import { Card } from "@/shared/ui";
import { cn } from "@/shared/ui/cn";
import { fill } from "@/shared/plural";
import { useT } from "@/app/i18n/LanguageContext";
import type { FirstStep } from "./firstSteps";

/**
 * LE PREMIER ÉCRAN D'UN COMPTE NEUF.
 *
 * Trois départs, un appui chacun : saisir, importer, regarder avec des
 * exemples. L'ancien écran n'offrait qu'un lien gris vers l'import.
 */
export function FirstRun({
  onAddTrade,
  onOpenImport,
  onLoadExamples,
}: {
  onAddTrade: () => void;
  onOpenImport?: () => void;
  onLoadExamples?: () => void;
}) {
  const { t } = useT();
  const starts: {
    icon: IconComponent;
    label: string;
    sub: string;
    run?: () => void;
  }[] = [
    { icon: Plus, label: t("common.addTrade"), sub: t("firstRun.addSub"), run: onAddTrade },
    {
      icon: Upload,
      label: t("firstRun.import"),
      sub: t("firstRun.importSub"),
      run: onOpenImport,
    },
    {
      icon: Eye,
      label: t("firstRun.examples"),
      sub: t("firstRun.examplesSub"),
      run: onLoadExamples,
    },
  ];
  return (
    <section className="mx-auto w-full max-w-4xl py-10 text-center md:py-20">
      <h2 className="text-[clamp(1.5rem,3.4vw,2.25rem)] font-semibold leading-tight tracking-[-0.03em] text-white">
        {t("empty.title")}
      </h2>
      <p className="mx-auto mt-3 max-w-md text-balance text-sm leading-6 text-slate-400">
        {t("empty.subtitle")}
      </p>
      <div className="mt-8 grid gap-3 text-left md:grid-cols-3">
        {starts.map(
          ({ icon: Icon, label, sub, run }, i) =>
            run && (
              <button
                key={label}
                type="button"
                onClick={run}
                className={cn(
                  "group flex items-center gap-4 rounded-2xl border p-4 transition-colors md:min-h-[168px] md:flex-col md:items-start md:p-5",
                  i === 0
                    ? "border-white/25 bg-white/[0.07] hover:bg-white/[0.1]"
                    : "border-[var(--tv-border)] bg-[var(--tv-plate-1)] hover:border-white/20 hover:bg-white/[0.04]",
                )}
              >
                <span
                  className={cn(
                    "grid h-10 w-10 shrink-0 place-items-center rounded-full",
                    i === 0 ? "bg-white text-black" : "bg-white/[0.06] text-white",
                  )}
                >
                  <Icon className="h-[18px] w-[18px]" aria-hidden />
                </span>
                <span className="min-w-0 flex-1 text-left md:mt-auto md:flex-none">
                  <span className="block text-[15px] font-semibold text-white">{label}</span>
                  <span className="mt-1 block text-[13px] leading-5 text-slate-400">{sub}</span>
                </span>
              </button>
            ),
        )}
      </div>
    </section>
  );
}

/** Des trades d'exemple comptent dans les chiffres : on le dit, et on les retire en un appui. */
export function ExamplesNotice({ count, onRemove }: { count: number; onRemove: () => void }) {
  const { t } = useT();
  return (
    <p className="mb-3 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[13px] text-slate-400">
      {fill(t("firstRun.examplesIn"), { n: count })}
      <button
        type="button"
        onClick={onRemove}
        className="inline-flex min-h-[32px] items-center font-semibold text-white underline-offset-4 hover:underline"
      >
        {t("firstRun.examplesRemove")}
      </button>
    </p>
  );
}

/** Les étapes qui restent après le premier trade. Se ferme, et ne revient plus. */
export function FirstSteps({
  steps,
  onRun,
  onDismiss,
}: {
  steps: readonly FirstStep[];
  onRun: (id: FirstStep["id"]) => void;
  onDismiss: () => void;
}) {
  const { t } = useT();
  const done = steps.filter((s) => s.done).length;
  return (
    <Card className="dash-arrive mb-3 p-4 md:px-5" role="region" aria-label={t("steps.title")}>
      <div className="flex items-center gap-3">
        <h2 className="tv-title">{t("steps.title")}</h2>
        <span className="tv-num text-xs text-slate-500">
          {done}/{steps.length}
        </span>
        <button
          type="button"
          onClick={onDismiss}
          aria-label={t("common.close")}
          className="-mr-2 ml-auto grid h-8 w-8 place-items-center rounded-full text-slate-500 transition-colors hover:bg-white/[0.06] hover:text-white"
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>
      <ol className="mt-2 grid gap-x-6 md:grid-cols-3">
        {steps.map((s, i) => (
          <li key={s.id}>
            <button
              type="button"
              disabled={s.done}
              onClick={() => onRun(s.id)}
              className="group flex min-h-[44px] w-full items-center gap-3 text-left"
            >
              <span
                className={cn(
                  "tv-num grid h-6 w-6 shrink-0 place-items-center rounded-full text-[11px] font-semibold",
                  s.done ? "bg-white text-black" : "border border-white/25 text-slate-300",
                )}
              >
                {s.done ? <Check className="h-3.5 w-3.5" aria-hidden /> : i + 1}
              </span>
              <span
                className={cn(
                  "min-w-0 flex-1 text-[13px]",
                  s.done ? "text-slate-500" : "font-semibold text-white",
                )}
              >
                {t(`steps.${s.id}`)}
              </span>
              {!s.done && (
                <ArrowRight
                  className="h-4 w-4 shrink-0 text-slate-500 transition-transform group-hover:translate-x-0.5 group-hover:text-white"
                  aria-hidden
                />
              )}
            </button>
          </li>
        ))}
      </ol>
    </Card>
  );
}
