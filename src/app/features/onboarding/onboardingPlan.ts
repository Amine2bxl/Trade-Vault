/**
 * LE PLAN DE PERSONNALISATION - module PUR.
 *
 * L'onboarding n'est pas un questionnaire posé sur l'application : chaque
 * réponse RECONFIGURE quelque chose de réel. Ce module dit quoi, sans rien
 * écrire - `Onboarding.tsx` applique, ce fichier décide. Séparé pour être
 * testé sans Supabase, et pour qu'on lise en un endroit ce que l'onboarding
 * change dans le produit :
 *
 *   • le COMPTE      - nom, type, capital et devise du compte principal
 *                      (ex. « Apex 50K », prop, 50 000 $) : chaque %, chaque
 *                      drawdown est juste dès le premier trade ;
 *   • les RÈGLES     - risque max, trades par jour, arrêt après N pertes,
 *                      perte max du jour : `domain/ruleCheck` vérifie chaque
 *                      trade loggé contre elles ;
 *   • le PROFIL      - style, marchés, expérience, angle mort, mission : la
 *                      checklist pré-market se génère dessus
 *                      (`checklistDefaults`), Jarvis s'y ancre (`aiContext`,
 *                      mode de voix, motif surveillé en priorité) ;
 *   • l'APPARENCE et la LANGUE, appliquées à chaud.
 *
 * Les vocabulaires (`style`, `experience`, `goal`, `pain`) sont ceux que lisent
 * déjà ces consommateurs : on ne les renomme pas. `pain` est désormais UNE
 * valeur - la checklist le compare par égalité, et l'ancienne multi-sélection
 * (« emotions, overtrading ») ne déclenchait donc aucun de ses blocs.
 */
import { isLinkedKind } from "@/domain/planRules";
import type { TradingRule } from "@/domain/ruleCheck";
import type { AccountType } from "@/app/store/accounts";
import type { OnboardingData } from "@/app/store/profile";
import type { TradingPlanData } from "@/app/trading/tradingPlan";
import {
  defaultConfigFor,
  generateChecklist,
  type ChkConfig,
} from "@/app/features/checklist/checklistDefaults";

export type Arena = "prop_challenge" | "funded" | "personal" | "demo";
export type Style = "scalping" | "daytrading" | "swing";
export type Experience = "new" | "intermediate" | "seasoned" | "funded";
export type Leak = "emotions" | "overtrading" | "risk" | "consistency" | "journaling";
export type Goal = "prop_challenge" | "fulltime" | "consistency" | "discipline" | "side";
export type Market = "futures" | "forex" | "stocks" | "crypto" | "options";

export const ARENAS: Arena[] = ["prop_challenge", "funded", "personal", "demo"];
export const STYLES: Style[] = ["scalping", "daytrading", "swing"];
export const EXPERIENCES: Experience[] = ["new", "intermediate", "seasoned", "funded"];
export const LEAKS: Leak[] = ["emotions", "overtrading", "risk", "consistency", "journaling"];
export const GOALS: Goal[] = ["prop_challenge", "fulltime", "consistency", "discipline", "side"];
export const MARKETS: Market[] = ["futures", "forex", "stocks", "crypto", "options"];

/** Les prop firms proposées. Des NOMS, rien d'autre : aucun logo, aucune
 *  affiliation suggérée. « other » laisse le trader nommer la sienne. */
export const PROP_FIRMS = [
  { id: "apex", name: "Apex" },
  { id: "topstep", name: "Topstep" },
  { id: "ftmo", name: "FTMO" },
  { id: "the5ers", name: "The5ers" },
  { id: "fundednext", name: "FundedNext" },
  { id: "tradeify", name: "Tradeify" },
  { id: "other", name: "" },
] as const;
export type PropFirmId = (typeof PROP_FIRMS)[number]["id"];

export const PROP_SIZES = [25_000, 50_000, 100_000, 150_000] as const;
export const CAPITAL_PRESETS = [1_000, 5_000, 10_000, 25_000, 50_000, 100_000] as const;
export const TARGET_PRESETS = [2, 4, 6] as const;

