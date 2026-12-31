import { serviceClient, userFromRequest } from "./billing.server";
import { needsExpiry } from "../domain/entitlement";
import {
  welcomeEmail,
  firstTradeEmail,
  trialEndingEmail,
  winbackEmail,
  type Email,
  type OnboardingProfile,
} from "./email-templates.server";

// E-mails de cycle de vie.
//
//   POST /api/emails/welcome        - envoyé par l'app à la fin de l'accueil.
//   GET  /api/cron/lifecycle-emails - passage quotidien : échéances d'accès,
//                                     bienvenues manquées, premier trade,
//                                     fin d'essai, relance.
//
// La clé primaire (user_id, email_key) de `email_log` empêche tout doublon :
// une insertion en conflit veut dire « déjà envoyé ». Un envoi qui échoue
// REND sa réservation, sinon le message serait perdu pour toujours.
//
// Rien ne part sans autorisation : `CRON_ALLOW` (voir `cron-tasks.ts`).

import { json } from "../shared/response";
import { effectAllowed, type CronEffect } from "./cron-tasks";
import { runCronTask, safeError, type CronResult } from "./cron-runner.server";

function siteUrl(request: Request): string {
  return process.env.PUBLIC_SITE_URL ?? new URL(request.url).origin;
}

/**
 * Un envoi. Les journaux ne portent que la SORTE d'e-mail et un code : le
 * sujet contient un prénom, la réponse du fournisseur une adresse.
 */
async function sendEmail(kind: string, to: string, { subject, html }: Email): Promise<boolean> {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM ?? "TradeVault <onboarding@resend.dev>";
  if (!key) {
    console.error(`[email] ${kind} non envoyé : RESEND_API_KEY absente`);
    return false;
  }
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({ from, to, subject, html }),
    });
    if (!res.ok) console.error(`[email] ${kind} refusé par le fournisseur`, res.status);
    return res.ok;
  } catch (e) {
    console.error(`[email] ${kind} non envoyé`, safeError(e));
    return false;
  }
}

function toProfile(row: any): OnboardingProfile {
  return {
    // Le prénom de l'onboarding (jarvis_first_name) prime sur le nom du compte.
    name: row.jarvis_first_name || row.name || "",
    language: row.language,
    goal: row.onboarding_goal,
    style: row.onboarding_style,
    experience: row.onboarding_experience,
    usesIct: row.onboarding_uses_ict,
    assets: row.onboarding_assets ?? [],
    pain: row.onboarding_pain,
  };
}

const PROFILE_COLS =
  "id, name, email, language, jarvis_first_name, onboarding_goal, onboarding_style, onboarding_experience, onboarding_uses_ict, onboarding_assets, onboarding_pain";

/** Insert-first dedupe: returns true when this call won the right to send. */
async function claimEmail(sb: any, userId: string, key: string): Promise<boolean> {
  const { error } = await sb.from("email_log").insert({ user_id: userId, email_key: key });
  return !error; // conflict (already sent) or failure - don't send
}

/**
 * Bascule en `expired` les lignes dont la période payée est écoulée.
 *
 * La DÉCISION revient au prédicat partagé `needsExpiry`, pas au filtre SQL : la
 * requête n'est qu'une pré-sélection (elle évite de lire toute la table), la
 * règle vit dans `domain/entitlement`. Les deux ne peuvent donc pas diverger.
 */
async function expireBatch(
  sb: any,
  rows: { user_id: string; current_period_end: string | null }[],
  now: Date,
): Promise<number> {
  let expired = 0;
  for (const row of rows) {
    if (!needsExpiry(row)) continue;
    const { error } = await sb
      .from("subscriptions")
      .update({ plan: "free", status: "expired", updated_at: now.toISOString() })
      .eq("user_id", row.user_id)
      // Garde de concurrence : si un paiement a rouvert l'accès entre la
      // lecture et l'écriture, la ligne n'est plus `active` sur cette période
      // et on ne doit surtout pas la refermer.
      .eq("status", "active")
      .eq("current_period_end", row.current_period_end);
    if (!error) expired++;
  }
  return expired;
}

/** Rend la réservation d'un envoi raté : le prochain passage réessaiera. */
async function releaseEmail(sb: any, userId: string, key: string): Promise<void> {
  await sb.from("email_log").delete().eq("user_id", userId).eq("email_key", key);
}

