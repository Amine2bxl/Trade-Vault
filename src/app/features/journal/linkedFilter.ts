import type { TKey } from "@/app/i18n/translations";
import type { UnifiedFilter } from "@/app/trading/tradeFilter";

/**
 * CE QU'UN LIEN A FILTRÉ, en toutes lettres.
 *
 * Un lien (`?f=…`) réduit le journal avant tout filtre de la page. Le lien ne
 * dit pas quel écran l'a envoyé — la même erreur s'ouvre depuis le classement,
 * la carte ou une fiche de trade — donc on nomme le CRITÈRE, qui est toujours
 * vrai, et pas une origine devinée. Seule une liste d'identifiants n'a pas de
 * critère à nommer : elle vient de Jarvis.
 */
export interface LinkedFilterPart {
  /** La dimension (« Erreur »), absente quand la valeur se suffit. */
  label: string | null;
  value: string;
}

type Translate = (key: TKey) => string;
type Describe<K extends keyof UnifiedFilter> = (
  value: NonNullable<UnifiedFilter[K]>,
  t: Translate,
  weekdays: string[],
) => LinkedFilterPart | null;

/** Une entrée par dimension du filtre : en ajouter une sans la nommer ici ne
 *  compile pas, elle ne peut donc plus filtrer en silence. */
const DESCRIBE: { [K in keyof Required<UnifiedFilter>]: Describe<K> } = {
  trades: (_, t) => ({ label: null, value: t("journal.fromJarvis") }),
  mistake: (v, t) => ({ label: t("mistakes.colMistake"), value: v }),
  strategy: (v, t) => ({ label: t("analytics.setupCol"), value: v }),
  confluence: (v, t) => ({ label: t("compliance.rule.confluence"), value: v }),
  symbol: (v, t) => ({ label: t("common.symbol"), value: v }),
  direction: (v, t) => ({ label: null, value: t(`common.${v}`) }),
  result: (v, t) => ({ label: null, value: t(`common.${v}`) }),
  weekday: (v, _, weekdays) => ({ label: null, value: weekdays[v] }),
  session: (v, t) => ({ label: null, value: t(`session.${v}`) }),
  hour: (v, t) => ({ label: t("analytics.byHour"), value: `${String(v).padStart(2, "0")}:00` }),
  context: (v, t) => ({
    label: null,
    value: t(v === "after_loss" ? "mistakes.afterLoss" : "journal.afterWin"),
  }),
  aplus: (v, t) => (v ? { label: t("analytics.setupCol"), value: "A+" } : null),
  period: (v, t) => (v === "all" ? null : { label: null, value: t(`common.${v}`) }),
};

/** Les critères actifs, dans l'ordre ci-dessus. Vide = le lien ne filtre rien. */
export function linkedFilterParts(
  filter: UnifiedFilter,
  t: Translate,
  weekdays: string[],
): LinkedFilterPart[] {
  const parts: LinkedFilterPart[] = [];
  for (const key of Object.keys(DESCRIBE) as (keyof UnifiedFilter)[]) {
    const value = filter[key];
    if (value === undefined) continue;
    const part = (DESCRIBE[key] as Describe<typeof key>)(value as never, t, weekdays);
    if (part) parts.push(part);
  }
  return parts;
}
