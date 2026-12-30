import { TradeExecution } from "@/app/features/journal/TradeExecution";
import { TradeVaultIntro } from "@/app/shell/TradeVaultIntro";
import { holdTradeVaultIntro } from "@/app/shell/tradevaultIntroStore";
import { assessCompliance, assessExecution } from "@/modules/discipline";
import {
  PageContainer,
  BrandWord,
  RollingFigure,
  Kpi,
  KpiGrid,
  Button,
  Input,
  Field,
  DateField,
  TimeField,
  SelectPicker,
  MultiPicker,
  RangePicker,
  type RangeValue,
} from "@/shared/ui";
import { PAGE_META } from "@/app/shell/navigation";
import {
  lazy,
  Fragment,
  Suspense,
  useState,
  useEffect,
  useLayoutEffect,
  useMemo,
  useCallback,
  useRef,
  type ReactNode,
} from "react";
import { createFileRoute, ClientOnly } from "@tanstack/react-router";
import { ThemeProvider } from "@/app/contexts/ThemeContext";
import { AuthProvider } from "@/app/contexts/AuthContext";
import { AccountProvider } from "@/app/contexts/AccountContext";
import { LanguageProvider } from "@/app/i18n/LanguageContext";
import { ToastProvider } from "@/app/contexts/ToastContext";
import { ConfirmProvider } from "@/app/contexts/ConfirmContext";
import { PageActionsProvider } from "@/app/contexts/PageActionsContext";
import { previewTrades } from "@/app/utils/previewTrades";
import { useT } from "@/app/i18n/LanguageContext";
import { handOff } from "@/app/utils/handoff";
import { groupRepeats } from "@/modules/notifications";
import { computeStats } from "@/domain/tradeCalcs";
import { regionStats } from "@/app/features/news/macroRegions";
import { computeQuantStats } from "@/domain/quantStats";
import { computeBehavioral } from "@/domain/behavioral";
import { isPage, type Page, type Trade } from "@/app/types";
import type { Subscription as AboApercu } from "@/app/hooks/useSubscription";
import PageHead from "@/app/shell/PageHead";
import Composer from "@/app/features/jarvis/Composer";
import TypedAnswer from "@/app/features/jarvis/TypedAnswer";
import { useReveal } from "@/app/shell/useReveal";
import { PreviewWall } from "@/app/features/billing/PremiumGate";
import { PAGE_VALUE } from "@/app/utils/pricing";
import TopNav from "@/app/shell/TopNav";
import { useFiguresHidden, useMoneyUnit } from "@/shared/currency";
import { useGoShortcuts } from "@/app/shell/useGoShortcuts";
import MobileNav from "@/app/shell/MobileNav";
const AppleSpotlight = lazy(() => import("@/app/shell/AppleSpotlight"));

/**
 * BANC D'ESSAI VISUEL - `/dev/ui`, EN DÉVELOPPEMENT UNIQUEMENT.
 *
 * Les écrans du produit vivent derrière l'authentification : les vérifier
 * demandait de se connecter avec un vrai compte, ce qui n'est ni reproductible
 * ni possible en revue. Cette page monte la MÊME pile de fournisseurs que
 * `App` (thème, langue, comptes, toasts, confirmation, en-tête de page) et
 * rend un écran choisi, nourri par les trades de démonstration déjà utilisés
 * par le mur d'aperçu - donc sans jeu de données de plus à maintenir.
 *
 * Elle ne rend RIEN hors développement (`import.meta.env.DEV`), et tous les
 * écrans sont importés en différé : le bundle de production ne gagne que cette
 * poignée de lignes.
 */

