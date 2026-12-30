// Gabarits des e-mails de cycle de vie : HTML autonome, styles en ligne (les
// clients de messagerie lisent mal `<style>`). Fond #050607, plaque #13151a.
//
// Chaque gabarit existe en FRANÇAIS et en ANGLAIS, choisi par la langue du
// compte (`profiles.language`) ; toute autre langue reçoit l'anglais. Les prix
// viennent de `domain/plans`. Tout ce qui vient du trader est échappé.

import { LIFETIME_EUR, MONTHLY_EUR } from "../domain/plans";

export type EmailLang = "fr" | "en";

export function emailLang(language: unknown): EmailLang {
  return language === "fr" ? "fr" : "en";
}

export interface OnboardingProfile {
  name: string;
  language?: string | null;
  goal?: string | null;
  style?: string | null;
  experience?: string | null;
  usesIct?: boolean;
  assets?: string[];
  pain?: string | null;
}

export interface Email {
  subject: string;
  html: string;
}

const ACCENT = "#dfe3e7";
const BG = "#050607";
const CARD = "#13151a";
const BORDER = "rgba(255,255,255,0.08)";
const TEXT = "#cbd5e1";
const MUTED = "#8592a5";

function layout(inner: string, siteUrl: string, lang: EmailLang): string {
  const c =
    lang === "fr"
      ? { line: "Ton journal de trading.", privacy: "Confidentialité", terms: "CGU" }
      : { line: "Your trading journal.", privacy: "Privacy", terms: "Terms" };
  return `<!DOCTYPE html>
<html lang="${lang}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;padding:0;background:${BG};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BG};padding:32px 16px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;">
        <tr><td style="padding-bottom:28px;text-align:center;">
          <img src="${siteUrl}/icon-192.png" width="44" height="44" alt="" style="display:block;margin:0 auto 10px;border-radius:12px;">
          <span style="font-size:20px;font-weight:800;letter-spacing:-0.5px;color:#ffffff;">TradeVault</span>
        </td></tr>
        <tr><td style="background:${CARD};border:1px solid ${BORDER};border-radius:16px;padding:36px 32px;">
          ${inner}
        </td></tr>
        <tr><td style="padding-top:24px;text-align:center;">
          <p style="margin:0;font-size:11px;color:${MUTED};line-height:1.6;">
            TradeVault. ${c.line}<br>
            <a href="${siteUrl}" style="color:${MUTED};">${siteUrl.replace(/^https?:\/\//, "")}</a>
            &nbsp;·&nbsp;
            <a href="${siteUrl}/privacy" style="color:${MUTED};">${c.privacy}</a>
            &nbsp;·&nbsp;
            <a href="${siteUrl}/terms" style="color:${MUTED};">${c.terms}</a>
          </p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

function cta(label: string, url: string, primary = true): string {
  return primary
    ? `<a href="${url}" style="display:inline-block;background:${ACCENT};color:#04120b;font-size:14px;font-weight:700;text-decoration:none;padding:14px 28px;border-radius:12px;">${label} →</a>`
    : `<a href="${url}" style="display:inline-block;background:rgba(255,255,255,0.05);border:1px solid ${BORDER};color:${TEXT};font-size:14px;font-weight:600;text-decoration:none;padding:13px 26px;border-radius:12px;">${label}</a>`;
}

type Bi = Record<EmailLang, string>;

const GOAL_LABELS: Record<string, Bi> = {
  consistency: { fr: "devenir régulier", en: "becoming consistent" },
  prop_challenge: { fr: "passer un challenge prop firm", en: "passing a prop firm challenge" },
  discipline: { fr: "tenir ta discipline", en: "keeping your discipline" },
  fulltime: { fr: "en faire ton activité à plein temps", en: "trading full time" },
  side: { fr: "progresser à côté de ton activité", en: "improving alongside your job" },
};

const STYLE_LABELS: Record<string, Bi> = {
  scalping: { fr: "scalping", en: "scalping" },
  daytrading: { fr: "day trading", en: "day trading" },
  swing: { fr: "swing trading", en: "swing trading" },
  position: { fr: "position trading", en: "position trading" },
};

const MARKET_LABELS: Record<string, Bi> = {
  futures: { fr: "futures", en: "futures" },
  indices: { fr: "indices", en: "indices" },
  forex: { fr: "forex", en: "forex" },
  stocks: { fr: "actions", en: "stocks" },
  crypto: { fr: "crypto", en: "crypto" },
  options: { fr: "options", en: "options" },
};

const PAIN_LABELS: Record<string, Bi> = {
  emotions: { fr: "les émotions", en: "emotions" },
  overtrading: { fr: "le surtrading", en: "overtrading" },
  risk: { fr: "la gestion du risque", en: "risk management" },
  consistency: { fr: "la régularité", en: "consistency" },
  discipline: { fr: "la discipline", en: "discipline" },
  journaling: { fr: "la tenue du journal", en: "keeping a journal" },
};

const escapeHtml = (s: string): string =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

/** Le prénom, ou rien : « Bienvenue » se lit mieux que « Bienvenue, trader ». */
function firstNameOf(p: OnboardingProfile): string {
  return p.name.trim().split(/\s+/)[0]?.slice(0, 40) ?? "";
}

const strong = (s: string) => `<strong style="color:#ffffff;">${s}</strong>`;
const title = (s: string) => `<h1 style="margin:0 0 8px;font-size:22px;color:#ffffff;">${s}</h1>`;
const para = (s: string) =>
  `<p style="margin:0 0 20px;font-size:14px;color:${TEXT};line-height:1.7;">${s}</p>`;
const panel = (label: string, lines: string[]) => `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px;">
      <tr><td style="background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.2);border-radius:12px;padding:18px 20px;">
        <p style="margin:0 0 10px;font-size:12px;font-weight:700;color:${ACCENT};">${label}</p>
        <p style="margin:0;font-size:14px;color:${TEXT};line-height:2;">${lines.join("<br>")}</p>
      </td></tr>
    </table>`;
const buttons = (...items: string[]) =>
  `<div style="text-align:center;">${items.join('<div style="height:12px;"></div>')}</div>`;

/** Les deux offres en vente, telles que le catalogue les définit. */
const offer = (lang: EmailLang) =>
  lang === "fr"
    ? `${strong(`${MONTHLY_EUR} € par mois`)}, sans engagement, ou ${strong(`${LIFETIME_EUR} € une seule fois`)}`
    : `${strong(`€${MONTHLY_EUR} per month`)}, no commitment, or ${strong(`€${LIFETIME_EUR} once`)}`;

// ── 1 · Bienvenue ────────────────────────────────────────────────────────────
export function welcomeEmail(p: OnboardingProfile, siteUrl: string): Email {
  const lang = emailLang(p.language);
  const fr = lang === "fr";
  const first = firstNameOf(p);
  const goal = p.goal ? GOAL_LABELS[p.goal]?.[lang] : undefined;
  const style = p.style ? STYLE_LABELS[p.style]?.[lang] : undefined;
  const pain = p.pain ? PAIN_LABELS[p.pain]?.[lang] : undefined;
  const markets = (p.assets ?? [])
    .map((a) => MARKET_LABELS[a]?.[lang])
    .filter((m): m is string => !!m)
    .slice(0, 3)
    .join(", ");

  const from = [
    goal ? `${fr ? "ton objectif" : "your goal"} (${strong(goal)})` : null,
    style ? `${fr ? "ton style" : "your style"} (${strong(style)})` : null,
    markets ? `${fr ? "tes marchés" : "your markets"} (${strong(markets)})` : null,
  ].filter(Boolean);

  const inner = [
    title(
      fr
        ? `Bienvenue${first ? `, ${escapeHtml(first)}` : ""}`
        : `Welcome${first ? `, ${escapeHtml(first)}` : ""}`,
    ),
    para(
      from.length
        ? fr
          ? `Ta checklist part de tes réponses : ${from.join(", ")}.`
          : `Your checklist is built from your answers: ${from.join(", ")}.`
        : fr
          ? "Ta checklist est prête. Tu peux la personnaliser en deux minutes."
          : "Your checklist is ready. You can make it yours in two minutes.",
    ),
    pain
      ? para(
          fr
            ? `Tu as cité ${strong(pain)} comme point à travailler. Chaque trade noté rend ce schéma visible.`
            : `You named ${strong(pain)} as the thing to work on. Every trade you log makes that pattern visible.`,
        )
      : "",
    panel(
      fr ? "Pour commencer" : "To get started",
      fr
        ? [
            "1. Ouvre ta checklist avant ta prochaine séance.",
            "2. Note un premier trade, ou importe ton historique.",
            "3. Relis ta journée le soir.",
          ]
        : [
            "1. Open your checklist before your next session.",
            "2. Log a first trade, or import your history.",
            "3. Review your day in the evening.",
          ],
    ),
    buttons(cta(fr ? "Ouvrir mon journal" : "Open my journal", siteUrl)),
  ].join("\n");

  return {
    subject: fr
      ? `${first ? `${first}, ton` : "Ton"} journal est prêt`
      : `${first ? `${first}, your` : "Your"} journal is ready`,
    html: layout(inner, siteUrl, lang),
  };
}

// ── 2 · Le premier trade, entre deux et sept jours après l'accueil ──────────
export function firstTradeEmail(p: OnboardingProfile, siteUrl: string): Email {
  const lang = emailLang(p.language);
  const fr = lang === "fr";
  const first = firstNameOf(p);
  const inner = [
    title(
      fr
        ? `Il manque ton premier trade${first ? `, ${escapeHtml(first)}` : ""}`
        : `Your first trade is missing${first ? `, ${escapeHtml(first)}` : ""}`,
    ),
    para(
      fr
        ? "Ton journal est vide pour l'instant. Reprends ton dernier trade : il suffit de trois informations."
        : "Your journal is still empty. Take your last trade: three facts are enough.",
    ),
    panel(
      fr ? "À noter" : "What to log",
      fr
        ? ["1. Le symbole.", "2. Ce que tu as risqué.", "3. Ce que tu as gagné ou perdu."]
        : ["1. The symbol.", "2. What you risked.", "3. What you made or lost."],
    ),
    para(
      fr
        ? "Tu as déjà un historique ? Importe le fichier CSV de ton courtier. Tu peux aussi regarder l'app avec des trades d'exemple, puis les retirer."
        : "Already have a history? Import your broker's CSV file. You can also look around with example trades, then remove them.",
    ),
    buttons(cta(fr ? "Noter mon premier trade" : "Log my first trade", siteUrl)),
    `<p style="margin:24px 0 0;font-size:12px;color:${MUTED};line-height:1.6;text-align:center;">${
      fr ? "C'est le seul rappel que nous enverrons." : "This is the only reminder we will send."
    }</p>`,
  ].join("\n");
  return {
    subject: fr
      ? `${first ? `${first}, ton` : "Ton"} premier trade en une minute`
      : `${first ? `${first}, your` : "Your"} first trade in a minute`,
    html: layout(inner, siteUrl, lang),
  };
}

// ── 3 · Fin d'essai dans 48 h (essais ouverts avant leur suppression) ────────
export function trialEndingEmail(p: OnboardingProfile, siteUrl: string): Email {
  const lang = emailLang(p.language);
  const fr = lang === "fr";
  const first = firstNameOf(p);
  const inner = [
    title(
      fr
        ? `Ton essai se termine dans 2 jours${first ? `, ${escapeHtml(first)}` : ""}`
        : `Your trial ends in 2 days${first ? `, ${escapeHtml(first)}` : ""}`,
    ),
    para(
      fr
        ? "Ton compte passera ensuite en gratuit. Tes trades restent, rien n'est supprimé."
        : "Your account then moves to the free plan. Your trades stay, nothing is deleted.",
    ),
    panel(
      fr ? "Ce que l'accès complet garde ouvert" : "What full access keeps open",
      fr
        ? [
            "Plusieurs comptes de trading",
            "Erreurs, saisonnalité et rapports",
            "Monte-Carlo : ta probabilité de ruine",
          ]
        : [
            "Several trading accounts",
            "Mistakes, seasonality and reports",
            "Monte Carlo: your risk of ruin",
          ],
    ),
    para(
      fr ? `Pour garder l'accès complet : ${offer(lang)}.` : `To keep full access: ${offer(lang)}.`,
    ),
    buttons(
      cta(fr ? "Garder l'accès complet" : "Keep full access", `${siteUrl}/?upgrade=1`),
      cta(fr ? "Voir les tarifs" : "See pricing", `${siteUrl}/pricing`, false),
    ),
  ].join("\n");
  return {
    subject: fr ? "Ton essai se termine dans 48 h" : "Your trial ends in 48 hours",
    html: layout(inner, siteUrl, lang),
  };
}

