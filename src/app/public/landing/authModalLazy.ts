import { useEffect } from "react";
import { lazyPage } from "@/shared/lazy-page";

const charger = () => import("./AuthModal");

/** La fenêtre de connexion, chargée à la demande : elle amène le client
 *  Supabase, que ni la vitrine ni les tarifs n'utilisent pour s'afficher. */
export const AuthModal = lazyPage(() => charger().then((m) => ({ default: m.AuthModal })));

/** Son code se télécharge pendant que le navigateur est au repos : au clic,
 *  elle s'ouvre tout de suite au lieu d'attendre son fichier, sans rien
 *  afficher, une seconde sur une connexion lente. */
export function usePrechargeAuthModal(): void {
  useEffect(() => {
    const precharger = () => void charger().catch(() => {});
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(precharger, { timeout: 4000 });
      return () => window.cancelIdleCallback(id);
    }
    const id = window.setTimeout(precharger, 2000);
    return () => window.clearTimeout(id);
  }, []);
}