const TradeModal = lazy(() => import("@/app/features/journal/TradeModal"));
const CalendarPage = lazy(() => import("@/app/features/calendar/CalendarPage"));
const Dashboard = lazy(() => import("@/app/features/dashboard/Dashboard"));
const Journal = lazy(() => import("@/app/features/journal/Journal"));
const LibraryPage = lazy(() => import("@/app/features/library/LibraryPage"));
const ConnectedPlatforms = lazy(() => import("@/app/features/settings/ConnectedPlatforms"));
const Onboarding = lazy(() => import("@/app/features/onboarding/Onboarding"));
const Checklist = lazy(() => import("@/app/features/checklist/Checklist"));
const LotSizeCalculator = lazy(() => import("@/app/features/calculator/LotSizeCalculator"));
const EconomicNews = lazy(() => import("@/app/features/news/EconomicNews"));
const MissedEditor = lazy(() =>
  import("@/app/features/missed/MissedOpportunities").then((m) => ({ default: m.MissedEditor })),
);
const AccountsManager = lazy(() => import("@/app/features/settings/AccountsManager"));
const MissedOpportunities = lazy(() => import("@/app/features/missed/MissedOpportunities"));
const Reports = lazy(() => import("@/app/features/reports/Reports"));
const Settings = lazy(() => import("@/app/features/settings/Settings"));
const Profile = lazy(() => import("@/app/features/settings/Profile"));
const Appearance = lazy(() => import("@/app/features/settings/Appearance"));
const Brokers = lazy(() => import("@/app/features/brokers/Brokers"));
const Jarvis = lazy(() => import("@/app/features/jarvis/Jarvis"));

const MonteCarlo = lazy(() => import("@/app/features/monte-carlo/MonteCarlo"));
const Seasonality = lazy(() =>
  import("@/app/features/seasonality/Seasonality").then((m) => ({
    default: m.SeasonalitySection,
  })),
);
const Analytics = lazy(() => import("@/app/features/analytics/Analytics"));
const ParticleGlobe = lazy(() =>
  import("@/shared/ui/particle/ParticleGlobe").then((m) => ({ default: m.ParticleGlobe })),
);
const ParticleEquityCurve = lazy(() =>
  import("@/shared/ui/particle/ParticleEquityCurve").then((m) => ({
    default: m.ParticleEquityCurve,
  })),
);
const ParticleAnalytics = lazy(() =>
  import("@/shared/ui/particle/ParticleAnalytics").then((m) => ({
    default: m.ParticleAnalytics,
  })),
);
const ParticleAgent = lazy(() => import("@/shared/ui/particle/ParticleAgent"));
const EquityChart = lazy(() => import("@/app/trading/EquityChart"));
const Mistakes = lazy(() => import("@/app/features/mistakes/Mistakes"));
const MistakeMap = lazy(() => import("@/app/features/mistakes/MistakeMap"));
const EdgeLabCard = lazy(() =>
  import("@/app/features/analytics/EdgeLabCard").then((m) => ({ default: m.EdgeLabCard })),
);
const Goals = lazy(() => import("@/app/features/goals/Goals"));
const TradingPlan = lazy(() => import("@/app/features/trading-plan/TradingPlan"));
const Subscription = lazy(() => import("@/app/features/billing/Subscription"));
const Inbox = lazy(() => import("@/app/features/inbox/Inbox"));
const InboxRow = lazy(() => import("@/app/features/inbox/Inbox").then((m) => ({ default: m.Row })));
const ConversationWorkspace = lazy(
  () => import("@/app/features/jarvis/workspaces/ConversationWorkspace"),
);
const GoalsPlan = lazy(() =>
  import("@/app/features/goals/views").then((m) => ({ default: m.PlanView })),
);

const noop = () => {};

/* `&leak=1` : un journal où une erreur revient assez pour qu'il y ait quelque
   chose à corriger. Le journal d'exemple est sain : ni point du jour, ni
   alerte répétée ne s'y voient. */
const leaking = () => new URLSearchParams(location.search).get("leak") === "1";
function leakyTrades(): Trade[] {
  let marked = 0;
  return previewTrades().map((tr) =>
    tr.pnl < 0 && marked < 24 && ++marked ? { ...tr, mistakes: ["FOMO"] } : tr,
  );
}

const IDS = [
  "trade",
  "compliance",
  "missedform",
  "controls",
  "icons",
  "calendar",
  "dashboard",
  "journal",
  "library",
  "checklist",
  "calculator",
  "news",
  "missed",
  "reports",
  "settings",
  "accounts",
  "profile",
  "appearance",
  "brokers",
  "jarvis",
  "montecarlo",
  "analytics",
  "seasonality",
  "mistakes",
  "mistakemap",
  "edgelab",
  "goals",
  "goalsplan",
  "tradingplan",
  "subscription",
  "platforms",
  "inbox",
  "onboarding",
  "particles",
  "intro",
  "spotlight",
] as const;
type EcranId = (typeof IDS)[number];

export const Route = createFileRoute("/dev/ui")({
  head: () => ({ meta: [{ name: "robots", content: "noindex,nofollow" }] }),
  component: () => <ClientOnly fallback={null}>{<DevUiPage />}</ClientOnly>,
});

