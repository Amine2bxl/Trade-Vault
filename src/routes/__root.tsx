import { isChunkError, lazyPage, reloadForStaleChunk } from "@/shared/lazy-page";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  ClientOnly,
  Outlet,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { Suspense, useEffect, useLayoutEffect, useState, type ReactNode } from "react";

import appCss from "../styles.css?url";
import "../shared/ui/button-liquid.css";
// La couche « Argent » : monochrome chromé, verre fumé, poussière d'argent et
// transitions floutées. Importée après `styles.css` pour la surcharger.
import "../app/theme/argent.css";
// L'instrument (D-042) : la direction en vigueur, par-dessus l'argent.
import "../app/theme/instrument.css";
// La voix MyFundedFutures : Lexend partout, titres 600, surtitres espacés.
import "../app/theme/mffu-type.css";
import { absoluteUrl, DEFAULT_OG_IMAGE, SITE_NAME, structuredData } from "../shared/seo";
import { initAnalytics } from "@/app/utils/analytics";
import { reportAppError, installGlobalErrorReporting } from "../shared/error-reporting";
import { installOriginFill } from "@/shared/ui/originFill";
import introCss from "../app/shell/tradevault-intro.css?url";
import { TradeVaultIntro } from "../app/shell/TradeVaultIntro";
import PageErrorBoundary from "../app/shell/PageErrorBoundary";

/** Site-wide title and description - the marketing promise, in the language
 *  the landing page is written in. Public routes override both. */
const ROOT_TITLE = "TradeVault";
const ROOT_DESCRIPTION =
  "TradeVault reads every trade you log, prices the mistakes that cost you most and helps you keep to your rules. Journal, performance analytics and pre-market checklist.";

/** Google Fonts - la voix du site de référence (myfundedfutures.com),
 *  chargée en non-bloquant : Lexend (variable, 300-800) porte TOUT - texte,
 *  titres et chiffres ; Roboto Mono garde les rares données techniques. */
const GOOGLE_FONTS_URL =
  "https://fonts.googleapis.com/css2?family=Lexend:wght@300..800&family=Roboto+Mono:wght@400;500;600;700&display=swap";

import { PAGES } from "@/app/types";
import { pageFromPath } from "@/app/utils/pageUrl";
import { hasLikelySession } from "@/app/utils/sessionHint";

/**
 * L'APPLICATION EST MONTÉE UNE FOIS, ICI - PAS PAR CHAQUE ROUTE.
 *
 * `/` (le tableau de bord) et `/$page` (tout le reste) sont deux routes, et
 * chacune montait SA copie de `App`. L'application change de page par
 * `history.pushState` ; le routeur l'intercepte, passe de l'une à l'autre…
 * et React, voyant deux composants différents, démontait toute l'application
 * pour la remonter : session revérifiée, comptes et abonnement rechargés,
 * moteurs relancés, écran « Vérification du compte… » - à CHAQUE aller-retour
 * vers le tableau de bord. C'était le « mini freeze » à l'arrivée sur une page.
 *
 * La racine, elle, ne se démonte jamais : elle héberge l'instance unique.
 * Les deux routes ne rendent plus que leur contenu SERVEUR (la vitrine, ou le
 * squelette public), affiché pendant l'hydratation et le chargement du code.
 */
const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;
const loadApp = () => import("@/app/shell/App");
const App = lazyPage(loadApp);
const isAppPath = (pathname: string) => pageFromPath(pathname) !== null;
/**
 * SUR `/`, UN VISITEUR ANONYME N'A PAS BESOIN DE L'APPLICATION.
 *
 * Sans session ni retour d'OAuth, `App` ne savait rendre que la vitrine - déjà
 * là, rendue par le serveur. Elle coûtait pourtant 300 Ko de code, le client
 * Supabase et un deuxième montage de toute la page. Elle se charge donc dès
 * qu'une session existe : à l'arrivée, ou ouverte dans un autre onglet. La
 * connexion depuis la vitrine recharge `/` (`AuthModal`), comme sur `/fr`.
 */
const needsApp = (pathname: string) => pathname !== "/" || hasLikelySession();
// Le code de l'application part dès l'évaluation de ce module, en parallèle de
// l'hydratation - pas après elle.
// Son échec éventuel est rattrapé ici : `lazyPage` le reprend au rendu (le
// rejet restait sinon « Uncaught (in promise) » dans la console).
if (
  typeof window !== "undefined" &&
  isAppPath(window.location.pathname) &&
  needsApp(window.location.pathname)
) {
  loadApp().catch(() => {});
}

