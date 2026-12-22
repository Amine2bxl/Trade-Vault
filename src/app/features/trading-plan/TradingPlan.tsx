import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Map,
  Compass,
  ShieldAlert,
  Layers,
  Ban,
  SunMedium,
  Plus,
  Trash2,
  Check,
  Loader2,
  X,
  Scale,
  ChevronRight,
  Sparkles,
} from "@/shared/ui/icons";
import type { TKey } from "@/app/i18n/translations";
import { useAuth } from "@/app/contexts/AuthContext";
import { useT } from "@/app/i18n/LanguageContext";
import {
  Button,
  Disclosure,
  PageContainer,
  PageToolbar,
  SubNav,
  Textarea,
  type SubNavItem,
} from "@/shared/ui";
import { cn } from "@/shared/ui/cn";
import type { Page, Trade } from "@/app/types";
import Goals from "@/app/features/goals/Goals";
import {
  EMPTY_PLAN,
  applyStarterPlan,
  loadTradingPlan,
  planCompletion,
  planSectionCompletion,
  saveTradingPlan,
  type PlanSetup,
  type TradingPlanData,
} from "@/app/trading/tradingPlan";
import TradingRulesSection from "./TradingRulesSection";
import "./tradingplan.css";
import { loadOnboarding, saveMonthlyTarget } from "@/app/store";
import { usePageActions } from "@/app/contexts/PageActionsContext";
import { useLiveTable } from "@/app/hooks/useLiveTable";
import { createAutosaveGuard } from "@/app/utils/autosaveGuard";

// Trading Plan — the trader's written constitution. Every field autosaves
// (debounced) to profiles.trading_plan; the completion ring fills as the
// plan takes shape. Copy is inline fr/en like Goals.tsx.

/** Les six parties du plan — l'ordre des onglets. */
const PARTIES = ["mission", "risk", "setups", "limits", "routine", "rules"] as const;
type PartieId = (typeof PARTIES)[number];
const PARTIE_KEY = "tv.planSection";

