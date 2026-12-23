import { createFileRoute, redirect, notFound } from "@tanstack/react-router";
import PublicShell from "@/app/public/PublicShell";
import { pageSeo, SITE_NAME } from "../shared/seo";
import { isPage } from "@/app/types";
import { resolveLocation, pathForPage } from "@/app/utils/pageUrl";

/**
 * Route unique des écrans authentifiés : `/journal`, `/settings`, `/analytics`…
 *
 * POURQUOI UNE SEULE ROUTE PARAMÉTRÉE plutôt que 18 fichiers. Toutes ces pages
 * partagent le MÊME shell (barre latérale, navigation mobile, Jarvis, modales,
 * garde d'onboarding, contextes). Dix-huit fichiers de route auraient dupliqué
 * ce montage dix-huit fois, ou exigé un layout partagé — pour un gain nul,
 * puisque le rendu diffère uniquement par le composant de contenu.
 *
 * La liste des pages valides vient de `PAGES` (`app/types.ts`), l'unique source
 * du produit : ajouter une page ne demande donc pas de toucher au routage.
 *
 * NOINDEX. Ces écrans sont derrière authentification ; un crawler n'y verra
 * jamais que le squelette. Les indexer diluerait le référencement sur des URL
 * vides. Seules les routes publiques (landing, contact, mentions) sont
 * indexables.
 */

export const Route = createFileRoute("/$page")({
  // La validation se fait AVANT le rendu : une URL inconnue rend un 404 franc
  // au lieu d'un écran vide, et une ancienne URL `?p=` est réécrite ici même,
  // côté serveur, donc sans clignotement pour l'utilisateur.
  beforeLoad: ({ params, location }) => {
    const { page, redirectTo } = resolveLocation(`/${params.page}`, location.searchStr ?? "");
    if (redirectTo) {
      // Chemin ET paramètres séparés : passé tel quel dans `to`, un
      // `/?auth=login` perdait sa requête et la vitrine ne savait plus
      // qu'il fallait ouvrir le formulaire.
      const cible = new URL(redirectTo, "http://tradevault.local");
      throw redirect({
        to: cible.pathname,
        search: Object.fromEntries(cible.searchParams),
        replace: true,
      });
    }
    if (!page) throw notFound();
  },
  // Le titre vient du dictionnaire de l'application, chargé À LA DEMANDE : la
  // définition d'une route vit dans le chunk d'entrée, et l'importer ici en
  // statique livrait 140 Ko de textes et toutes les icônes à la vitrine.
  head: async ({ params }) => {
    const [{ pageTitle }, { en }] = await Promise.all([
      import("@/app/shell/pageTitle"),
      import("@/app/i18n/translations"),
    ]);
    // Le garde est appliqué INLINE : stocker son résultat dans un booléen
    // ferait perdre le rétrécissement de type à TypeScript sur la ligne
    // suivante, et `pathForPage` n'accepte qu'une page réelle.
    const path = isPage(params.page) ? pathForPage(params.page) : "/";
    return pageSeo({
      title: isPage(params.page) ? pageTitle(params.page, en) : SITE_NAME,
      description: "Journal de trading et coach IA.",
      path,
      index: false,
    });
  },
  component: AppPage,
});

function AppPage() {
  // Le repli SSR n'est PLUS la landing complète. Elle était importée ici en
  // statique, ce que le build disait noir sur blanc : « Landing.tsx is
  // dynamically imported by App.tsx but also statically imported by
  // $page.tsx » — autrement dit le `lazyPage()` d'`App.tsx` ne déplaçait rien et
  // 279 Ko de page de vente partaient dans le chargement initial de chaque
  // trader connecté ouvrant `/journal` ou `/settings`.
  //
  // `PublicShell` tient le même rôle (pas d'écran blanc avant hydratation)
  // pour quelques centaines d'octets. Un visiteur non connecté voit ensuite la
  // vraie landing : `App` la rend, chargée à la demande. Ces routes sont en
  // `noindex`, donc rien n'est perdu côté référencement — la landing complète
  // reste servie en SSR sur `/`.
  //
  // `App` elle-même est montée par la RACINE (`AppHost`, `routes/__root.tsx`),
  // une seule fois pour `/` et `/$page` : montée ici, elle était démontée à
  // chaque passage par le tableau de bord.
  return <PublicShell />;
}