function DevUiPage() {
  /* L'écran choisi survit au rechargement à chaud : sans ça, chaque
     modification de style ramenait le banc sur le premier écran, et il fallait
     re-cliquer avant chaque capture. */
  const [ecran, setEcran] = useState<EcranId>(() => {
    try {
      const v =
        new URLSearchParams(location.search).get("screen") ?? localStorage.getItem("tv.devUi");
      return (IDS as readonly string[]).includes(v ?? "") ? (v as EcranId) : "montecarlo";
    } catch {
      return "montecarlo";
    }
  });

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const already = document.body.classList.contains("tv-app-type");
    document.body.classList.add("tv-app-type");
    return () => {
      if (!already) document.body.classList.remove("tv-app-type");
    };
  }, []);

  const trades = useMemo(() => {
    if (new URLSearchParams(location.search).get("empty") === "1") return [];
    return leaking() ? leakyTrades() : previewTrades();
  }, []);
  if (!import.meta.env.DEV) return null;

  /* Les fournisseurs restent AU-DESSUS de l'état de l'en-tête : posé ici, cet
     état re-rendait toute la pile de fournisseurs à chaque déclaration
     d'actions, la page recréait ses nœuds d'en-tête, les redéclarait… et le
     banc tombait en boucle (« Maximum update depth exceeded »). */
  return (
    <ThemeProvider>
      <AuthProvider>
        <AccountProvider>
          <LanguageProvider>
            <ToastProvider>
              <ConfirmProvider>
                <DevUiBody ecran={ecran} setEcran={setEcran} trades={trades} />
              </ConfirmProvider>
            </ToastProvider>
          </LanguageProvider>
        </AccountProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}

