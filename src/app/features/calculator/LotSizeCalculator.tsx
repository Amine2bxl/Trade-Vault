import { formatMoney } from "@/shared/currency";
import { radioKeys } from "@/shared/ui/radioKeys";
import { useEffect, useMemo, useRef, useState } from "react";
import { Copy, Check, Lock, Crosshair, Plus, AlertTriangle } from "@/shared/ui/icons";
import {
  POINT_VALUES,
  FOREX_PAIRS,
  calcContracts,
  calcForexLots,
} from "@/app/trading/positionCalc";
import { useAccounts } from "@/app/contexts/AccountContext";
import { useT } from "@/app/i18n/LanguageContext";
import { cn } from "@/shared/ui/cn";
import { PageContainer, FIELD_BASE, Button } from "@/shared/ui";
import type { Page } from "@/app/types";
import { useAuth } from "@/app/contexts/AuthContext";
import { loadUserPref, saveUserPref } from "@/app/utils/userPrefs";
import { useUserPrefsChange } from "@/app/hooks/useUserPrefsChange";

interface LotSizeCalculatorProps {
  onAddTrade: () => void;
  setPage: (p: Page) => void;
  /** Imbriqué sous la checklist (D-027) : pas de second cadre de page. */
  embedded?: boolean;
  /** Le risque et la distance de stop du plan de séance, s'ils sont écrits. */
  plan?: { risk: number | null; stop: number | null };
}

type Mode = "forex" | "futures";

const PERSIST_KEY = "tv-lot-calc";

// The four sizes a disciplined trader actually uses. One tap beats typing, and
// putting 2% at the end of the row makes it read as the ceiling it should be.
const RISK_PRESETS = ["0.25", "0.5", "1", "2"] as const;

/** Le budget conseillé par la discipline TradeVault (jamais au-delà). */
const RECOMMENDED_RISK_PCT = 2;

interface PersistedState {
  mode: Mode;
  riskPct: string;
  stopPips: string;
  pairIdx: number;
  stopPoints: string;
  pointValue: string;
}

function readPersisted(): Partial<PersistedState> {
  if (typeof localStorage === "undefined") return {};
  try {
    return JSON.parse(localStorage.getItem(PERSIST_KEY) || "{}");
  } catch {
    return {};
  }
}