function AppHost({ pathname }: { pathname: string }) {
  // Sur `/`, le contenu serveur EST la vitrine : l'application la reprend
  // telle quelle au lieu d'en recharger une copie.
  const surVitrine = pathname === "/";
  // Montée une fois, l'application le reste : elle gère seule la déconnexion.
  const [appele, setAppele] = useState(false);
  useIsomorphicLayoutEffect(() => {
    if (appele) return;
    if (needsApp(pathname)) {
      setAppele(true);
      return;
    }
    const surSession = () => {
      if (hasLikelySession()) setAppele(true);
    };
    window.addEventListener("storage", surSession);
    return () => window.removeEventListener("storage", surSession);
  }, [appele, pathname]);

  if (!appele) return <Outlet />;
  return (
    <ClientOnly fallback={<Outlet />}>
      <Suspense fallback={<Outlet />}>
        <App publicPage={surVitrine ? <Outlet /> : undefined} publicFallback={<Outlet />} />
      </Suspense>
    </ClientOnly>
  );
}

/**
 * LE VOILE DU TRADER CONNECTÉ - posé avant la première peinture.
 *
 * La session vit dans `localStorage` : le serveur ne peut pas la voir, et il
 * sert donc la vitrine (`/`) ou son squelette public (`/journal`…) à tout le
 * monde. Un trader connecté qui rouvrait TradeVault voyait ainsi la page de
 * vente une fraction de seconde, puis son application la remplaçait.
 *
 * Ce script lit la présence d'une session (sans réseau) et, sur les seules
 * adresses où l'application va monter, masque la vitrine jusqu'à ce que
 * `App` prenne la main - il retire lui-même le voile s'il finit par afficher
 * la vitrine (session expirée). Filet : le voile tombe seul après 10 s, pour
 * qu'une panne de JavaScript ne laisse jamais un écran vide.
 */
const APP_PATHS = JSON.stringify(["/", ...PAGES.map((p) => `/${p}`)]);

/**
 * LE STOCKAGE REFUSÉ NE FAIT PLUS TOMBER L'APPLICATION.
 *
 * Cookies bloqués, navigateur intégré d'Instagram ou de TikTok, politique
 * d'entreprise : `window.localStorage` y LÈVE une `SecurityError` dès qu'on le
 * lit - et `typeof localStorage`, la garde utilisée à une vingtaine
 * d'endroits du code, le lit. Le thème, la langue, le client Supabase
 * levaient pendant le premier rendu : écran 500 au lancement, avant même la
 * vitrine.
 *
 * Ce script s'exécute AVANT tout module : si un stockage est inaccessible, il
 * est remplacé par un stockage en mémoire du même contrat. Rien n'est
 * persisté d'une visite à l'autre - exactement ce que le visiteur a demandé
 * à son navigateur - mais tout fonctionne.
 */
const STORAGE_FALLBACK_SCRIPT =
  "(function(){function mk(){var d={};return{get length(){return Object.keys(d).length}," +
  "key:function(i){var k=Object.keys(d);return i<k.length?k[i]:null}," +
  "getItem:function(k){return Object.prototype.hasOwnProperty.call(d,k)?d[k]:null}," +
  "setItem:function(k,v){d[k]=String(v)},removeItem:function(k){delete d[k]},clear:function(){d={}}}}" +
  "['localStorage','sessionStorage'].forEach(function(n){try{window[n].getItem('__tv')}catch(e){" +
  "try{Object.defineProperty(window,n,{value:mk(),configurable:true})}catch(_){}}})})()";
const SESSION_VEIL_SCRIPT =
  "(function(){try{var p=location.pathname.replace(/\\/+$/,'')||'/';" +
  `if(${APP_PATHS}.indexOf(p)<0)return;var s=false;` +
  "if(/[?&#](code|access_token)=/.test(location.search+location.hash))s=true;" +
  "for(var i=0;!s&&i<localStorage.length;i++){var k=localStorage.key(i);if(k&&/^sb-.+-auth-token$/.test(k))s=true}" +
  "if(!s)return;var st=document.createElement('style');st.id='tv-session-veil';" +
  "st.textContent='.landing-root,.public-shell{visibility:hidden!important}';" +
  // L'intro TradeVault (rendue cachée par le serveur, `TradeVaultIntro`) se montre dès
  // la première peinture : graine de lumière, mot, barre déjà en mouvement.
  // React reprend ensuite le MÊME nœud - aucun relais d'un écran à l'autre.
  // Marqueur dans <head> plutôt qu'une classe sur <html> : React rend <html>,
  // une classe ajoutée avant lui serait une divergence d'hydratation.
  "var m=document.createElement('style');m.id='tradevault-intro-on';" +
  "document.head.appendChild(st);document.head.appendChild(m);" +
  "setTimeout(function(){st.remove();m.remove()},10000)}catch(e){}})()";