/** Réserve, lit le profil, envoie. Un échec à n'importe quelle étape libère. */
async function deliver(
  sb: any,
  userId: string,
  key: string,
  build: (p: OnboardingProfile) => Email,
  address?: string | null,
): Promise<boolean> {
  if (!(await claimEmail(sb, userId, key))) return false;
  try {
    const { data: prof } = await sb
      .from("profiles")
      .select(PROFILE_COLS)
      .eq("id", userId)
      .maybeSingle();
    const to = address || prof?.email;
    if (to && (await sendEmail(key, to, build(toProfile(prof ?? {}))))) return true;
  } catch (e) {
    console.error(`[email] ${key} non envoyé`, safeError(e));
  }
  await releaseEmail(sb, userId, key);
  return false;
}

// ── Bienvenue, demandée par l'app à la fin de l'accueil ─────────────────────
export async function handleWelcomeEmail(request: Request): Promise<Response> {
  const user = await userFromRequest(request);
  if (!user) return json({ error: "unauthorized" }, 401);
  const sb = serviceClient();
  if (!sb) return json({ error: "server misconfigured" }, 500);
  // Coupé : rien n'est réservé, le passage quotidien pourra encore l'envoyer.
  if (!effectAllowed("welcome-email")) return json({ sent: false, reason: "disabled" });

  const site = siteUrl(request);
  const sent = await deliver(sb, user.id, "welcome", (p) => welcomeEmail(p, site), user.email);
  return json({ sent });
}

// ── Passage quotidien ───────────────────────────────────────────────────────
export async function handleLifecycleCron(request: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET;
  const auth = request.headers.get("authorization");
  if (!secret || auth !== `Bearer ${secret}`) return json({ error: "unauthorized" }, 401);
  return runCronTask("lifecycle-emails", async ({ dry }) => {
    const sb = serviceClient();
    if (!sb) return { error: "supabase service credentials missing" };
    return lifecyclePass(sb, siteUrl(request), dry);
  });
}

/** E-mails envoyés au plus par passage et par sorte. Ce qui déborde part au
 *  passage suivant, sans doublon grâce à `email_log`. */
const EMAIL_BATCH = 200;
/** Une bienvenue manquée n'est rattrapée que si le compte a moins de trois
 *  jours : au-delà, elle surprendrait plus qu'elle n'aiderait. */
const WELCOME_CATCH_UP_DAYS = 3;
/** Le rappel du premier trade part entre deux et sept jours après l'accueil :
 *  plus tôt il presse, plus tard le compte a oublié ce qu'il était venu faire. */
const FIRST_TRADE_DAYS = [2, 7] as const;

/**
 * Les comptes qui ont déjà noté un VRAI trade (les exemples ne comptent pas).
 * Par tours : la base rend au plus `db.max_rows` lignes, et un seul trader actif
 * pouvait remplir la page en cachant les autres. En cas d'échec de lecture,
 * tout le monde est réputé en avoir un : se taire plutôt qu'écrire à tort.
 */
async function withRealTrade(sb: any, ids: string[]): Promise<Set<string>> {
  const found = new Set<string>();
  let rest = ids;
  while (rest.length > 0) {
    const { data, error } = await sb
      .from("trades")
      .select("user_id")
      .in("user_id", rest)
      .not("is_example", "is", true)
      .limit(1000);
    if (error) return new Set(ids);
    if (!data?.length) break;
    for (const t of data as { user_id: string }[]) found.add(t.user_id);
    rest = rest.filter((id) => !found.has(id));
  }
  return found;
}

