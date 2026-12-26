import { enCount, frCount } from "@/shared/plural";
import { supabase } from "@/integrations/supabase/client";
import type { TradeStats } from "@/app/types";
import type { QuantStats } from "@/domain/quantStats";
import { formatMoney } from "@/shared/currency";

// Goals 2.0 — the trader selects SEVERAL fully customizable goals at once;
// TradeVault derives a progressive 6-month action plan from them: one
// milestone per goal per month + concrete monthly tasks. Only the raw goals
// and the task-done flags are stored (goal_plans table); milestones and
// tasks are recomputed deterministically, so progress never goes stale.

export type GoalKind =
  | "capital" // account balance target ($)
  | "profit_factor" // gross win / gross loss
  | "max_drawdown" // max drawdown, % of balance (lower is better)
  | "win_rate" // % winners
  | "avg_rr" // average R multiple
  | "discipline" // journaling consistency, % of trades with notes
  | "custom"; // anything — label + unit + direction, manually tracked

export interface GoalDef {
  id: string;
  kind: GoalKind;
  /** Custom goals only: the user's own wording. */
  label?: string;
  /** Custom goals only: display unit ("h", "trades", "€"…). */
  unit?: string;
  /** Custom goals only: which way is "better". Measured kinds know it. */
  direction?: "up" | "down";
  startValue: number;
  targetValue: number;
  /** custom: manually updated current value (no auto-measurement). */
  manualValue?: number;
}

export interface GoalPlan {
  goals: GoalDef[];
  startedAt: string; // yyyy-mm-dd
  horizonMonths: number;
  /** `${monthIndex}:${goalId}:${slot}` -> done */
  tasksDone: Record<string, boolean>;
}

export const HORIZON = 6;

// ── Storage (goal_plans, un plan actif par COMPTE) ───────────────────────────
//
// Les objectifs etaient globaux alors que tout le reste — trades, statistiques,
// simulateur — est scope par sous-compte. Un trader avec un compte perso et un
// compte finance voyait le meme objectif de capital sur les deux, mesure contre
// le P&L du compte affiche : la barre sautait au changement de compte.
//
// `accountId` est donc requis partout ici. Le laisser optionnel aurait garanti
// qu'un appelant l'oublie et retrouve le bug d'origine sans que rien ne le
// signale.

