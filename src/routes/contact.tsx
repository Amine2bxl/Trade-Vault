import { createFileRoute } from "@tanstack/react-router";
import ContactPage from "../app/public/ContactPage";
import { pageSeo } from "../shared/seo";

export const Route = createFileRoute("/contact")({
  head: () =>
    pageSeo({
      title: "Contact and support · LUNEA",
      description:
        "Reach the LUNEA team: product support, billing, privacy requests and security reports. A person replies within 48 working hours.",
      path: "/contact",
    }),
  component: ContactPage,
});