/**
 * LE FOND D'ÉCRAN PERSONNEL AVANT LE PREMIER RENDU.
 *
 * La photo choisie vit dans `localStorage` (`tv-wallpaper-v1`). Sans ce
 * script, `body::before` peindrait le fond d'ambiance du thème pendant une
 * frame avant que `ThemeProvider` ne pose la photo : un flash sombre puis un
 * saut d'image. On valide strictement la data URL (JPEG/PNG/WebP base64) pour
 * qu'une valeur corrompue du stockage ne puisse jamais injecter de CSS.
 */
const WALLPAPER_SCRIPT =
  "(function(){try{var r=document.documentElement;r.setAttribute('data-scene','cosmos');" +
  "var raw=localStorage.getItem('tv-wallpaper-v1');if(!raw)return;" +
  "var w=JSON.parse(raw)||{};" +
  // L'environnement (liste blanche : aucune valeur libre n'atteint le DOM).
  "if(/^(cosmos|obsidian|horizon|mercury|eclipse)$/.test(w.scene))" +
  "document.documentElement.setAttribute('data-scene',w.scene);" +
  "if(typeof w.image!=='string'||" +
  "!/^data:image\\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(w.image))return;" +
  "var r=document.documentElement;r.classList.add('tv-wallpaper-on');" +
  "if(w.stars!==false)r.classList.add('tv-wallpaper-stars');" +
  "var d=typeof w.dim==='number'&&isFinite(w.dim)?Math.min(0.92,Math.max(0.25,w.dim)):0.62;" +
  "r.style.setProperty('--tv-wallpaper-dim',String(d));" +
  "r.style.setProperty('--tv-wallpaper-image','url(\"'+w.image+'\")');" +
  "}catch(e){}})()";
import ErrorScreen from "../app/shell/ErrorScreen";
import { SSR_LANG, langForPath } from "@/shared/lang";

function NotFoundComponent() {
  /* LE 404 PORTE LE MÊME COUPLE DE BOUTONS QUE LE 500.
     Il n'en avait qu'un, bordé : l'écran n'offrait donc aucune action
     principale, et son seul objet coloré était l'étiquette du code - qu'on
     prenait pour un bouton rond puisque rien d'autre n'en avait l'air.
     « Actualiser » a un vrai usage ici : une adresse juste qui tombe en 404
     le temps qu'un déploiement se propage est le cas le plus fréquent, et
     recharger la résout. Quand ce n'est pas ça, le bouton bordé à côté
     ramène à l'accueil. */
  return <ErrorScreen code="404" onRetry={() => window.location.reload()} />;
}

