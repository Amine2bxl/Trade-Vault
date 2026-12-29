import type { TKey } from "../i18n/translations";
import { MISTAKE_CLUSTER_FAMILIES, type MistakeClusterId } from "@/domain/mistakeClusters";

export { MISTAKE_TO_CLUSTER, clusterBreakdown, clusterOf } from "@/domain/mistakeClusters";
export type { Mistake, MistakeClusterId } from "@/domain/mistakeClusters";

const CLUSTER_LABEL_KEYS: Record<MistakeClusterId, TKey> = {
  fomo: "cluster.fomo",
  plan_violation: "cluster.planViolation",
  risk: "cluster.risk",
  exit: "cluster.exit",
};

export const MISTAKE_CLUSTERS = MISTAKE_CLUSTER_FAMILIES.map((family) => ({
  ...family,
  labelKey: CLUSTER_LABEL_KEYS[family.id],
}));