export default function TradingPlan({
  setPage,
  trades,
}: {
  setPage: (p: Page) => void;
  trades: Trade[];
}) {
  const { user } = useAuth();
  const { t } = useT();
  const MAX_SETUPS = 5;

  const [plan, setPlan] = useState<TradingPlanData>(EMPTY_PLAN);
  const [loading, setLoading] = useState(true);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">("idle");
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadedRef = useRef(false);

  useEffect(() => {
    /* PAS D'UTILISATEUR = RIEN À CHARGER, DONC PLUS RIEN À ATTENDRE.
       Le retour anticipé laissait `loading` à `true` pour toujours : la page
       restait sur son rond qui tourne au lieu de rendre un plan vide. Le shell
       garantit un utilisateur en production, mais une page ne doit pas
       dépendre d'une garantie qu'elle ne vérifie pas. */
    if (!user) {
      setLoading(false);
      return;
    }
    let active = true;
    loadTradingPlan(user.id)
      .then((p) => {
        if (!active) return;
        setPlan(p);
        loadedRef.current = true;
      })
      .catch((e) => console.error("Failed to load trading plan", e))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [user?.id]);

  /* MODIFICATION EN ATTENTE. Entre la frappe et la fin de l'enregistrement
     débouncé, ce qui arrive d'un autre appareil (ou l'écho d'une sauvegarde
     plus ancienne) ne doit pas effacer ce que le trader vient de taper : la
     sauvegarde locale partira, et c'est elle qui gagnera. Un enregistrement
     ÉCHOUÉ (hors réseau) laisse la saisie en attente : au retour du réseau,
     elle est renvoyée, jamais remplacée par la version serveur. */
  const planGuard = useRef(createAutosaveGuard()).current;
  const pendingPlanRef = useRef<TradingPlanData | null>(null);
  const savePlanNow = useCallback(
    (uid: string, data: TradingPlanData, seq: number) => {
      saveTradingPlan(uid, data)
        .then(() => {
          planGuard.settle(seq, true);
          setSaveState("saved");
          setTimeout(() => setSaveState("idle"), 1600);
        })
        .catch((e) => {
          planGuard.settle(seq, false);
          console.error("Failed to save trading plan", e);
          setSaveState("idle");
        });
    },
    [planGuard],
  );

  // Debounced autosave — only after the initial load, never for it.
  const update = useCallback(
    (patch: Partial<TradingPlanData> | ((p: TradingPlanData) => TradingPlanData)) => {
      setPlan((prev) => {
        const next = typeof patch === "function" ? patch(prev) : { ...prev, ...patch };
        if (user && loadedRef.current) {
          setSaveState("saving");
          pendingPlanRef.current = next;
          const seq = planGuard.begin();
          if (saveTimer.current) clearTimeout(saveTimer.current);
          saveTimer.current = setTimeout(() => savePlanNow(user.id, next, seq), 800);
        }
        return next;
      });
    },
    [user, planGuard, savePlanNow],
  );

  /* L'OBJECTIF MENSUEL vit sur le profil (`onboarding_monthly_target`), pas
     dans le plan : c'est lui que lit le copilote du tableau de bord. Le plan
     le montre et le règle, sans en faire une deuxième copie. */
  const [monthly, setMonthly] = useState("");
  const monthlyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const monthlyGuard = useRef(createAutosaveGuard()).current;
  const pendingMonthlyRef = useRef<string | null>(null);
  const saveMonthlyNow = useCallback(
    (uid: string, v: string, seq: number) => {
      const n = Number.parseFloat(v.replace(",", "."));
      saveMonthlyTarget(uid, Number.isFinite(n) && n > 0 ? n : null)
        .then(() => {
          monthlyGuard.settle(seq, true);
          setSaveState("saved");
          setTimeout(() => setSaveState("idle"), 1600);
        })
        .catch((e) => {
          monthlyGuard.settle(seq, false);
          console.error("Failed to save monthly target", e);
          setSaveState("idle");
        });
    },
    [monthlyGuard],
  );

  /* Plan ou objectif changés sur un autre appareil : appliqués ici, sauf si une
     modification locale attend encore son enregistrement. Celle qui avait
     échoué (hors réseau) est renvoyée à cette occasion — c'est aussi ce qui
     arrive au rattrapage, quand le réseau revient. */
  useLiveTable("profiles", () => {
    if (!user) return;
    if (planGuard.isDirty()) {
      if (planGuard.hasFailed() && pendingPlanRef.current) {
        savePlanNow(user.id, pendingPlanRef.current, planGuard.begin());
      }
    } else {
      loadTradingPlan(user.id)
        .then((p) => {
          if (!planGuard.isDirty()) setPlan(p);
        })
        .catch(() => {});
    }
    if (monthlyGuard.isDirty()) {
      if (monthlyGuard.hasFailed() && pendingMonthlyRef.current !== null) {
        saveMonthlyNow(user.id, pendingMonthlyRef.current, monthlyGuard.begin());
      }
    } else {
      loadOnboarding(user.id)
        .then((o) => {
          if (!monthlyGuard.isDirty()) setMonthly(o.monthlyTarget ? String(o.monthlyTarget) : "");
        })
        .catch(() => {});
    }
  });
  useEffect(() => {
    if (!user) return;
    let active = true;
    loadOnboarding(user.id)
      .then((o) => active && setMonthly(o.monthlyTarget ? String(o.monthlyTarget) : ""))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user?.id]);
  const updateMonthly = useCallback(
    (v: string) => {
      setMonthly(v);
      if (!user) return;
      setSaveState("saving");
      pendingMonthlyRef.current = v;
      const seq = monthlyGuard.begin();
      if (monthlyTimer.current) clearTimeout(monthlyTimer.current);
      monthlyTimer.current = setTimeout(() => saveMonthlyNow(user.id, v, seq), 800);
    },
    [user, monthlyGuard, saveMonthlyNow],
  );

  const completion = useMemo(() => planCompletion(plan), [plan]);

  usePageActions(
    useMemo(
      () => <CompletionRing value={completion} label={t("tplan.complete")} />,

      [completion, t],
    ),
  );

  /* ── LA PARTIE OUVERTE ────────────────────────────────────────────────
     Le plan se lisait d'un seul rouleau : six sections `glass-strong` ouvertes
     en même temps, soit quatre écrans de formulaire sur un téléphone, dont le
     trader ne modifie qu'une partie à la fois. Une partie à la fois, donc, et
     son nom écrit dans la barre — il sait où il est, et ce qu'il peut changer
     ici tient dans un écran.

     Le choix survit au changement de page : rouvrir le plan pour finir « Mes
     setups » ne doit pas rendre la main sur « Mission ». */
  // Ouverts d'emblée en très large (2xl), où ils ont leur colonne (D-028).
  const [showGoals, setShowGoals] = useState(() => {
    try {
      return window.matchMedia("(min-width: 1536px)").matches;
    } catch {
      return false;
    }
  });
  const [partie, setPartie] = useState<PartieId>(() => {
    try {
      const v = localStorage.getItem(PARTIE_KEY);
      return PARTIES.some((x) => x === v) ? (v as PartieId) : "mission";
    } catch {
      return "mission";
    }
  });
  const ouvrirPartie = useCallback((id: PartieId) => {
    setPartie(id);
    try {
      localStorage.setItem(PARTIE_KEY, id);
    } catch {
      /* navigation privée : la partie ne se mémorise pas, tout marche quand même */
    }
  }, []);

  /* Chaque onglet porte CE QU'IL LUI RESTE À REMPLIR. Sans ce compte, ouvrir
     les six parties était le seul moyen de savoir laquelle est incomplète. */
  const restes = useMemo(() => planSectionCompletion(plan), [plan]);
  const onglets = useMemo<readonly SubNavItem<PartieId>[]>(
    () => [
      {
        id: "mission",
        label: t("tplan.mission"),
        icon: <Compass className="hidden h-3.5 w-3.5 sm:block" />,
        count: restes.mission[1] - restes.mission[0] || undefined,
      },
      {
        id: "risk",
        label: t("tplan.risk"),
        icon: <ShieldAlert className="hidden h-3.5 w-3.5 sm:block" />,
        count: restes.risk[1] - restes.risk[0] || undefined,
      },
      {
        id: "setups",
        label: t("tplan.setups"),
        icon: <Layers className="hidden h-3.5 w-3.5 sm:block" />,
        count: restes.setups[1] - restes.setups[0] || undefined,
      },
      {
        id: "limits",
        label: t("tplan.limits"),
        icon: <Ban className="hidden h-3.5 w-3.5 sm:block" />,
        count: restes.limits[1] - restes.limits[0] || undefined,
      },
      {
        id: "routine",
        label: t("tplan.routine"),
        icon: <SunMedium className="hidden h-3.5 w-3.5 sm:block" />,
        count: restes.routine[1] - restes.routine[0] || undefined,
      },
      {
        id: "rules",
        label: t("tplan.rules"),
        icon: <Scale className="hidden h-3.5 w-3.5 sm:block" />,
      },
    ],
    [restes, t],
  );

  /* La première partie qui attend encore une réponse : le seul bouton dont
     un plan incomplet a besoin. */
  const nextPartie = PARTIES.find((p) => p !== "rules" && restes[p][1] > restes[p][0]) ?? null;
  /* L'essentiel du plan, toujours lisible sans ouvrir les six onglets :
     chaque chiffre mène directement à la partie qui le règle. */
  const essentiel: { label: TKey; value: string; partie: PartieId }[] = [
    {
      label: "tplan.maxRiskTrade",
      value: plan.risk.maxRiskPerTradePct ? `${plan.risk.maxRiskPerTradePct}%` : "—",
      partie: "risk",
    },
    {
      label: "tplan.maxDailyLoss",
      value: plan.risk.maxDailyLossPct ? `${plan.risk.maxDailyLossPct}%` : "—",
      partie: "risk",
    },
    {
      label: "tplan.minimumRR",
      value: plan.risk.minRR ? `${plan.risk.minRR}R` : "—",
      partie: "risk",
    },
    {
      label: "tplan.maxTradesDay",
      value: plan.limits.maxTradesPerDay || "—",
      partie: "limits",
    },
    {
      label: "tplan.mySetups",
      value: `${plan.setups.length}/${MAX_SETUPS}`,
      partie: "setups",
    },
  ];
  /* Les marchés du plan de départ : les symboles réels du journal, les plus
     fréquents d'abord. Le plan reste ancré sur ce que le trader trade vraiment. */
  const marketSeeds = useMemo(() => {
    // `Map` est l'icône importée plus haut : un objet simple porte le compte.
    const counts: Record<string, number> = {};
    trades.forEach((tr) => {
      const sym = tr.symbol?.trim().toUpperCase();
      if (sym) counts[sym] = (counts[sym] ?? 0) + 1;
    });
    return Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([sym]) => sym);
  }, [trades]);

  /* Le bouton du plan vierge : tout ce qui est vide se remplit d'un coup.
     Sans setup écrit, on ouvre la partie Setups — c'est le seul champ qui
     reste à nommer.
   */
  const applyStarter = () => {
    update((p) =>
      applyStarterPlan(
        p,
        {
          mission: t("tplan.starterMission"),
          session: t("tplan.starterSession"),
          preMarket: t("tplan.starterPre"),
          postMarket: t("tplan.starterPost"),
          weekly: t("tplan.starterWeekly"),
        },
        marketSeeds,
      ),
    );
    if (plan.setups.length === 0) ouvrirPartie("setups");
  };

  if (loading) {
    return (
      <PageContainer>
        <div className="glass rounded-3xl p-10 flex justify-center">
          <Loader2 className="w-6 h-6 text-white/70 animate-spin" />
        </div>
      </PageContainer>
    );
  }

  return (
    /* Colonne de lecture de 1000 px, ALIGNÉE À GAUCHE sous le titre : un
       `max-w` posé sur le conteneur le centrait, et le plan flottait décalé
       de 140 px par rapport à l'en-tête et aux onglets. En très large (2xl),
       les objectifs prennent la colonne de droite au lieu de passer dessous
       (D-028). */
    <PageContainer className="space-y-5 2xl:grid 2xl:grid-cols-[minmax(0,1000px)_minmax(0,1fr)] 2xl:items-start 2xl:gap-6 2xl:space-y-0">
      <div className="min-w-0 max-w-[1000px] space-y-5">
        {/* ══ LA BARRE DU PLAN ═════════════════════════════════════════════
          Les six parties à gauche, l'état d'enregistrement à droite. Elle est
          collante : on passe de « Risque » à « Setups » depuis n'importe quel
          point du formulaire, sans remonter. */}
        <PageToolbar actions={<EtatSauvegarde etat={saveState} />}>
          <SubNav
            items={onglets}
            value={partie}
            onChange={ouvrirPartie}
            ariaLabel={t("tplan.planSections")}
          />
        </PageToolbar>

        {/* ══ LE PLAN EN UN COUP D'ŒIL — les chiffres qui agissent ailleurs, et
          les pages où ils agissent. Un clic mène à la partie qui les règle,
          un clic sur une page ouvre la page. Rien d'autre à lire. ══ */}
        <div className="glass dash-arrive space-y-2.5 rounded-2xl px-3 py-3 md:px-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="tv-label mr-1 text-slate-500">{t("tplan.usedIn")}</span>
              {(
                [
                  ["space.tab.checklist", "checklist"],
                  ["nav.journal", "journal"],
                  ["nav.dashboard", "dashboard"],
                ] as [TKey, Page][]
              ).map(([key, target]) => (
                <button
                  key={target}
                  type="button"
                  onClick={() => setPage(target)}
                  className="tvplan-link"
                >
                  {t(key)}
                  <ChevronRight className="h-3 w-3" aria-hidden />
                </button>
              ))}
            </div>
            {nextPartie && (
              <Button size="sm" onClick={applyStarter} className="shrink-0">
                <Sparkles className="h-3.5 w-3.5" aria-hidden />
                {t("tplan.applyStarter")}
              </Button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-5">
            {essentiel.map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => ouvrirPartie(item.partie)}
                className="tvplan-kpi"
              >
                <span className="tv-label block max-w-full truncate text-slate-500">
                  {t(item.label)}
                </span>
                <span
                  className={cn(
                    "tv-figure block text-base",
                    item.value === "—" ? "text-slate-500" : "text-white",
                  )}
                >
                  {item.value}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* ── Mission & terrain ── */}
        {partie === "mission" && (
          <Section icon={Compass} title={t("tplan.mission")}>
            <Field label={t("tplan.myMissionReRead")}>
              <Textarea
                value={plan.mission}
                onChange={(e) => update({ mission: e.target.value })}
                placeholder={t("tplan.eGBecomeConsistent")}
                rows={3}
                className={inputCls}
              />
            </Field>
            <div className="grid gap-3 md:grid-cols-2">
              <Field label={t("tplan.marketsTraded")}>
                <MarketChips
                  markets={plan.markets}
                  onChange={(m) => update({ markets: m })}
                  placeholder={t("tplan.nqEurusdEnter")}
                />
              </Field>
              <Field label={t("tplan.tradingWindow")}>
                <input
                  value={plan.sessions}
                  onChange={(e) => update({ sessions: e.target.value })}
                  placeholder={t("tplan.eG930")}
                  className={inputCls}
                />
              </Field>
            </div>
          </Section>
        )}

        {/* ── Risk management ── */}
        {partie === "risk" && (
          <Section icon={ShieldAlert} title={t("tplan.risk")}>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
              <NumField
                label={t("tplan.maxRiskTrade")}
                unit="%"
                value={plan.risk.maxRiskPerTradePct}
                onChange={(v) =>
                  update((p) => ({ ...p, risk: { ...p.risk, maxRiskPerTradePct: v } }))
                }
                placeholder="1"
              />
              <NumField
                label={t("tplan.maxDailyLoss")}
                unit="%"
                value={plan.risk.maxDailyLossPct}
                onChange={(v) => update((p) => ({ ...p, risk: { ...p.risk, maxDailyLossPct: v } }))}
                placeholder="3"
              />
              <NumField
                label={t("tplan.maxWeeklyLoss")}
                unit="%"
                value={plan.risk.maxWeeklyLossPct}
                onChange={(v) =>
                  update((p) => ({ ...p, risk: { ...p.risk, maxWeeklyLossPct: v } }))
                }
                placeholder="6"
              />
              <NumField
                label={t("tplan.minimumRR")}
                unit="R"
                value={plan.risk.minRR}
                onChange={(v) => update((p) => ({ ...p, risk: { ...p.risk, minRR: v } }))}
                placeholder="2"
              />
              {/* L'objectif du mois vit sur le profil (lu par le Dashboard) :
                il se règle ici, au même titre que le risque. */}
              <NumField
                label={t("tplan.monthlyTarget")}
                unit="%"
                value={monthly}
                onChange={updateMonthly}
                placeholder="4"
              />
            </div>
            <RiskScale risk={plan.risk} />
          </Section>
        )}

        {/* ── Setups ── */}
        {partie === "setups" && (
          <Section
            icon={Layers}
            title={t("tplan.mySetups")}
            action={
              <span
                className="flex shrink-0 items-center gap-1.5"
                role="img"
                aria-label={`${plan.setups.length}/${MAX_SETUPS}`}
              >
                {Array.from({ length: MAX_SETUPS }).map((_, i) => (
                  <span
                    key={i}
                    className="tvplan-slot"
                    data-on={i < plan.setups.length ? "" : undefined}
                  />
                ))}
                <span className="tv-figure tv-figure-secondary pl-1 text-xs text-slate-400">
                  {plan.setups.length}/{MAX_SETUPS}
                </span>
              </span>
            }
          >
            <div className="space-y-3">
              {plan.setups.length === 0 && (
                <div className="rounded-2xl border border-dashed border-white/[0.1] px-4 py-6 text-center text-xs text-slate-500">
                  {t("tplan.noSetupDefinedYet")}
                </div>
              )}

              {plan.setups.map((s, i) => (
                <SetupCard
                  key={s.id}
                  setup={s}
                  index={i}
                  onChange={(next) =>
                    update((p) => ({
                      ...p,
                      setups: p.setups.map((x) => (x.id === next.id ? next : x)),
                    }))
                  }
                  onDelete={() =>
                    update((p) => ({ ...p, setups: p.setups.filter((x) => x.id !== s.id) }))
                  }
                />
              ))}

              {plan.setups.length < MAX_SETUPS && (
                <button
                  onClick={() =>
                    update((p) => ({
                      ...p,
                      setups: [
                        ...p.setups,
                        { id: crypto.randomUUID(), name: "", rules: "", invalidation: "" },
                      ],
                    }))
                  }
                  className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--tv-border-accent)] text-sm font-semibold text-[var(--tv-highlight)] transition hover:bg-[rgb(var(--tv-accent-rgb)/0.07)]"
                >
                  <Plus className="h-4 w-4" /> {t("tplan.addASetup")}
                </button>
              )}
            </div>
          </Section>
        )}

        {/* ── Limits & discipline ── */}
        {partie === "limits" && (
          <Section icon={Ban} title={t("tplan.limits")}>
            <div className="mb-3 grid grid-cols-2 gap-3">
              <NumField
                label={t("tplan.maxTradesDay")}
                unit=""
                value={plan.limits.maxTradesPerDay}
                onChange={(v) =>
                  update((p) => ({ ...p, limits: { ...p.limits, maxTradesPerDay: v } }))
                }
                placeholder="3"
              />
              <NumField
                label={t("tplan.stopAfterXLosses")}
                unit=""
                value={plan.limits.stopAfterLosses}
                onChange={(v) =>
                  update((p) => ({ ...p, limits: { ...p.limits, stopAfterLosses: v } }))
                }
                placeholder="2"
              />
            </div>
            <div className="grid gap-2.5 md:grid-cols-2">
              <Toggle
                checked={plan.limits.noNews}
                onChange={(v) => update((p) => ({ ...p, limits: { ...p.limits, noNews: v } }))}
                label={t("tplan.noTradingDuringHigh")}
              />
              <Toggle
                checked={plan.limits.noRevenge}
                onChange={(v) => update((p) => ({ ...p, limits: { ...p.limits, noRevenge: v } }))}
                label={t("tplan.noRevengeTradingEver")}
              />
            </div>
          </Section>
        )}

        {/* ── Routine ── */}
        {partie === "routine" && (
          <Section icon={SunMedium} title={t("tplan.routine")}>
            <div className="grid gap-3 md:grid-cols-3">
              <Field label={t("tplan.preMarket")}>
                <Textarea
                  value={plan.routine.preMarket}
                  onChange={(e) =>
                    update((p) => ({ ...p, routine: { ...p.routine, preMarket: e.target.value } }))
                  }
                  placeholder={t("tplan.checklistKeyLevelsNews")}
                  rows={4}
                  className={inputCls}
                />
              </Field>
              <Field label={t("tplan.postMarket")}>
                <Textarea
                  value={plan.routine.postMarket}
                  onChange={(e) =>
                    update((p) => ({ ...p, routine: { ...p.routine, postMarket: e.target.value } }))
                  }
                  placeholder={t("tplan.journalScreenshotsGrade10")}
                  rows={4}
                  className={inputCls}
                />
              </Field>
              <Field label={t("tplan.weekly")}>
                <Textarea
                  value={plan.routine.weekly}
                  onChange={(e) =>
                    update((p) => ({ ...p, routine: { ...p.routine, weekly: e.target.value } }))
                  }
                  placeholder={t("tplan.tradeReviewStatsLessons")}
                  rows={4}
                  className={inputCls}
                />
              </Field>
            </div>
          </Section>
        )}

        {/* ── Anti-bias rules engine (checked live on every trade save) ── */}
        {partie === "rules" && (
          <div className="animate-fade-in-up">
            <TradingRulesSection />
          </div>
        )}
      </div>

      {/* ── LES OBJECTIFS (D-027) — sous le plan, repliés par défaut pour ne
          pas noyer le plan dans les détails ; en très large, à sa droite et
          ouverts. L'ancienne adresse `/goals` mène ici, à cette ancre. */}
      <section
        id="goals"
        className="scroll-mt-24 border-t border-[var(--tv-border)] pt-5 2xl:border-t-0 2xl:pt-0"
      >
        <Disclosure title={t("merged.goals")} open={showGoals} onChange={setShowGoals}>
          <Goals trades={trades} embedded />
        </Disclosure>
      </section>
    </PageContainer>
  );
}

