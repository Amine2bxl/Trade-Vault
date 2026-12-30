import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Plus, Trash2, Check, Loader2, X, Sparkles } from "@/shared/ui/icons";
import type { TKey } from "@/app/i18n/translations";
import { useAuth } from "@/app/contexts/AuthContext";
import { useT } from "@/app/i18n/LanguageContext";
import { Disclosure, PageContainer, Textarea } from "@/shared/ui";
import { cn } from "@/shared/ui/cn";
import type { Trade } from "@/app/types";
import { planAfterRulesEdit } from "@/domain/planRules";
import type { TradingRule } from "@/domain/ruleCheck";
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

// Trading Plan - the trader's written constitution. Every field autosaves
// (debounced) to profiles.trading_plan; the completion ring fills as the
// plan takes shape. Copy is inline fr/en like Goals.tsx.

/** Les six parties du plan - l'ordre des onglets. */
const PARTIES = ["mission", "risk", "setups", "limits", "routine", "rules"] as const;
type PartieId = (typeof PARTIES)[number];

export default function TradingPlan({ trades }: { trades: Trade[] }) {
  const { user } = useAuth();
  const { t, lang } = useT();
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
      saveTradingPlan(uid, data, lang === "fr")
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
    [planGuard, lang],
  );

  // Debounced autosave - only after the initial load, never for it.
  const update = useCallback(
    (patch: Partial<TradingPlanData> | ((p: TradingPlanData) => TradingPlanData)) => {
      setPlan((prev) => {
        const next = typeof patch === "function" ? patch(prev) : { ...prev, ...patch };
        if (user && loadedRef.current) {
          setSaveState("saving");
          pendingPlanRef.current = next;
          const seq = planGuard.begin();
          if (saveTimer.current) clearTimeout(saveTimer.current);
          saveTimer.current = setTimeout(
            () => savePlanNow(user.id, pendingPlanRef.current ?? next, seq),
            800,
          );
        }
        return next;
      });
    },
    [user, planGuard, savePlanNow],
  );

  /* Une règle changée plus bas change la même limite ici, y compris dans une
     sauvegarde encore en attente : sinon elle remettrait l'ancienne valeur. */
  const syncLimits = useCallback((before: TradingRule[], after: TradingRule[]) => {
    if (pendingPlanRef.current) {
      pendingPlanRef.current = planAfterRulesEdit(pendingPlanRef.current, before, after);
    }
    setPlan((p) => planAfterRulesEdit(p, before, after));
  }, []);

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
     échoué (hors réseau) est renvoyée à cette occasion - c'est aussi ce qui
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
      () => (
        <>
          <EtatSauvegarde etat={saveState} />
          <CompletionRing value={completion} label={t("tplan.complete")} />
        </>
      ),
      [completion, saveState, t],
    ),
  );

  /* LES SIX PARTIES, L'UNE SOUS L'AUTRE (D-030) : aucun onglet à ouvrir. Un
     chiffre du résumé descend à la partie qui le règle. */
  const [showGoals, setShowGoals] = useState(false);
  const ouvrirPartie = useCallback((id: PartieId) => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document
      .getElementById(`plan-${id}`)
      ?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  }, []);
  const restes = useMemo(() => planSectionCompletion(plan), [plan]);

  /* La première partie qui attend encore une réponse : le seul bouton dont
     un plan incomplet a besoin. */
  const nextPartie = PARTIES.find((p) => p !== "rules" && restes[p][1] > restes[p][0]) ?? null;
  /* L'essentiel du plan, toujours lisible sans ouvrir les six onglets :
     chaque chiffre mène directement à la partie qui le règle. */
  const essentiel: { label: TKey; value: string; partie: PartieId }[] = [
    {
      label: "tplan.maxRiskTrade",
      value: plan.risk.maxRiskPerTradePct ? `${plan.risk.maxRiskPerTradePct}%` : "-",
      partie: "risk",
    },
    {
      label: "tplan.maxDailyLoss",
      value: plan.risk.maxDailyLossPct ? `${plan.risk.maxDailyLossPct}%` : "-",
      partie: "risk",
    },
    {
      label: "tplan.minimumRR",
      value: plan.risk.minRR ? `${plan.risk.minRR}R` : "-",
      partie: "risk",
    },
    {
      label: "tplan.maxTradesDay",
      value: plan.limits.maxTradesPerDay || "-",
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
     Sans setup écrit, on ouvre la partie Setups - c'est le seul champ qui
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

  /* Les chapitres du document, dans l'ordre de lecture. Le numéro est
     décoratif : le titre reste le seul repère. */
  const chapters: { id: PartieId | "goals"; num: string; label: string }[] = [
    { id: "mission", num: "01", label: t("tplan.mission") },
    { id: "risk", num: "02", label: t("tplan.risk") },
    { id: "setups", num: "03", label: t("tplan.mySetups") },
    { id: "limits", num: "04", label: t("tplan.limits") },
    { id: "routine", num: "05", label: t("tplan.routine") },
    { id: "rules", num: "06", label: t("rules.title") },
    { id: "goals", num: "07", label: t("merged.goals") },
  ];
  const allerA = (id: PartieId | "goals") => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document
      .getElementById(id === "goals" ? "goals" : `plan-${id}`)
      ?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  };

  return (
    /* UN DOCUMENT, PAS UN TABLEAU DE BORD : une seule colonne de lecture,
       des chapitres séparés par un filet, des champs qui ne sont que des
       lignes. Aucune carte, aucun encadré, aucune pastille arrondie. */
    <PageContainer className="tvplan">
      {/* ── EN-TÊTE DU DOCUMENT : l'essentiel en une ligne, et l'action du
             plan vierge s'il en manque un morceau. ── */}
      <div className="tvplan-overview">
        {nextPartie && (
          <button type="button" onClick={applyStarter} className="tvplan-starter">
            <Sparkles className="h-3.5 w-3.5" aria-hidden />
            {t("tplan.applyStarter")}
            <span aria-hidden>→</span>
          </button>
        )}
        <div className="tvplan-glance">
          {essentiel.map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={() => ouvrirPartie(item.partie)}
              className="tvplan-glancen"
            >
              <span className="tvplan-glancelabel">{t(item.label)}</span>
              <span className={cn("tvplan-glanceval tv-figure", item.value === "-" && "is-empty")}>
                {item.value}
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="tvplan-layout">
        {/* ── SOMMAIRE : sept lignes, collées en haut sur grand écran. ── */}
        <nav className="tvplan-index" aria-label={t("tplan.mission")}>
          {chapters.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => allerA(c.id)}
              className="tvplan-indexitem"
            >
              <span className="tvplan-indexnum tv-figure">{c.num}</span>
              <span className="tvplan-indexlabel">{c.label}</span>
            </button>
          ))}
        </nav>

        <div className="tvplan-doc">
          {/* ── 01 · MISSION ── */}
          <PlanChapter id="plan-mission" num="01" title={t("tplan.mission")}>
            <Field label={t("tplan.myMissionReRead")}>
              <Textarea
                value={plan.mission}
                onChange={(e) => update({ mission: e.target.value })}
                placeholder={t("tplan.eGBecomeConsistent")}
                rows={3}
                className={inputCls}
              />
            </Field>
            <div className="tvplan-grid2">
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
          </PlanChapter>

          {/* ── 02 · RISQUE ── */}
          <PlanChapter id="plan-risk" num="02" title={t("tplan.risk")}>
            <div className="tvplan-numgrid">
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
              <NumField
                label={t("tplan.monthlyTarget")}
                unit="%"
                value={monthly}
                onChange={updateMonthly}
                placeholder="4"
              />
            </div>
            <RiskScale risk={plan.risk} />
          </PlanChapter>

          {/* ── 03 · SETUPS ── */}
          <PlanChapter id="plan-setups" num="03" title={t("tplan.mySetups")}>
            <div
              className="tvplan-slots"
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
              <span className="tvplan-slots-count tv-figure">
                {plan.setups.length}/{MAX_SETUPS}
              </span>
            </div>
            {plan.setups.length === 0 && (
              <p className="tvplan-empty">{t("tplan.noSetupDefinedYet")}</p>
            )}
            {plan.setups.map((s, i) => (
              <SetupEditor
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
                type="button"
                onClick={() =>
                  update((p) => ({
                    ...p,
                    setups: [
                      ...p.setups,
                      { id: crypto.randomUUID(), name: "", rules: "", invalidation: "" },
                    ],
                  }))
                }
                className="tvplan-addbtn"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden /> {t("tplan.addASetup")}
              </button>
            )}
          </PlanChapter>

          {/* ── 04 · LIMITES ── */}
          <PlanChapter id="plan-limits" num="04" title={t("tplan.limits")}>
            <div className="tvplan-grid2 tvplan-numgrid2">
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
            <div className="tvplan-checks">
              <CheckRow
                checked={plan.limits.noNews}
                onChange={(v) => update((p) => ({ ...p, limits: { ...p.limits, noNews: v } }))}
                label={t("tplan.noTradingDuringHigh")}
              />
              <CheckRow
                checked={plan.limits.noRevenge}
                onChange={(v) => update((p) => ({ ...p, limits: { ...p.limits, noRevenge: v } }))}
                label={t("tplan.noRevengeTradingEver")}
              />
            </div>
          </PlanChapter>

          {/* ── 05 · ROUTINE ── */}
          <PlanChapter id="plan-routine" num="05" title={t("tplan.routine")}>
            <div className="tvplan-grid3">
              <Field label={t("tplan.preMarket")}>
                <Textarea
                  value={plan.routine.preMarket}
                  onChange={(e) =>
                    update((p) => ({ ...p, routine: { ...p.routine, preMarket: e.target.value } }))
                  }
                  placeholder={t("tplan.checklistKeyLevelsNews")}
                  rows={3}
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
                  rows={3}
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
                  rows={3}
                  className={inputCls}
                />
              </Field>
            </div>
          </PlanChapter>

          {/* ── 06 · RÈGLES ── */}
          <PlanChapter id="plan-rules" num="06" title={t("rules.title")}>
            <TradingRulesSection onEdit={syncLimits} />
          </PlanChapter>

          {/* ── 07 · OBJECTIFS (repliés par défaut, D-027) ── */}
          <section id="goals" className="tvplan-chapter tvplan-goals">
            <Disclosure title={t("merged.goals")} open={showGoals} onChange={setShowGoals}>
              <Goals trades={trades} embedded />
            </Disclosure>
          </section>
        </div>
      </div>
    </PageContainer>
  );
}

