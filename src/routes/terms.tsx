import { createFileRoute } from "@tanstack/react-router";
import LegalPage from "../app/public/LegalPage";
import { getTermsDoc } from "../app/public/legal-content";
import { pageSeo } from "../shared/seo";

export const Route = createFileRoute("/terms")({
  head: () =>
    pageSeo({
      title: "Terms of Service · LUNEA",
      description:
        "The LUNEA terms of service: what the service does, what it does not do, your rights over your data, and why nothing here is financial advice.",
      path: "/terms",
      type: "article",
    }),
  component: TermsPage,
});

function TermsPage() {
  return <LegalPage pick={getTermsDoc} path="/terms" />;
}