/**
 * L'ÉTAT D'ENREGISTREMENT — dans la barre, à droite, à hauteur constante.
 *
 * Il vivait dans une bande de 16px au-dessus du premier bloc, alignée à
 * droite, et cette bande existait même quand il n'y avait rien à dire : une
 * ligne vide en tête de page, en permanence. Ici il occupe une place qui
 * existe déjà.
 */
function EtatSauvegarde({ etat }: { etat: "idle" | "saving" | "saved" }) {
  const { t } = useT();
  if (etat === "idle") return null;
  return (
    <span
      className={cn(
        "tv-label flex items-center gap-1 pr-1 whitespace-nowrap",
        etat === "saved" ? "text-emerald-400" : "text-slate-500",
      )}
      role="status"
    >
      {etat === "saved" ? (
        <>
          <Check className="h-3 w-3" />
          <span className="hidden sm:inline">{t("tplan.saved")}</span>
        </>
      ) : (
        <>
          <Loader2 className="h-3 w-3 animate-spin" />
          <span className="hidden sm:inline">{t("tplan.saving")}</span>
        </>
      )}
    </span>
  );
}

/* ───────────────────────── building blocks ───────────────────────── */

const inputCls =
  "w-full bg-white/[0.04] border border-white/[0.08] rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-white/20 transition-colors";