export default function LotSizeCalculator({ onAddTrade, embedded, plan }: LotSizeCalculatorProps) {
  const { t } = useT();
  const { user } = useAuth();
  const { activeAccount } = useAccounts();
  const persisted = useMemo(readPersisted, []);

  // Capital = le capital du compte sélectionné. PRÉREMPLI et VERROUILLÉ : on ne
  // saisit pas son capital ici, on le lit — il vit dans le compte et il suit la
  // sélection (le calcul se re-dimensionne dès qu'on change de compte).
  const balance = activeAccount?.startingBalance ?? 0;

  const [mode, setMode] = useState<Mode>(persisted.mode === "futures" ? "futures" : "forex");
  const [riskPct, setRiskPct] = useState(persisted.riskPct ?? "1");
  const [stopPips, setStopPips] = useState(persisted.stopPips ?? "");
  const [pairIdx, setPairIdx] = useState(Math.min(persisted.pairIdx ?? 0, FOREX_PAIRS.length - 1));
  const [stopPoints, setStopPoints] = useState(persisted.stopPoints ?? "");
  const [pointValue, setPointValue] = useState(persisted.pointValue ?? "20");
  const [copied, setCopied] = useState(false);

  /* LA PERSISTANCE, EN DEUX ÉTAGES.
     `localStorage` rend la configuration instantanément au montage ; le
     COMPTE (`user_preferences`) en est la source durable : il suit le trader
     d'un appareil à l'autre et survit à la déconnexion, qui purge volontairement
     le stockage local. À l'ouverture, la version du compte remplace le cache —
     sauf si le trader a déjà touché un réglage entre-temps. */
  const touched = useRef(false);
  const applyPersisted = (p: Partial<PersistedState>) => {
    if (p.mode) setMode(p.mode === "futures" ? "futures" : "forex");
    if (p.riskPct !== undefined) setRiskPct(p.riskPct);
    if (p.stopPips !== undefined) setStopPips(p.stopPips);
    if (p.pairIdx !== undefined) setPairIdx(Math.min(p.pairIdx, FOREX_PAIRS.length - 1));
    if (p.stopPoints !== undefined) setStopPoints(p.stopPoints);
    if (p.pointValue !== undefined) setPointValue(p.pointValue);
    try {
      localStorage.setItem(PERSIST_KEY, JSON.stringify({ ...readPersisted(), ...p }));
    } catch {
      /* cache best-effort */
    }
  };
  useEffect(() => {
    if (!user?.id) return;
    let alive = true;
    void loadUserPref<Partial<PersistedState>>(user.id, "lotCalc")
      .then((p) => {
        if (!alive || !p || touched.current) return;
        applyPersisted(p);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [user?.id]);
  /* Réglé sur un autre appareil : appliqué ici aussi. Ce qui attend encore son
     envoi depuis CET appareil est protégé par le cache (`userPrefs.ts`) : la
     valeur relue est alors exactement celle qu'on vient de saisir. */
  useUserPrefsChange(user?.id, () => {
    if (!user?.id) return;
    void loadUserPref<Partial<PersistedState>>(user.id, "lotCalc")
      .then((p) => {
        if (p) applyPersisted(p);
      })
      .catch(() => {});
  });

  const persist = (patch: Partial<PersistedState>) => {
    touched.current = true;
    const next = { ...readPersisted(), ...patch };
    try {
      localStorage.setItem(PERSIST_KEY, JSON.stringify(next));
    } catch {
      // stockage indisponible (navigation privée) — le compte garde la trace
    }
    if (user?.id) saveUserPref(user.id, "lotCalc", next);
  };
  const setModePersisted = (m: Mode) => {
    setMode(m);
    persist({ mode: m });
  };
  const setRiskPctPersisted = (v: string) => {
    setRiskPct(v);
    persist({ riskPct: v });
  };
  const setStopPipsPersisted = (v: string) => {
    setStopPips(v);
    persist({ stopPips: v });
  };
  const setPairPersisted = (i: number) => {
    setPairIdx(i);
    persist({ pairIdx: i });
  };
  const setStopPointsPersisted = (v: string) => {
    setStopPoints(v);
    persist({ stopPoints: v });
  };
  const setPointValuePersisted = (v: string) => {
    setPointValue(v);
    persist({ pointValue: v });
  };

  const riskDollar = useMemo(() => {
    const pct = parseFloat(riskPct) || 0;
    // Au centime : 250 $ repris du plan doivent rester 250, pas 249,99999999.
    return Math.max(0, Math.round(balance * pct) / 100);
  }, [balance, riskPct]);

  const planRisk = plan?.risk && balance > 0 ? plan.risk : null;
  /* Le stop du plan est en points de prix : il ne vaut que pour les futures,
     un pip dépend de la paire. */
  const usePlan = () => {
    if (planRisk === null) return;
    setRiskPctPersisted(String((planRisk / balance) * 100));
    if (mode === "futures" && plan?.stop) setStopPointsPersisted(String(plan.stop));
  };

  const pair = FOREX_PAIRS[pairIdx];
  const forex = useMemo(
    () => calcForexLots(riskDollar, parseFloat(stopPips) || 0, pair.pipValue),
    [riskDollar, stopPips, pair],
  );
  const futures = useMemo(
    () => calcContracts(riskDollar, parseFloat(stopPoints) || 0, parseFloat(pointValue) || 0),
    [riskDollar, stopPoints, pointValue],
  );

  const copyResult = async () => {
    const text =
      mode === "forex"
        ? forex
          ? `${pair.label} · ${forex.lots} lots · risk $${forex.effectiveRisk.toFixed(2)} · stop ${stopPips} pips`
          : ""
        : futures
          ? `${futures.contracts} contracts · risk $${futures.effectiveRisk.toFixed(2)} · stop ${stopPoints} pts @ $${pointValue}/pt`
          : "";
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      // clipboard permission denied — button simply doesn't flash "copied"
    }
  };

  const inputClass = cn(FIELD_BASE, "h-10 tabular-nums");
  const hasResult =
    mode === "forex" ? !!forex && forex.lots > 0 : !!futures && futures.contracts > 0;

  const riskPctNum = parseFloat(riskPct) || 0;
  const riskTooHigh = riskPctNum > RECOMMENDED_RISK_PCT;
  const fiveLossDrawdown = `${Math.min(100, riskPctNum * 5).toFixed(0)}%`;
  const gaugePct = Math.max(0, Math.min(100, (riskPctNum / RECOMMENDED_RISK_PCT) * 100));

  const chip = (on: boolean) =>
    cn(
      "h-8 rounded-full border px-3 text-xs font-semibold transition-colors",
      on
        ? "border-[var(--tv-border-accent)] bg-white/[0.08] text-white"
        : "border-[var(--tv-border)] text-slate-400 hover:border-[var(--tv-border-strong)] hover:text-white",
    );

  const body = (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(280px,340px)] lg:items-start">
      {/* ══ Réglages : marché, risque, instrument — une seule surface ══ */}
      <div className="glass animate-fade-in-up space-y-4 rounded-3xl p-4">
        {/* Le marché et le capital (lu depuis le compte, jamais saisi ici). */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            role="radiogroup"
            onKeyDown={radioKeys}
            aria-label={t("calc.market")}
            className="flex gap-1 rounded-full border border-[var(--tv-border)] p-1"
          >
            {(["forex", "futures"] as const).map((m) => {
              const on = mode === m;
              return (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  tabIndex={on ? 0 : -1}
                  onClick={() => setModePersisted(m)}
                  className={cn(
                    "rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors",
                    on
                      ? "bg-white/[0.14] text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.16)]"
                      : "text-slate-400 hover:bg-white/[0.06] hover:text-white",
                  )}
                >
                  {t(m === "forex" ? "calc.forex" : "calc.futures")}
                </button>
              );
            })}
          </div>
          <span
            className="inline-flex items-center gap-1.5 text-xs text-slate-400"
            title={t("calc.capitalLocked")}
          >
            <Lock className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden />
            <span className="tv-label text-slate-500">{t("calc.capital")}</span>
            <span className="tv-figure text-sm text-white">
              {formatMoney(balance, { whole: true })}
            </span>
            {activeAccount?.name && <span className="text-slate-500">· {activeAccount.name}</span>}
          </span>
        </div>

        {/* Le risque : quatre tailles, un clic, le dollar en face. */}
        <div className="space-y-2 border-t border-[var(--tv-border)] pt-3">
          <div className="flex items-center justify-between gap-3">
            <span className="tv-label text-slate-500">{t("calc.riskPresets")}</span>
            <span
              className={cn(
                "tv-figure text-sm",
                riskTooHigh ? "text-amber-300" : "text-[var(--tv-highlight)]",
              )}
            >
              ${riskDollar.toFixed(2)}
              <span className="ml-1 text-[10px] font-medium text-slate-500">
                {t("calc.perTrade")}
              </span>
            </span>
          </div>
          {planRisk !== null && (
            <button type="button" onClick={usePlan} className={chip(riskDollar === planRisk)}>
              {t("calc.usePlan")} · {formatMoney(planRisk)}
              {mode === "futures" && plan?.stop ? ` · ${plan.stop} pts` : ""}
            </button>
          )}
          <div className="grid grid-cols-4 gap-1.5">
            {RISK_PRESETS.map((p) => {
              const active = riskPct === p;
              const dollar = Math.round((balance * parseFloat(p)) / 100);
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => setRiskPctPersisted(p)}
                  className={cn(
                    "rounded-xl border px-2 py-2 text-center transition-colors",
                    active
                      ? "border-[var(--tv-border-accent)] bg-white/[0.08] text-white"
                      : "border-[var(--tv-border)] text-slate-400 hover:border-[var(--tv-border-strong)] hover:text-white",
                  )}
                >
                  <span className="tv-figure block text-sm">{p}%</span>
                  <span className="tv-num mt-0.5 block text-[10px] text-slate-500">${dollar}</span>
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-3">
            <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/[0.06]">
              <div
                className={cn(
                  "h-full rounded-full transition-[width] duration-200",
                  riskTooHigh ? "bg-amber-400" : "bg-[var(--tv-accent)]",
                )}
                style={{ width: `${gaugePct}%` }}
              />
            </div>
            <span className="tv-hint shrink-0">{t("calc.riskGauge")}</span>
          </div>
          {riskTooHigh && (
            <p className="flex items-start gap-2 text-xs leading-relaxed text-amber-300">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              {t("calc.riskHigh").replace("{v}", fiveLossDrawdown)}
            </p>
          )}
        </div>

        {/* L'instrument : une paire (ou un point value), une distance de stop. */}
        <div className="space-y-3 border-t border-[var(--tv-border)] pt-3">
          {mode === "forex" ? (
            <>
              <div className="flex flex-wrap gap-1.5">
                {FOREX_PAIRS.map((p, i) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => setPairPersisted(i)}
                    className={chip(i === pairIdx)}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <label className="block space-y-1.5">
                <span className="tv-label block text-slate-500">{t("calc.stopPips")}</span>
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.1"
                  min={0}
                  value={stopPips}
                  onChange={(e) => setStopPipsPersisted(e.target.value)}
                  placeholder="20"
                  className={inputClass}
                />
              </label>
            </>
          ) : (
            <>
              <div className="flex flex-wrap gap-1.5">
                {POINT_VALUES.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => setPointValuePersisted(String(p.value))}
                    className={chip(pointValue === String(p.value))}
                  >
                    {p.label} <span className="tv-num font-medium text-slate-500">${p.value}</span>
                  </button>
                ))}
              </div>
              <label className="block space-y-1.5">
                <span className="tv-label block text-slate-500">{t("calc.stopPoints")}</span>
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.25"
                  min={0}
                  value={stopPoints}
                  onChange={(e) => setStopPointsPersisted(e.target.value)}
                  placeholder="10"
                  className={inputClass}
                />
              </label>
            </>
          )}
        </div>
      </div>

      {/* ══ La taille, en direct ══ */}
      <div
        className={cn(
          "glass animate-fade-in-up space-y-3 rounded-3xl p-4 md:sticky md:top-24",
          hasResult && "border-[var(--tv-border-accent)]",
        )}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="tv-label text-slate-500">{t("calc.resultLive")}</span>
          <span className="tv-hint">
            {mode === "forex" ? t("calc.standardLots") : t("calc.contracts")}
          </span>
        </div>

        {!hasResult ? (
          <div className="py-6 text-center">
            <Crosshair className="mx-auto mb-2 h-5 w-5 text-slate-600" aria-hidden />
            <p className="tv-prose mx-auto max-w-[220px] text-slate-500">{t("calc.fillHint")}</p>
          </div>
        ) : mode === "forex" && forex ? (
          <div className="animate-fade-in">
            <div className="pb-2 text-center">
              <div className="tv-figure text-5xl text-white">{forex.lots.toFixed(2)}</div>
              <div className="tv-label-wide mt-1 text-[var(--tv-highlight)]">
                {t("calc.standardLots")} · {pair.label}
              </div>
            </div>
            <div className="divide-y divide-[var(--tv-border)]">
              <ResultRow label={t("calc.miniLots")} value={forex.miniLots.toFixed(1)} />
              <ResultRow label={t("calc.microLots")} value={forex.microLots.toFixed(0)} />
              <ResultRow label={t("calc.units")} value={forex.units.toLocaleString("en-US")} />
              <ResultRow
                label={t("calc.pipValueAtSize")}
                value={`$${forex.pipValueAtSize.toFixed(2)}`}
              />
              <ResultRow
                label={t("calc.effectiveRisk")}
                value={`$${forex.effectiveRisk.toFixed(2)}`}
                accent
              />
            </div>
          </div>
        ) : futures ? (
          <div className="animate-fade-in">
            <div className="pb-2 text-center">
              <div className="tv-figure text-5xl text-white">{futures.contracts}</div>
              <div className="tv-label-wide mt-1 text-[var(--tv-highlight)]">
                {t("calc.contracts")}
              </div>
            </div>
            <div className="divide-y divide-[var(--tv-border)]">
              <ResultRow label={t("calc.stopPoints")} value={stopPoints} />
              <ResultRow label={t("calc.pointValue")} value={`$${parseFloat(pointValue) || 0}`} />
              <ResultRow
                label={t("calc.effectiveRisk")}
                value={`$${futures.effectiveRisk.toFixed(2)}`}
                accent
              />
            </div>
          </div>
        ) : null}

        {hasResult && (
          <>
            <div className="flex items-center justify-between gap-2 border-t border-[var(--tv-border)] pt-3 text-xs">
              <span className="text-slate-500">{t("calc.riskBudget")}</span>
              <span className="tv-figure text-[var(--tv-highlight)]">
                ${riskDollar.toFixed(2)} · {riskPctNum || 0}% {t("calc.riskOfAccount")}
              </span>
            </div>
            <div className="flex gap-2">
              <Button variant="subtle" onClick={copyResult} className="h-9 flex-1">
                {copied ? (
                  <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden />
                )}
                {copied ? t("calc.copied") : t("calc.copy")}
              </Button>
              <Button variant="entry" onClick={onAddTrade} className="h-9 flex-1">
                <Plus className="h-3.5 w-3.5" aria-hidden /> {t("calc.logTrade")}
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
  return embedded ? body : <PageContainer>{body}</PageContainer>;
}

function ResultRow({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-2 py-2">
      <span className="text-xs text-slate-500">{label}</span>
      <span
        className={cn(
          "tv-figure text-sm",
          accent ? "text-[var(--tv-highlight)]" : "text-slate-200",
        )}
      >
        {value}
      </span>
    </div>
  );
}