/**
 * L'ÉTAT D'ENREGISTREMENT - dans la barre, à droite, à hauteur constante.
 */
function EtatSauvegarde({ etat }: { etat: "idle" | "saving" | "saved" }) {
  const { t } = useT();
  if (etat === "idle") return null;
  return (
    <span
      className={cn(
        "tvplan-savestate flex items-center gap-1 pr-1 whitespace-nowrap",
        etat === "saved" && "is-saved",
      )}
      role="status"
    >
      {etat === "saved" ? (
        <>
          <Check className="h-3 w-3" />
          <span className="sr-only sm:not-sr-only sm:whitespace-nowrap">{t("tplan.saved")}</span>
        </>
      ) : (
        <>
          <Loader2 className="h-3 w-3 animate-spin" />
          <span className="sr-only sm:not-sr-only sm:whitespace-nowrap">{t("tplan.saving")}</span>
        </>
      )}
    </span>
  );
}

/* ───────────────────────── building blocks ───────────────────────── */

/* Un champ du plan n'est qu'une ligne : pas de boîte, pas de rayon. */
const inputCls = "tvplan-input";

/** UN CHAPITRE : un numéro, un titre, une ligne, puis le contenu. */
function PlanChapter({
  id,
  num,
  title,
  children,
}: {
  id: string;
  num: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="tvplan-chapter">
      <header className="tvplan-chapterhead">
        <span className="tvplan-chapternum tv-figure" aria-hidden>
          {num}
        </span>
        <h2 className="tvplan-chaptertitle">{title}</h2>
      </header>
      <div className="tvplan-chapterbody">{children}</div>
    </section>
  );
}

