import { createFileRoute } from "@tanstack/react-router";
import LegalPage from "../app/public/LegalPage";
import { getCguDoc } from "../app/public/legal-content";
import { pageSeo } from "../shared/seo";

export const Route = createFileRoute("/cgu")({
  head: () =>
    pageSeo({
      title: "General Terms of Use · LUNEA",
      description:
        "The LUNEA general terms of use: the service, your account, the free plan, your data, and why nothing here is financial advice.",
      path: "/cgu",
      type: "article",
    }),
  component: CguPage,
});

function CguPage() {
  return <LegalPage pick={getCguDoc} path="/cgu" />;
}
