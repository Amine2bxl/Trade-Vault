/**
 * LES INTERRUPTEURS DES TÂCHES PLANIFIÉES — module pur, testé sans réseau.
 *
 * Aucune tâche n'a jamais tourné en production : `CRON_SECRET` y manque. Le
 * jour où le propriétaire l'ajoute, rien ne doit partir d'un coup. Trois
 * réglages, tous fermés par défaut :
 *
 *   • `CRON_TASKS` — l'état de chaque tâche : `on`, `dry` (à blanc) ou `off`.
 *     Une tâche absente de la liste tourne À BLANC : elle compte ce qu'elle
 *     ferait, l'enregistre, et n'écrit rien d'autre.
 *     Exemple : `economic-calendar:on, market-history:on, broker-sync:off`.
 *   • `CRON_ALLOW` — les effets qui sortent du serveur : e-mails,
 *     notifications, appels IA payants. Une tâche `on` sans effet autorisé fait
 *     son travail interne et compte ce qu'elle n'a pas envoyé.
 *     Exemple : `welcome-email, report-push`.
 *   • Une valeur illisible vaut « à blanc » : une faute de frappe ne doit
 *     jamais ouvrir un envoi.
 */

export const CRON_TASK_IDS = [
  "monthly-reports",
  "lifecycle-emails",
  "goal-reminders",
  "maintenance",
  "economic-calendar",
  "market-history",
  "pattern-scan",
  "broker-sync",
] as const;
export type CronTaskId = (typeof CRON_TASK_IDS)[number];

export type CronMode = "on" | "dry" | "off";

/** Ce qui sort du serveur : atteint un utilisateur, ou coûte de l'argent. */
export const CRON_EFFECTS = [
  "welcome-email",
  "first-trade-email",
  "trial-email",
  "winback-email",
  "report-push",
  "goal-push",
  "ai",
] as const;
export type CronEffect = (typeof CRON_EFFECTS)[number];

export function cronMode(
  task: CronTaskId,
  raw: string | undefined = process.env.CRON_TASKS,
): CronMode {
  let mode: CronMode = "dry";
  for (const entry of (raw ?? "").split(",")) {
    const [name, value] = entry.split(":").map((s) => s.trim().toLowerCase());
    if (name !== task) continue;
    mode = value === "on" || value === "off" ? value : "dry";
  }
  return mode;
}

export function effectAllowed(
  effect: CronEffect,
  raw: string | undefined = process.env.CRON_ALLOW,
): boolean {
  return (raw ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .includes(effect);
}
