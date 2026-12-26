import { fill } from "@/shared/plural";
import { lazyPage } from "@/shared/lazy-page";
import { applyFocus, type NavigateDetail } from "@/app/utils/navigate";
import { CursorLayer } from "@/shared/ui/CursorLayer";
import { useReveal } from "./useReveal";
import { useGoShortcuts } from "./useGoShortcuts";
import {
  useState,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  Component,
  Suspense,
  startTransition,
  type CSSProperties,
  type ReactNode,
} from "react";
import { cn } from "@/shared/ui/cn";
import { reportAppError } from "@/shared/error-reporting";
import { useServerFn } from "@tanstack/react-start";
import { useQueryClient } from "@tanstack/react-query";
import { usePageTitle } from "./pageTitle";
import TopNav from "./TopNav";
import ChartDefs from "../trading/ChartDefs";
import MobileNav from "./MobileNav";
import PageHead from "./PageHead";
// Dashboard is the landing page — keep it in the main chunk. Every other page
// (and its heavy deps: recharts, react-markdown) loads on demand.
import Dashboard from "../features/dashboard/Dashboard";
// Les pages différées et leur préchargement vivent dans `pageModules` : un
// seul endroit déclare quel module correspond à quelle page.
import {
  Journal,
  Checklist,
  CalendarPage,
  LibraryPage,
  Analytics,
  Mistakes,
  Jarvis,
  Profile,
  MissedOpportunities,
  EconomicNews,
  Seasonality,
  Settings,
  Reports,
  TradingPlan,
  Appearance,
  Subscription,
  Inbox,
  MonteCarlo,
  Brokers,
  preloadPage,
  LIKELY_NEXT_PAGES,
} from "./pageModules";
import LoadingScreen from "./LoadingScreen";
const AiAssistant = lazyPage(() => import("../features/jarvis/AiAssistant"));
const Onboarding = lazyPage(() => import("../features/onboarding/Onboarding"));
const CommandPalette = lazyPage(() => import("./CommandPalette"));
const ImportCsvModal = lazyPage(() => import("../features/journal/ImportCsvModal"));
// Les modales ne sont montées que sur action : formulaire de trade (47 Ko de
// source à elle seule), détail d'un trade, détail d'une notification. Elles
// étaient importées en STATIQUE, donc payées au premier octet par un trader
// qui ouvre son tableau de bord et ne clique sur rien. Elles sont préchargées
// dès que le navigateur est libre (voir `preloadModals` plus bas) : au clic,
// le chunk est déjà là.
const TradeModal = lazyPage(() => import("../features/journal/TradeModal"));
const TradeDetailModal = lazyPage(() => import("../features/journal/TradeDetailModal"));
const NotificationDetailModal = lazyPage(() => import("../features/inbox/NotificationDetailModal"));
import TrustpilotPrompt from "./TrustpilotPrompt";
import LiveStatus from "./LiveStatus";
import { Trade, canonicalPage, isPage, type Page } from "../types";
import { resolveLocation, buildPageUrl, DEFAULT_PAGE } from "../utils/pageUrl";
import {
  upsertTrade,
  importTrades,
  deleteTrade,
  deleteAllTrades,
  loadOnboarding,
  loadStartingBalance,
  loadMonthlyReports,
  loadCurrency,
  attachTradeToSession,
  rowToTrade,
  saveTradeIntent,
  saveTradeReflection,
  type TradeJournalMeta,
} from "../store";
import { useTrades, tradesQueryKey } from "../trading/useTrades";
import { useRealtimeTrades } from "../trading/useRealtimeTrades";
import { useLiveSync } from "../hooks/useLiveSync";
import { useLiveTable } from "../hooks/useLiveTable";
import { orphanedScreenshots, removeScreenshotFiles } from "../store/storage";
import { getActiveAccountId } from "../store/accounts";
import {
  completeImportBatch,
  qualifiedSourceKey,
  recordCsvImport,
  type ImportMeta,
  type RawRowRecord,
} from "../store/imports";
import { onTable } from "../store/liveSync";
import { useBrokerSync } from "../features/brokers/useBrokerSync";
import { useSubscription } from "../hooks/useSubscription";
import { generateMyMonthlyReport } from "@/backend/reports.functions";
import { missingReportMonths } from "../features/reports/reportMonths";
import { readTradeLink } from "../features/journal/deepLink";
import { withPnlFromRiskAndR } from "@/domain/tradeCalcs";
import { useTradeStats } from "../trading/useTradeStats";
import { loadTradingRules, type TradingRule } from "../trading/tradingRules";
import { sendPushToSelf } from "@/backend/push.functions";
import { AutomationEngine, initAutomationListeners } from "@/modules/automation";
import {
  NotificationEngine,
  persistNotification,
  initNotificationListeners,
  dispatchCodedNotifications,
  markNotificationRead,
  loadRecentDedupKeys,
  maintainNotifications,
  shouldInterrupt,
  shouldClosePopup,
  createPersistAdapter,
  dismissNotification,
  notificationFromRow,
  categoryAllowed,
  normalizeNotifPrefs,
  DEFAULT_NOTIF_PREFS,
  NOTIF_PREFS_KEY,
  NOTIF_PREFS_EVENT,
  type NotifPrefs,
} from "@/modules/notifications";
import { currencyFocus } from "@/domain/instrumentCurrency";
import { loadUserPref } from "../utils/userPrefs";
import { useUserPrefsChange } from "../hooks/useUserPrefsChange";
import type { AppNotification } from "@/modules/notifications/types";
import { buildDemoTrades } from "./demoTrades";
import { todayLocalDate } from "@/shared/calendar-date";
import { previewTrades } from "../utils/previewTrades";
import { prefetchInbox } from "../features/inbox/inboxCache";
import { takeCheckoutIntent } from "../features/billing/checkoutIntent";
import { checkoutErrorKey } from "../features/billing/subscriptionState";
import { canLogTrade } from "../utils/planLimits";
import { computeBehavioral } from "@/domain/behavioral";
import { useEconomicCalendar } from "../features/news/useEconomicCalendar";
import { startOfWeek } from "../features/news/economicEvents";
import { ADHERENCE_WINDOW_DAYS, computeRuleAdherence } from "../trading/ruleAdherence";
import { useVerifiedBalances } from "../trading/useBalanceLedger";
import type { MorphOrigin, OnboardingAction } from "../features/onboarding/Onboarding";
import { AuthProvider, useAuth } from "../contexts/AuthContext";
import { hasLikelySession } from "../utils/sessionHint";
import {
  clearCurrencyCache,
  setCurrency,
  useCurrency,
  useFiguresHidden,
  useMoneyUnit,
} from "@/shared/currency";
import { AccountProvider, useAccounts } from "../contexts/AccountContext";
import { PageActionsProvider } from "../contexts/PageActionsContext";
const Landing = lazyPage(() => import("../public/landing/Landing"));
import FirstSessionWelcome from "./FirstSessionWelcome";
import { PageLoader, PageTransition } from "./PageTransition";
import PageErrorBoundary from "./PageErrorBoundary";
import {
  PREVIEW_OWN_MIN_TRADES,
  PageGate,
  usePageLockState,
} from "../features/billing/PremiumGate";
import UpgradeModal from "../features/billing/UpgradeModal";
import UpgradeSuccessOverlay from "../features/billing/UpgradeSuccessOverlay";
import { LanguageProvider, useT } from "../i18n/LanguageContext";
import { ToastProvider, useToast } from "../contexts/ToastContext";
import { ConfirmProvider, useConfirm } from "../contexts/ConfirmContext";
import { ThemeProvider } from "../contexts/ThemeContext";

/** Clé locale « ce trader a terminé l'onboarding » — voir la garde plus bas. */
const onboardedKey = (userId: string) => `tv.onboarded.${userId}`;
function readOnboarded(userId: string): boolean {
  try {
    return window.localStorage.getItem(onboardedKey(userId)) === "1";
  } catch {
    return false;
  }
}
function rememberOnboarded(userId: string): void {
  try {
    window.localStorage.setItem(onboardedKey(userId), "1");
  } catch {
    /* best-effort */
  }
}

/** Retire le voile posé avant hydratation sur la vitrine (`__root.tsx`). */
function liftSessionVeil(): void {
  document.getElementById("tv-session-veil")?.remove();
}

interface PublicSlots {
  /** La vitrine déjà rendue par la route (sur `/`) : reprise telle quelle. */
  publicPage?: ReactNode;
  /** Ce qu'on montre pendant le chargement de la vitrine à la demande. */
  publicFallback?: ReactNode;
}