export interface Guardrails {
  /** % du compte risqué au plus par trade (`max_risk_pct`). `null` = désactivé. */
  riskPct: number | null;
  /** Trades au plus par jour (`max_trades_day`). */
  maxTrades: number | null;
  /** Arrêt pour la journée après N pertes (`stop_after_losses`). */
  stopAfter: number | null;
  /** Perte max du jour, en devise du compte - engagement écrit (`custom`). */
  dailyLoss: number | null;
}

export interface OnboardingAnswers {
  firstName: string;
  arena: Arena | null;
  firm: PropFirmId | null;
  capital: number | null;
  currency: string;
  assets: Market[];
  usesIct: boolean;
  style: Style | null;
  experience: Experience | null;
  leak: Leak | null;
  goal: Goal | null;
  monthlyTarget: number | null;
  guardrails: Guardrails;
}

export const EMPTY_GUARDRAILS: Guardrails = {
  riskPct: null,
  maxTrades: null,
  stopAfter: null,
  dailyLoss: null,
};

export function isProp(arena: Arena | null): boolean {
  return arena === "prop_challenge" || arena === "funded";
}

/** La mission proposée en premier, selon l'arène. */
export function defaultGoal(arena: Arena | null): Goal {
  switch (arena) {
    case "prop_challenge":
      return "prop_challenge";
    case "funded":
      return "fulltime";
    case "demo":
      return "discipline";
    default:
      return "consistency";
  }
}

/**
 * Les garde-fous PROPOSÉS - un point de départ prudent, que le trader ajuste.
 *
 * Des valeurs de bon sens, pas des promesses : un compte de prop firm ou un
 * débutant part sur 0,5 % de risque, les autres sur 1 % ; le nombre de trades
 * suit la durée de détention ; l'angle mort déclaré resserre la règle qui le
 * concerne. Aucune n'est présentée comme « optimale ».
 */
export function suggestGuardrails(
  a: Pick<OnboardingAnswers, "arena" | "style" | "experience" | "leak" | "capital">,
): Guardrails {
  const careful = isProp(a.arena) || a.experience === "new";
  let riskPct = careful ? 0.5 : 1;
  if (a.leak === "risk") riskPct = Math.min(riskPct, 0.5);

  let maxTrades = a.style === "scalping" ? 6 : a.style === "swing" ? 2 : 4;
  if (a.leak === "overtrading") maxTrades = Math.max(1, Math.min(maxTrades, 3));

  const stopAfter = a.leak === "emotions" ? 2 : 3;

  // Perte max du jour : seulement pour une prop firm, où elle existe déjà
  // dans le contrat. 2 % du compte, arrondi à la centaine - le trader la
  // remplace par celle de SA firme.
  const dailyLoss =
    isProp(a.arena) && a.capital && a.capital > 0
      ? Math.max(100, Math.round((a.capital * 0.02) / 100) * 100)
      : null;

  return { riskPct, maxTrades, stopAfter, dailyLoss };
}

/** Le garde-fou qui répond à l'angle mort déclaré - mis en avant à l'écran. */
export function guardrailForLeak(leak: Leak | null): keyof Guardrails | null {
  switch (leak) {
    case "emotions":
      return "stopAfter";
    case "overtrading":
      return "maxTrades";
    case "risk":
      return "riskPct";
    case "consistency":
      return "riskPct";
    default:
      return null;
  }
}

/** Le nom du compte principal : « Apex 50K », « FTMO 100K · Funded »… */
export function accountName(
  a: Pick<OnboardingAnswers, "arena" | "firm" | "capital">,
  labels: { personal: string; demo: string; funded: string; prop: string },
): string {
  if (isProp(a.arena)) {
    const firm = PROP_FIRMS.find((f) => f.id === a.firm)?.name || labels.prop;
    const size = a.capital && a.capital >= 1000 ? ` ${Math.round(a.capital / 1000)}K` : "";
    return `${firm}${size}${a.arena === "funded" ? ` · ${labels.funded}` : ""}`;
  }
  return a.arena === "demo" ? labels.demo : labels.personal;
}

export function accountType(arena: Arena | null): AccountType {
  if (isProp(arena)) return "prop";
  if (arena === "demo") return "demo";
  return "personal";
}

/** Les textes des règles, dans la langue du trader (il les relit tels quels). */
export interface RuleTexts {
  risk: string;
  trades: string;
  stop: string;
  daily: string;
}