export async function lifecyclePass(sb: any, site: string, dry: boolean): Promise<CronResult> {
  const now = new Date();
  const iso = now.toISOString();
  const at = (days: number) => new Date(now.getTime() + days * 86_400_000).toISOString();

  // 1. Les essais dépassés retombent en gratuit.
  const { data: overdue } = await sb
    .from("subscriptions")
    .select("user_id")
    .eq("status", "trialing")
    .eq("source", "trial")
    .lt("trial_ends_at", iso)
    .limit(1000);
  const expiredTrials = (overdue ?? []).length;
  if (!dry && expiredTrials > 0) {
    await sb
      .from("subscriptions")
      .update({ plan: "free", status: "expired", updated_at: iso })
      .eq("status", "trialing")
      .eq("source", "trial")
      .lt("trial_ends_at", iso);
  }

  // 2. LES PÉRIODES PAYÉES ÉCOULÉES. Une charge crypto achète une période fixe
  // et un accès offert porte une date de fin : rien d'autre ne les ferme en
  // base. `domain/entitlement` ferme déjà l'accès en LECTURE ; ce balayage
  // aligne la base. Stripe est EXCLU : son webhook est la seule autorité.
  // PAGINÉ : sans borne, PostgREST tronque en silence à `db.max_rows`. Les
  // lignes fermées quittent le filtre, donc la page suivante repart après les
  // seules lignes restées en place.
  const EXPIRY_PAGE = 500;
  let expiredPaid = 0;
  let kept = 0;
  for (let page = 0; page < 200; page++) {
    const { data: lapsedPaid } = await sb
      .from("subscriptions")
      .select("user_id, plan, status, source, trial_ends_at, current_period_end")
      .eq("status", "active")
      .in("source", ["crypto", "comp", "promo"])
      .not("current_period_end", "is", null)
      .lt("current_period_end", iso)
      .order("user_id", { ascending: true })
      .range(kept, kept + EXPIRY_PAGE - 1);
    const rows = lapsedPaid ?? [];
    if (rows.length === 0) break;
    const closed = dry
      ? rows.filter((r: { user_id: string }) => needsExpiry(r as never)).length
      : await expireBatch(sb, rows, now);
    expiredPaid += closed;
    kept += dry ? rows.length : rows.length - closed;
    if (rows.length < EXPIRY_PAGE) break;
  }

  // 3. Les e-mails. Chaque sorte a son interrupteur ; coupée ou à blanc, elle
  // compte les messages qui seraient partis, sans rien réserver.
  const result: CronResult = { expiredTrials, expiredPaid };
  const send = async (
    kind: "welcome" | "firstTrade" | "trialEnding" | "winback",
    key: string,
    effect: CronEffect,
    candidates: { user_id: string }[],
    build: (p: OnboardingProfile) => Email,
  ) => {
    const ids = candidates.map((c) => c.user_id);
    let pending = ids;
    if (ids.length > 0) {
      const { data: done } = await sb
        .from("email_log")
        .select("user_id")
        .eq("email_key", key)
        .in("user_id", ids);
      const already = new Set((done ?? []).map((d: { user_id: string }) => d.user_id));
      pending = ids.filter((id) => !already.has(id));
    }
    if (dry || !effectAllowed(effect)) {
      result[`${kind}Waiting`] = pending.length;
      return;
    }
    let sent = 0;
    for (const id of pending) if (await deliver(sb, id, key, build)) sent++;
    result[`${kind}Sent`] = sent;
    result[`${kind}Failed`] = pending.length - sent;
  };

  const { data: arrived } = await sb
    .from("profiles")
    .select("id")
    .gte("onboarded_at", at(-WELCOME_CATCH_UP_DAYS))
    .order("onboarded_at", { ascending: false })
    .limit(EMAIL_BATCH);
  await send(
    "welcome",
    "welcome",
    "welcome-email",
    (arrived ?? []).map((r: { id: string }) => ({ user_id: r.id })),
    (p) => welcomeEmail(p, site),
  );

  // Accueil fini, aucun trade noté : un rappel, un seul.
  const { data: idle } = await sb
    .from("profiles")
    .select("id")
    .lte("onboarded_at", at(-FIRST_TRADE_DAYS[0]))
    .gte("onboarded_at", at(-FIRST_TRADE_DAYS[1]))
    .order("onboarded_at", { ascending: true })
    .limit(EMAIL_BATCH);
  const idleIds = (idle ?? []).map((r: { id: string }) => r.id);
  const started = await withRealTrade(sb, idleIds);
  await send(
    "firstTrade",
    "first_trade",
    "first-trade-email",
    idleIds.filter((id: string) => !started.has(id)).map((id: string) => ({ user_id: id })),
    (p) => firstTradeEmail(p, site),
  );

  // L'essai gratuit n'existe plus depuis le 2026-08-27 : ces deux requêtes ne
  // trouvent que des essais ouverts avant.
  const { data: ending } = await sb
    .from("subscriptions")
    .select("user_id")
    .eq("status", "trialing")
    .eq("source", "trial")
    .gt("trial_ends_at", iso)
    .lte("trial_ends_at", at(2))
    .limit(EMAIL_BATCH);
  await send("trialEnding", "trial_ending", "trial-email", ending ?? [], (p) =>
    trialEndingEmail(p, site),
  );

  // Essai fini depuis 3 à 10 jours : la borne basse épargne les vieux comptes.
  const { data: lapsed } = await sb
    .from("subscriptions")
    .select("user_id")
    .eq("status", "expired")
    .eq("source", "trial")
    .lte("trial_ends_at", at(-3))
    .gte("trial_ends_at", at(-10))
    .limit(EMAIL_BATCH);
  await send("winback", "winback", "winback-email", lapsed ?? [], (p) => winbackEmail(p, site));

  return result;
}