/**
 * UNE PARTIE DU PLAN.
 *
 * Elle portait `glass-strong` — la plaque de ce qui FLOTTE (modale, menu) — et
 * un décalage d'animation calculé sur son rang, hérité du temps où les six
 * s'empilaient. Une seule est rendue à la fois : le rang n'existe plus, et la
 * partie est une carte posée sur la page, pas une fenêtre par-dessus.
 *
 * La vignette d'icône passe de la surface d'accent pleine (`tv-accent-fill`,
 * réservée à ce qui AGIT) au liseré discret : un en-tête de section ne
 * déclenche rien.
 */
function Section({
  icon: Icon,
  title,
  action,
  children,
}: {
  icon: typeof Map;
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="glass animate-fade-in-up rounded-3xl p-3 md:p-4">
      <div className="mb-3 flex items-center gap-2.5">
        <span className="card-header-icon shrink-0">
          <Icon className="h-4 w-4" />
        </span>
        <h2 className="tv-title min-w-0 flex-1 truncate">{title}</h2>
        {action}
      </div>
      <div className="space-y-3">{children}</div>
    </div>
  );
}

/**
 * L'ÉCHELLE DU RISQUE — trois limites (trade, jour, semaine) à la même
 * échelle : d'un coup d'œil on voit que la perte du jour pèse trois fois le
 * risque d'un trade, et la semaine deux fois le jour. Rendue seulement quand
 * au moins une limite est chiffrée.
 */