const fill = (tpl: string, v: string) => tpl.replace("{v}", v);

/**
 * Les règles écrites dans `profiles.trading_rules`.
 *
 * Identifiants STABLES (`onb-…`) : refaire l'onboarding remplace ces règles
 * sans dupliquer, et les règles que le trader a écrites lui-même - tout autre
 * identifiant - sont conservées telles quelles.
 */
export function buildRules(
  g: Guardrails,
  texts: RuleTexts,
  formatMoney: (n: number) => string,
  existing: TradingRule[] = [],
  formatNumber: (n: number) => string = String,
): TradingRule[] {
  const generated: TradingRule[] = [];
  if (g.riskPct !== null && g.riskPct > 0) {
    generated.push({
      id: "onb-max-risk",
      kind: "max_risk_pct",
      value: String(g.riskPct),
      text: fill(texts.risk, formatNumber(g.riskPct)),
      enabled: true,
    });
  }
  if (g.maxTrades !== null && g.maxTrades > 0) {
    generated.push({
      id: "onb-max-trades",
      kind: "max_trades_day",
      value: String(g.maxTrades),
      text: fill(texts.trades, formatNumber(g.maxTrades)),
      enabled: true,
    });
  }
  if (g.stopAfter !== null && g.stopAfter > 0) {
    generated.push({
      id: "onb-stop-losses",
      kind: "stop_after_losses",
      value: String(g.stopAfter),
      text: fill(texts.stop, formatNumber(g.stopAfter)),
      enabled: true,
    });
  }
  if (g.dailyLoss !== null && g.dailyLoss > 0) {
    generated.push({
      id: "onb-daily-loss",
      kind: "custom",
      value: String(g.dailyLoss),
      text: fill(texts.daily, formatMoney(g.dailyLoss)),
      enabled: true,
    });
  }
  // Une limite que le trader vient de fixer remplace la sienne du même type :
  // deux « max trades par jour » se contrediraient.
  const answered = new Set(generated.map((r) => r.kind).filter(isLinkedKind));
  const kept = existing.filter(
    (r) => !r.id.startsWith("onb-") && !(isLinkedKind(r.kind) && answered.has(r.kind)),
  );
  return [...kept, ...generated];
}

/** Combien de garde-fous seront actifs - affiché pendant la calibration. */
export function armedCount(g: Guardrails): number {
  return [g.riskPct, g.maxTrades, g.stopAfter, g.dailyLoss].filter((v) => v !== null && v > 0)
    .length;
}

/** Ce qui part sur le profil (`saveOnboarding`) - vocabulaire des consommateurs. */
export function profileFields(a: OnboardingAnswers): OnboardingData {
  const ictMarkets: Market[] = ["futures", "forex", "crypto"];
  return {
    goal: a.goal,
    assets: a.assets,
    style: a.style,
    experience: a.arena === "funded" && !a.experience ? "funded" : a.experience,
    usesIct: a.usesIct && a.assets.some((m) => ictMarkets.includes(m)),
    // La firme vit dans la colonne des brokers : c'est là que Jarvis lit
    // « où tu trades » (`backend/ai-tools`). « other » n'apprend rien.
    brokers: isProp(a.arena) && a.firm && a.firm !== "other" ? [a.firm] : [],
    pain: a.leak,
    monthlyTarget: a.monthlyTarget,
    onboardedAt: null,
    skipped: false,
  };
}

/* ══════════════ CE QUE LES AUTRES ÉCRANS LISENT ══════════════
   Chaque bloc ci-dessous alimente un sous-système qui, avant, ne recevait RIEN
   de l'onboarding : le plan de trading (et donc l'Edge Score, qui lit son
   risque max), la checklist pré-market, la mémoire de Jarvis, les confluences
   du journal et le calculateur de lots. Purs : `Onboarding.tsx` les écrit. */

/** Les textes du plan, dans la langue du trader (il les relit sur sa page). */
export interface PlanTexts {
  /** La mission, déjà rédigée (« Passer mon challenge - atteindre l'objectif… »). */
  mission: string;
  /** Les marchés choisis, en libellés (« Futures », « Forex »). */
  markets: string[];
  /** La fenêtre de session (« 09:30 · New York »), vide si aucune. */
  sessions: string;
  /** La routine d'avant séance. */
  preMarket: string;
  /** La routine d'après séance - seulement si l'angle mort est la revue. */
  postMarket: string;
}

