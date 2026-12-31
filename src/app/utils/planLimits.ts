/**
 * Les limites d'usage, côté application.
 *
 * Une limite dépassée n'est pas une erreur technique : c'est un moment de
 * vente. On la signale donc avec un type dédié, pour que l'interface puisse
 * afficher la bonne offre plutôt qu'un « échec de l'enregistrement » qui ne dit
 * rien et ne vend rien.
 */
export type LimitKind = "accounts" | "trades" | "jarvis" | "pro";

export class PlanLimitError extends Error {
  readonly kind: LimitKind;
  constructor(kind: LimitKind) {
    super(`PLAN_LIMIT_${kind.toUpperCase()}`);
    this.name = "PlanLimitError";
    this.kind = kind;
  }
}

export function isPlanLimitError(e: unknown): e is PlanLimitError {
  return e instanceof PlanLimitError;
}

/**
 * Traduit un REFUS DE LA BASE en `PlanLimitError`.
 *
 * Les limites d'offre sont appliquées par la base (`enforce_account_quota`,
 * `enforce_copy_pro`), parce que le navigateur parle directement à PostgREST
 * avec son propre jeton. `PLAN_LIMIT_TRADES` n'existe plus depuis
 * `20261228120000_unlimited_free_trades.sql` ; il reste traduit pour une base où
 * cette migration n'est pas encore passée.
 *
 * Quand c'est la base qui refuse, l'erreur remonte sous la forme d'un message
 * PostgREST. Sans cette traduction, l'utilisateur verrait « new row violates
 * check constraint » à la place de l'offre : un mur technique au moment précis
 * où le produit a quelque chose à vendre.
 *
 * Rend `null` si l'erreur n'est pas une limite d'offre - l'appelant doit alors
 * la relancer telle quelle, jamais l'avaler.
 */
export function planLimitFromDbError(e: unknown): PlanLimitError | null {
  const message =
    typeof e === "string"
      ? e
      : e && typeof e === "object" && "message" in e
        ? String((e as { message: unknown }).message)
        : "";
  if (message.includes("PLAN_LIMIT_TRADES")) return new PlanLimitError("trades");
  if (message.includes("PLAN_LIMIT_ACCOUNTS")) return new PlanLimitError("accounts");
  // Une fonctionnalité réservée à Pro (recalibrage, synchro broker), refusée
  // par la base ou par `requireProPlan`.
  if (message.includes("PLAN_LIMIT_PRO")) return new PlanLimitError("pro");
  return null;
}