function DevUiBody({
  ecran,
  setEcran,
  trades,
}: {
  ecran: EcranId;
  setEcran: (id: EcranId) => void;
  trades: Trade[];
}) {
  const [actions, setActions] = useState<ReactNode>(null);
  const [lead, setLead] = useState<ReactNode>(null);
  /* Mémorisé : un abonnement fictif recréé à chaque rendu relançait la
     barre de tête de la page, qui relançait ce rendu - une boucle. */
  const apercu = useMemo(() => apercuAbonnement(), []);
  const setHeader = useCallback((slot: "actions" | "lead", node: ReactNode) => {
    if (slot === "lead") setLead(node);
    else setActions(node);
  }, []);
  const head = { actions, lead };
  const previewPage = ecran === "jarvis" ? "insights" : ecran === "goalsplan" ? "goals" : ecran;
  /* `&shell=1` monte le rail et la barre mobile autour de l'écran, comme dans
     `App` : la coque se vérifie avec la page, pas à part. */
  const withShell = new URLSearchParams(location.search).get("shell") === "1";
  // Comme `App` : apparition au défilement dans la fenêtre de contenu.
  const mainRef = useRef<HTMLElement>(null);
  useReveal(mainRef);
  const moneyUnit = useMoneyUnit();
  const figuresHidden = useFiguresHidden();
  const verrou = new URLSearchParams(location.search).get("locked") === "1";
  const shellPage: Page = isPage(previewPage) ? previewPage : "dashboard";
  // La barre du banc ouvre l'écran du même nom quand il existe : la pastille
  // du dock et les raccourcis G + lettre se règlent ici.
  const goShell = (next: Page) => {
    if ((IDS as readonly string[]).includes(next)) setEcran(next as EcranId);
  };
  useGoShortcuts(goShell);

  const body = (
    <PageActionsProvider setActions={setHeader}>
      {/* Transparent comme le contenu de l'app : le ciel étoilé et la présence
          en particules, posés dans le fond, doivent se voir sur le banc. */}
      <div className="min-h-screen">
        <div
          data-dev-ui-navigation
          className="flex flex-wrap items-center gap-1.5 border-b border-[var(--tv-border)] px-3 py-2"
        >
          {IDS.map((id) => (
            <button
              key={id}
              onClick={() => {
                setEcran(id);
                try {
                  localStorage.setItem("tv.devUi", id);
                } catch {
                  /* mode privé : le banc marche quand même */
                }
              }}
              className={`tv-subnav-item ${id === ecran ? "tv-subnav-item-active" : ""}`}
            >
              {id}
            </button>
          ))}
        </div>
        {isPage(previewPage) && (
          <PageHead page={previewPage} setPage={goShell} actions={head.actions} lead={head.lead} />
        )}
        {/* `&locked=1` pose le mur d'aperçu sur l'écran, comme `PageGate`. */}
        <PreviewWall
          locked={verrou}
          requiredTier="pro"
          onUpgrade={noop}
          benefit={isPage(previewPage) ? PAGE_VALUE[previewPage]?.benefit.en : undefined}
        >
          <Suspense fallback={<div className="p-6 text-sm text-slate-500">…</div>}>
            {ecran === "trade" && <TradeHarness />}
            {ecran === "compliance" && <ComplianceHarness />}
            {ecran === "missedform" && <MissedHarness />}
            {ecran === "controls" && <ControlHarness />}
            {ecran === "icons" && <IconHarness />}
            {ecran === "calendar" && <CalendarPage trades={trades} />}
            {ecran === "dashboard" && <DashboardHarness trades={trades} />}
            {ecran === "journal" && (
              <Journal
                trades={trades}
                onEdit={noop}
                onDelete={noop}
                onDeleteAll={noop}
                onAdd={noop}
              />
            )}
            {ecran === "library" && <LibraryPage trades={trades} onDelete={noop} onAdd={noop} />}
            {ecran === "checklist" && (
              <Checklist trades={trades} setPage={noop} onAddTrade={noop} onEditTrade={noop} />
            )}
            {ecran === "calculator" && <LotSizeCalculator onAddTrade={noop} setPage={noop} />}
            {ecran === "news" && <EconomicNews />}
            {ecran === "missed" && <MissedOpportunities demo />}
            {ecran === "reports" && <Reports trades={trades} />}
            {ecran === "accounts" && (
              <PageContainer className="max-w-3xl">
                <AccountsManager trades={trades} />
              </PageContainer>
            )}
            {ecran === "settings" && (
              <Settings
                trades={trades}
                onDeleteAll={noop}
                onOpenImport={noop}
                onOpenReports={noop}
              />
            )}
            {ecran === "profile" && <Profile trades={trades} />}
            {ecran === "appearance" && <Appearance />}
            {ecran === "brokers" && <Brokers />}
            {ecran === "jarvis" &&
              (leaking() ? (
                <div className="flex h-[640px]">
                  <ConversationWorkspace context={{ trades }} openWorkspace={noop} />
                </div>
              ) : (
                <Jarvis />
              ))}
            {ecran === "montecarlo" && <MonteCarlo trades={trades} />}
            {ecran === "analytics" && <Analytics trades={trades} />}
            {ecran === "seasonality" && (
              <PageContainer>
                <Seasonality trades={trades} />
              </PageContainer>
            )}
            {ecran === "mistakes" && <Mistakes trades={trades} />}
            {ecran === "mistakemap" && <MistakeMapHarness trades={trades} />}
            {ecran === "edgelab" && (
              <div className="mx-auto max-w-3xl p-4">
                <EdgeLabCard
                  trades={trades}
                  allTrades={trades}
                  accountId={null}
                  accountName={(id) => id}
                />
              </div>
            )}
            {ecran === "goals" && <Goals trades={trades} />}
            {ecran === "goalsplan" && <PlanHarness trades={trades} />}
            {ecran === "tradingplan" && <TradingPlan trades={trades} />}
            {ecran === "subscription" && <Subscription trades={trades} preview={apercu} />}
            {ecran === "platforms" && <PlatformsHarness />}
            {ecran === "inbox" && (leaking() ? <InboxHarness /> : <Inbox />)}
            {ecran === "onboarding" && <Onboarding userId="dev-onboarding" onDone={noop} />}
            {ecran === "particles" && <ParticlesHarness />}
            {ecran === "intro" && <IntroHarness />}
            {ecran === "spotlight" && (
              <AppleSpotlight
                open
                onClose={noop}
                trades={trades}
                setPage={noop}
                onAddTrade={noop}
                onOpenImport={noop}
                onViewTrade={noop}
              />
            )}
          </Suspense>
        </PreviewWall>
      </div>
    </PageActionsProvider>
  );
  if (!withShell) return body;
  const swapKey = `${moneyUnit}:${figuresHidden ? 1 : 0}`;
  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <TopNav page={shellPage} setPage={goShell} />
      <main
        ref={mainRef}
        className="app-main app-frame relative z-0 min-h-0 flex-1 overflow-y-auto"
      >
        {/* Même clé que l'App : % / $ et l'œil redessinent la page d'un coup. */}
        <Fragment key={swapKey}>{body}</Fragment>
      </main>
      <MobileNav page={shellPage} setPage={goShell} onAddTrade={noop} />
    </div>
  );
}