/** `0.5` → « 0.5 » ; une valeur nulle ou désactivée → `null`. */
const numStr = (n: number | null | undefined): string | null =>
  n !== null && n !== undefined && Number.isFinite(n) && n > 0 ? String(n) : null;

/**
 * Le plan de trading après l'onboarding.
 *
 * Deux règles de fusion, parce que le plan est une page que le trader écrit :
 *   • les CHIFFRES des garde-fous remplacent les anciens - ils viennent d'être
 *     choisis, ce sont eux qui font foi (et `useEdgeScore` lit ce risque max) ;
 *   • les TEXTES (mission, marchés, session, routine) ne remplissent que ce
 *     qui est vide : on ne réécrit jamais ce que le trader a rédigé lui-même.
 */
export function planFromAnswers(
  a: OnboardingAnswers,
  existing: TradingPlanData,
  texts: PlanTexts,
): TradingPlanData {
  const g = a.guardrails;
  const dailyPct =
    g.dailyLoss && a.capital && a.capital > 0
      ? String(Math.round((g.dailyLoss / a.capital) * 1000) / 10)
      : null;
  return {
    ...existing,
    mission: existing.mission.trim() ? existing.mission : texts.mission,
    markets: existing.markets.length ? existing.markets : texts.markets,
    sessions: existing.sessions.trim() ? existing.sessions : texts.sessions,
    risk: {
      ...existing.risk,
      maxRiskPerTradePct: numStr(g.riskPct) ?? existing.risk.maxRiskPerTradePct,
      maxDailyLossPct: dailyPct ?? existing.risk.maxDailyLossPct,
    },
    limits: {
      ...existing.limits,
      maxTradesPerDay: numStr(g.maxTrades) ?? existing.limits.maxTradesPerDay,
      stopAfterLosses: numStr(g.stopAfter) ?? existing.limits.stopAfterLosses,
      noRevenge: existing.limits.noRevenge || a.leak === "emotions",
    },
    routine: {
      ...existing.routine,
      preMarket: existing.routine.preMarket.trim() ? existing.routine.preMarket : texts.preMarket,
      postMarket:
        existing.routine.postMarket.trim() || !texts.postMarket
          ? existing.routine.postMarket
          : texts.postMarket,
    },
  };
}

/**
 * La checklist pré-market, construite pour CE trader.
 *
 * La liste vient du générateur que la page Checklist propose déjà
 * (`generateChecklist`), nourri cette fois avec les chiffres de l'onboarding :
 * « max 4 trades » quand la règle dit 4, la perte max du jour d'un compte de
 * prop firm, le risque par trade. Le reste (états d'esprit, cycle FOMO…)
 * reprend la configuration par défaut de la langue.
 */
export function checklistFromAnswers(
  a: OnboardingAnswers,
  lang: string,
  formatMoney: (n: number) => string,
): ChkConfig {
  const p = profileFields(a);
  const g = a.guardrails;
  const generated = generateChecklist(
    {
      style: p.style,
      experience: p.experience,
      assets: p.assets,
      goal: p.goal,
      pain: p.pain,
      usesIct: p.usesIct,
      prop: isProp(a.arena),
      riskPct: g.riskPct,
      maxTrades: g.maxTrades,
      stopAfter: g.stopAfter,
      dailyLoss: g.dailyLoss ? formatMoney(g.dailyLoss) : null,
    },
    lang,
  );
  return {
    ...defaultConfigFor(lang),
    items: generated.items,
    startTime: generated.startTime,
    timeZone: generated.timeZone,
  };
}

/** Un souvenir de Jarvis, tel que `remember()` l'écrit (`ai_memory`). */
export interface OnboardingMemory {
  kind: "fact" | "preference" | "decision";
  /** Clé STABLE : refaire l'onboarding met à jour, n'empile pas. */
  key: string;
  content: string;
  importance: number;
  confidence: number;
}