// ── 4 · Relance après la fin de l'essai, avec le code VAULT20 ────────────────
export function winbackEmail(p: OnboardingProfile, siteUrl: string): Email {
  const lang = emailLang(p.language);
  const fr = lang === "fr";
  const first = firstNameOf(p);
  const inner = [
    title(
      fr
        ? `Ton journal t'attend${first ? `, ${escapeHtml(first)}` : ""}`
        : `Your journal is waiting${first ? `, ${escapeHtml(first)}` : ""}`,
    ),
    para(
      fr
        ? `Ton essai est terminé et tes trades sont toujours là. L'accès complet coûte ${offer(lang)}. Ce code retire 20 % :`
        : `Your trial is over and your trades are still there. Full access costs ${offer(lang)}. This code takes 20% off:`,
    ),
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px;">
      <tr><td align="center" style="background:rgba(255,255,255,0.08);border:2px dashed rgba(255,255,255,0.4);border-radius:12px;padding:20px;">
        <p style="margin:0 0 4px;font-size:12px;color:${MUTED};">${fr ? "Ton code" : "Your code"}</p>
        <p style="margin:0;font-size:28px;font-weight:800;letter-spacing:4px;color:${ACCENT};">VAULT20</p>
      </td></tr>
    </table>`,
    buttons(
      cta(
        fr ? "Reprendre mon journal" : "Get back to my journal",
        `${siteUrl}/?upgrade=1&promo=VAULT20`,
      ),
    ),
  ].join("\n");
  return {
    subject: fr ? "20 % pour reprendre ton journal" : "20% off to get back to your journal",
    html: layout(inner, siteUrl, lang),
  };
}
