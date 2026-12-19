import { cn } from "./cn";

/**
 * Le MOT de la marque — « LUNEA » écrit.
 *
 * Le sigle est `LuneaSymbol` (organisme de métal liquide). Ici, seule la
 * composition du nom : capitales largement espacées, comme sur la planche
 * d'identité (« LUNEA — A LIVING INTELLIGENCE »). Un seul mot, une seule
 * graisse.
 */
export function BrandWord({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "leading-none font-bold tracking-[0.22em] whitespace-nowrap uppercase",
        className,
      )}
    >
      LUNEA
    </span>
  );
}

/** La signature complète : le nom, puis la promesse en dessous. */
export function BrandLockup({
  className,
  taglineClassName,
}: {
  className?: string;
  taglineClassName?: string;
}) {
  return (
    <span className={cn("inline-flex flex-col gap-1", className)}>
      <BrandWord />
      <span
        className={cn(
          "text-[0.5em] leading-none font-medium tracking-[0.32em] whitespace-nowrap text-white/45 uppercase",
          taglineClassName,
        )}
      >
        A Living Intelligence
      </span>
    </span>
  );
}