// Le type vient du routeur : depuis 1.170, `error` y est `unknown` (une
// promesse rejetée peut porter n'importe quoi), et `reportAppError` l'accepte.
function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportAppError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <ErrorScreen
      code="500"
      onRetry={() => {
        // Un fichier de code qui n'a pas pu être chargé reste en échec dans ce
        // document (React garde l'import rejeté) : « Réessayer » rejouait la
        // même erreur. Seul un rechargement complet le redemande.
        if (isChunkError(error)) {
          window.location.reload();
          return;
        }
        router.invalidate();
        reset();
      }}
    />
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      {
        name: "viewport",
        // Le zoom reste au trader (WCAG 1.4.4). Le zoom AUTOMATIQUE d'iOS sur un
        // champ est déjà évité à la source : champs à 16 px sur téléphone
        // (`styles.css`, « iOS focus-zoom guard »).
        content: "width=device-width, initial-scale=1, viewport-fit=cover",
      },
      { name: "theme-color", content: "#010102" },
      {
        name: "trustpilot-one-time-domain-verification-id",
        content: "3a2800eb-0ad2-4c9a-bda2-1d3833f70ef0",
      },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "black-translucent" },
      { name: "apple-mobile-web-app-title", content: "TradeVault" },
      // Exact product name for OS/browser surfaces - must match the OAuth
      // consent screen name character for character.
      { name: "application-name", content: SITE_NAME },
      // Site-wide defaults. Public routes override them via `pageSeo()`;
      // the authenticated app inherits these. Absolute URLs are mandatory -
      // Open Graph scrapers have no base to resolve a relative path against.
      { title: ROOT_TITLE },
      { name: "description", content: ROOT_DESCRIPTION },
      { property: "og:site_name", content: SITE_NAME },
      { property: "og:title", content: ROOT_TITLE },
      { property: "og:description", content: ROOT_DESCRIPTION },
      { property: "og:type", content: "website" },
      { property: "og:url", content: absoluteUrl("/") },
      { property: "og:image", content: DEFAULT_OG_IMAGE },
      // Aligné sur `SSR_LANG`, comme celui de `shared/seo.ts` : il y avait DEUX
      // déclarations de `og:locale` en dur, celle-ci pour l'application et
      // l'autre pour les routes publiques. Deux copies d'une même vérité.
      { property: "og:locale", content: SSR_LANG === "fr" ? "fr_FR" : "en_US" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: ROOT_TITLE },
      { name: "twitter:description", content: ROOT_DESCRIPTION },
      { name: "twitter:image", content: DEFAULT_OG_IMAGE },
    ],
    // No canonical here: TanStack merges `meta` by name/property (child wins)
    // but APPENDS `links`, so a root-level canonical would stack a second,
    // conflicting canonical onto every child route. Each indexable route
    // declares its own canonical via `pageSeo()` instead.
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      {
        // L'intro doit être stylée AVANT le JavaScript : le voile la montre
        // dès la première peinture.
        rel: "stylesheet",
        href: introCss,
      },
      { rel: "manifest", href: "/manifest.webmanifest" },
      // LE LOGO VERT, SANS CARRÉ DE FOND. Les icônes portaient une plaque
      // sombre arrondie : sur un onglet clair, un pavé noir. Elles sont
      // transparentes, avec un contour vert profond d'un pixel qui dessine la
      // forme sur fond clair et disparaît sur fond sombre. Seules les icônes
      // `maskable` du manifeste gardent un fond plein : le système les découpe
      // à sa propre forme, et un fond transparent y deviendrait noir.
      { rel: "icon", type: "image/x-icon", href: "/favicon.ico", sizes: "any" },
      { rel: "icon", type: "image/png", sizes: "32x32", href: "/favicon-32.png" },
      { rel: "icon", type: "image/png", sizes: "192x192", href: "/icon-192.png" },
      { rel: "icon", type: "image/png", sizes: "512x512", href: "/icon-512.png" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
      {
        rel: "preload",
        as: "image",
        href: "/branding/tradevault-mark.webp",
        type: "image/webp",
      },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      // Polices Google chargées en NON-BLOQUANT : préchargées puis basculées
      // en feuille de style dès l'analyse du document (script ci-dessous).
      {
        rel: "preload",
        as: "style",
        href: GOOGLE_FONTS_URL,
      },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  // LA LANGUE DU DOCUMENT SUIT L'ADRESSE.
  //
  // Elle était figée sur `SSR_LANG`. C'était exact tant qu'une seule langue
  // avait une adresse ; depuis que `/fr` existe (`routes/fr.tsx`), une page
  // française serait servie sous `<html lang="en">` - le document se
  // contredirait sur sa propre langue, ce que `SSR_LANG` avait justement été
  // créé pour empêcher.
  //
  // `shellComponent` est rendu par `Match` (@tanstack/react-router), donc à
  // l'intérieur du routeur : l'état de navigation y est lisible.
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const lang = langForPath(pathname);

  return (
    // Theme is applied at runtime by ThemeProvider (post-hydration). The default
    // "Graphite" palette lives in the CSS :root, so the first paint is already
    // themed for default-theme users with no flash and no hydration divergence.
    //
    // La langue du HTML SERVI. Elle doit rester alignée sur `SSR_LANG`
    // (`shared/lang.ts`), sur la langue des métadonnées (`routes/index.tsx`) et
    // sur `og:locale` : c'est ce quatuor que voit un
    // moteur de recherche, et il était incohérent - `lang="fr"` et un titre
    // français pour un corps rendu en anglais.
    //
    // Après hydratation, `LandingLangProvider` remplace cet attribut par la
    // langue réelle du visiteur, avant la première peinture.
    <html lang={lang}>
      <head>
        <HeadContent />
        {/* schema.org identity for the brand + application. Rendered here rather
            than through head() so the JSON body is emitted verbatim. */}
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: structuredData() }} />
        <script dangerouslySetInnerHTML={{ __html: STORAGE_FALLBACK_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: WALLPAPER_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: SESSION_VEIL_SCRIPT }} />
        {/* Bascule des polices AU PLUS TÔT : le preload as=style devient une
            feuille de style dès que le CSS arrive, avant l'hydratation. */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              '(function(){var l=document.querySelector(\'link[rel="preload"][as="style"][href*="fonts.googleapis.com"]\');' +
              'if(!l)return;var s=function(){l.rel="stylesheet"};' +
              'if(l.sheet){s();return}l.addEventListener("load",s,{once:true})})()',
          }}
        />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  /* Plus d'interception de Ctrl+R : l'ancienne intro retardait le
     rechargement de 2,8 s puis en rejouait une seconde après. Le
     rechargement est natif, et c'est le voile qui ouvre l'intro TradeVault. */

  // GA4 - injecté uniquement si VITE_GA4_MEASUREMENT_ID est défini (sinon no-op).
  useEffect(() => {
    initAnalytics();
  }, []);

  // Polices : bascule le <link rel="preload" as="style"> en feuille de style
  // après le premier rendu - filet idempotent du script inline.
  useEffect(() => {
    const preload = document.querySelector<HTMLLinkElement>(
      'link[rel="preload"][as="style"][href*="fonts.googleapis.com"]',
    );
    if (preload) preload.rel = "stylesheet";
  }, []);

  // Erreurs non capturées du navigateur → même entonnoir que les boundaries.
  // Sans cela, une panne survenue hors du rendu React (gestionnaire
  // d'événement, setTimeout, promesse non attendue) disparaissait sans laisser
  // la moindre trace.
  useEffect(() => {
    installGlobalErrorReporting();
  }, []);

  // Remplissage depuis le pointeur sur tous les boutons pleins de l'app.
  useEffect(() => installOriginFill(), []);

  // Clin d'oeil Liquid Chrome - un petit bonjour pour qui ouvre la console.
  useEffect(() => {
    const w = window as unknown as { __tvChromeWink?: boolean };
    if (w.__tvChromeWink) return;
    w.__tvChromeWink = true;
    console.log(
      "%cTradeVault%c  Liquid Chrome\n%cAstuce : clique 5 fois sur le logo de la page d'accueil...",
      "font:800 20px Sora,system-ui,sans-serif;padding:5px 9px;border-radius:7px 0 0 7px;background:linear-gradient(110deg,#ffffff,#9fb1c9,#f5f8ff);color:#05080f",
      "font:600 13px system-ui,sans-serif;color:#c3cedd",
      "font:400 11px system-ui,sans-serif;color:#8b9bb1",
    );
  }, []);

  // Stale lazy-chunk guard. Pages are code-split; after a new deploy the old
  // build's chunk hashes 404, so anyone who had the app open across a release
  // gets "Failed to fetch dynamically imported module" when they open a page -
  // which surfaces as the 500 error screen. Vite dispatches `vite:preloadError`
  // for exactly this; we swallow it and reload once (rate-limited so a genuinely
  // missing chunk can't loop) to pull the fresh manifest instead of crashing.
  useEffect(() => {
    const onPreloadError = (e: Event) => {
      // Rechargement unique partagé avec `lazyPage` (même clé, même garde) :
      // les chargements différés reconnaissent l'import annulé et patientent.
      if (reloadForStaleChunk()) {
        e.preventDefault();
      } else {
        // Reloading didn't fix it - let the error boundary show, don't loop.
        reportAppError(e, { boundary: "vite_preload_error_persistent" });
      }
    };
    window.addEventListener("vite:preloadError", onPreloadError);
    return () => window.removeEventListener("vite:preloadError", onPreloadError);
  }, []);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const register = () => {
      navigator.serviceWorker.register("/sw-push.js", { scope: "/" }).catch(() => {});
    };
    if (document.readyState === "complete") register();
    else window.addEventListener("load", register, { once: true });
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      {isAppPath(pathname) ? <AppHost pathname={pathname} /> : <Outlet />}
      {/* Une seule intro pour toute l'application (voir `TradeVaultIntro`). */}
      {isAppPath(pathname) && (
        <PageErrorBoundary label="tradevault_intro" resetKey="tradevault-intro">
          <TradeVaultIntro />
        </PageErrorBoundary>
      )}
    </QueryClientProvider>
  );
}