/**
 * La vue « plan généré » de Goals demande un plan enregistré et un contexte de
 * mesure : sans utilisateur, la page n'affiche que le sélecteur. Ce montage
 * fabrique les deux à partir des trades de démonstration, pour que la moitié
 * la plus lourde de l'écran soit vérifiable elle aussi.
 */
/**
 * `&sub=` - la page Abonnement dans un état donné, sans session Stripe :
 * `free`, `monthly`, `cancelling`, `pastdue`, `expired`, `lifetime`. Sans le
 * paramètre, la page lit le vrai abonnement (aucun en local : gratuit).
 */
function apercuAbonnement(): AboApercu | null | undefined {
  const voulu = new URLSearchParams(location.search).get("sub");
  if (!voulu) return undefined;
  if (voulu === "free") return null;
  const dans30j = new Date(Date.now() + 30 * 86_400_000);
  const base: AboApercu = {
    plan: "elite_monthly",
    status: "active",
    source: "stripe",
    trialEndsAt: null,
    currentPeriodEnd: dans30j,
    cancelAtPeriodEnd: false,
    hasStripeCustomer: true,
  };
  if (voulu === "cancelling") return { ...base, cancelAtPeriodEnd: true };
  if (voulu === "pastdue") return { ...base, status: "past_due" };
  if (voulu === "expired") return { ...base, status: "expired" };
  if (voulu === "lifetime") return { ...base, plan: "lifetime", currentPeriodEnd: null };
  return base;
}

function PlanHarness({ trades }: { trades: Trade[] }) {
  const stats = computeStats(trades);
  const ctx = {
    stats,
    quant: computeQuantStats(trades, 10000),
    startingBalance: 10000,
    journalRate: 0.6,
  };
  const plan = {
    goals: [
      { id: "g1", kind: "capital" as const, startValue: 10000, targetValue: 20000 },
      { id: "g2", kind: "win_rate" as const, startValue: 39, targetValue: 55 },
    ],
    startedAt: "2026-05-01",
    horizonMonths: 6,
    tasksDone: {},
  };
  return (
    <PageContainer className="max-w-[1000px]">
      <GoalsPlan
        plan={plan}
        ctx={ctx}
        fr={false}
        lang="en"
        busy={false}
        onDelete={noop}
        onToggleTask={noop}
        onManualValue={noop}
        forecast={null}
      />
    </PageContainer>
  );
}

/** La même alerte sur trois jours, et une autre : les vraies lignes de la boîte. */
function InboxHarness() {
  const { lang } = useT();
  const list = [0, 1, 2, 3].map((d) => ({
    id: `alert-${d}`,
    userId: "dev",
    kind: d === 3 ? ("daily_review" as const) : ("risk_max_loss" as const),
    category: d === 3 ? ("jarvis" as const) : ("risk" as const),
    title: d === 3 ? "Daily review" : "FOMO is your costliest mistake",
    body: d === 3 ? "4 trades yesterday." : `${14 - d} trades marked this week.`,
    severity: d === 3 ? ("info" as const) : ("warning" as const),
    channels: [],
    createdAt: new Date(Date.now() - d * 86_400_000).toISOString(),
    readAt: null,
    data: { dedupKey: d === 3 ? "daily_review:x" : `risk_leak:FOMO:2026-01-0${d + 1}` },
  }));
  return (
    <PageContainer className="tv-inbox">
      <div className="tv-inbox-list">
        {groupRepeats(list).map((item, i) => (
          <InboxRow
            key={item.n.id}
            n={item.n}
            earlier={item.earlier}
            index={i}
            lang={lang}
            priority
            onOpen={noop}
            onAct={noop}
            onRead={noop}
          />
        ))}
      </div>
    </PageContainer>
  );
}

/** Le vrai déclencheur ouvre le vrai formulaire, sans écriture de compte. */
function DashboardHarness({ trades }: { trades: Trade[] }) {
  const [open, setOpen] = useState(false);
  /* Stable, comme `handleAdd` dans `App` : une flèche neuve à chaque rendu
     recréait les actions d'en-tête du Dashboard, qui se redéclaraient… en
     boucle. */
  const openTrade = useCallback(() => setOpen(true), []);
  return (
    <>
      <Dashboard
        trades={trades}
        onAddTrade={openTrade}
        onOpenImport={noop}
        onOpenChecklist={noop}
        onSetObjective={noop}
        onOpenJournal={noop}
      />
      {open && (
        <TradeModal trade={null} onClose={() => setOpen(false)} onSave={() => setOpen(false)} />
      )}
    </>
  );
}