/**
 * L'ÉCHELLE DU RISQUE - trois limites (trade, jour, semaine) sur la même
 * échelle : d'un coup d'œil on voit que la perte du jour pèse trois fois le
 * risque d'un trade, et la semaine deux fois le jour.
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
    <div className="tvplan-scale" aria-hidden>
      {rows.map((r) => (
        <div key={r.key} className="tvplan-bar-row">
          <span className="tvplan-bar-label">{t(r.key)}</span>
          <span className="tvplan-bar">
            <span className="tvplan-bar-fill" style={{ transform: `scaleX(${r.v / max})` }} />
          </span>
          <span className="tvplan-bar-value tv-figure">{r.raw}%</span>
        </div>
      ))}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="tvplan-field">
      <span className="tvplan-label">{label}</span>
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
    <label className="tvplan-numfield">
      <span className="tvplan-label">{label}</span>
      <span className="tvplan-numwrap">
        <input
          type="number"
          inputMode="decimal"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="tvplan-numin tv-figure"
        />
        {unit && <span className="tvplan-unit">{unit}</span>}
      </span>
    </label>
  );
}

/** Une case à cocher, sur sa propre ligne, textuelle : pas d'interrupteur. */
function CheckRow({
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
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="tvplan-checkrow"
    >
      <span className="tvplan-check" data-on={checked ? "" : undefined} aria-hidden>
        {checked && <Check className="h-3 w-3" />}
      </span>
      <span className={cn("tvplan-checklabel", checked && "is-on")}>{label}</span>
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
    <div className="tvplan-tags">
      {markets.map((m) => (
        <span key={m} className="tvplan-tag">
          {m}
          <button
            type="button"
            onClick={() => onChange(markets.filter((x) => x !== m))}
            aria-label={`remove ${m}`}
            className="tvplan-tagx"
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
        className="tvplan-taginput"
      />
    </div>
  );
}

/** UN SETUP - numéroté, à même le document, sans carte autour. */
function SetupEditor({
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
    <div className="tvplan-setup">
      <div className="tvplan-setuphead">
        <span className="tvplan-setupnum tv-figure" aria-hidden>
          {String(index + 1).padStart(2, "0")}
        </span>
        <input
          value={setup.name}
          onChange={(e) => onChange({ ...setup, name: e.target.value })}
          placeholder={t("tplan.setupNameEG")}
          aria-label={t("tplan.setupNameEG")}
          className="tvplan-setupname"
        />
        <button
          type="button"
          onClick={onDelete}
          aria-label={t("tplan.deleteSetup")}
          title={t("tplan.deleteSetup")}
          className="tvplan-iconbtn"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>
      <div className="tvplan-setupbody">
        <Textarea
          value={setup.rules}
          onChange={(e) => onChange({ ...setup, rules: e.target.value })}
          placeholder={t("tplan.entryConditionsConfluences")}
          rows={3}
          className={inputCls + " tvplan-input-sm"}
        />
        <Textarea
          value={setup.invalidation}
          onChange={(e) => onChange({ ...setup, invalidation: e.target.value })}
          placeholder={t("tplan.invalidationWhenNotTo")}
          rows={3}
          className={inputCls + " tvplan-input-sm"}
        />
      </div>
    </div>
  );
}

/**
 * LA JAUGE DE COMPLÉTION - une ligne fine dans la barre de la page.
 */
function CompletionRing({ value, label }: { value: number; label: string }) {
  const pct = Math.round(value * 100);
  return (
    <div className="tvplan-gaugeline w-10 shrink-0 sm:w-44">
      <div className="mb-1.5 flex items-baseline justify-between gap-3">
        <span className="tvplan-gaugelabel hidden sm:inline">{label}</span>
        <span className="tv-figure text-sm leading-none text-white">{pct}%</span>
      </div>
      <div
        className="tvplan-gaugebar"
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={label}
      >
        <div
          className="tvplan-gaugefill"
          style={{
            width: `${Math.max(value > 0 ? 4 : 0, pct)}%`,
          }}
        />
      </div>
    </div>
  );
}