export async function loadGoalPlan(userId: string, accountId: string): Promise<GoalPlan | null> {
  const { data, error } = await supabase
    .from("goal_plans")
    .select("goals, started_at, horizon_months, tasks_done")
    .eq("user_id", userId)
    .eq("account_id", accountId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return {
    goals: (Array.isArray(data.goals) ? data.goals : []) as unknown as GoalDef[],
    startedAt: data.started_at,
    horizonMonths: Number(data.horizon_months) || HORIZON,
    tasksDone: (data.tasks_done ?? {}) as Record<string, boolean>,
  };
}

/**
 * Les comptes qui portent DÉJÀ un plan. Un plan vit par compte : passer sur un
 * sous-compte faisait « disparaître » les objectifs — ils étaient sur l'autre.
 * La page s'en sert pour le dire et proposer d'y revenir.
 */
export async function accountsWithGoalPlan(userId: string): Promise<string[]> {
  const { data, error } = await supabase
    .from("goal_plans")
    .select("account_id")
    .eq("user_id", userId);
  if (error) throw error;
  return (data ?? []).map((r) => r.account_id as string);
}

export async function saveGoalPlan(
  userId: string,
  accountId: string,
  plan: GoalPlan,
): Promise<void> {
  // La cle primaire est (user_id, account_id) : l'`upsert` doit porter les
  // deux, sinon il ecraserait le plan d'un autre compte.
  const { error } = await supabase.from("goal_plans").upsert({
    user_id: userId,
    account_id: accountId,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    goals: plan.goals as any,
    started_at: plan.startedAt,
    horizon_months: plan.horizonMonths,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    tasks_done: plan.tasksDone as any,
    updated_at: new Date().toISOString(),
  });
  if (error) throw error;
}

export async function deleteGoalPlan(userId: string, accountId: string): Promise<void> {
  const { error } = await supabase
    .from("goal_plans")
    .delete()
    .eq("user_id", userId)
    .eq("account_id", accountId);
  if (error) throw error;
}

export async function setTaskDone(
  userId: string,
  accountId: string,
  plan: GoalPlan,
  key: string,
  done: boolean,
): Promise<GoalPlan> {
  const tasksDone = { ...plan.tasksDone };
  if (done) tasksDone[key] = true;
  else delete tasksDone[key];
  const next = { ...plan, tasksDone };
  const { error } = await supabase
    .from("goal_plans")
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    .update({ tasks_done: tasksDone as any, updated_at: new Date().toISOString() })
    .eq("user_id", userId)
    .eq("account_id", accountId);
  if (error) throw error;
  return next;
}

// ── Measurement ──────────────────────────────────────────────────────────────

/** "Lower is better" for these kinds. */
export function goalDirection(g: GoalDef): "up" | "down" {
  if (g.kind === "max_drawdown") return "down";
  if (g.kind === "custom") return g.direction ?? "up";
  return "up";
}

export interface MeasureCtx {
  stats: TradeStats;
  quant: QuantStats;
  startingBalance: number;
  /** 0..1 — share of trades with a filled journal note. */
  journalRate: number;
}

/** Une métrique non calculable ne doit pas être affichée comme un zéro réel. */
export function isGoalMetricAvailable(g: Pick<GoalDef, "kind">, ctx: MeasureCtx): boolean {
  switch (g.kind) {
    case "profit_factor":
      return ctx.stats.profitFactor !== null;
    case "avg_rr":
      return ctx.stats.avgRR !== null;
    case "win_rate":
      // Aucun trade tranché : pas de taux, et non un taux de 0 %.
      return ctx.stats.wins + ctx.stats.losses > 0;
    case "max_drawdown":
      return ctx.quant.maxDrawdownPct !== null;
    default:
      return true;
  }
}

/** Live current value of a goal's metric (manual for custom). */
export function currentGoalValue(g: GoalDef, ctx: MeasureCtx): number {
  switch (g.kind) {
    case "capital":
      return ctx.startingBalance + ctx.stats.totalPnl;
    case "profit_factor":
      return ctx.stats.profitFactor ?? 0;
    case "max_drawdown":
      return (ctx.quant.maxDrawdownPct ?? 0) * 100;
    case "win_rate":
      return ctx.stats.winRate * 100;
    case "avg_rr":
      return ctx.stats.avgRR ?? 0;
    case "discipline":
      return ctx.journalRate * 100;
    case "custom":
      return g.manualValue ?? g.startValue;
  }
}

// ── Milestones ───────────────────────────────────────────────────────────────

function addMonths(iso: string, n: number): Date {
  const d = new Date(`${iso}T12:00:00`);
  d.setMonth(d.getMonth() + n);
  return d;
}
const ym = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;

/** Value goal g should reach by the END of month i (0-based). Progressive:
 *  capital compounds, ratios ramp (harder gains later), the rest is linear. */
export function milestoneValue(g: GoalDef, i: number, horizon = HORIZON): number {
  const { startValue: s, targetValue: t } = g;
  const f = (i + 1) / horizon;
  if (g.kind === "capital" && s > 0 && t > 0) return s * Math.pow(t / s, f);
  if (g.kind === "profit_factor" || g.kind === "avg_rr" || g.kind === "win_rate")
    return s + (t - s) * Math.pow(f, 1.25);
  return s + (t - s) * f;
}

export function currentMonthIndex(plan: GoalPlan, now = new Date()): number {
  const start = new Date(`${plan.startedAt}T12:00:00`);
  const months =
    (now.getFullYear() - start.getFullYear()) * 12 + (now.getMonth() - start.getMonth());
  return Math.max(0, Math.min(plan.horizonMonths - 1, months));
}

export function monthOf(plan: GoalPlan, i: number): string {
  return ym(addMonths(plan.startedAt, i));
}

/** 0..1 progress of goal g toward its month-i milestone. */
export function goalProgress(g: GoalDef, i: number, current: number, horizon = HORIZON): number {
  const from = i === 0 ? g.startValue : milestoneValue(g, i - 1, horizon);
  const to = milestoneValue(g, i, horizon);
  if (from === to) return current === to ? 1 : 0;
  return Math.max(0, Math.min(1, (current - from) / (to - from)));
}

export function milestoneReached(g: GoalDef, i: number, current: number, horizon = HORIZON) {
  const v = milestoneValue(g, i, horizon);
  return goalDirection(g) === "down" ? current <= v : current >= v;
}

// ── Task generation (deterministic templates per kind × month) ──────────────

type Tpl = { fr: [string, string]; en: [string, string] };

const TASKS: Record<Exclude<GoalKind, "custom">, Tpl[]> = {
  capital: [
    {
      fr: [
        "Définis ton risque fixe du mois",
        "Choisis un % de risque unique par trade et ne le change sous aucun prétexte ce mois-ci.",
      ],
      en: [
        "Lock this month's fixed risk",
        "Pick one risk % per trade and don't change it for any reason this month.",
      ],
    },
    {
      fr: [
        "Cache ton PnL en séance",
        "Masque la colonne PnL pendant le trading : tu trades le graphique, pas ton solde.",
      ],
      en: [
        "Hide your running PnL",
        "Mask the PnL column while trading: you trade the chart, not your balance.",
      ],
    },
    {
      fr: [
        "Objectifs de process hebdo",
        "Chaque semaine, valide 3 critères de process (checklist, risque, journal). Le capital suit le process.",
      ],
      en: [
        "Weekly process goals",
        "Each week, validate 3 process criteria (checklist, risk, journal). Capital follows process.",
      ],
    },
    {
      fr: [
        "Retire un profit symbolique",
        "Si le mois est vert, retire ne serait-ce que 1% : ton cerveau apprend que le capital est réel.",
      ],
      en: [
        "Withdraw a symbolic profit",
        "If the month is green, withdraw even 1%: your brain learns the capital is real.",
      ],
    },
    {
      fr: [
        "Audit de taille de position",
        "Vérifie sur 20 trades que ta taille correspond exactement à ton % de risque défini.",
      ],
      en: [
        "Position-size audit",
        "Across 20 trades, verify your size matches your defined risk % exactly.",
      ],
    },
  ],
  profit_factor: [
    {
      fr: [
        "Coupe ton pire setup",
        "Regarde tes stats par setup : arrête de trader le moins rentable ce mois-ci.",
      ],
      en: [
        "Cut your worst setup",
        "Check your per-setup stats: stop trading the least profitable one this month.",
      ],
    },
    {
      fr: [
        "Journal de sorties",
        "Pendant 2 semaines, note POURQUOI tu sors de chaque trade. Les sorties émotionnelles écrasent le PF.",
      ],
      en: [
        "Exit journal",
        "For 2 weeks, write WHY you exit every trade. Emotional exits crush PF.",
      ],
    },
    {
      fr: [
        "Laisse courir 1 gagnant / semaine",
        "Quand TP1 touche, laisse 50% courir avec stop suiveur. Note l'inconfort ressenti.",
      ],
      en: [
        "Let 1 winner run / week",
        "When TP1 hits, let 50% run with a trailing stop. Write down the discomfort.",
      ],
    },
    {
      fr: [
        "Refuse 1 trade moyen / jour",
        "Chaque jour, identifie un trade « bof » et refuse-le consciemment. Le PF se gagne sur les trades non pris.",
      ],
      en: [
        "Refuse 1 mediocre trade / day",
        "Each day, spot one 'meh' trade and consciously skip it. PF is won on trades not taken.",
      ],
    },
  ],
  max_drawdown: [
    {
      fr: [
        "Règle des -2% affichée",
        "Si la journée atteint -2%, tout fermer. Écris la règle sur un post-it collé à l'écran.",
      ],
      en: [
        "The -2% rule, visible",
        "If the day hits -2%, close everything. Write it on a post-it stuck to your screen.",
      ],
    },
    {
      fr: [
        "Respiration 4-7-8 après perte",
        "Inspire 4s, retiens 7s, expire 8s — 3 cycles après chaque perte, avant toute décision.",
      ],
      en: [
        "4-7-8 breathing after a loss",
        "Inhale 4s, hold 7s, exhale 8s — 3 cycles after every loss, before any decision.",
      ],
    },
    {
      fr: [
        "Demi-taille après 2 pertes",
        "Deux pertes de suite = taille divisée par 2 jusqu'au prochain gain.",
      ],
      en: ["Half-size after 2 losses", "Two losses in a row = half size until the next win."],
    },
    {
      fr: [
        "Audit hebdo du pire trade",
        "Chaque dimanche, dissèque LE pire trade de la semaine : qu'aurais-tu vu avec 10 min de recul ?",
      ],
      en: [
        "Weekly worst-trade audit",
        "Every Sunday, dissect THE worst trade of the week: what would 10 minutes of distance have shown?",
      ],
    },
  ],
  win_rate: [
    {
      fr: [
        "Checklist avant CHAQUE entrée",
        "Zéro entrée sans checklist complète ce mois-ci. Chaque case cochée filtre un mauvais trade.",
      ],
      en: [
        "Checklist before EVERY entry",
        "Zero entries without the full checklist this month. Every ticked box filters a bad trade.",
      ],
    },
    {
      fr: [
        "Trade uniquement ta fenêtre",
        "Aucune entrée hors de ta fenêtre horaire définie. Les trades hors fenêtre plombent le win rate.",
      ],
      en: [
        "Trade only your window",
        "No entries outside your defined time window. Off-window trades sink win rate.",
      ],
    },
    {
      fr: [
        "Note la qualité avant l'entrée",
        "Avant chaque trade, note le setup /5. En dessous de 4 : tu passes.",
      ],
      en: [
        "Grade quality before entry",
        "Before each trade, grade the setup /5. Below 4: you pass.",
      ],
    },
    {
      fr: [
        "Relis 3 gagnants le dimanche",
        "Chaque semaine, relis 3 trades bien exécutés : tu programmes le comportement à répéter.",
      ],
      en: [
        "Re-read 3 winners on Sunday",
        "Each week, review 3 well-executed trades: you program the behavior to repeat.",
      ],
    },
  ],
  avg_rr: [
    {
      fr: [
        "TP minimum à 2R",
        "Ce mois-ci, aucun take-profit placé sous 2R à l'entrée. Si la structure ne le permet pas, pas de trade.",
      ],
      en: [
        "Minimum 2R target",
        "This month, no take-profit placed under 2R at entry. If structure doesn't allow it, no trade.",
      ],
    },
    {
      fr: [
        "Stop jamais élargi",
        "Une fois placé, ton stop ne recule JAMAIS. Élargir un stop détruit le R moyen.",
      ],
      en: [
        "Never widen a stop",
        "Once placed, your stop NEVER moves back. Widening stops destroys average R.",
      ],
    },
    {
      fr: [
        "Break-even discipliné",
        "Définis une règle BE écrite (ex : à +1R) et applique-la sur 100% des trades du mois.",
      ],
      en: [
        "Disciplined break-even",
        "Write one BE rule (e.g. at +1R) and apply it on 100% of this month's trades.",
      ],
    },
    {
      fr: [
        "Mesure ton MFE",
        "Sur chaque gagnant, note le MFE : combien tu laisses sur la table en sortant trop tôt ?",
      ],
      en: [
        "Measure your MFE",
        "On every winner, log the MFE: how much are you leaving on the table by exiting early?",
      ],
    },
  ],
  discipline: [
    {
      fr: [
        "Journalise dans l'heure",
        "Chaque trade loggé dans l'heure qui suit la sortie — notes + screenshot, sans exception.",
      ],
      en: [
        "Journal within the hour",
        "Every trade logged within an hour of exit — notes + screenshot, no exception.",
      ],
    },
    {
      fr: [
        "Note + screenshot systématiques",
        "100% des trades du mois avec note écrite ET capture d'écran annotée.",
      ],
      en: [
        "Notes + screenshots, always",
        "100% of this month's trades with a written note AND an annotated screenshot.",
      ],
    },
    {
      fr: [
        "Revue hebdo planifiée",
        "Bloque 30 min chaque dimanche dans ton agenda pour relire la semaine. Non négociable.",
      ],
      en: [
        "Scheduled weekly review",
        "Block 30 min every Sunday in your calendar to review the week. Non-negotiable.",
      ],
    },
    {
      fr: [
        "Une leçon par jour tradé",
        "Chaque jour tradé se termine par UNE leçon écrite en une phrase.",
      ],
      en: [
        "One lesson per traded day",
        "Every traded day ends with ONE lesson written in a single sentence.",
      ],
    },
  ],
};

const GENERIC: Tpl[] = [
  {
    fr: [
      "Méditation 5 min avant l'ouverture",
      "Cinq minutes de calme avant la session : moins de trades impulsifs après un ancrage attentionnel.",
    ],
    en: [
      "5-min meditation before the open",
      "Five quiet minutes before the session: fewer impulsive trades after an attention anchor.",
    ],
  },
  {
    fr: [
      "Une journée sans trade",
      "Prends volontairement un jour off cette semaine, marché ouvert. Prouver que tu PEUX ne pas trader casse la compulsion.",
    ],
    en: [
      "One deliberate no-trade day",
      "Take a day off this week with the market open. Proving you CAN not trade breaks the compulsion.",
    ],
  },
  {
    fr: [
      "Écris ton bilan de mois",
      "Le dernier jour du mois : 3 leçons + 1 règle pour le mois suivant.",
    ],
    en: [
      "Write your month debrief",
      "On the last day of the month: 3 lessons + 1 rule for next month.",
    ],
  },
];

export interface PlanTask {
  /** Stable id — `${monthIndex}:${goalId}:${slot}` (used as tasksDone key). */
  key: string;
  goalId: string | null; // null = generic
  title: string;
  desc: string;
}

/**
 * Real-data signal that makes the plan the trader's OWN, not a template.
 * `topMistake` is the recurring mistake bleeding the most money, read straight
 * from the deterministic engine (stats.mistakeStats). Optional: with no logged
 * mistakes the plan falls back to the generic wellness task.
 */
export interface PlanPersonalization {
  topMistake?: { name: string; totalPnl: number; count: number };
}

/**
 * A progressive 6-step campaign against the trader's #1 recurring mistake —
 * one concrete action per month, escalating from awareness to proof. Cites the
 * real cost so the task is unmistakably about THIS trader's data.
 * Occupies the shared task slot (same key), so it never changes the task count.
 */
function leakTask(
  i: number,
  fr: boolean,
  m: { name: string; totalPnl: number; count: number },
): { title: string; desc: string } {
  const cost = formatMoney(Math.abs(m.totalPnl), { whole: true });
  const stagesFr: [string, string][] = [
    [
      `Cible ta fuite n°1 : ${m.name}`,
      `« ${m.name} » t'a coûté environ ${cost} sur ${frCount(m.count, "trade", "trades")}. Ce mois-ci, marque chaque occurrence dans ton journal — on mesure avant de corriger.`,
    ],
    [
      `Écris la règle anti « ${m.name} »`,
      `Formule UNE règle écrite qui rend « ${m.name} » impossible, colle-la à l'écran et applique-la à 100 % des trades du mois.`,
    ],
    [
      `Ajoute un garde-fou à l'entrée`,
      `Transforme ta règle en friction : une case de checklist bloquante qui t'empêche d'entrer quand « ${m.name} » se profile.`,
    ],
    [
      `Coupe la récidive à chaud`,
      `Dès que « ${m.name} » réapparaît : demi-taille et 10 min de pause. Note le déclencheur émotionnel à chaque fois.`,
    ],
    [
      `Audit hebdo de « ${m.name} »`,
      `Chaque dimanche, compte les récidives de la semaine. L'objectif : une tendance strictement décroissante mois après mois.`,
    ],
    [
      `Prouve que la fuite est fermée`,
      `Vise zéro « ${m.name} » ce mois-ci. Compare le coût actuel aux ${cost} de départ : c'est ta preuve chiffrée de progrès.`,
    ],
  ];
  const stagesEn: [string, string][] = [
    [
      `Target your #1 leak: ${m.name}`,
      `"${m.name}" cost you about ${cost} across ${enCount(m.count, "trade", "trades")}. This month, flag every occurrence in your journal — measure before you fix.`,
    ],
    [
      `Write the anti-"${m.name}" rule`,
      `Draft ONE written rule that makes "${m.name}" impossible, stick it on your screen, and apply it on 100% of this month's trades.`,
    ],
    [
      `Add a guardrail at entry`,
      `Turn the rule into friction: a blocking checklist item that stops you entering when "${m.name}" is forming.`,
    ],
    [
      `Cut the relapse in the moment`,
      `The instant "${m.name}" reappears: half size and a 10-minute break. Log the emotional trigger every time.`,
    ],
    [
      `Weekly "${m.name}" audit`,
      `Every Sunday, count the week's relapses. The target: a strictly decreasing trend month over month.`,
    ],
    [
      `Prove the leak is closed`,
      `Aim for zero "${m.name}" this month. Compare today's cost to the starting ${cost}: that's your measurable proof of progress.`,
    ],
  ];
  const [title, desc] = (fr ? stagesFr : stagesEn)[i % 6];
  return { title, desc };
}

/** Concrete tasks for month i: 2 per goal (rotated so each month differs)
 *  + 1 shared task. Custom goals get a self-referential task. When a dominant
 *  recurring mistake is supplied, the shared slot becomes a data-grounded
 *  campaign against it (same key, so completion math is unaffected). */
export function tasksForMonth(
  plan: GoalPlan,
  i: number,
  lang: string,
  personal?: PlanPersonalization,
): PlanTask[] {
  const fr = lang === "fr";
  const out: PlanTask[] = [];
  for (const g of plan.goals) {
    if (g.kind === "custom") {
      const title = fr
        ? `Avance sur « ${g.label || "ton objectif"} »`
        : `Advance on "${g.label || "your goal"}"`;
      const desc = fr
        ? `Planifie 2 actions concrètes ce mois-ci qui rapprochent « ${g.label || "ton objectif"} » de ${g.targetValue}${g.unit ?? ""}, puis mets à jour ta progression ici.`
        : `Plan 2 concrete actions this month that move "${g.label || "your goal"}" toward ${g.targetValue}${g.unit ?? ""}, then update your progress here.`;
      out.push({ key: `${i}:${g.id}:0`, goalId: g.id, title, desc });
      continue;
    }
    const pool = TASKS[g.kind];
    const a = pool[i % pool.length];
    const b = pool[(i + 2) % pool.length];
    const picks = a === b ? [a] : [a, b];
    picks.forEach((tpl, slot) => {
      const [title, desc] = fr ? tpl.fr : tpl.en;
      out.push({ key: `${i}:${g.id}:${slot}`, goalId: g.id, title, desc });
    });
  }
  // Shared slot: the trader's own #1 leak when we have the data, else generic.
  if (personal?.topMistake && personal.topMistake.totalPnl < 0) {
    const { title, desc } = leakTask(i, fr, personal.topMistake);
    out.push({ key: `${i}:generic:0`, goalId: null, title, desc });
  } else {
    const g = GENERIC[i % GENERIC.length];
    const [title, desc] = fr ? g.fr : g.en;
    out.push({ key: `${i}:generic:0`, goalId: null, title, desc });
  }
  return out;
}

/** Share of month-i tasks already checked off. */
export function monthTaskCompletion(plan: GoalPlan, i: number): number {
  // Language doesn't change the number of tasks — use "en" as the counter.
  const tasks = tasksForMonth(plan, i, "en");
  if (tasks.length === 0) return 0;
  const done = tasks.filter((t) => plan.tasksDone[t.key]).length;
  return done / tasks.length;
}