/** Exécution et respect du plan d'un trade gagnant pris en poursuivant l'entrée. */
function ComplianceHarness() {
  const facts = {
    direction: "long" as const,
    entryPrice: 21004,
    exitPrice: 21012,
    riskAmount: 250,
    mistakes: [],
    planned: {
      direction: "long" as const,
      entry: 21000,
      stop: 20990,
      target: 21030,
      scenario: "A" as const,
    },
    initialStop: 20990,
    initialTarget: 21030,
    plannedRisk: 250,
    sessionBreaches: [] as ("direction" | "extra" | "observation")[],
    planRespected: null,
    reflectionReason: null,
    override: null,
  };
  const assessment = {
    ...assessExecution(facts),
    compliance: assessCompliance(facts, {
      setupRules: "Liquidity sweep, MSS, entry on the FVG",
      confluences: ["Liquidity Sweep", "FVG"],
    }),
  };
  return (
    <div className="mx-auto max-w-xl p-4">
      <div className="rounded-xl border border-[var(--tv-border)] bg-[var(--tv-plate-1)] p-3">
        <TradeExecution tradeId="demo" assessment={assessment} />
      </div>
    </div>
  );
}

function TradeHarness() {
  const params = new URLSearchParams(location.search);
  // `?plan` : le formulaire s'ouvre comme depuis la checklist, avec le plan figé.
  const [open, setOpen] = useState(() => {
    if (params.has("plan")) {
      handOff("trade", {
        symbol: "NQ",
        direction: "short",
        riskAmount: "250",
        intentPlan: "SHORT → 21 450 EQL · FVG 21 520",
        planned: { direction: "short", entry: 21520, stop: 21560, target: 21450, scenario: "A" },
      });
    }
    return true;
  });
  const [saved, setSaved] = useState<unknown>(null);
  const imported = params.has("broker");
  const existing = params.has("edit") || imported;
  const trade = existing
    ? {
        ...previewTrades()[0],
        screenshots: [],
        ...(imported
          ? {
              broker: "tradovate",
              quantity: 2,
              entryPrice: 20000,
              exitPrice: 20010,
              fees: 4,
              reviewPending: true,
            }
          : {}),
      }
    : null;
  return (
    <PageContainer>
      <Button onClick={() => setOpen(true)}>Open trade</Button>
      <pre data-trade-saved>{saved ? JSON.stringify(saved) : ""}</pre>
      {open && (
        <TradeModal
          trade={trade}
          onClose={() => setOpen(false)}
          onSave={(trade, meta) => {
            setSaved({ trade, meta });
            setOpen(false);
          }}
        />
      )}
    </PageContainer>
  );
}
function ControlHarness() {
  const [time, setTime] = useState("09:30");
  const [date, setDate] = useState("2026-10-17");
  const [value, setValue] = useState("a");
  const [days, setDays] = useState<string[]>([]);
  const [range, setRange] = useState<RangeValue<"all" | "7d">>({ kind: "preset", preset: "all" });
  return (
    <PageContainer className="max-w-md space-y-4">
      <Field label="Name">
        <Input aria-label="Name" />
      </Field>
      <Field label="Time">
        <TimeField value={time} onChange={setTime} aria-label="Time" doneLabel="Done" />
      </Field>
      <Field label="Date">
        <DateField value={date} onChange={setDate} aria-label="Date" />
      </Field>
      <SelectPicker
        label="Strategy"
        variant="field"
        value={value}
        onChange={setValue}
        options={Array.from({ length: 12 }, (_, i) => ({
          value: String.fromCharCode(97 + i),
          label: `Strategy ${i + 1}`,
        }))}
      />
      <MultiPicker
        label="Days"
        values={days}
        onChange={setDays}
        options={[
          { value: "mon", label: "Monday" },
          { value: "tue", label: "Tuesday" },
        ]}
        allLabel="All"
      />
      <RangePicker
        customLabel="Custom"
        fromLabel="From"
        toLabel="To"
        applyLabel="Apply"
        label="Period"
        value={range}
        onChange={setRange}
        presets={[
          { value: "all", label: "All" },
          { value: "7d", label: "7 days" },
        ]}
      />
      <output data-control-values className="tv-prose">
        {JSON.stringify({ time, date, value, days, range })}
      </output>
    </PageContainer>
  );
}
function IconHarness() {
  return (
    <PageContainer>
      <div className="grid grid-cols-3 gap-3 sm:grid-cols-7">
        {Object.entries(PAGE_META).map(([key, item]) => {
          const Icon = item.icon;
          return (
            <div key={key} className="glass flex flex-col items-center gap-3 rounded-xl p-4">
              <Icon className="h-7 w-7 text-slate-300" />
              <span className="tv-prose text-slate-500">{key}</span>
            </div>
          );
        })}
      </div>
    </PageContainer>
  );
}

