import { createFileRoute } from "@tanstack/react-router";
import LegalPage from "../app/public/LegalPage";
import { getPrivacyDoc } from "../app/public/legal-content";
import { pageSeo } from "../shared/seo";

export const Route = createFileRoute("/privacy")({
  head: () =>
    pageSeo({
      title: "Privacy Policy · LUNEA",
      description:
        "What data LUNEA collects, why, where it is stored, what is sent to the AI, and how to delete your account and all your data at any time.",
      path: "/privacy",
      type: "article",
    }),
  component: PrivacyPage,
});

function PrivacyPage() {
  return <LegalPage pick={getPrivacyDoc} path="/privacy" />;
}