function RiskScale({ risk }: { risk: TradingPlanData["risk"] }) {
  const { t } = useT();
  const rows = (
    [
      ["tplan.maxRiskTrade", risk.maxRiskPerTradePct],
      ["tplan.maxDailyLoss", risk.maxDailyLossPct],
      ["tplan.maxWeeklyLoss", risk.maxWeeklyLossPct],
    ] as [TKey, string][]
  )
    .map(([key, raw]) => ({ key, raw: raw.trim(), v: Number.parseFloat(raw.replace(",", ".")) }))
    .filter((r) => Number.isFinite(r.v) && r.v > 0);
  if (rows.length === 0) return null;
  const max = Math.max(...rows.map((r) => r.v));
  return (
    <div className="space-y-1.5" aria-hidden>
      {rows.map((r) => (
        <div key={r.key} className="tvplan-bar-row">
          <span className="tv-label w-28 shrink-0 truncate text-slate-500">{t(r.key)}</span>
          <span className="tvplan-bar">
            <span className="tvplan-bar-fill" style={{ transform: `scaleX(${r.v / max})` }} />
          </span>
          <span className="tv-figure tv-figure-secondary w-10 shrink-0 text-right text-slate-300">
            {r.raw}%
          </span>
        </div>
      ))}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="tv-label block text-slate-500 mb-1.5">{label}</span>
      {children}
    </label>
  );
}