function MistakeMapHarness({ trades }: { trades: Trade[] }) {
  const report = useMemo(() => computeBehavioral(trades), [trades]);
  return (
    <div className="mx-auto max-w-5xl p-4">
      <MistakeMap trades={trades} report={report} tipDe={(m) => m} />
    </div>
  );
}

function MissedHarness() {
  const [open, setOpen] = useState(true);
  const [saved, setSaved] = useState<unknown>(null);
  return (
    <PageContainer>
      <Button onClick={() => setOpen(true)}>Open missed setup</Button>
      <pre data-missed-saved>{saved ? JSON.stringify(saved) : ""}</pre>
      {open && (
        <MissedEditor
          value={{
            id: "preview-missed",
            date: "2026-10-17",
            symbol: "",
            estimatedR: 0,
            reasonNotTaken: "",
            whatHappened: "",
            lessonLearned: "",
            nextTimePlan: "",
            screenshots: [],
          }}
          onClose={() => setOpen(false)}
          onSave={(value) => {
            setSaved(value);
            setOpen(false);
          }}
        />
      )}
    </PageContainer>
  );
}

/* Plateformes connectées : `&state=connected` montre un appairage actif avec
   positions et relevés d'EXEMPLE (banc uniquement), sinon l'état initial. */
function PlatformsHarness() {
  const connected = new URLSearchParams(location.search).get("state") === "connected";
  const now = Date.now();
  const iso = (msAgo: number) => new Date(now - msAgo).toISOString();
  return (
    <div className="mx-auto max-w-3xl p-4">
      <ConnectedPlatforms
        preview={{
          extension: {
            installed: connected,
            version: "0.2.0",
            paired: connected,
            accountId: "bt",
            sites: connected ? ["app.example-replay.com"] : [],
          },
          accounts: connected ? [{ id: "bt", name: "Backtests", type: "backtest" }] : [],
          summary: {
            connections: connected
              ? [
                  {
                    id: "c1",
                    accountId: "bt",
                    pairedAt: iso(3_600_000),
                    lastSeenAt: iso(40_000),
                    tokenExpiresAt: new Date(now + 30 * 864e5).toISOString(),
                    extensionVersion: "0.1.0",
                    createdAt: iso(3_600_000),
                  },
                ]
              : [],
            open: connected
              ? [
                  {
                    id: "p1",
                    platform: "app.example-replay.com",
                    symbol: "NQ",
                    direction: "long",
                    openQuantity: 2,
                    avgEntryPrice: 12002,
                    openedAt: "2023-03-14T13:31:00.000Z",
                    sourceTimezone: "America/New_York",
                    updatedAt: iso(40_000),
                  },
                ]
              : [],
            importedTrades: connected ? 12 : 0,
            events: connected
              ? [
                  {
                    id: "e1",
                    receivedAt: iso(40_000),
                    status: "accepted",
                    symbol: "NQ",
                    positionStatus: "open",
                    revision: 3,
                  },
                  {
                    id: "e2",
                    receivedAt: iso(300_000),
                    status: "accepted",
                    symbol: "MES",
                    positionStatus: "closed",
                    revision: 5,
                  },
                  {
                    id: "e3",
                    receivedAt: iso(320_000),
                    status: "duplicate",
                    symbol: "MES",
                    positionStatus: "closed",
                    revision: 5,
                  },
                ]
              : [],
          },
        }}
      />
    </div>
  );
}

/* La dictée en grains, rejouée dans le vrai compositeur de Jarvis : une prise
   simulée (mots toutes les 280 ms, puis arrêt), pour régler le monticule sans
   micro. Diagnostic du banc uniquement. */
