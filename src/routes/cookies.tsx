import { createFileRoute } from "@tanstack/react-router";
import LegalPage from "../app/public/LegalPage";
import { getCookiesDoc } from "../app/public/legal-content";
import { pageSeo } from "../shared/seo";

/**
 * `/cookies` — la page que le pied de page promettait depuis toujours.
 *
 * Le lien « Cookies » existait et menait à `/privacy`, qui ne mentionnait pas
 * un seul cookie. Un lien qui annonce un document et en sert un autre est un
 * lien mort qui n'en a pas l'air : il ne casse rien, il trompe.
 */
export const Route = createFileRoute("/cookies")({
  head: () =>
    pageSeo({
      title: "Cookies and Local Storage · LUNEA",
      description:
        "The full list of what LUNEA stores in your browser: your session, your preferences, your work in progress. No ads, no third-party audience tracking.",
      path: "/cookies",
      type: "article",
    }),
  component: CookiesPage,
});

function CookiesPage() {
  return <LegalPage pick={getCookiesDoc} path="/cookies" />;
}
