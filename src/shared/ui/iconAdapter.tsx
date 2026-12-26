import { forwardRef } from "react";
import type { Icon as PhosphorIcon } from "@phosphor-icons/react";
import type { PhosphorWeightKept } from "./phosphorWeights";
import type { IconProps } from "./tradeGlyphs";

const FILLED = /(^|\s)fill-(?!none\b)/;

export function adapt(Icon: PhosphorIcon, name: string) {
  const Adapted = forwardRef<SVGSVGElement, IconProps>(function Adapted(
    { size = 24, strokeWidth: _stroke, absoluteStrokeWidth: _absolute, className, ...rest },
    ref,
  ) {
    const labelled = rest["aria-label"] != null || rest["aria-labelledby"] != null;
    // Seules ces graisses sont embarquées au build (`phosphorWeights.ts`).
    const weight: PhosphorWeightKept = className && FILLED.test(className) ? "fill" : "regular";
    return (
      <Icon
        ref={ref}
        size={size}
        weight={weight}
        aria-hidden={labelled ? undefined : true}
        className={className}
        {...(rest as Omit<IconProps, "size">)}
      />
    );
  });
  Adapted.displayName = name;
  return Adapted;
}