function VoiceMoundHarness() {
  const [question, setQuestion] = useState("");
  const [listening, setListening] = useState(false);
  const [heard, setHeard] = useState("");
  const [closing, setClosing] = useState(false);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearInterval(timer.current);
    },
    [],
  );
  const take = () => {
    if (listening) return;
    const words =
      "Pourquoi je perds plus souvent le vendredi après une série gagnante sur le Nasdaq".split(
        " ",
      );
    let i = 0;
    setListening(true);
    setHeard("");
    timer.current = setInterval(() => {
      i += 1;
      setHeard(words.slice(0, i).join(" "));
      if (i >= words.length && timer.current) {
        clearInterval(timer.current);
        setClosing(true);
        setTimeout(() => {
          setQuestion(words.join(" "));
          setClosing(false);
          setListening(false);
          setHeard("");
        }, 900);
      }
    }, 280);
  };
  return (
    <div className="max-w-[720px]">
      <Composer
        value={question}
        onChange={setQuestion}
        onSubmit={() => setQuestion("")}
        listening={listening}
        heard={heard}
        closing={closing}
        onMic={take}
        micAvailable
      />
    </div>
  );
}

/* La réponse de Jarvis qui s'écrit et se décode, rejouable d'un clic.
   Diagnostic du banc uniquement. */
const TYPED_SAMPLE = `**Ton vendredi te coûte cher.** Sur les 40 derniers trades, le vendredi après-midi pèse -1 240 $ (n = 11).

- Win rate le vendredi : 36 % contre 58 % les autres jours.
- Trois des quatre plus grosses pertes arrivent après 15 h.

Garde le vendredi pour la revue de la semaine, pas pour chasser un dernier setup.`;

function TypedAnswerHarness() {
  const [run, setRun] = useState(0);
  return (
    <div className="jarvis-thread max-w-[720px] space-y-3">
      <button type="button" className="btn-ghost btn-sm" onClick={() => setRun((n) => n + 1)}>
        Rejouer l'écriture
      </button>
      <TypedAnswer key={run} content={TYPED_SAMPLE} />
    </div>
  );
}

function ParticlesHarness() {
  const stats = regionStats([], Date.now());
  const equityData = [
    { date: "2026-01-01", equity: 0 },
    { date: "2026-01-05", equity: 1200 },
    { date: "2026-01-10", equity: -400 },
    { date: "2026-01-15", equity: 2100 },
    { date: "2026-01-20", equity: 3400 },
  ];
  return (
    <PageContainer className="max-w-[1200px] space-y-6">
      <div className="flex items-center gap-2">
        <BrandWord className="text-white" />
      </div>
      <VoiceMoundHarness />
      <TypedAnswerHarness />
      <KpiGrid>
        <Kpi label="Trades" value="128" />
        <Kpi label="Win rate" value="54%" />
        <Kpi label="P&L" value="+$3,400" />
        <Kpi label="Expectancy" value="+0.42R" />
      </KpiGrid>
      <div className="h-[260px]">
        <EquityChart data={equityData} />
      </div>
      {/* Les modules en particules : globe, courbe, colonnes. */}
      <div className="h-[420px]">
        <ParticleGlobe
          cities={stats.map((r) => ({ id: r.currency, lat: r.lat, lon: r.lon, weight: 0.6 }))}
          links={[
            { from: "USD", to: "EUR", value: 0.9 },
            { from: "EUR", to: "JPY", value: 0.6 },
            { from: "GBP", to: "USD", value: 0.7 },
          ]}
          className="relative h-full w-full"
        />
      </div>
      <div className="h-[360px]">
        <ParticleEquityCurve
          values={[100, 104, 101, 108, 112, 106, 99, 103, 111, 118, 115, 121]}
          className="relative h-full w-full"
        />
      </div>
      <div className="h-[320px]">
        <ParticleAnalytics values={[3, 5, 2, 7, 4, 6, 8, 5]} className="relative h-full w-full" />
      </div>
      <div className="h-[260px]">
        <ParticleAgent state="idle" />
      </div>
      <div className="text-sm text-slate-400">
        <RollingFigure value="$3,400" />
      </div>
    </PageContainer>
  );
}

/* L'intro TradeVault, retenue à l'écran tant que ce banc est ouvert : on règle le
   symbole 3D et la barre sans recharger l'application. */
function IntroHarness() {
  useLayoutEffect(() => holdTradeVaultIntro("intro"), []);
  return <TradeVaultIntro />;
}