function NumField({
  label,
  unit,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  unit: string;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
}) {
  return (
    <label className="block">
      <span className="tv-label block text-slate-500 mb-1.5 truncate">{label}</span>
      <div className="relative">
        <input
          type="number"
          inputMode="decimal"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className={cn(inputCls, "tv-figure pr-8")}
        />
        {unit && (
          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-500 font-bold">
            {unit}
          </span>
        )}
      </div>
    </label>
  );
}

function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) {
  return (
    <button
      onClick={() => onChange(!checked)}
      role="switch"
      aria-checked={checked}
      className={cn(
        "flex items-center gap-3 rounded-xl px-3.5 py-3 border text-left transition",
        checked
          ? "bg-white/10 border-white/15"
          : "bg-white/[0.03] border-white/[0.07] hover:border-white/[0.14]",
      )}
    >
      <span
        className={cn(
          "w-9 h-5 rounded-full relative transition-colors shrink-0",
          checked ? "bg-white/10" : "bg-white/[0.1]",
        )}
      >
        <span
          className={cn(
            "absolute top-0.5 w-4 h-4 rounded-full bg-white transition",
            checked ? "left-[18px]" : "left-0.5",
          )}
        />
      </span>
      <span className={cn("text-xs font-medium", checked ? "text-white" : "text-slate-400")}>
        {label}
      </span>
    </button>
  );
}

