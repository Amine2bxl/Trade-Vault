import {
  Suspense,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { lazyPage } from "@/shared/lazy-page";
import { Plus } from "@/shared/ui/icons";
import { useAuth } from "@/app/contexts/AuthContext";
import { useAccounts } from "@/app/contexts/AccountContext";
import { useTrades } from "@/app/trading/useTrades";
import { usePreviewMode } from "@/app/features/billing/PremiumGate";
import { previewTrades } from "@/app/utils/previewTrades";
import { useT } from "@/app/i18n/LanguageContext";
import { loadJarvisProfile, type JarvisProfile } from "@/app/store";
import { jarvisConversationStore, peekConversations } from "./conversations";
import { JARVIS_PROFILE_EVENT } from "./prefs";
import type { JarvisContext } from "./context";
import CreditsBar from "./components/CreditsBar";
import ProposalsPanel from "./components/ProposalsPanel";
import { PageContainer } from "@/shared/ui";
import { JARVIS_BUST_MODE } from "@/shared/ui/particle/jarvisBust";
import { StaticBust } from "@/shared/ui/particle/StaticBust";
import { useJarvisActivity } from "./activity";
import { usePageActions, usePageLead } from "@/app/contexts/PageActionsContext";
import { observeLayout, stableViewportHeight, topAtRest } from "@/app/hooks/useAvailableHeight";
import { useLiveTable } from "@/app/hooks/useLiveTable";

// Importé directement, plus en différé : la page Jarvis est déjà un morceau
// chargé à part ; un second chargement à l'intérieur donnait deux temps.
import ConversationWorkspace from "./workspaces/ConversationWorkspace";

/* Le corps de Jarvis : le buste en particules, chargé à part (WebGL). */
const ParticleAgent = lazyPage(() => import("@/shared/ui/particle/ParticleAgent"));

/**
 * JARVIS - LA PAGE EST LA CONVERSATION.
 *
 * ══ CE QUI LA RENDAIT BIZARRE ══
 *
 *   • ELLE NE REMPLISSAIT PAS L'ÉCRAN. Sa hauteur était écrite à la main -
 *     `calc(100dvh - 9rem)` - c'est-à-dire une hypothèse sur la hauteur de la
 *     barre de tête. L'hypothèse est fausse dès que la barre change (et elle a
 *     changé : elle se replie dans la marge quand la section n'a qu'une vue) :
 *     cent cinquante pixels de vide sous le panneau, mesurés. La hauteur est
 *     maintenant LUE, pas devinée - le panneau part de là où il est réellement
 *     posé et descend jusqu'au bas de la fenêtre.
 *
 *   • DEUX IDENTITÉS L'UNE SUR L'AUTRE. Un en-tête « Jarvis » dans le panneau,
 *     et juste dessous l'état vide de la conversation qui affiche… l'avatar,
 *     le nom et la même promesse. Pendant ce temps la barre de tête de
 *     l'application, au-dessus, était VIDE - la section Jarvis n'a qu'une vue,
 *     donc pas d'onglets. L'identité et « nouvelle conversation » y montent :
 *     le panneau ne porte plus que la conversation.
 *
 *   • UNE PASTILLE « EN LIGNE » QUI CLIGNOTE. Un assistant est toujours en
 *     ligne : le badge n'informait de rien et animait en permanence un point
 *     vert dans le coin de l'œil. Avec lui part le halo flou posé derrière
 *     l'avatar.
 *
 *   • DU FRANÇAIS ET DE L'ANGLAIS EN DUR, choisis par un ternaire `fr ? … : …`
 *     dans une application traduite en douze langues : les dix autres
 *     recevaient l'anglais.
 */

export default function Jarvis() {
  const { user } = useAuth();
  const { t } = useT();
  const { activeId, ready: accountsReady } = useAccounts();
  const { trades: realTrades } = useTrades(user?.id, activeId, accountsReady);
  // Derrière le mur d'aperçu, Jarvis raisonne sur l'historique de démonstration :
  // un coach qui n'a rien à commenter ne donne envie de rien.
  const preview = usePreviewMode();
  const trades = preview ? previewTrades() : realTrades;

  // La conversation la plus récente, lue tout de suite : la page s'ouvre
  // dessus, sans « Jarvis se réveille… ».
  const [conversationId, setConversationId] = useState<string | null>(
    () => peekConversations(user?.id)[0]?.id ?? null,
  );
  const [profile, setProfile] = useState<JarvisProfile | null>(null);

  useEffect(() => {
    if (!user?.id) return;
    let active = true;
    const store = jarvisConversationStore(user.id);
    store
      .list()
      .then((list) => {
        if (!active) return;
        if (list.length > 0) {
          setConversationId(list[0].id);
          return;
        }
        return store.create().then((c) => {
          if (active) setConversationId(c.id);
        });
      })
      .catch(() => {
        store
          .create()
          .then((c) => {
            if (active) setConversationId(c.id);
          })
          .catch(() => {});
      });
    loadJarvisProfile(user.id)
      .then((p) => {
        if (active) setProfile(p);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user?.id]);
  // Profil modifié sur un autre appareil → la page le suit, depuis le cache.
  useLiveTable("profiles", () => {
    if (!user?.id) return;
    loadJarvisProfile(user.id)
      .then(setProfile)
      .catch(() => {});
  });
  // Profil modifié dans les Réglages de la fenêtre → la page le suit aussi.
  useEffect(() => {
    const onProfile = (e: Event) => setProfile((e as CustomEvent<JarvisProfile>).detail);
    window.addEventListener(JARVIS_PROFILE_EVENT, onProfile);
    return () => window.removeEventListener(JARVIS_PROFILE_EVENT, onProfile);
  }, []);

  const newConversation = async () => {
    if (!user?.id) return;
    try {
      const c = await jarvisConversationStore(user.id).create();
      setConversationId(c.id);
    } catch {
      /* best-effort */
    }
  };

  /* ── LA HAUTEUR EST MESURÉE, PAS DEVINÉE ──────────────────────────────
     Une conversation doit descendre jusqu'au bas de la fenêtre : c'est ce qui
     fait la différence entre « une page qui contient un chat » et « un chat ».
     Elle ne peut pas être déduite en CSS ici - le panneau vit dans une fenêtre
     de défilement dont la hauteur ne lui est pas transmise -, alors on lit sa
     position réelle et on prend tout ce qu'il reste dessous. Sur téléphone, on
     réserve la barre de navigation basse, qui flotte par-dessus. */
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [hauteur, setHauteur] = useState<number | undefined>(undefined);
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const mesurer = () => {
      // Mesure indépendante du défilement : voir `topAtRest`.
      const haut = topAtRest(el);
      const basse = window.innerWidth < 768 ? 84 : 16;
      const h = Math.max(420, Math.round(stableViewportHeight() - haut - basse));
      setHauteur((prev) => (prev === h ? prev : h));
    };
    /* UNE MESURE, PUIS L'OBSERVATION - plus de rattrapage à 200 ms.
       La barre de tête se remplit maintenant avant la peinture
       (`usePageLead`/`usePageActions` en effet de mise en page) ; un
       changement ultérieur de sa taille, ou de la fenêtre, est capté par
       `observeLayout` dans la même image. Le panneau ne change plus de
       hauteur sous les yeux du trader. */
    mesurer();
    const stop = observeLayout(el, mesurer);
    window.addEventListener("resize", mesurer);
    return () => {
      stop();
      window.removeEventListener("resize", mesurer);
    };
  }, []);

  /* ── JARVIS A UN CORPS (2026-12-20) ────────────────────────────────────
     La petite orbe de la barre de tête est partie : Jarvis est le grand
     buste en particules posé à côté de la conversation. Il suit l'activité
     (écoute pendant la frappe ou la voix, réfléchit, parle pendant la
     réponse), tourne la tête vers le curseur et reçoit un anneau à chaque
     clic. La barre de tête ne porte plus d'identité en double. */
  const activity = useJarvisActivity();
  usePageLead(null);

  const actions = useMemo(
    () => (
      <button
        onClick={() => void newConversation()}
        className="btn-ghost btn-sm shrink-0"
        title={t("jarvis.newConversation")}
      >
        <Plus className="h-3.5 w-3.5" />
        <span className="sr-only sm:not-sr-only sm:whitespace-nowrap">
          {t("jarvis.newConversation")}
        </span>
      </button>
    ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [t, user?.id],
  );
  usePageActions(actions);

  /* Mémoïsé : `ConversationWorkspace` a des effets dépendant du contexte -
     un objet neuf à chaque rendu les relancerait en boucle. */
  const context: JarvisContext = useMemo(
    () => ({
      userId: user?.id,
      trades,
      profile,
      page: "insights",
      conversationId,
      pendingPrompt: undefined,
    }),
    [user?.id, trades, profile, conversationId],
  );

  /* Le temps de créer une première conversation (une lecture locale) : rien,
     et surtout pas de « Jarvis se réveille… » - c'est une image au plus. */
  const spinner = <div className="flex-1" aria-busy="true" />;

  return (
    <PageContainer ref={boxRef} style={{ height: hauteur }}>
      {/* FACE À FACE, SANS CADRE. La page posait une carte (`glass`) dans le
          cadre de l'application, puis chaque réponse dans une autre carte :
          un écran dans un écran dans un écran. La conversation occupe
          maintenant la page elle-même - Jarvis parle, le trader répond. */}
      <div className="jarvis-stage-layout">
        {/* La scène : le buste occupe la moitié de la page. Décor vivant,
            aucune information - l'état se lit dans le geste. */}
        <div className="jarvis-stage" aria-hidden>
          <div className="jarvis-stage-bust">
            <Suspense fallback={<StaticBust className="h-full w-full" />}>
              <ParticleAgent
                state={JARVIS_BUST_MODE[activity]}
                auto={false}
                windowPointer
                className="h-full w-full"
              />
            </Suspense>
          </div>
          <span className="jarvis-stage-tag">
            <i className="jarvis-stage-pin" />
            Jarvis
          </span>
        </div>
        <div className="jarvis-page dash-arrive flex h-full min-w-0 flex-col">
          {/* ── LES CONSEILS DE JARVIS ─────────────────────────────────────
            Ils existaient déjà, adossés à des motifs mesurés sur les trades du
            trader (une proposition sans preuve chiffrée ne s'affiche PAS) -
            mais ils vivaient dans l'espace « accueil » du panneau flottant,
            que rien n'ouvre depuis la page Jarvis. Le trader n'a jamais vu le
            seul endroit du produit où son coach lui propose quelque chose.
            Ils sont ici, au-dessus de la conversation, plafonnés à dix par
            mois calendaire. */}
          {user?.id && (
            <div
              className="jarvis-page-proposals dash-arrive"
              style={{ "--d": "0.08s" } as CSSProperties}
            >
              <ProposalsPanel userId={user.id} />
            </div>
          )}

          {/* La conversation, plein cadre - l'en-tête vit dans la barre de tête.

            ── `flex flex-col`, ET C'EST TOUT LE SUJET ──
            Ce conteneur était un bloc ordinaire. `ConversationWorkspace` se
            déclare pourtant `flex-1 min-h-0` : sans contexte flex au-dessus,
            cette déclaration ne vaut RIEN, et le panneau retombait à la
            hauteur de son contenu. Résultat mesuré sur la conversation vide :
            le compositeur flottait au tiers de la hauteur et 560px de noir
            s'étendaient dessous, jusqu'à la barre de quota. C'est ce vide,
            pas le dessin, qui faisait bon marché. */}
          <div className="flex min-h-0 flex-1 flex-col">
            <Suspense fallback={spinner}>
              {conversationId ? (
                <ConversationWorkspace
                  context={context}
                  initialPrompt={undefined}
                  openWorkspace={() => {}}
                />
              ) : (
                spinner
              )}
            </Suspense>
          </div>

          {/* Crédits IA (quota du jour) - la MÊME bande que dans la fenêtre
            flottante : un seul Jarvis, donc un seul pied de page. */}
          <div className="jarvis-page-credits">
            <CreditsBar />
          </div>
        </div>
      </div>
    </PageContainer>
  );
}
