import { cn } from "./cn";

/**
 * Le MOT de la marque - « TradeVault » écrit.
 *
 * Le sigle est `TradeVaultSymbol` (le logo Liquid Chrome : T, V et barres
 * en chrome brillant). Ici, seule la composition du nom : un seul mot, une seule
 * graisse.
 */
export function BrandWord({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "leading-none font-semibold tracking-[-0.025em] whitespace-nowrap [font-family:var(--font-display,Inter),system-ui,sans-serif]",
        className,
      )}
    >
      TradeVault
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
