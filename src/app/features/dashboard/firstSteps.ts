import type { Trade } from "@/app/types";

export interface FirstStep {
  id: "trade" | "goal" | "checklist";
  done: boolean;
}

/** Au-delà, le trader connaît le chemin : le guide s'efface de lui-même. */
const GUIDE_UNTIL_TRADES = 10;

/**
 * Les étapes du début, déduites de ce qui existe déjà : rien n'est coché à la
 * main. `null` quand il n'y a plus rien à guider. Un trade d'exemple n'est pas
 * un trade noté.
 */
export function firstSteps(
  trades: readonly Pick<Trade, "isExample">[],
  hasGoal: boolean,
  checklistDone: boolean,
): FirstStep[] | null {
  const real = trades.reduce((n, t) => n + (t.isExample ? 0 : 1), 0);
  if (real >= GUIDE_UNTIL_TRADES) return null;
  const steps: FirstStep[] = [
    { id: "trade", done: real > 0 },
    { id: "goal", done: hasGoal },
    { id: "checklist", done: checklistDone },
  ];
  return steps.every((s) => s.done) ? null : steps;
}