function MarketChips({
  markets,
  onChange,
  placeholder,
}: {
  markets: string[];
  onChange: (m: string[]) => void;
  placeholder: string;
}) {
  const [draft, setDraft] = useState("");
  const commit = () => {
    const v = draft.trim().toUpperCase();
    if (v && !markets.includes(v)) onChange([...markets, v]);
    setDraft("");
  };
  return (
    <div className="flex flex-wrap items-center gap-1.5 bg-white/[0.04] border border-white/[0.08] rounded-xl px-2.5 py-2 focus-within:border-white/20 transition-colors">
      {markets.map((m) => (
        <span
          key={m}
          className="inline-flex items-center gap-1 rounded-lg bg-white/15 border border-white/12 px-2 py-0.5 text-[11px] font-bold text-white"
        >
          {m}
          <button
            onClick={() => onChange(markets.filter((x) => x !== m))}
            aria-label={`remove ${m}`}
            className="hover:text-white"
          >
            <X className="w-3 h-3" />
          </button>
        </span>
      ))}
      <input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === ",") {
            e.preventDefault();
            commit();
          } else if (e.key === "Backspace" && !draft && markets.length) {
            onChange(markets.slice(0, -1));
          }
        }}
        onBlur={commit}
        placeholder={markets.length === 0 ? placeholder : ""}
        className="flex-1 min-w-[90px] bg-transparent text-sm text-white placeholder:text-slate-600 focus:outline-none py-0.5"
      />
    </div>
  );
}

