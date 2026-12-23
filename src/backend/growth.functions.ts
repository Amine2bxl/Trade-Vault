import { createServerFn } from "@tanstack/react-start";
import { requireAdminAccess } from "./require-admin";

/**
 * QUE DEVIENNENT LES INSCRITS — pour la page `/dev/growth`, réservée aux
 * adresses de `ADMIN_EMAILS` (la garde est ici, pas dans la page).
 *
 * Des nombres par semaine d'inscription, calculés en base sur les tables du
 * produit : ni compte, ni traceur, conforme à la page « Cookies ».
 */
export interface ActivationCohort {
  week: string;
  signups: number;
  onboarded: number;
  firstTrade: number;
  fiveTrades: number;
  stillActive: number;
  paying: number;
}

export interface ActivationReport {
  /** `false` tant que la migration `activation_cohorts` n'est pas appliquée. */
  available: boolean;
  cohorts: ActivationCohort[];
}

export const activationReport = createServerFn({ method: "GET" })
  .middleware([requireAdminAccess])
  .handler(async (): Promise<ActivationReport> => {
    const { serviceClient } = await import("./billing.server");
    const sb = serviceClient();
    if (!sb) return { available: false, cohorts: [] };
    const { data, error } = await sb.rpc("activation_cohorts", { p_weeks: 12 });
    if (error) return { available: false, cohorts: [] };
    return {
      available: true,
      cohorts: ((data ?? []) as Record<string, unknown>[]).map((r) => ({
        week: String(r.week),
        signups: Number(r.signups),
        onboarded: Number(r.onboarded),
        firstTrade: Number(r.first_trade),
        fiveTrades: Number(r.five_trades),
        stillActive: Number(r.still_active),
        paying: Number(r.paying),
      })),
    };
  });
