import { createFileRoute } from "@tanstack/react-router";
import MistakeCostPage from "../app/public/mistake-cost/MistakeCostPage";
import { MISTAKE_COST_PATHS, pageSeo } from "../shared/seo";

export const Route = createFileRoute("/fr_/cout-erreurs")({
  head: () =>
    pageSeo({
      title: "Combien tes erreurs de trading t'ont coûté ? Outil gratuit · LUNEA",
      description:
        "Dépose le CSV de ton broker et vois ce que tes reprises rapides, tes trades en trop et tes pertes hors norme ont coûté. Gratuit, sans compte, rien n'est envoyé.",
      path: MISTAKE_COST_PATHS.fr,
      lang: "fr",
      alternates: MISTAKE_COST_PATHS,
    }),
  component: () => <MistakeCostPage lang="fr" />,
});