function SetupCard({
  setup,
  index,
  onChange,
  onDelete,
}: {
  setup: PlanSetup;
  index: number;
  onChange: (s: PlanSetup) => void;
  onDelete: () => void;
}) {
  const { t } = useT();
  return (
    <div className="rounded-2xl bg-white/[0.03] border border-white/[0.07] p-4 space-y-2.5">
      <div className="flex items-center gap-2.5">
        <span className="tv-num w-6 h-6 rounded-lg bg-white/15 text-white text-[11px] font-bold flex items-center justify-center shrink-0">
          {index + 1}
        </span>
        <input
          value={setup.name}
          onChange={(e) => onChange({ ...setup, name: e.target.value })}
          placeholder={t("tplan.setupNameEG")}
          className="flex-1 bg-transparent text-sm font-bold text-white placeholder:text-slate-600 focus:outline-none"
        />
        <button
          onClick={onDelete}
          aria-label={t("tplan.deleteSetup")}
          className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-600 hover:text-red-400 hover:bg-red-500/10 transition shrink-0"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>
      <div className="grid md:grid-cols-2 gap-2.5">
        <Textarea
          value={setup.rules}
          onChange={(e) => onChange({ ...setup, rules: e.target.value })}
          placeholder={t("tplan.entryConditionsConfluences")}
          rows={3}
          className={inputCls + " text-xs"}
        />
        <Textarea
          value={setup.invalidation}
          onChange={(e) => onChange({ ...setup, invalidation: e.target.value })}
          placeholder={t("tplan.invalidationWhenNotTo")}
          rows={3}
          className={inputCls + " text-xs"}
        />
      </div>
    </div>
  );
}

/**
 * LA JAUGE DE COMPLÉTION — horizontale, et non plus un anneau.
 *
 * L'anneau posait trois problèmes qu'une barre n'a pas :
 *   • sur 64px de diamètre, il fallait loger le pourcentage ET son libellé au
 *     centre, en 10 et 12px. On lisait mal les deux ;
 *   • un arc ne se compare pas d'un coup d'œil. Une longueur, si — c'est tout
 *     l'intérêt d'une jauge : voir « il m'en reste un quart » sans compter ;
 *   • il portait une pointe lumineuse en dur (`#a5f3fc`, un cyan de l'ancienne
 *     identité) qui ne suivait aucun thème.
 *
 * Le remplissage garde son dégradé — de l'accent vers le point clair — parce
 * qu'ici il porte une DIRECTION : la barre se lit de gauche à droite, et la
 * lumière l'accompagne. Le liseré de fin marque la tête de la progression sans
 * pastille rapportée.
 */
function CompletionRing({ value, label }: { value: number; label: string }) {
  const pct = Math.round(value * 100);
  return (
    <div className="animate-fade-in-up w-10 shrink-0 sm:w-44">
      <div className="mb-1.5 flex items-baseline justify-between gap-3">
        <span className="tv-label hidden text-slate-500 sm:inline">{label}</span>
        <span className="tv-figure text-sm leading-none text-white">{pct}%</span>
      </div>
      <div
        className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.07]"
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={label}
      >
        <div
          className="h-full rounded-full transition-[width] duration-200 ease-[cubic-bezier(0.33,1,0.68,1)]"
          style={{
            width: `${Math.max(value > 0 ? 4 : 0, pct)}%`,
            background: "var(--tv-accent)",
          }}
        />
      </div>
    </div>
  );
}
