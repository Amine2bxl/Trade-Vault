import { fill } from "@/shared/plural";
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import {
  Button,
  EmptyState,
  Kpi,
  Modal,
  PageContainer,
  SelectPicker,
  SubNav,
  InfoTip,
  Field,
  Input,
} from "@/shared/ui";
import { Bookmark, Check, Dices, FlaskConical, Loader2, Upload, X } from "@/shared/ui/icons";
import type { Trade } from "@/app/types";
import { useT } from "@/app/i18n/LanguageContext";
import { useAccounts } from "@/app/contexts/AccountContext";
import { useAuth } from "@/app/contexts/AuthContext";
import { formatMoney } from "@/shared/currency";
import { PnlFigure } from "@/app/trading/PnlFigure";
import { nsKey, readJSON, writeJSON } from "@/app/utils/persistence";
import { rejectFile } from "@/app/features/journal/csvImport";
import { readStrategyCsv } from "./strategyCsv";
import {
  historicalModel,
  plannedModel,
  strategyEdge,
  validStrategyConfig,
  MIN_SESSION_BLOCKS,
  type StrategyConfig,
  type StrategyMetrics,
  type StrategyModel,
  type StrategyProjection,
} from "@/modules/probability/strategy";
import { StrategyChart, type ProjectionBaseline } from "./StrategyChart";
import type { ProjectionView } from "./monteCarloViz";
import { StrategyEditor } from "./StrategyEditor";
import { StrategyDetails } from "./StrategyDetails";
import { useStrategyProjection } from "./useStrategyProjection";
import "./monte-carlo.css";

type Source = "journal" | "manual" | "csv";
const DEFAULT_METRICS: StrategyMetrics = {
  winRate: 0.5,
  avgWinR: 1.5,
  avgLossR: 1,
  breakEvenRate: 0,
};
interface SavedPlan {
  version: 1;
  name: string;
  config: StrategyConfig;
  metrics: StrategyMetrics;
  reference?: number[];
}

const LEVERS = [
  ["risk", "lab.halfRisk"],
  ["wr", "lab.lowerWR"],
  ["cost", "lab.higherCost"],
] as const;

const percent = (v: number) => (v * 100).toFixed(1) + "%";

/** Le chiffre de la vue : le résultat médian, le creux à prévoir, ou la chance
 *  d'atteindre l'objectif, avec la part de chaque issue. */
function StageFigure({ result, view }: { result: StrategyProjection; view: ProjectionView }) {
  const { t } = useT();
  const { config: c } = result;
  if (view === "capital")
    return (
      <PnlFigure
        label={`${t("lab.medianReturn")} · ${t("lab.tradeAt").replace("{n}", String(c.trades))}`}
        value={result.medianPnl}
      />
    );
  const over = result.maxDrawdowns.filter((v) => v >= c.lossLimit).length / result.runs;
  return (
    <div className="tv-pnl mc-figure">
      <span className="tv-label mc-figure-label">
        {t(view === "drawdown" ? "lab.dd95" : "lab.targetFirst")}
        <InfoTip text={t(view === "drawdown" ? "lab.dd95Help" : "lab.targetFirstHelp")} />
      </span>
      <span className="ins-read-row">
        <span className="tv-figure ins-figure tv-pnl-value">
          {view === "drawdown" ? formatMoney(result.drawdown95) : percent(result.passProbability)}
        </span>
      </span>
      {view === "drawdown" ? (
        <p>
          {t("lab.ddReading")
            .replace("{p}", (over * 100).toFixed(1))
            .replace("{dd}", formatMoney(c.lossLimit))}
        </p>
      ) : (
        // Les trois issues sont écrites juste dessous ; la barre les compare.
        <span className="mc-outcomes" aria-hidden>
          <i className="is-gain" style={{ flexGrow: result.passProbability }} />
          <i className="is-neutral" style={{ flexGrow: result.openProbability }} />
          <i className="is-loss" style={{ flexGrow: result.failProbability }} />
        </span>
      )}
    </div>
  );
}