/**
 * Ce que Jarvis retient de l'onboarding, au-delà de son profil.
 *
 * Seulement ce qu'aucune autre colonne ne porte déjà (règle de `memory.ts` :
 * pas deux sources de vérité) :
 *   • le TERRAIN (challenge, financé, capital propre, démo) - nulle part
 *     ailleurs : le type du compte dit « prop » pour un challenge comme pour
 *     un compte financé ;
 *   • l'ENGAGEMENT daté - les garde-fous tels qu'acceptés ce jour-là, la même
 *     forme qu'une règle acceptée dans la conversation ;
 *   • le TON attendu, selon l'expérience.
 * En anglais : c'est la langue de travail du modèle, quelle que soit celle de
 * l'interface.
 */
export function memoriesFromAnswers(
  a: OnboardingAnswers,
  formatMoney: (n: number) => string,
  today: string,
): OnboardingMemory[] {
  const out: OnboardingMemory[] = [];
  const firm = PROP_FIRMS.find((f) => f.id === a.firm)?.name ?? "";
  const size = a.capital && a.capital > 0 ? formatMoney(a.capital) : "";
  const arenaText: Record<Arena, string> = {
    prop_challenge: `Trading a prop firm evaluation${firm ? ` with ${firm}` : ""}${size ? ` (${size} account)` : ""}. Passing it means keeping every firm rule, not just hitting the target.`,
    funded: `Trading a funded prop account${firm ? ` with ${firm}` : ""}${size ? ` (${size})` : ""}. Protecting the account and its payouts comes first.`,
    personal: `Trading their own capital${size ? ` (${size} starting balance)` : ""}.`,
    demo: `Practising on a demo / paper account${size ? ` (${size})` : ""} before trading live.`,
  };
  if (a.arena) {
    out.push({
      kind: "fact",
      key: "onb:arena",
      content: arenaText[a.arena],
      importance: 5,
      confidence: 0.95,
    });
  }

  const g = a.guardrails;
  const commitments = [
    g.riskPct ? `max ${g.riskPct}% risk per trade` : null,
    g.maxTrades ? `max ${g.maxTrades} trades per day` : null,
    g.stopAfter ? `stop for the day after ${g.stopAfter} losses` : null,
    g.dailyLoss ? `daily loss limit ${formatMoney(g.dailyLoss)}` : null,
  ].filter((x): x is string => !!x);
  if (commitments.length) {
    out.push({
      kind: "decision",
      key: "onb:commitments",
      content: `Committed during onboarding on ${today}: ${commitments.join("; ")}.`,
      importance: 5,
      confidence: 1,
    });
  }

  const tone: Record<Experience, string> = {
    new: "New to trading (under a year): explain the why, one step at a time, no jargon without a definition.",
    intermediate:
      "1-3 years of trading: short explanations, then the numbers. Skip the basics unless asked.",
    seasoned:
      "Experienced (3+ years): straight numbers, no basics, challenge them when the data does.",
    funded:
      "Already funded with payouts: talk like a risk manager - precise, brief, account first.",
  };
  if (a.experience) {
    out.push({
      kind: "preference",
      key: "onb:coaching",
      content: tone[a.experience],
      importance: 4,
      confidence: 0.9,
    });
  }
  return out;
}

/**
 * Les confluences du journal pour un trader ICT / SMC - le vocabulaire qu'il
 * coche réellement, au lieu de la liste générique (Fibonacci, EMA…).
 */
export const ICT_CONFLUENCES = [
  "Draw on liquidity",
  "Liquidity sweep",
  "Fair value gap",
  "Order block",
  "Market structure shift",
  "Breaker block",
  "Premium / Discount",
  "Killzone",
  "SMT divergence",
  "Displacement",
];

/** Le calculateur de lots démarre sur le bon marché et le bon risque. */
export function lotCalcSeed(
  a: OnboardingAnswers,
): { mode: "forex" | "futures"; riskPct?: string } | null {
  const futures = a.assets.includes("futures");
  const forex = a.assets.includes("forex");
  if (!futures && !forex) return null;
  const riskPct = numStr(a.guardrails.riskPct);
  return { mode: futures ? "futures" : "forex", ...(riskPct ? { riskPct } : {}) };
}

/** Le marché qui montre l'interrupteur ICT / SMC. */
export function offersIct(assets: Market[]): boolean {
  return assets.some((m) => m === "futures" || m === "forex" || m === "crypto");
}
