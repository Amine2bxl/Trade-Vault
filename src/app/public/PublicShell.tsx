import { BrandWord } from "@/shared/ui/Brand";
import { TradeVaultSymbol } from "@/shared/ui/TradeVaultSymbol";

/**
 * Le repli SSR des écrans AUTHENTIFIÉS (`/journal`, `/settings`, …).
 *
 * Ce composant coûte quelques centaines d'octets et tient le même rôle : la
 * première image d'un visiteur non connecté qui ouvre `/journal`, le temps que
 * l'authentification se résolve côté client. Ensuite `App` prend la main et
 * rend, lui, la vraie landing (chargée à la demande) ou l'application.
 *
 * Ces routes sont en `noindex` (voir `head` dans `$page.tsx`).
 */
export default function PublicShell() {
  return (
    <div className="public-shell min-h-dvh flex flex-col items-center justify-center gap-4 bg-[var(--tv-bg)] px-6 text-center">
      <a href="/" className="flex flex-col items-center gap-4" aria-label="TradeVault">
        <TradeVaultSymbol className="h-14 w-14" />
        <BrandWord className="text-xl text-white" />
      </a>
    </div>
  );
}