/** Référence, scénario, écart : trois colonnes plutôt que quatre écarts sans
 *  leurs valeurs. */
function CompareTable({
  result,
  baseline,
}: {
  result: StrategyProjection;
  baseline: ProjectionBaseline;
}) {
  const { t } = useT();
  // L'écart se lit entre les deux valeurs AFFICHÉES : on soustrait donc les
  // pourcentages arrondis, sinon 90,3 et 91,2 donnaient « +1,0 ».
  const tenths = (v: number) => Math.round(v * 1000);
  const points = (now: number, before: number) => {
    const delta = tenths(now) - tenths(before);
    return `${delta > 0 ? "+" : ""}${(delta / 10).toFixed(1)} ${t("lab.pp")}`;
  };
  const rows = [
    {
      label: t("lab.medianReturn"),
      before: formatMoney(baseline.medianPnl, { signed: true }),
      now: formatMoney(result.medianPnl, { signed: true }),
      change: formatMoney(result.medianPnl - baseline.medianPnl, { signed: true }),
    },
    {
      label: t("lab.finishPositive"),
      before: percent(baseline.profitProbability),
      now: percent(result.profitProbability),
      change: points(result.profitProbability, baseline.profitProbability),
    },
    {
      label: t("lab.dd95"),
      before: formatMoney(baseline.drawdown95),
      now: formatMoney(result.drawdown95),
      change: formatMoney(result.drawdown95 - baseline.drawdown95, { signed: true }),
    },
    {
      label: t("lab.targetFirst"),
      before: percent(baseline.passProbability),
      now: percent(result.passProbability),
      change: points(result.passProbability, baseline.passProbability),
    },
  ];
  return (
    <table>
      <thead>
        <tr>
          <td />
          <th scope="col">{t("lab.refCol")}</th>
          <th scope="col">{t("lab.nowCol")}</th>
          <th scope="col">{t("lab.changeCol")}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.label}>
            <th scope="row">{row.label}</th>
            <td className="tv-figure">{row.before}</td>
            <td className="tv-figure">{row.now}</td>
            <td className="tv-figure">{row.change}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Le motif de l'écran d'accueil : des trajectoires sans axe ni montant, pour
 *  qu'on ne les prenne pas pour un résultat. */
function FanLines() {
  return (
    <svg className="mc-fan" viewBox="0 0 600 160" preserveAspectRatio="none" aria-hidden>
      {Array.from({ length: 23 }, (_, i) => {
        const end = (i - 11) * 7;
        return (
          <path key={i} d={`M0,80 C160,${80 + end * 0.72} 340,${80 + end * 0.9} 600,${80 + end}`} />
        );
      })}
    </svg>
  );
}

/** Le compte est une frontière : un changement remonte le laboratoire et
 * abandonne le Worker, la comparaison et le brouillon du compte précédent. */
export default function MonteCarloPage({ trades }: { trades: Trade[] }) {
  const { activeAccount, activeId } = useAccounts();
  const { user } = useAuth();
  return (
    <StrategyLab
      key={`${user?.id}:${activeId}`}
      trades={trades}
      accountBalance={Math.max(100, activeAccount?.startingBalance || 10000)}
      storageKey={nsKey(user?.id, `mc-plan-v1.${activeId ?? "main"}`)}
    />
  );
}

function StrategyLab({
  trades,
  accountBalance,
  storageKey,
}: {
  trades: Trade[];
  accountBalance: number;
  storageKey: string;
}) {
  const { t } = useT();
  const [source, setSource] = useState<Source | null>(null),
    [strategy, setStrategy] = useState("all");
  const [csv, setCsv] = useState<{ model: StrategyModel; name: string } | null>(null),
    [csvError, setCsvError] = useState("");
  const [metrics, setMetrics] = useState<StrategyMetrics>(DEFAULT_METRICS),
    [reference, setReference] = useState<number[]>([]);
  const [view, setView] = useState<ProjectionView>("capital"),
    [cloud, setCloud] = useState(true),
    [detailsOpen, setDetailsOpen] = useState(false);
  const [baseline, setBaseline] = useState<ProjectionBaseline | null>(null),
    [planOpen, setPlanOpen] = useState(false),
    [planName, setPlanName] = useState("");
  const [saved, setSaved] = useState<SavedPlan | null>(() => readJSON(storageKey, null));
  const fileInput = useRef<HTMLInputElement>(null);
  const [config, setConfig] = useState<StrategyConfig>(() => ({
    balance: Math.max(100, accountBalance),
    risk: Math.max(1, Math.round(accountBalance * 0.005)),
    trades: 100,
    perDay: 2,
    extraCost: 0,
    target: Math.round(accountBalance * 0.1),
    lossLimit: Math.round(accountBalance * 0.1),
    dailyLimit: 0,
    drawdownType: "static",
    seed: 204810,
  }));
  const selectedTrades = useMemo(
    () => (strategy === "all" ? trades : trades.filter((tr) => tr.strategy === strategy)),
    [trades, strategy],
  );
  const journal = useMemo(() => historicalModel(selectedTrades), [selectedTrades]);
  const csvModel = csv?.model ?? null;
  const model = useMemo<StrategyModel | null>(
    () =>
      source === "journal"
        ? journal
        : source === "csv"
          ? csvModel
          : source === "manual"
            ? plannedModel(metrics, reference)
            : null,
    [source, journal, csvModel, metrics, reference],
  );
  // Le tirage par séances n'existe que pour un historique daté et assez long ;
  // ailleurs le sélecteur disparaît et la projection reste par trades.
  const sessionsAvailable = (model?.sessions?.length ?? 0) >= MIN_SESSION_BLOCKS;
  const runConfig = useMemo(
    () =>
      config.sampling === "session" && !sessionsAvailable
        ? { ...config, sampling: "trade" as const }
        : config,
    [config, sessionsAvailable],
  );
  const { result, running, error, retry } = useStrategyProjection(model, runConfig);
  const liveMetrics = model?.metrics ?? metrics;
  const edge = useMemo(
    () =>
      model ? strategyEdge(model, config.risk, config.extraCost, config.winHaircut ?? 0) : null,
    [model, config.risk, config.extraCost, config.winHaircut],
  );
  const isDemo =
    source === "journal" && selectedTrades.length > 0 && selectedTrades.every((tr) => tr.isExample);
  const enough = !model || model.kind === "planned" || model.sampleSize >= 5;
  const pin = useCallback(() => {
    if (result && !running)
      setBaseline({
        capital: result.capital,
        drawdowns: result.drawdowns,
        objectives: result.objectives,
        config: result.config,
        profitProbability: result.profitProbability,
        medianPnl: result.medianPnl,
        drawdown95: result.drawdown95,
        passProbability: result.passProbability,
      });
  }, [result, running]);
  const chooseJournal = () => {
    setSource("journal");
    setReference([]);
    setBaseline(null);
    const risks = selectedTrades
      .map((tr) => tr.riskAmount)
      .filter((r) => r > 0 && Number.isFinite(r))
      .sort((a, b) => a - b);
    const days = new Set(selectedTrades.map((tr) => tr.date)).size;
    setConfig((c) => ({
      ...c,
      risk: risks.length
        ? Math.min(c.balance, Math.max(1, Math.round(risks[Math.floor(risks.length / 2)])))
        : c.risk,
      perDay: days ? Math.min(10, Math.max(1, Math.round(selectedTrades.length / days))) : c.perDay,
    }));
  };
  // Un journal assez long ouvre directement sur sa projection : la question du
  // trader est « est-ce que ça tient ? », pas « quelle source ? ». Les autres
  // sources restent dans la barre.
  const ready = source === null && journal.sampleSize >= 5;
  const openJournal = useRef(chooseJournal);
  openJournal.current = chooseJournal;
  useEffect(() => {
    if (ready) openJournal.current();
  }, [ready]);
  const variant = () => {
    if (model) {
      setMetrics({
        ...model.metrics,
        avgWinR: model.metrics.avgWinR || 1.5,
        avgLossR: model.metrics.avgLossR || 1,
      });
      setReference(model.values);
    }
    setSource("manual");
  };
  const setSourceChoice = (next: Source) => {
    setBaseline(null);
    if (next === "journal") chooseJournal();
    else if (next === "manual") variant();
    else {
      setSource("csv");
      if (!csv) fileInput.current?.click();
    }
  };
  const updateConfig = (patch: Partial<StrategyConfig>) =>
    setConfig((c) => {
      const next = { ...c, ...patch };
      if (patch.balance) {
        next.risk = Math.min(next.risk, next.balance);
        next.lossLimit = Math.min(next.lossLimit, next.balance);
        next.dailyLimit = Math.min(next.dailyLimit, next.balance);
      }
      return next;
    });
  const reset = () => {
    setBaseline(null);
    setMetrics(DEFAULT_METRICS);
    setReference([]);
    setConfig((c) => ({
      ...c,
      balance: accountBalance,
      risk: Math.max(1, Math.round(accountBalance * 0.005)),
      trades: 100,
      perDay: 2,
      extraCost: 0,
      target: Math.round(accountBalance * 0.1),
      lossLimit: Math.round(accountBalance * 0.1),
      dailyLimit: 0,
      drawdownType: "static",
    }));
    // Sur le journal, l'état de départ est celui de l'ouverture : son risque
    // médian et son rythme, pas les valeurs d'une stratégie vierge.
    if (source === "journal") chooseJournal();
  };
  const importCsv = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setCsvError("");
    setBaseline(null);
    const rejected = rejectFile(file);
    if (rejected) {
      setCsvError(t("lab.csvInvalid"));
      return;
    }
    try {
      const prepared = readStrategyCsv(await file.text());
      setCsv({ model: prepared, name: file.name });
      setSource("csv");
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      setCsvError(
        t(
          code === "NO_PNL"
            ? "lab.csvNoPnl"
            : code === "TOO_FEW"
              ? "lab.csvTooFew"
              : "lab.csvInvalid",
        ),
      );
    }
  };
  const restore = () => {
    if (!saved) return;
    const candidate = saved.config;
    try {
      if (
        saved.version !== 1 ||
        !validStrategyConfig(candidate) ||
        (saved.reference &&
          (!Array.isArray(saved.reference) || saved.reference.some((v) => !Number.isFinite(v))))
      )
        throw Error();
      plannedModel(saved.metrics, saved.reference ?? []);
      setMetrics(saved.metrics);
      setReference(saved.reference ?? []);
      setConfig(candidate);
      setSource("manual");
      setBaseline(null);
      setPlanName(saved.name);
    } catch {
      setSaved(null);
    }
  };
  const save = () => {
    if (!model || !planName.trim()) return;
    const plan: SavedPlan = {
      version: 1,
      name: planName.trim().slice(0, 60),
      config,
      metrics: {
        ...liveMetrics,
        avgWinR: liveMetrics.avgWinR || 1.5,
        avgLossR: liveMetrics.avgLossR || 1,
      },
      reference: model.values,
    };
    writeJSON(storageKey, plan);
    if (JSON.stringify(readJSON(storageKey, null)) !== JSON.stringify(plan)) {
      setCsvError(t("lab.saveError"));
      return;
    }
    setSaved(plan);
    setPlanOpen(false);
  };
  const stress = (what: "risk" | "wr" | "cost") => {
    pin();
    if (what === "risk") updateConfig({ risk: Math.max(1, config.risk / 2) });
    else if (what === "cost") updateConfig({ extraCost: config.extraCost + config.risk * 0.05 });
    else {
      variant();
      setMetrics({
        ...liveMetrics,
        winRate: Math.max(0, liveMetrics.winRate - 0.05),
        avgWinR: liveMetrics.avgWinR || 1.5,
        avgLossR: liveMetrics.avgLossR || 1,
      });
    }
  };
  const canCompare =
    baseline &&
    baseline.config.trades === config.trades &&
    baseline.config.balance === config.balance;
  const editor = (
    <StrategyEditor
      model={model}
      sessionsAvailable={sessionsAvailable}
      effectiveSample={result?.effectiveSample ?? null}
      metrics={liveMetrics}
      onMetrics={(patch) => setMetrics((m) => ({ ...m, ...patch }))}
      config={config}
      onConfig={updateConfig}
      onVariant={variant}
      onReset={reset}
      objective={view === "objective"}
    />
  );

  return (
    <PageContainer className="mc-lab">
      <input
        ref={fileInput}
        type="file"
        accept=".csv,text/csv"
        className="hidden"
        onChange={(e) => void importCsv(e)}
        aria-label={t("lab.importCsv")}
      />
      <div className="mc-bar">
        {/* UNE SEULE BARRE. Le titre « Labo de stratégie » et « 10 000 »
            répétaient l'onglet et le compteur de trajectoires du graphe ; la
            provenance, l'échantillon et le filtre de stratégie vivaient sur une
            seconde rangée. Tout ce qui dit D'OÙ viennent les chiffres tient
            maintenant à gauche, les commandes à droite. */}
        {source ? (
          <div className="mc-source">
            {model && (
              <span className="mc-provenance">
                {t(isDemo ? "lab.demo" : source === "manual" ? "lab.hypothesis" : "lab.observed")}
              </span>
            )}
            <span>
              {source === "csv"
                ? csv
                  ? `${csv.name} · ${fill(t("lab.sample"), { n: model?.sampleSize ?? 0 })}`
                  : t("lab.csv")
                : source === "manual"
                  ? reference.length
                    ? fill(t("lab.calibratedSample"), { n: reference.length })
                    : t("lab.fixedOutcomes")
                  : fill(t("lab.sample"), { n: journal.sampleSize })}
            </span>
            {model && model.estimated > 0 && (
              <span>{fill(t("lab.estimatedR"), { n: model.estimated })}</span>
            )}
            {source === "journal" && (
              <SelectPicker
                label={t("lab.strategyFilter")}
                value={strategy}
                onChange={(v) => {
                  setStrategy(v);
                  setBaseline(null);
                }}
                options={[
                  { value: "all", label: t("lab.allStrategies") },
                  ...Array.from(new Set(trades.map((tr) => tr.strategy).filter(Boolean))).map(
                    (s) => ({ value: s, label: s }),
                  ),
                ]}
                neutralValue="all"
              />
            )}
          </div>
        ) : null}
        {source && (
          <div className="mc-bar-actions">
            <SelectPicker
              label={t("mc.source")}
              value={source}
              onChange={setSourceChoice}
              options={[
                { value: "journal", label: t("lab.journal") },
                { value: "manual", label: t("lab.scenario") },
                { value: "csv", label: t("lab.csv") },
              ]}
              disabled={false}
            />
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setBaseline(null);
                updateConfig({ seed: config.seed + 1 });
              }}
              disabled={running}
              title={t("lab.newDraw")}
              aria-label={t("lab.newDraw")}
            >
              <Dices className="h-4 w-4" />
            </Button>
          </div>
        )}
      </div>
      {csvError && (
        <p className="mc-error" role="alert">
          {csvError}
        </p>
      )}
      {!source ? (
        !ready && (
          <section className="ins-block mc-welcome">
            <FanLines />
            <h2>{t("lab.welcomeTitle")}</h2>
            <p>{t("lab.minimum")}</p>
            <div className="mc-welcome-actions">
              <Button onClick={() => setSource("manual")}>{t("lab.build")}</Button>
              <Button variant="ghost" onClick={() => fileInput.current?.click()}>
                <Upload className="h-4 w-4" />
                {t("lab.importCsv")}
              </Button>
              {saved && (
                <Button variant="ghost" onClick={restore}>
                  <Bookmark className="h-3.5 w-3.5" />
                  {t("lab.restorePlan")} · {saved.name}
                </Button>
              )}
            </div>
          </section>
        )
      ) : (
        <div className="mc-layout">
          <section className="mc-main" aria-label={t("lab.chartViews")}>
            {model && model.kind === "historical" && model.sampleSize < 30 && (
              <p className="mc-small-sample">
                {fill(t("lab.smallSample"), { n: model.sampleSize })}
              </p>
            )}
            {!model ? (
              <EmptyState
                title={t("lab.importCsv")}
                description={t("lab.csvAwaiting")}
                action={
                  <Button onClick={() => fileInput.current?.click()}>
                    <Upload className="h-4 w-4" />
                    {t("lab.importCsv")}
                  </Button>
                }
              />
            ) : !enough ? (
              <EmptyState
                icon={<FlaskConical className="h-6 w-6" />}
                title={t("lab.notEnough")}
                description={t("lab.minimum")}
              />
            ) : error ? (
              <EmptyState
                title={t("lab.computeError")}
                description={t("lab.computeErrorBody")}
                action={<Button onClick={retry}>{t("ai.retry")}</Button>}
              />
            ) : (
              <>
                <div className="ins-stage" aria-busy={running}>
                  <div className="ins-stage-head">
                    {result ? (
                      <StageFigure result={result} view={view} />
                    ) : (
                      <span className="tv-label">{t("lab.updating")}</span>
                    )}
                    <div className="ins-tools">
                      <SubNav
                        ariaLabel={t("lab.chartViews")}
                        value={view}
                        onChange={setView}
                        items={[
                          { id: "capital", label: t("lab.capital") },
                          { id: "drawdown", label: t("lab.drawdown") },
                          { id: "objective", label: t("lab.target") },
                        ]}
                      />
                      <span className="mc-status" role="status">
                        {running ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            {t("lab.updating")}
                          </>
                        ) : (
                          <>
                            <Check className="h-3 w-3" />
                            {t("lab.pathsReady")}
                          </>
                        )}
                      </span>
                    </div>
                  </div>
                  {result ? (
                    <>
                      <StrategyChart
                        result={result}
                        view={view}
                        baseline={canCompare ? baseline : null}
                        cloud={cloud}
                      />
                      <div className="mc-kpis">
                        {view === "objective" ? (
                          <>
                            <Kpi
                              label={t("lab.limitFirst")}
                              value={percent(result.failProbability)}
                              tone={result.failProbability > 0 ? "neg" : "neutral"}
                            />
                            <Kpi
                              label={t("lab.stillOpen")}
                              value={percent(result.openProbability)}
                            />
                            <Kpi
                              label={t("lab.timeToTarget")}
                              value={
                                result.medianTargetTrades === null
                                  ? "-"
                                  : String(result.medianTargetTrades)
                              }
                              hint={t("lab.winnersOnly")}
                            />
                          </>
                        ) : (
                          <>
                            <Kpi
                              label={t("lab.finishPositive")}
                              value={percent(result.profitProbability)}
                              adornment={<InfoTip text={t("lab.profitHelp")} />}
                            />
                            {view === "capital" ? (
                              <Kpi
                                label={t("lab.dd95")}
                                value={formatMoney(result.drawdown95)}
                                adornment={<InfoTip text={t("lab.dd95Help")} />}
                              />
                            ) : (
                              <Kpi
                                label={t("lab.medianReturn")}
                                value={formatMoney(result.medianPnl, { signed: true })}
                                tone={
                                  result.medianPnl > 0
                                    ? "pos"
                                    : result.medianPnl < 0
                                      ? "neg"
                                      : "neutral"
                                }
                              />
                            )}
                            <Kpi
                              label={t("lab.lossRun95")}
                              value={String(Math.round(result.longestStreak95))}
                              hint={t("lab.lossTrades")}
                              adornment={<InfoTip text={t("lab.streakHelp")} />}
                            />
                          </>
                        )}
                        {edge && (
                          <Kpi
                            label={t("lab.netEdge")}
                            value={`${edge.netExpectancyR >= 0 ? "+" : ""}${edge.netExpectancyR.toFixed(3)}R`}
                            hint={`${formatMoney(edge.netExpectancyR * config.risk, { signed: true })} / ${t("mc.tradeWord")}`}
                            tone={edge.netExpectancyR > 0 ? "pos" : "neg"}
                            adornment={<InfoTip text={t("lab.edgeHelp")} />}
                          />
                        )}
                      </div>
                      <div className="mc-levers">
                        <span className="tv-label">{t("lab.stressTitle")}</span>
                        {LEVERS.map(([what, label]) => (
                          <Button
                            key={what}
                            variant="subtle"
                            size="sm"
                            disabled={running}
                            onClick={() => stress(what)}
                          >
                            {t(label)}
                          </Button>
                        ))}
                        <span className="mc-levers-end">
                          <label className="mc-check">
                            <input
                              type="checkbox"
                              checked={cloud}
                              onChange={(e) => setCloud(e.target.checked)}
                            />
                            {t("lab.showCloud")}
                          </label>
                          <Button variant="ghost" size="sm" onClick={pin} disabled={running}>
                            <Bookmark className="h-3.5 w-3.5" />
                            {t("lab.pinReference")}
                          </Button>
                        </span>
                      </div>
                    </>
                  ) : (
                    <div className="mc-loading" role="status">
                      <Loader2 className="h-5 w-5 animate-spin" />
                    </div>
                  )}
                </div>
                {baseline && result && (
                  <section className="ins-block mc-compare">
                    <header>
                      <h3>{t("lab.comparison")}</h3>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setBaseline(null)}
                        aria-label={t("common.close")}
                      >
                        <X className="h-3.5 w-3.5" />
                      </Button>
                    </header>
                    {canCompare ? (
                      <CompareTable result={result} baseline={baseline} />
                    ) : (
                      <p>{t("lab.incomparable")}</p>
                    )}
                  </section>
                )}
              </>
            )}
          </section>
          <aside className="ins-block mc-rail">
            {editor}
            <Button
              className="w-full"
              onClick={() => {
                setPlanName(saved?.name ?? t("lab.defaultPlanName"));
                setPlanOpen(true);
              }}
              disabled={!model || running}
            >
              <Bookmark className="h-3.5 w-3.5" />
              {t("lab.savePlan")}
            </Button>
            {saved && (
              <Button variant="ghost" size="sm" className="w-full" onClick={restore}>
                {t("lab.restorePlan")}
              </Button>
            )}
          </aside>
          {result && enough && !error && (
            <details
              className="ins-block mc-disclosure"
              onToggle={(event) => setDetailsOpen(event.currentTarget.open)}
            >
              <summary>
                {t("lab.understandEdge")}
                <span>{t("lab.explore")}</span>
              </summary>
              {detailsOpen && <StrategyDetails result={result} />}
            </details>
          )}
        </div>
      )}
      <Modal
        open={planOpen}
        onClose={() => setPlanOpen(false)}
        size="sm"
        labelledBy="strategy-save-title"
      >
        <div className="p-5 space-y-4">
          <h2 id="strategy-save-title" className="tv-title">
            {t("lab.savePlan")}
          </h2>
          <Field label={t("lab.planName")} htmlFor="strategy-plan-name">
            <Input
              id="strategy-plan-name"
              value={planName}
              onChange={(e) => setPlanName(e.target.value)}
              maxLength={60}
            />
          </Field>
          <p className="tv-prose text-slate-500">{t("lab.savedLocally")}</p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setPlanOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button onClick={save} disabled={!planName.trim()}>
              {t("common.save")}
            </Button>
          </div>
        </div>
      </Modal>
    </PageContainer>
  );
}
