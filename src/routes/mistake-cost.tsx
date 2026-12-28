import { createFileRoute } from "@tanstack/react-router";
import MistakeCostPage from "../app/public/mistake-cost/MistakeCostPage";
import { MISTAKE_COST_PATHS, pageSeo } from "../shared/seo";

export const Route = createFileRoute("/mistake-cost")({
  head: () =>
    pageSeo({
      title: "What Did Your Trading Mistakes Cost You? Free CSV Tool · LUNEA",
      description:
        "Drop your broker's CSV and see what quick re-entries, extra trades and oversized losses cost. Free, no account, your file never leaves your browser.",
      path: MISTAKE_COST_PATHS.en,
      alternates: MISTAKE_COST_PATHS,
    }),
  component: () => <MistakeCostPage lang="en" />,
});