function AppContent({ publicPage, publicFallback }: PublicSlots) {
  const { user, isAuthenticated, loading } = useAuth();
  const { activeId, accounts, ready: accountsReady, switchAccount } = useAccounts();
  const { t, lang } = useT();
  const { toast } = useToast();
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  // Trades now live in the React Query cache (keyed by user + active account).
  // Aucune conversion d'échelle ici : le recalibrage est un ÉVÉNEMENT qui
  // convertit les lignes une fois en base, pas une lentille appliquée à
  // chaque lecture (voir `app/trading/accountCalibration.ts`).
  const { trades, tradesLoading } = useTrades(user?.id, activeId, accountsReady);
  /* LA DEVISE DU TRADER — chargée du profil à la connexion, oubliée à la
     déconnexion. La page est remontée quand elle change : chaque montant,
     y compris ceux calculés une fois dans un `useMemo`, se réécrit. */
  const currency = useCurrency();
  // La devise, l'unité (% / $) et le masque des montants remontent la page
  // sur une nouvelle clé : tous les montants passent par `formatMoney`.
  const moneyUnit = useMoneyUnit();
  const figuresHidden = useFiguresHidden();
  useEffect(() => {
    if (!user?.id) {
      clearCurrencyCache();
      return;
    }
    let active = true;
    loadCurrency(user.id)
      .then((c) => {
        if (active) setCurrency(c);
      })
      .catch(() => {
        /* la préférence locale reste en place ; rien ne bloque l'app */
      });
    return () => {
      active = false;
    };
  }, [user?.id]);
  // Devise changée sur un autre appareil : la ligne du profil en cache suit
  // (aucune requête), et toute la page se réécrit dans la nouvelle devise.
  useLiveTable("profiles", () => {
    if (!user?.id) return;
    loadCurrency(user.id)
      .then(setCurrency)
      .catch(() => {});
  });
  // Multi-appareils : UN canal live pour tout le compte (`store/liveSync.ts`).
  // Ce qui est encodé/modifié/supprimé ailleurs arrive ici instantanément,
  // sans rafraîchissement (voir `useRealtimeTrades`).
  useLiveSync(user?.id);
  useRealtimeTrades(user?.id, activeId);
  const { tier, can: canUse, loading: subLoading, checkout } = useSubscription();
  // Synchro broker : le journal se remplit seul pendant que l'app est ouverte.
  // Palier Pro uniquement — hors Pro, aucun appel ne part.
  useBrokerSync({
    userId: user?.id,
    activeAccountId: activeId,
    ready: accountsReady && !subLoading && canUse("brokerSync"),
    onReview: (imported) => {
      setReviewQueue((q) => {
        const known = new Set(q.map((t) => t.id));
        // Le plus ancien d'abord : on relit une séance dans l'ordre où elle
        // s'est jouée.
        const fresh = imported
          .filter((t) => !known.has(t.id))
          .sort((a, b) => (`${a.date} ${a.entryTime}` < `${b.date} ${b.entryTime}` ? -1 : 1));
        return [...q, ...fresh];
      });
      // Un trade importé est un trade NOUVEAU pour les moteurs : la discipline
      // (règles du plan), les notifications et l'analyse le voient arriver
      // comme s'il avait été saisi — sans attendre que le trader le relise.
      if (user) void runImportedThroughAutomation(user.id, imported);
    },
    onOtherAccount: (n) => toast(fill(t("brokers.importedElsewhere"), { n }), "info"),
    // Une connexion qui vient de passer « à reconnecter » : dit une fois, au
    // moment où ça arrive, plutôt que découvert des jours plus tard.
    onActionNeeded: (code) =>
      toast(
        t(code === "permission_denied" ? "brokers.toastPermission" : "brokers.toastReauth"),
        "error",
      ),
  });
  // Shim preserving the exact `setTrades` signature the optimistic write
  // handlers already use — updates the cache in place instead of local state,
  // so none of the save/delete/import logic below had to change.
  const setTrades = useCallback(
    (updater: Trade[] | ((prev: Trade[]) => Trade[])) => {
      queryClient.setQueryData<Trade[]>(tradesQueryKey(user?.id, activeId), (prev) =>
        typeof updater === "function" ? (updater as (p: Trade[]) => Trade[])(prev ?? []) : updater,
      );
    },
    [queryClient, user?.id, activeId],
  );
  // L'URL est la SOURCE DE VÉRITÉ de la page courante — plus `sessionStorage`.
  // Deux emplacements auraient divergé au premier retour arrière, et c'est
  // l'URL qui rend la page partageable, mesurable et navigable au bouton
  // retour (voir `utils/pageUrl.ts` pour le raisonnement complet).
  const [page, setPageState] = useState<Page>(() => {
    if (typeof window === "undefined") return DEFAULT_PAGE;
    const { page: resolved } = resolveLocation(window.location.pathname, window.location.search);
    // Une page fusionnée (D-027 : `/calculator`, `/goals`) mène à sa page hôte.
    if (resolved) return canonicalPage(resolved).page;
    // Reprise unique de l'ancien emplacement : un trader dont l'onglet est
    // ouvert au moment du déploiement reste sur sa page.
    try {
      const saved = sessionStorage.getItem("tv.page");
      if (isPage(saved)) return canonicalPage(saved).page;
    } catch {
      /* sessionStorage indisponible */
    }
    return DEFAULT_PAGE;
  });

  const pageRef = useRef(page);
  pageRef.current = page;
  // La fenêtre de contenu : ses blocs apparaissent quand ils entrent à l'écran.
  const mainRef = useRef<HTMLElement>(null);
  useReveal(mainRef);

  /** Fait défiler `<main>` jusqu'à l'ancre d'une page fusionnée (D-027).
   *  La cible peut arriver avec le chunk différé : on réessaie quelques
   *  instants au lieu de rater le bloc. */
  const scrollToAnchor = useCallback((anchor: string) => {
    if (typeof window === "undefined") return;
    let tries = 0;
    const tick = () => {
      const el = document.getElementById(anchor);
      if (el) {
        el.scrollIntoView({ block: "start", behavior: "smooth" });
        return;
      }
      if (tries++ < 40) window.setTimeout(tick, 60);
    };
    window.requestAnimationFrame(tick);
  }, []);

  /**
   * Navigation : l'état ET l'URL changent ensemble, dans le même geste.
   *
   * `setPage` est passé à toute l'application (barre latérale, navigation
   * mobile, palette de commandes, CTA de Jarvis). En faisant écrire l'URL ICI
   * plutôt que dans un effet qui réagit après coup, on évite l'écart d'une
   * frame entre ce qui est affiché et ce que dit la barre d'adresse.
   *
   * `pushState` — et non `replaceState` — parce que c'est précisément l'entrée
   * d'historique qui fait fonctionner le bouton retour ; sans elle, « retour »
   * quitte l'application sur Android.
   */
  const setPage = useCallback(
    (next: Page) => {
      // Page fusionnée (D-027) : on affiche l'hôte et on vise son ancre.
      const { page: host, anchor } = canonicalPage(next);
      // Transition React : l'ancienne page reste affichée pendant que le chunk
      // de la suivante charge, au lieu de laisser le Suspense remplacer le
      // contenu par un squelette à chaque navigation (le « chargement comme la
      // première fois »).
      startTransition(() => setPageState(host));
      if (anchor) scrollToAnchor(anchor);
      if (typeof window === "undefined") return;
      const url = buildPageUrl(host, window.location.search) + (anchor ? `#${anchor}` : "");
      if (url === `${window.location.pathname}${window.location.search}${window.location.hash}`)
        return;
      window.history.pushState({ page: host }, "", url);
    },
    [scrollToAnchor],
  );
  usePageTitle(page, t);
  // G puis une lettre : la page, sans la souris (lettres dans le menu « Plus »).
  useGoShortcuts(setPage);

  // Réécriture des ANCIENNES URL `?p=` en chemin propre, une fois, sans entrée
  // d'historique : un lien partagé hier ne doit pas se transformer en
  // aller-retour aujourd'hui.
  useEffect(() => {
    const { page: resolved, redirectTo } = resolveLocation(
      window.location.pathname,
      window.location.search,
    );
    if (!resolved) return;
    const { page: host, anchor } = canonicalPage(resolved);
    if (redirectTo || host !== resolved) {
      const url = buildPageUrl(host, window.location.search) + (anchor ? `#${anchor}` : "");
      window.history.replaceState({ page: host }, "", url);
    }
    if (anchor) scrollToAnchor(anchor);
    // Une seule fois au montage.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Préchargement des pages les plus visitées ──
  //
  // Remplace un effet qui appelait `import(mod)` sur une variable de chaîne.
  // Vite ne peut pas analyser un spécificateur dynamique : ces chemins
  // n'existent pas à l'exécution dans le navigateur, l'import échouait, et le
  // `.catch()` avalait l'échec. Ce préchargement n'a donc JAMAIS fonctionné —
  // ce qui explique une bonne part de la lenteur ressentie au premier clic sur
  // chaque page. Les loaders de `pageModules` sont, eux, des imports statiques
  // que le bundler résout à la compilation.
  //
  // `requestIdleCallback` garantit que ça ne dispute jamais le temps machine au
  // premier rendu du tableau de bord.
  useEffect(() => {
    if (!isAuthenticated) return;
    const run = () => {
      LIKELY_NEXT_PAGES.forEach(preloadPage);
      // La boîte de réception s'ouvre en un temps : sa liste est déjà là.
      if (user?.id) void prefetchInbox(user.id);
      // Même raisonnement que pour les pages : le coût est retiré du démarrage,
      // pas déplacé sur le clic. Silencieux — un préchargement qui échoue ne
      // doit jamais remonter d'erreur, le chargement au clic réessaiera.
      void import("../features/journal/TradeModal").catch(() => {});
      void import("../features/journal/TradeDetailModal").catch(() => {});
    };
    const ric = (window as unknown as { requestIdleCallback?: (cb: () => void) => number })
      .requestIdleCallback;
    if (ric) {
      ric(run);
      return;
    }
    const id = window.setTimeout(run, 1500);
    return () => window.clearTimeout(id);
  }, [isAuthenticated, user?.id]);

  // Bouton retour / avant du navigateur.
  useEffect(() => {
    const onPop = () => {
      const raw =
        resolveLocation(window.location.pathname, window.location.search).page ?? DEFAULT_PAGE;
      const { page: host, anchor } = canonicalPage(raw);
      setPageState(host);
      if (anchor) scrollToAnchor(anchor);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [scrollToAnchor]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTrade, setEditingTrade] = useState<Trade | null>(null);
  /* LA FILE DE RELECTURE BROKER. Un trade clôturé chez Tradovate arrive ici
     (voir `useBrokerSync`) et ouvre son formulaire, déjà rempli de tout le
     structurel. S'il en arrive plusieurs pendant qu'un formulaire est ouvert,
     ils attendent leur tour : un formulaire n'en écrase jamais un autre. */
  const [reviewQueue, setReviewQueue] = useState<Trade[]>([]);
  const [paletteOpen, setPaletteOpen] = useState(false);
  // Page verrouillée : elle est rendue avec un historique de DÉMONSTRATION, pas
  // avec le compte réel. Sans ça, l'aperçu d'un compte vide ne montrerait
  // aucun graphique — on ne s'abonne pas à un écran gris (voir `PreviewWall`).
  //
  // `gateResolved` conditionne le RENDU de la zone de contenu (plus bas) : tant
  // qu'on ne sait pas si la page est verrouillée, on peint le squelette. Sans
  // lui, un compte gratuit ouvrant Analytics voyait ses VRAIS chiffres, puis
  // les voyait remplacés par des données de démonstration une fois l'abonnement
  // résolu — ses propres nombres, changés sous ses yeux.
  const { locked: pageLocked, resolved: gateResolved } = usePageLockState(page);
  // Assez de trades : l'aperçu montre SA page, avec SES chiffres (demande du
  // propriétaire, 2026-11-15) ; sinon l'historique d'exemple. Les pages qui
  // vont chercher leurs propres données (setups manqués) gardent l'exemple.
  const ownPreview = trades.length >= PREVIEW_OWN_MIN_TRADES && page !== "missed";
  const shownTrades = pageLocked && !ownPreview ? previewTrades() : trades;

  // Tous les « Go Pro » ouvrent la modale d'abonnement (Pro/Elite, mensuel ou
  // annuel) au lieu d'un checkout forcé : l'utilisateur a décidé de payer,
  // on ne lui impose pas un plan. `UpgradeModal` gère le checkout lui-même.
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const openUpgrade = useCallback(() => setUpgradeOpen(true), []);

  useEffect(() => {
    const onUpgrade = () => setUpgradeOpen(true);
    window.addEventListener("tv:upgrade", onUpgrade);
    return () => window.removeEventListener("tv:upgrade", onUpgrade);
  }, []);

  /* L'OFFRE CHOISIE SUR LA VITRINE OU `/pricing` MÈNE À SON PAIEMENT.
     Retenue avant l'inscription (`checkoutIntent`), elle est consommée UNE
     fois dès qu'une session existe — avant l'onboarding, qui reprend au
     retour de Stripe. En cas d'échec, l'erreur traduite et la fenêtre
     d'achat : le trader n'est jamais laissé sans suite. */
  const intentionTraitee = useRef(false);
  useEffect(() => {
    if (!user || intentionTraitee.current) return;
    intentionTraitee.current = true;
    const plan = takeCheckoutIntent();
    if (!plan) return;
    void checkout(plan).then((err) => {
      if (!err) return; // le navigateur part chez Stripe
      toast(t(checkoutErrorKey(err)), "error");
      setUpgradeOpen(true);
    });
  }, [user, checkout, toast, t]);

  // Confirmation visuelle d'abonnement : le checkout Stripe (et l'octroi d'un
  // code 100 %) redirigent vers `/?billing=success`. À l'arrivée on montre
  // les confettis + la carte, puis on nettoie l'URL pour ne pas rejouer.
  const [showUpgradeSuccess, setShowUpgradeSuccess] = useState(false);
  useEffect(() => {
    if (window.location.search.includes("billing=success")) {
      setShowUpgradeSuccess(true);
      window.history.replaceState(
        window.history.state,
        "",
        window.location.pathname + window.location.search.replace(/([?&])billing=success&?/, "$1"),
      );
    }
  }, []);

  const [importOpen, setImportOpen] = useState(false);
  const [viewingTrade, setViewingTrade] = useState<Trade | null>(null);
  // Actions d'en-tête de la page courante, remontées dans la barre d'onglets.
  const [pageActions, setPageActions] = useState<React.ReactNode | null>(null);
  /* Le résumé d'en-tête, posé par la page dans l'emplacement GAUCHE de la
     barre — celui que les onglets occupent quand la section en a. */
  const [pageLead, setPageLead] = useState<React.ReactNode | null>(null);
  const setHeaderSlot = useCallback((slot: "actions" | "lead", node: React.ReactNode | null) => {
    if (slot === "lead") setPageLead(node);
    else setPageActions(node);
  }, []);
  // Notification ouverte via tv:open-notification → popup centré (fond flouté).
  const [detailNotification, setDetailNotification] = useState<AppNotification | null>(null);
  /* Les popups déjà ouverts sur cet onglet : l'écho Realtime de sa propre
     annonce ne doit pas la rouvrir une fois fermée. */
  const openedPopupsRef = useRef(new Set<string>());
  useEffect(() => {
    const onOpen = (e: Event) => {
      const n = (e as CustomEvent<{ notification?: AppNotification }>).detail?.notification;
      if (!n) return;
      openedPopupsRef.current.add(n.id);
      setDetailNotification(n);
    };
    window.addEventListener("tv:open-notification", onOpen);
    return () => window.removeEventListener("tv:open-notification", onOpen);
  }, []);
  /* LE POPUP SUIT LES AUTRES APPAREILS. Une annonce créée ailleurs s'ouvre ici
     aussi (même notification, même id) ; fermée ailleurs, elle se ferme ici. */
  useEffect(() => {
    if (!user?.id) return;
    return onTable("notifications", (c) => {
      const row = c.new;
      if (!row || typeof row.id !== "string") return;
      if (c.eventType === "INSERT") {
        const n = notificationFromRow(row as never);
        if (!shouldInterrupt(n) || n.data?.dismissedAt || openedPopupsRef.current.has(n.id)) return;
        openedPopupsRef.current.add(n.id);
        setDetailNotification(n);
        return;
      }
      setDetailNotification((cur) => (shouldClosePopup(cur?.id ?? null, row) ? null : cur));
    });
  }, [user?.id]);
  const detailRef = useRef(detailNotification);
  detailRef.current = detailNotification;
  const closeNotification = useCallback(() => {
    const cur = detailRef.current;
    if (cur && user?.id && shouldInterrupt(cur)) {
      void dismissNotification(user.id, cur).catch(() => {});
    }
    setDetailNotification(null);
  }, [user?.id]);
  const markNotifRead = useCallback(
    (id: string) => {
      if (!user?.id) return;
      void markNotificationRead(user.id, id);
      window.dispatchEvent(new CustomEvent("tv:notif-updated"));
    },
    [user?.id],
  );
  // First-run gate: 'loading' until we know, 'needed' shows onboarding, 'done'
  // lets the app render. `onboarded_at` on the profile is the source of truth.
  const [onboarding, setOnboarding] = useState<"loading" | "needed" | "done">("loading");
  // Au-delà de 6 s sans réponse sur `onboarded_at`, on cesse d'attendre et le
  // shell s'affiche ; si la réponse dit finalement « à faire », l'onboarding
  // prend la place à son arrivée.
  const [onboardingSlow, setOnboardingSlow] = useState(false);

  // Deep link from the monthly-report push notification: /?report=YYYY-MM
  // opens the Reports page directly (the page itself expands that month).
  useEffect(() => {
    const m = new URLSearchParams(window.location.search).get("report");
    if (m && /^\d{4}-\d{2}$/.test(m)) setPage("reports");
  }, [setPage]);

  // Global navigation event — CTA de Jarvis (Premium, notifications) navigue
  // vers une page sans coupler les modales au composant racine.
  useEffect(() => {
    const onNavigate = (e: Event) => {
      const detail = (
        e as CustomEvent<{ page?: string; filter?: string; focus?: NavigateDetail["focus"] }>
      ).detail;
      // Même garde que la restauration de session : la cible vient d'un
      // événement externe, elle doit être validée avant d'être appliquée.
      if (!isPage(detail?.page)) return;
      setPage(detail.page);
      // Deep-link : le filtre (`?f=`) accompagne la navigation. On le pose dans
      // l'URL puis on notifie les pages déjà montées (`tv:filter`) — le hook
      // `useTradeFilter` s'y synchronise.
      if (detail.filter) {
        const url = new URL(window.location.href);
        url.searchParams.set("f", detail.filter);
        window.history.replaceState(window.history.state, "", url.pathname + url.search);
        window.dispatchEvent(new CustomEvent("tv:filter"));
      }
      // Ouvrir un élément précis (`?trade=` / `?missed=`) : la page le lit au montage.
      if (detail.focus?.kind === "trade" || detail.focus?.kind === "missed")
        applyFocus(detail.focus);
    };
    window.addEventListener("tv:navigate", onNavigate);
    return () => window.removeEventListener("tv:navigate", onNavigate);
  }, [setPage]);

  // L'import CSV s'ouvre depuis n'importe quelle page — Brokers le propose
  // quand la connexion broker n'est pas (encore) possible.
  useEffect(() => {
    const onOpenImport = () => setImportOpen(true);
    window.addEventListener("tv:open-import", onOpenImport);
    return () => window.removeEventListener("tv:open-import", onOpenImport);
  }, []);

  // Deep link from lifecycle emails: /?upgrade=1&promo=VAULT20 lands on the
  // profile page, where the subscription section reads the promo param.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("upgrade")) setPage("profile");
  }, [setPage]);

  // `/login` & co. redirigent vers `/?auth=…` (voir `pageUrl.ts`). Un trader
  // DÉJÀ connecté qui suit un tel lien arrive sur son tableau de bord : le
  // paramètre n'a plus d'objet, on le retire de l'adresse.
  useEffect(() => {
    if (!isAuthenticated) return;
    const url = new URL(window.location.href);
    if (!url.searchParams.has("auth")) return;
    url.searchParams.delete("auth");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  }, [isAuthenticated]);

  // Cmd/Ctrl+K toggles the command palette
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    // La capsule « Rechercher » d'un en-tête ouvre la même palette, sans
    // connaître l'état de la coque : un événement, comme `tv:navigate`.
    const onOpen = () => setPaletteOpen(true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("tv:open-palette", onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("tv:open-palette", onOpen);
    };
  }, []);

  const userId = user?.id;
  useEffect(() => {
    if (!userId) {
      setOnboarding("loading");
      return;
    }
    let active = true;
    setOnboardingSlow(false);
    const slow = window.setTimeout(() => {
      if (active) setOnboardingSlow(true);
    }, 6_000);
    loadOnboarding(userId)
      .then((o) => {
        if (o.onboardedAt) rememberOnboarded(userId);
        if (active) setOnboarding(o.onboardedAt ? "done" : "needed");
      })
      .catch(() => {
        // If the check fails, don't block the app — fall through to it.
        if (active) setOnboarding("done");
      })
      .finally(() => window.clearTimeout(slow));
    return () => {
      active = false;
      window.clearTimeout(slow);
    };
  }, [userId]);

  // Stats are derived from the trade list — memoized so they recompute only
  // when trades actually change, not on every render of the shell.
  const stats = useTradeStats(trades);
  const usedSymbols = useMemo(() => trades.map((tr) => tr.symbol), [trades]);

  // Optimistic writes: the UI updates instantly and rolls back to the previous
  // snapshot if the request fails, so saving never blocks the workflow.
  // Anti-bias engine: the trader's own rules, checked on every save. Loaded
  // once per user into a ref so saving a trade never waits on a rules fetch.
  const sendPush = useServerFn(sendPushToSelf);
  const rulesRef = useRef<TradingRule[]>([]);
  /* Les catégories de notifications choisies dans les Réglages (préférences
     du compte), et les marchés déclarés à l'onboarding — repli du filtre de
     devises tant que le journal est vide. */
  const notifPrefsRef = useRef<NotifPrefs>(DEFAULT_NOTIF_PREFS);
  const [declaredMarkets, setDeclaredMarkets] = useState<string[]>([]);
  useEffect(() => {
    if (!user?.id) return;
    let active = true;
    void loadUserPref<unknown>(user.id, NOTIF_PREFS_KEY)
      .then((raw) => {
        if (active) notifPrefsRef.current = normalizeNotifPrefs(raw);
      })
      .catch(() => {});
    void loadOnboarding(user.id)
      .then((o) => {
        if (active) setDeclaredMarkets(o.assets ?? []);
      })
      .catch(() => {});
    const onPrefs = (e: Event) => {
      notifPrefsRef.current = normalizeNotifPrefs((e as CustomEvent<unknown>).detail);
    };
    window.addEventListener(NOTIF_PREFS_EVENT, onPrefs);
    return () => {
      active = false;
      window.removeEventListener(NOTIF_PREFS_EVENT, onPrefs);
    };
  }, [user?.id]);
  // Catégories coupées sur un autre appareil : le filtre de ce poste suit.
  useUserPrefsChange(user?.id, () => {
    if (!user?.id) return;
    void loadUserPref<unknown>(user.id, NOTIF_PREFS_KEY)
      .then((raw) => {
        notifPrefsRef.current = normalizeNotifPrefs(raw);
      })
      .catch(() => {});
  });

  // Bootstrap the Notification Engine with this runtime's delivery adapters.
  // Engines never import React contexts or server fns — they get them here.
  useEffect(() => {
    NotificationEngine.configure(user?.id ?? null, {
      toast: (message, type) => toast(message, type),
      push: (payload) => sendPush({ data: payload }),
      // Les catégories coupées par le trader dans les Réglages.
      allow: (n) => categoryAllowed(notifPrefsRef.current, n.category),
      /* LE SEUL POPUP : l'annonce majeure, une heure avant, sur une devise
         que le trader trade (`policy.shouldInterrupt`). Tout le reste attend
         dans la boîte de réception, sans interrompre. Il ne s'ouvre ici que si
         CET appareil a créé la ligne : sinon, il arrive par Realtime. */
      persist: createPersistAdapter({
        persist: persistNotification,
        open: (n) =>
          window.dispatchEvent(
            new CustomEvent("tv:open-notification", { detail: { notification: n } }),
          ),
      }),
    });
  }, [user?.id, toast, sendPush]);

  useEffect(() => {
    if (!user) return;
    loadTradingRules(user.id)
      .then((r) => {
        rulesRef.current = r;
      })
      .catch(() => {});
    // Profile's rules editor broadcasts changes so the checker never goes stale.
    const onUpdate = (e: Event) => {
      rulesRef.current = (e as CustomEvent<TradingRule[]>).detail ?? [];
    };
    window.addEventListener("tv-rules-updated", onUpdate);
    return () => window.removeEventListener("tv-rules-updated", onUpdate);
  }, [user]);

  // ── PWA : enregistrement PRÉCOCE du service worker ──
  // Avant, il n'était enregistré qu'à l'opt-in push. En l'enregistrant dès le
  // chargement, le site est INSTALLABLE (Chrome/iOS le traitent comme une app)
  // et le shell hors-ligne fonctionne : le raccourci mobile s'ouvre sans la
  // chrome du navigateur. Idempotent — le push réutilise la même registration.
  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw-push.js", { scope: "/" }).catch(() => {});
  }, []);

  // ── Règles de notification codées (0 IA) ──
  // Après chargement des trades, Jarvis évalue ses règles locales (série de
  // pertes, fuite, inactivité, revue hebdo) et livre les notifications une
  // fois par jour via l'engine (persist → inbox). Dédupliqué côté runner.
  /* La semaine courante, figée pour la durée du montage. Recalculée en ligne,
     `startOfWeek(new Date())` rendrait une NOUVELLE Date à chaque rendu — donc
     une nouvelle clé de requête, donc un rechargement en boucle. */
  const semaineCourante = useMemo(() => startOfWeek(new Date()), []);

  /* LE CALENDRIER ÉCONOMIQUE ENTRE DANS LES RÈGLES.
     C'est la seule donnée du produit qui soit à la fois DATÉE et EXTERNE : le
     trader ne peut pas la déduire de son journal, et elle a une heure limite.
     Le hook porte déjà sa propre résilience (cache de session, repli local,
     rafraîchissement toutes les 30 s dès qu'un événement approche) : il n'y a
     donc aucun état « en pause » à gérer ici. */
  const { events: economicEvents } = useEconomicCalendar(semaineCourante);

  /* L'ENTRETIEN DE LA BOÎTE — une fois par jour et par appareil : les non
     lues expirées et les doublons sont archivés, l'historique lu de plus de
     90 jours est purgé. Voir `modules/notifications/policy.ts`. */
  useEffect(() => {
    if (!user?.id) return;
    const uid = user.id;
    const key = `tv.notif.maint.${uid}`;
    try {
      if (localStorage.getItem(key) === todayLocalDate()) return;
    } catch {
      /* stockage indisponible : on entretient quand même */
    }
    void maintainNotifications(uid)
      .then(() => {
        try {
          localStorage.setItem(key, todayLocalDate());
        } catch {
          /* best-effort */
        }
        window.dispatchEvent(new CustomEvent("tv:notif-updated"));
      })
      .catch(() => {});
  }, [user?.id]);

  /* Les clés déjà émises par ce compte, lues en base : la déduplication vaut
     pour tous ses appareils. Relue au plus toutes les dix minutes. */
  const dedupRef = useRef<{ at: number; keys: Set<string> } | null>(null);
  // Soldes avant entrée PROUVÉS (`domain/balanceAtEntry`) : seuls juges d'une
  // règle de risque en % sur un trade passé.
  const verifiedBalances = useVerifiedBalances(trades);
  const verifiedBalancesRef = useRef(verifiedBalances);
  verifiedBalancesRef.current = verifiedBalances;

  useEffect(() => {
    if (!user?.id || !accountsReady || tradesLoading) return;
    const uid = user.id;
    const evaluer = async () => {
      if (!dedupRef.current || Date.now() - dedupRef.current.at > 10 * 60_000) {
        const keys = await loadRecentDedupKeys(uid).catch(() => null);
        if (keys) dedupRef.current = { at: Date.now(), keys };
      }
      // Le solde est nécessaire aux règles de risque en % ; il est chargé une
      // fois ici plutôt qu'à chaque évaluation.
      const balance =
        (await loadStartingBalance(uid).catch(() => 0)) + trades.reduce((s, tr) => s + tr.pnl, 0);
      await dispatchCodedNotifications(
        uid,
        {
          trades: trades.map((t) => ({
            date: t.date,
            pnl: t.pnl,
            mistakes: t.mistakes ?? [],
            entryTime: t.entryTime,
            exitTime: t.exitTime,
          })),
          stats: {
            totalPnl: stats.totalPnl,
            winRate: stats.winRate,
            tradeCount: stats.totalTrades,
            mistakeStats: stats.mistakeStats,
          },
          rulesEnabled: rulesRef.current.filter((r) => r.enabled).length,
          // Seulement si le trader n'a pas coupé le calendrier, et seulement
          // les devises qu'il trade vraiment (journal, sinon marchés déclarés).
          economicEvents: notifPrefsRef.current.economic ? economicEvents : undefined,
          economicFocus: currencyFocus(
            trades.map((t) => ({ symbol: t.symbol, date: t.date })),
            declaredMarkets,
          ),
          // Alimenté par les moteurs déterministes : Jarvis peut désormais
          // signaler un progrès chiffré ou une règle qui échappe — sans appel
          // IA, donc sans coût et sans risque d'invention.
          mistakeTrends: computeBehavioral(trades)
            .rows.filter((r) => r.trend)
            .map((r) => ({
              mistake: r.mistake,
              deltaPct: r.trend!.deltaPct,
              recent: r.trend!.recent,
              previous: r.trend!.previous,
            })),
          adherence: computeRuleAdherence(
            trades,
            rulesRef.current,
            balance,
            ADHERENCE_WINDOW_DAYS,
            verifiedBalancesRef.current,
          ).map((a) => ({
            text: a.text,
            kept: a.kept,
            applicable: a.applicable,
            ratePct: a.ratePct,
          })),
        },
        (id, input) => {
          if (input.dedupKey) dedupRef.current?.keys.add(input.dedupKey);
          return NotificationEngine.notify(id, input);
        },
        dedupRef.current?.keys,
      );
    };

    void evaluer().catch(() => {});

    /* ── ET ON REMET ÇA TOUTES LES CINQ MINUTES ──────────────────────────
       Les règles du journal n'ont pas besoin d'être réévaluées : elles
       portent sur des données qui ne changent qu'à l'encodage d'un trade.
       Le préavis économique, lui, dépend de L'HEURE : évalué une seule fois
       au chargement, le rappel d'une heure ne partirait que si le
       trader ouvrait l'application pile dans cette fenêtre-là.

       Cinq minutes est la maille juste : la fenêtre de tolérance du préavis
       fait quinze minutes, donc aucun rappel ne peut être manqué, et une
       réévaluation ne coûte qu'un parcours de tableaux déjà en mémoire.
       Le journal de déduplication du jour garantit qu'un même rappel ne part
       qu'une fois — voir `dispatchCodedNotifications`. */
    const id = window.setInterval(() => void evaluer().catch(() => {}), 5 * 60_000);
    return () => window.clearInterval(id);
  }, [user?.id, accountsReady, tradesLoading, trades, stats, economicEvents, declaredMarkets]);

  /* Les trades importés par la synchro broker passent par le MÊME pipeline
     qu'une saisie (`AutomationEngine.tradeSaved`, isNew) : règles du plan,
     discipline, notifications. Dans l'ordre de la séance, chacun avec
     l'historique qui le précède. */
  const runImportedThroughAutomation = useCallback(
    async (userId: string, imported: Trade[]) => {
      const ids = new Set(imported.map((tr) => tr.id));
      const before = (
        queryClient.getQueryData<Trade[]>(tradesQueryKey(userId, activeId)) ?? []
      ).filter((tr) => !ids.has(tr.id));
      const startBal = await loadStartingBalance(userId).catch(() => 0);
      const ordered = [...imported].sort((a, b) =>
        `${a.date} ${a.entryTime}` < `${b.date} ${b.entryTime}` ? -1 : 1,
      );
      let previous = before;
      for (const trade of ordered) {
        await AutomationEngine.tradeSaved({
          userId,
          trade,
          previousTrades: previous,
          isNew: true,
          accountBalance: startBal + previous.reduce((s, tr) => s + tr.pnl, 0),
          rules: rulesRef.current,
          extras: { intent: null, reflection: null },
        }).catch(() => {});
        previous = [trade, ...previous];
      }
    },
    [queryClient, activeId],
  );

  const handleSave = useCallback(
    async (trade: Trade, meta?: TradeJournalMeta) => {
      if (!user) return false;
      // Quota mensuel d'encodage. Il porte sur les CRÉATIONS : corriger un
      // trade déjà saisi reste possible quel que soit le palier — bloquer une
      // correction serait punitif et sans rapport avec l'offre.
      const previous = trades.find((t) => t.id === trade.id);
      const isEdit = !!previous;
      if (!canLogTrade(tier, trades, isEdit)) {
        setModalOpen(false);
        setEditingTrade(null);
        toast(
          lang === "fr"
            ? "Limite de 10 trades par mois atteinte — passe à Pro pour encoder sans limite."
            : "10 trades a month reached — go Pro to log without limits.",
          "info",
        );
        setPage("subscription");
        return false;
      }
      setModalOpen(false);
      setEditingTrade(null);
      let snapshot: Trade[] = [];
      setTrades((prev) => {
        snapshot = prev;
        const exists = prev.find((t) => t.id === trade.id);
        return exists ? prev.map((t) => (t.id === trade.id ? trade : t)) : [trade, ...prev];
      });
      try {
        await upsertTrade(user.id, trade);
      } catch (e) {
        console.error("Failed to save trade", e);
        setTrades(snapshot);
        toast(t("app.saveTradeFailed"), "error");
        return false;
      }
      // Captures retirées pendant la modification : leurs fichiers ne sont
      // supprimés qu'une fois le trade enregistré sans elles.
      void removeScreenshotFiles(orphanedScreenshots(previous?.screenshots, trade.screenshots));

      // Intention & réflexion (Phase 0b) — écriture AU MIEUX, jamais bloquante.
      // Le trade est déjà enregistré : une capture qui échoue laisse un trade
      // parfaitement valide. On ne reécrit que ce que le trader a rempli.
      if (meta?.intent) {
        void saveTradeIntent(user.id, trade, meta.intent).catch(() => {});
      }
      if (meta?.reflection) {
        void saveTradeReflection(user.id, trade.id, meta.reflection).catch(() => {});
      }

      // Rattachement à la séance du jour — AU MIEUX, et surtout après coup.
      // Le trade est déjà enregistré à ce stade : s'il n'y a pas de séance
      // ouverte, ou si l'écriture échoue, il reste un trade parfaitement
      // valide. Le journal ne dépend jamais de la mécanique qui l'observe.
      void attachTradeToSession(user.id, trade.id, trade.date).catch(() => {});

      // All post-save side effects (analysis, discipline, notifications, AI
      // hooks) run through the Automation Engine — no business logic here.
      const isNew = !snapshot.some((tr) => tr.id === trade.id);
      void (async () => {
        const balance =
          (await loadStartingBalance(user.id).catch(() => 0)) +
          snapshot.reduce((s, tr) => s + tr.pnl, 0);
        await AutomationEngine.tradeSaved({
          userId: user.id,
          trade,
          previousTrades: snapshot,
          isNew,
          accountBalance: balance,
          rules: rulesRef.current,
          // Intention + réflexion capturées au moment de l'enregistrement :
          // l'étape d'observation (Step 6B) les lit pour produire son signal.
          extras: { intent: meta?.intent ?? null, reflection: meta?.reflection ?? null },
        });
      })();
      return true;
    },
    [setTrades, user, trades, tier, lang, toast, t, setPage],
  );

  /**
   * Édition RAPIDE depuis le journal : R multiple ou montant du risque, en
   * place, sans ouvrir le formulaire complet.
   *
   * Instantané par construction : le cache est mis à jour d'abord (le trade
   * est déjà à jour à l'écran avant même la réponse du serveur), et comme
   * toutes les pages dérivent de ce même cache, le Dashboard, l'Analytics et
   * Jarvis suivent dans la même frame. Aucun rechargement, aucune nouvelle
   * session.
   *
   * Aucune conversion d'échelle ici : depuis que le recalibrage est un
   * événement ponctuel, les montants stockés sont exactement ceux qui sont
   * affichés. La valeur saisie part telle quelle.
   */
  const handleQuickEdit = useCallback(
    async (id: string, patch: Partial<Pick<Trade, "riskAmount" | "rMultiple">>) => {
      if (!user) return;
      const shown = trades.find((t) => t.id === id);
      if (!shown) return;
      const next = withPnlFromRiskAndR(shown, patch);
      let snapshot: Trade[] = [];
      setTrades((prev) => {
        snapshot = prev;
        return prev.map((t) => (t.id === id ? next : t));
      });
      try {
        await upsertTrade(user.id, next);
      } catch (e) {
        console.error("Failed to quick-edit trade", e);
        setTrades(snapshot);
        toast(t("app.saveTradeFailed"), "error");
      }
    },
    [setTrades, user, trades, t, toast],
  );

  const handleDelete = useCallback(
    async (id: string) => {
      if (!user) return;
      if (!(await confirm(t("app.confirmDeleteTrade"), { danger: true }))) return;
      let snapshot: Trade[] = [];
      setTrades((prev) => {
        snapshot = prev;
        return prev.filter((t) => t.id !== id);
      });
      try {
        await deleteTrade(user.id, id);
        AutomationEngine.tradeDeleted(user.id, id);
      } catch (e) {
        console.error("Failed to delete trade", e);
        setTrades(snapshot);
        toast(t("app.saveTradeFailed"), "error");
      }
    },
    [setTrades, user, t, confirm, toast],
  );

  const handleDeleteAll = useCallback(async () => {
    if (!user) return;
    if (!(await confirm(t("app.confirmDeleteAllTrades"), { danger: true }))) return;
    try {
      await deleteAllTrades(user.id);
      setTrades([]);
      AutomationEngine.tradeDeleted(user.id, "all");
    } catch (e) {
      console.error("Failed to delete trades", e);
      toast(t("app.saveTradeFailed"), "error");
    }
  }, [setTrades, user, t, confirm, toast]);

  const handleEdit = useCallback((trade: Trade) => {
    setEditingTrade(trade);
    setModalOpen(true);
  }, []);
  const handleAdd = useCallback(() => {
    setEditingTrade(null);
    setModalOpen(true);
  }, []);
  // Le formulaire de trade s'ouvre depuis n'importe quelle page (Inbox, capture…) ;
  // ce qu'il doit savoir passe par un relais (`handOff`).
  useEffect(() => {
    window.addEventListener("tv:new-trade", handleAdd);
    return () => window.removeEventListener("tv:new-trade", handleAdd);
  }, [handleAdd]);

  const handleCloseModal = useCallback(() => {
    setModalOpen(false);
    setEditingTrade(null);
  }, []);

  // BACKTEST SYNCHRONISÉ PAR L'EXTENSION : dès que le trade clos arrive (temps
  // réel), le journal bascule sur son compte de backtest et son formulaire
  // s'ouvre, déjà rempli. 8 s d'attente : la capture de SORTIE arrive juste
  // après la ligne — ouvrir avant la ferait perdre à l'enregistrement.
  useEffect(
    () =>
      onTable("trades", (c) => {
        const row = c.new as { source?: string; review_pending?: boolean } | null;
        if (c.eventType !== "INSERT" || row?.source !== "backtest" || !row.review_pending) return;
        const trade = rowToTrade(row as never);
        if (trade.accountId) switchAccount(trade.accountId);
        setTimeout(
          () => setReviewQueue((q) => (q.some((x) => x.id === trade.id) ? q : [...q, trade])),
          8000,
        );
      }),
    [switchAccount],
  );

  // La file de relecture se vide UN formulaire à la fois, et seulement quand
  // aucun n'est ouvert. On relit la version COURANTE du trade (le cache a pu
  // être corrigé entre-temps, par le temps réel ou un autre appareil) et on
  // saute celui qui a déjà été relu ailleurs.
  useEffect(() => {
    if (modalOpen || reviewQueue.length === 0) return;
    const [next, ...rest] = reviewQueue;
    setReviewQueue(rest);
    const current = trades.find((tr) => tr.id === next.id) ?? next;
    if (!current.reviewPending) return;
    setEditingTrade(current);
    setModalOpen(true);
  }, [modalOpen, reviewQueue, trades]);

  // LIEN DE L'EXTENSION : `/journal?account=…&trade=…` ouvre CE trade dans son
  // formulaire, captures comprises. Le compte (un des siens seulement) est
  // basculé d'abord ; l'adresse est nettoyée dès l'ouverture.
  const [linked, setLinked] = useState(() =>
    typeof window === "undefined" ? null : readTradeLink(window.location.search),
  );
  useEffect(() => {
    if (!linked?.account || !accountsReady) return;
    if (accounts.some((a) => a.id === linked.account)) switchAccount(linked.account);
    setLinked((l) => l && { ...l, account: null });
  }, [linked?.account, accountsReady, accounts, switchAccount]);
  useEffect(() => {
    if (!linked || linked.account || modalOpen) return;
    const trade = trades.find((t) => t.id === linked.trade);
    if (!trade) return;
    setLinked(null);
    window.history.replaceState(null, "", window.location.pathname);
    setEditingTrade(trade);
    setModalOpen(true);
  }, [linked, trades, modalOpen]);
  // Stable — évite un nouveau nœud à chaque rendu (boucle `usePageActions`).

  /** Trois trades d'exemple : proposés à l'accueil et sur un tableau vide. */
  const loadExamples = useCallback(async () => {
    if (!user) return;
    const demo = buildDemoTrades(t("journal.exampleNote"));
    const ids = new Set(demo.map((d) => d.id));
    setTrades((prev) => [...demo, ...prev]);
    try {
      for (const tr of demo) await upsertTrade(user.id, tr);
      toast(t("journal.demoInserted"), "success");
    } catch (e) {
      console.error("Failed to insert demo trades", e);
      setTrades((prev) => prev.filter((tr) => !ids.has(tr.id)));
      toast(t("app.saveTradeFailed"), "error");
    }
  }, [setTrades, user, t, toast]);

  /** Retire les exemples encore intacts : un exemple modifié n'en est plus un. */
  const removeExamples = useCallback(async () => {
    if (!user) return;
    const examples = trades.filter((tr) => tr.isExample);
    setTrades((prev) => prev.filter((tr) => !tr.isExample));
    try {
      for (const tr of examples) {
        await deleteTrade(user.id, tr.id);
        AutomationEngine.tradeDeleted(user.id, tr.id);
      }
      toast(t("firstRun.examplesRemoved"), "success");
    } catch (e) {
      console.error("Failed to remove example trades", e);
      setTrades((prev) => [...examples.filter((x) => !prev.some((p) => p.id === x.id)), ...prev]);
      toast(t("app.saveTradeFailed"), "error");
    }
  }, [setTrades, user, trades, t, toast]);

  // Onboarding hand-off: "import" opens the CSV modal right away; "demo"
  // seeds three example trades so Dashboard/Analytics light up instantly;
  // "broker" opens the Tradovate connection page.
  // La carte finale de l'onboarding, d'où le shell s'ouvre (voir `.tv-morph-in`).
  const [morph, setMorph] = useState<MorphOrigin | null>(null);
  const handleOnboardingDone = useCallback(
    async (action?: OnboardingAction, origin?: MorphOrigin) => {
      if (origin) setMorph(origin);
      setOnboarding("done");
      if (!user) return;
      rememberOnboarded(user.id);
      if (action === "import") {
        setImportOpen(true);
        return;
      }
      // « Connecter Tradovate » : la page Brokers (Pro) porte la connexion,
      // et son propre verrou explique l'offre si le trader n'y a pas accès.
      if (action === "broker") {
        setPage("brokers");
        return;
      }
      if (action === "demo") {
        await loadExamples();
      }
    },
    [user, setPage, loadExamples],
  );

  // Import CSV : écriture par lots séquentiels, avec progression réelle et
  // comptage honnête des échecs (voir `importTrades`).
  const generateReport = useServerFn(generateMyMonthlyReport);
  const handleImportTrades = useCallback(
    async (
      imported: Trade[],
      onProgress?: (done: number, total: number) => void,
      provenance?: { meta: ImportMeta; records: RawRowRecord[] },
    ): Promise<{
      saved: number;
      failed: number;
      planLimitReached?: boolean;
      conflicts?: number;
    }> => {
      if (!user) return { saved: 0, failed: imported.length };
      // BRUT D'ABORD : chaque ligne est enregistrée telle que reçue, et la base
      // met en quarantaine une ligne qui contredit un fait déjà reçu (même
      // identifiant, autre contenu). Seul le reste devient un trade.
      let toWrite = imported;
      let batchId: string | null = null;
      let conflicts = 0;
      const accountId = getActiveAccountId();
      if (provenance) {
        const rec = await recordCsvImport(user.id, accountId, provenance.meta, provenance.records);
        batchId = rec.batchId;
        if (rec.conflicts.size > 0) {
          toWrite = imported.filter(
            (tr) =>
              !tr.importKey || !rec.conflicts.has(qualifiedSourceKey(accountId, tr.importKey)),
          );
          conflicts = imported.length - toWrite.length;
        }
      }
      const { saved, failed, planLimitReached } = await importTrades(user.id, toWrite, onProgress);
      if (batchId) {
        const inFile =
          provenance?.records.filter((r) => r.status === "in_file_conflict").length ?? 0;
        void completeImportBatch(user.id, batchId, {
          accepted: saved.length,
          failed,
          conflicts: inFile + conflicts,
        });
      }
      if (saved.length > 0) {
        setTrades((prev) => [...saved, ...prev]);
        // Backfill: a multi-month CSV history should come with its monthly
        // reports. Generate every past month that has trades but no report
        // yet — in-app only, never emailed. Fire-and-forget so the import
        // modal closes instantly.
        void (async () => {
          try {
            const existing = (await loadMonthlyReports(user.id)).map((r) => r.month);
            // Même définition que la page Rapports : « mois clos, avec des
            // trades, sans rapport ». Une seule source de vérité.
            const missing = missingReportMonths(
              saved.map((tr) => tr.date),
              existing,
            );
            let generated = 0;
            for (const month of missing) {
              try {
                const res = await generateReport({ data: { month, withAi: false } });
                if (res.report) generated++;
              } catch (e) {
                console.error("Report backfill failed for", month, e);
              }
            }
            if (generated > 0) {
              toast(fill(t("reports.backfilled"), { n: generated }), "success");
            }
          } catch (e) {
            console.error("Report backfill failed", e);
          }
        })();
      }
      return { saved: saved.length, failed, planLimitReached, conflicts };
    },
    [setTrades, user, generateReport, t, toast],
  );

  // Le réglage typographique de l'app CONNECTÉE (Inter à approche nulle,
  // densité), modales comprises — d'où une classe sur `body`, retirée dès
  // qu'on retombe sur la vitrine. Voir `body.tv-app-type` dans `styles.css`.
  useEffect(() => {
    if (!isAuthenticated) return;
    document.body.classList.add("tv-app-type");
    // Et sur <html> : la densité mobile (`html.tv-app` dans `styles.css`)
    // règle la taille de base du document, que seule la racine porte.
    document.documentElement.classList.add("tv-app");
    // Les champs de l'app sont dessinés à la densité mobile (13,5 px). iOS
    // zoome sur tout champ sous 16 px au moment de la saisie — un saut de
    // page en plein journal. `maximum-scale=1` coupe ce zoom automatique
    // (iOS laisse toujours le pincement à l'utilisateur) ; posé ici, il ne
    // touche que l'app connectée, jamais la vitrine.
    const viewport = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    const viewportBefore = viewport?.content;
    // Android, lui, obéirait et bloquerait le pincement : iOS seulement.
    const ios =
      /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    if (ios && viewport && viewportBefore && !/maximum-scale/.test(viewportBefore))
      viewport.content = `${viewportBefore}, maximum-scale=1`;
    return () => {
      document.body.classList.remove("tv-app-type");
      document.documentElement.classList.remove("tv-app");
      if (viewport && viewportBefore !== undefined) viewport.content = viewportBefore;
    };
  }, [isAuthenticated]);

  /* LE PREMIER ÉCRAN NE CLIGNOTE PLUS.
   *
   * Sur `/`, un visiteur voyait : la vitrine (rendu serveur) → « Vérification
   * du compte… » → un écran VIDE (la vitrine, chargée à la demande, suspendait)
   * → la vitrine à nouveau. Trois changements d'écran pour arriver au même.
   *
   *   • Sans session stockée, l'auth ne peut rien rendre d'autre que « non
   *     connecté » : on peint la vitrine tout de suite au lieu d'attendre.
   *   • Sur `/`, la racine fournit la vitrine déjà chargée (`publicPage`) :
   *     plus de suspension, donc plus de trou. Ailleurs, le squelette public
   *     reste affiché le temps qu'elle arrive (`publicFallback`).
   *   • Avec une session, l'écran d'attente reste — c'est un trader qui
   *     arrive, et la vitrine serait le mauvais écran à lui montrer. */
  const showPublic = !isAuthenticated && (!loading || !hasLikelySession());
  // Le voile ne couvre que le rendu SERVEUR, jusqu'à ce que l'application
  // monte : dès qu'elle peint quoi que ce soit, il n'a plus d'objet.
  useLayoutEffect(() => liftSessionVeil(), []);

  if (showPublic) {
    // Signed-out visitors get the public landing page (its CTAs open the auth
    // screen). Signed-in users fall through straight into the product.
    return (
      publicPage ?? (
        <Suspense fallback={publicFallback ?? null}>
          <Landing />
        </Suspense>
      )
    );
  }

  if (loading) {
    return <LoadingScreen message={t("app.checkingAccount")} />;
  }

  /* LA GARDE D'ONBOARDING NE MONTRE PLUS LE TABLEAU DE BORD À UN NOUVEAU.
   *
   * Pendant que `onboarded_at` se chargeait, le shell était peint : un compte
   * tout neuf voyait son tableau de bord vide une fraction de seconde, puis
   * l'onboarding le remplaçait. Un trader déjà passé par l'onboarding sur cet
   * appareil (mémorisé localement) garde le shell immédiat ; tous les autres
   * attendent la réponse sur l'écran de chargement. */
  if (onboarding === "loading" && user && !onboardingSlow && !readOnboarded(user.id)) {
    return <LoadingScreen message={t("app.checkingAccount")} />;
  }

  // First-time users get the onboarding; everyone else goes straight into the
  // shell (no intermediate loading screen — the dashboard is visible as soon
  // as auth resolves; data streams in behind the already-painted frame).
  if (onboarding === "needed" && user) {
    return (
      <OnboardingBoundary onFail={() => setOnboarding("done")}>
        <Suspense fallback={<LoadingScreen message={t("app.loadingOnboarding")} />}>
          <Onboarding userId={user.id} onDone={handleOnboardingDone} />
        </Suspense>
      </OnboardingBoundary>
    );
  }

  // Les comptes se chargent en parallèle de l'auth : AUCUNE porte plein écran
  // « Chargement de tes comptes… » ne sépare le shell de ses pages. Le shell
  // (sidebar, navigation) se peint immédiatement ; seul le contenu montre un
  // squelette contextuel jusqu'à ce que les comptes soient prêts.

  return (
    // h-dvh + overflow-hidden: the shell is exactly one viewport tall — the
    // barre du haut reste en place, le contenu défile dans <main>.
    <div
      className={cn(
        "relative flex h-dvh flex-col text-white overflow-hidden",
        morph && "tv-morph-in",
      )}
      style={
        morph
          ? ({
              "--morph-t": `${morph.top}px`,
              "--morph-r": `${morph.right}px`,
              "--morph-b": `${morph.bottom}px`,
              "--morph-l": `${morph.left}px`,
            } as CSSProperties)
          : undefined
      }
      onAnimationEnd={(e) => {
        if (morph && e.target === e.currentTarget) setMorph(null);
      }}
    >
      {/* CHAQUE ZONE DU CADRE A SON FILET (2026-12-20). Hors des deux frontières
          de la page et de Jarvis, une panne de rendu (barre du haut, modale,
          curseur…) remontait à la racine : tout l'écran tombait en « Error
          500 ». Désormais seule la zone fautive s'efface ; une modale en panne
          se ferme et se rouvre saine. */}
      <PageErrorBoundary label="first_session_welcome" resetKey={page}>
        <FirstSessionWelcome />
      </PageErrorBoundary>
      {/* Les dégradés des histogrammes, montés une fois pour toute l'app. */}
      <PageErrorBoundary label="chart_defs" resetKey="chart-defs">
        <ChartDefs />
      </PageErrorBoundary>
      {/* Le halo qui suivait le curseur et les deux orbes cyan/teal d'ambiance
          ont été retirés : de la lumière décorative, repeinte en permanence,
          qui teintait chaque carte posée devant elle. Le fond est un à-plat. */}
      <PageErrorBoundary label="top_nav" resetKey={page}>
        <TopNav page={page} setPage={setPage} />
      </PageErrorBoundary>
      {/* La FENÊTRE de contenu : elle prend toute la largeur sous la barre du
          haut, sans marge latérale. */}
      <main
        ref={mainRef}
        className="app-main app-frame relative z-0 min-h-0 flex-1 overflow-y-auto overflow-x-hidden"
      >
        <PageErrorBoundary label="page_head" resetKey={page}>
          <PageHead page={page} actions={pageActions} lead={pageLead} />
        </PageErrorBoundary>
        <PageActionsProvider setActions={setHeaderSlot}>
          {accountsReady && gateResolved ? (
            <PageErrorBoundary
              key={`${currency}:${moneyUnit}:${figuresHidden ? 1 : 0}`}
              resetKey={page}
            >
              {/* PLUS DE SQUELETTE (2026-11-15) : rien pendant 320 ms, la place
              réservée ; au-delà, un seul anneau (`PageLoader`). Le morceau est
              presque toujours déjà là (préchargement au survol +
              `LIKELY_NEXT_PAGES`) : la page arrive en un temps. */}
              <Suspense fallback={<PageLoader key={page} />}>
                {/* PageTransition est DANS le Suspense, pas autour.
                Autour, il jouait sa transition sur la boîte vide réservée
                pendant l'attente, puis le contenu réel arrivait après coup,
                sans aucune animation : on ne voyait donc jamais la transition
                sur ce qui compte. Ici, l'animation se déclenche au moment où
                la page est réellement peinte. Il ne remonte JAMAIS son enfant
                (voir le composant) : défilement, filtres et lignes dépliées
                survivent au changement de page. */}
                <PageTransition page={page}>
                  {/* Le verrou premium enveloppe la page rendue : la table
                    `PAGE_TIER` décide, les pages elles-mêmes ne savent rien de
                    la facturation. */}
                  <PageGate page={page} onUpgrade={openUpgrade} ownData={ownPreview}>
                    {page === "dashboard" && (
                      <Dashboard
                        trades={trades}
                        onAddTrade={handleAdd}
                        tradesLoading={tradesLoading}
                        onOpenChecklist={() => setPage("checklist")}
                        onSetObjective={() => {
                          // Le plan s'ouvre directement sur « Risque », où vit
                          // le champ (sa partie ouverte est mémorisée ici).
                          try {
                            localStorage.setItem("tv.planSection", "risk");
                          } catch {
                            /* sans stockage, le plan s'ouvre sur sa première partie */
                          }
                          setPage("tradingplan");
                        }}
                        onOpenImport={() => setImportOpen(true)}
                        onLoadExamples={loadExamples}
                        onRemoveExamples={removeExamples}
                        onEditTrade={handleEdit}
                        onOpenJournal={() => setPage("journal")}
                      />
                    )}
                    {page === "journal" && (
                      <Journal
                        trades={trades}
                        onEdit={handleEdit}
                        onQuickEdit={handleQuickEdit}
                        onDelete={handleDelete}
                        onDeleteAll={handleDeleteAll}
                        onAdd={handleAdd}
                      />
                    )}
                    {page === "checklist" && (
                      <Checklist
                        setPage={setPage}
                        onAddTrade={handleAdd}
                        onEditTrade={handleEdit}
                        trades={trades}
                      />
                    )}
                    {page === "calendar" && (
                      <CalendarPage
                        trades={trades}
                        onDelete={handleDelete}
                        onAddTrade={handleAdd}
                        onEditTrade={handleEdit}
                      />
                    )}
                    {page === "library" && (
                      <LibraryPage
                        trades={trades}
                        onDelete={handleDelete}
                        onAdd={handleAdd}
                        onEditTrade={handleEdit}
                      />
                    )}
                    {page === "analytics" && <Analytics trades={shownTrades} />}
                    {page === "mistakes" && <Mistakes trades={shownTrades} />}
                    {page === "missed" && <MissedOpportunities />}
                    {page === "insights" && <Jarvis />}
                    {page === "news" && <EconomicNews />}
                    {page === "seasonality" && (
                      <Seasonality trades={shownTrades} tradesLoading={tradesLoading} />
                    )}
                    {page === "settings" && (
                      <Settings
                        trades={trades}
                        onDeleteAll={handleDeleteAll}
                        onOpenImport={() => setImportOpen(true)}
                        onOpenReports={() => setPage("reports")}
                      />
                    )}
                    {page === "reports" && <Reports trades={shownTrades} />}
                    {page === "tradingplan" && <TradingPlan trades={shownTrades} />}
                    {page === "appearance" && <Appearance />}
                    {page === "subscription" && <Subscription trades={shownTrades} />}
                    {page === "montecarlo" && <MonteCarlo trades={shownTrades} />}
                    {page === "brokers" && <Brokers />}
                    {page === "inbox" && <Inbox />}
                    {page === "profile" && <Profile trades={trades} />}
                  </PageGate>
                </PageTransition>
              </Suspense>
            </PageErrorBoundary>
          ) : (
            /* Comptes OU abonnement en chargement : le shell est peint, la
               page attend sans squelette — et surtout aucune donnée peinte
               avant de savoir LESQUELLES peindre (réelles ou démonstration). */
            <PageLoader key={page} />
          )}
        </PageActionsProvider>
      </main>
      {/* Discreet review nudge — self-gating, never during an active flow */}
      <PageErrorBoundary label="trustpilot_prompt" resetKey={page}>
        <TrustpilotPrompt tradeCount={trades.length} page={page} modalOpen={modalOpen} />
      </PageErrorBoundary>
      {/* Hors ligne ou synchro en direct qui se reconnecte : dit, sinon muet. */}
      <PageErrorBoundary label="live_status" resetKey={page}>
        <LiveStatus />
      </PageErrorBoundary>
      {/* Mobile : plus de bulle des sous-comptes en bas d'écran — le compte se
          choisit dans l'en-tête (`TopNav`), à côté de Jarvis. Les deux
          bulles réservaient 140 px sous chaque page. */}
      <PageErrorBoundary label="mobile_nav" resetKey={page}>
        <MobileNav page={page} setPage={setPage} onAddTrade={handleAdd} />
      </PageErrorBoundary>
      <PageErrorBoundary label="ai_assistant" resetKey={`jarvis-${page}`}>
        <Suspense fallback={null}>
          <AiAssistant trades={trades} page={page} />
        </Suspense>
      </PageErrorBoundary>
      {/* Modales : la clé suit l'ouverture, la panne ferme la modale — la
          rouvrir repart d'un état sain. */}
      <PageErrorBoundary
        label="trade_modal"
        resetKey={`trade-modal-${modalOpen}`}
        onError={handleCloseModal}
      >
        <Suspense fallback={null}>
          {modalOpen && (
            <TradeModal
              trade={editingTrade}
              usedSymbols={usedSymbols}
              onClose={handleCloseModal}
              onSave={handleSave}
            />
          )}
        </Suspense>
      </PageErrorBoundary>
      <Suspense fallback={null}>
        <PageErrorBoundary
          label="command_palette"
          resetKey={`palette-${paletteOpen}`}
          onError={() => setPaletteOpen(false)}
        >
          {paletteOpen && (
            <CommandPalette
              open={paletteOpen}
              onClose={() => setPaletteOpen(false)}
              trades={trades}
              setPage={setPage}
              onAddTrade={handleAdd}
              onOpenImport={() => setImportOpen(true)}
              onViewTrade={setViewingTrade}
            />
          )}
        </PageErrorBoundary>
        <PageErrorBoundary
          label="import_csv_modal"
          resetKey={`import-${importOpen}`}
          onError={() => setImportOpen(false)}
        >
          {importOpen && (
            <ImportCsvModal
              existing={trades}
              onClose={() => setImportOpen(false)}
              onImport={handleImportTrades}
            />
          )}
        </PageErrorBoundary>
      </Suspense>
      {/* Repli `null` : la modale s'affiche dès que son chunk est là. Il l'est
          déjà dans le cas normal (préchargé au repos), et sur une connexion
          lente un écran inchangé pendant 100 ms vaut mieux qu'un squelette de
          modale qui clignote. */}
      <Suspense fallback={null}>
        <PageErrorBoundary
          label="trade_detail_modal"
          resetKey={`trade-detail-${viewingTrade?.id ?? "none"}`}
          onError={() => setViewingTrade(null)}
        >
          {viewingTrade && (
            <TradeDetailModal
              trades={[viewingTrade]}
              date={viewingTrade.date}
              onClose={() => setViewingTrade(null)}
              onDelete={(id) => {
                handleDelete(id);
                setViewingTrade(null);
              }}
              onEdit={(tr) => {
                setViewingTrade(null);
                handleEdit(tr);
              }}
            />
          )}
        </PageErrorBoundary>
        {/* En panne, la notification se ferme SANS être écartée : elle
            reviendra, rien n'est écrit pour elle. */}
        <PageErrorBoundary
          label="notification_detail_modal"
          resetKey={`notification-${detailNotification?.id ?? "none"}`}
          onError={() => setDetailNotification(null)}
        >
          {detailNotification && (
            <NotificationDetailModal
              notification={detailNotification}
              onClose={closeNotification}
              onMarkRead={markNotifRead}
            />
          )}
        </PageErrorBoundary>
      </Suspense>

      {/* Passer Pro — la modale ouverte par chaque « Go Pro » (mur d'aperçu,
          quota Jarvis, cadenas multi-comptes…). */}
      <PageErrorBoundary
        label="upgrade_modal"
        resetKey={`upgrade-${upgradeOpen}`}
        onError={() => setUpgradeOpen(false)}
      >
        <UpgradeModal open={upgradeOpen} onClose={() => setUpgradeOpen(false)} />
      </PageErrorBoundary>

      {/* Confirmation d'abonnement — confettis + carte à l'arrivée. */}
      <PageErrorBoundary
        label="upgrade_success_overlay"
        resetKey={`upgrade-success-${showUpgradeSuccess}`}
        onError={() => setShowUpgradeSuccess(false)}
      >
        {showUpgradeSuccess && (
          <UpgradeSuccessOverlay
            onClose={() => setShowUpgradeSuccess(false)}
            onExplore={() => {
              setShowUpgradeSuccess(false);
              setPage("analytics");
            }}
          />
        )}
      </PageErrorBoundary>
      {/* Le curseur personnel (sphère 3D par défaut) : au-dessus de tout,
          hors de la fenêtre de contenu pour ne jamais passer sous la barre
          du haut ni être rogné par un conteneur. */}
      <PageErrorBoundary label="cursor_layer" resetKey="cursor-layer">
        <CursorLayer />
      </PageErrorBoundary>
    </div>
  );
}

/**
 * LE FILET DE L'ONBOARDING.
 *
 * L'onboarding est le premier écran d'un compte, et il était le seul monté
 * SANS frontière d'erreur : une panne de rendu y remontait jusqu'à la racine
 * — l'écran 500, à la seconde où le trader vient de s'inscrire. En cas de
 * panne, on le signale et on laisse entrer dans l'application : réglages et
 * personnalisation restent accessibles depuis le profil, l'inscription n'est
 * jamais perdue.
 */
class OnboardingBoundary extends Component<{ children: ReactNode; onFail: () => void }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error) {
    reportAppError(error, { boundary: "onboarding_boundary" });
    this.props.onFail();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export default function App({ publicPage, publicFallback }: PublicSlots = {}) {
  useEffect(() => {
    initNotificationListeners();
    initAutomationListeners();
  }, []);

  return (
    <ThemeProvider>
      <AuthProvider>
        <AccountProvider>
          <LanguageProvider>
            <ToastProvider>
              <ConfirmProvider>
                <AppContent publicPage={publicPage} publicFallback={publicFallback} />
              </ConfirmProvider>
            </ToastProvider>
          </LanguageProvider>
        </AccountProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}
