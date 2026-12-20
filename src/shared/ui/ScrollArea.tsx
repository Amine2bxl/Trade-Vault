import type { ComponentProps } from "react";
import { cn } from "./cn";

/**
 * LA RÉGION LONGUE D'UNE PAGE — une liste, un tableau, un fil.
 *
 * Depuis D-025 (2026-12-20), la page coule : la région s'allonge avec elle et
 * c'est `<main>` qui défile, le fond avec. Le nom et la classe `tv-scroll`
 * restent comme repère (en-têtes collants des tableaux, `.ff-table`).
 */
export function ScrollArea({ className, children, ...rest }: ComponentProps<"div">) {
  return (
    <div className={cn("tv-scroll", className)} {...rest}>
      {children}
    </div>
  );
}
