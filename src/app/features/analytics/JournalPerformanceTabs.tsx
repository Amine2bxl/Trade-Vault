import { useMemo, useState, type ReactNode } from "react";
import { cn } from "@/shared/ui";
import { formatMoney } from "@/shared/currency";
import {
  ArrowUpRight,
  Brain,
  CalendarDays,
  Clock,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
} from "@/shared/ui/icons";
import { openTrades } from "@/app/utils/navigate";
import { SymbolLogo } from "@/app/trading/SymbolLogo";
import { computeStats } from "@/domain/tradeCalcs";
import {
  byCombo,
  byConfluence,
  byDirection,
  byGrade,
  byStrategy,
  bySymbol,
  computeHoldStats,
  computeLiquidScore,
  computePsychology as computePsych,
  computeTimeStats,
  formatDurationMinutes,
  formatHalfHour,
  simulateHabitRules,
  SESSION_WINDOWS,
  type BehaviorSummary,
  type BucketRow,
  type SequenceStat,
  type SessionKey,
} from "@/domain/journalAnalytics";
import { computeQuantStats } from "@/domain/quantStats";
import { analyticsInsights } from "@/domain/analyticsInsights";
import type { Trade } from "@/domain/trade";
import {
  countLabel,
  JournalEmpty,
  JournalPanel,
  JournalSectionHeading,
  MiniStat,
  pctText,
  signedR,
} from "./JournalUI";
import { NewsDaysCard } from "./NewsDaysCard";
import { EdgeLabCard } from "./EdgeLabCard";
import {
  RankedRow,
  BucketRowView,
  EmptyMini,
  moneyText,
  pnlTone,
  clampRatio,
  maxAbs,
} from "./JournalTabsShared";
import { ExecutionMatrixCard } from "./ExecutionMatrixCard";
export function PerformanceTab({
  trades,
  hidden,
  allTrades,
  accountId,
  accountName,
}: {
  trades: Trade[];
  hidden: boolean;
  allTrades: Trade[];
  accountId: string | null;
  accountName: (id: string) => string;
}) {
  const combos = useMemo(() => byCombo(trades).filter((r) => r.key.includes(" · ")), [trades]);
  const strategies = useMemo(
    () => byStrategy(trades).filter((r) => r.key !== "Untagged"),
    [trades],
  );
  const untagged = useMemo(() => trades.filter((t) => !t.strategy?.trim()).length, [trades]);
  const grades = useMemo(() => byGrade(trades), [trades]);
  const symbols = useMemo(() => bySymbol(trades), [trades]);
  const directions = useMemo(() => byDirection(trades), [trades]);
  const confluences = useMemo(() => byConfluence(trades), [trades]);
  const maxCombo = useMemo(() => maxAbs(combos), [combos]);
  const maxConfluence = useMemo(() => maxAbs(confluences), [confluences]);
  const maxGrade = useMemo(() => maxAbs(grades), [grades]);
  const totalCount = Math.max(1, trades.length);

  const openCombo = (key: string) => {
    const [symbol, strategy] = key.split(" · ");
    if (symbol && strategy) openTrades({ symbol, strategy });
  };

  return (
    <div className="lj-tab-content" role="region" aria-label="Performance">
      <JournalSectionHeading
        title="What you trade, and which setups pay."
        sub={`${countLabel(trades.length)} in view · click any row to open the matching trades.`}
      />

      <div className="lj-grid-12">
        <JournalPanel
          className="lg:col-span-6"
          title="Combos that pay"
          subtitle="Symbol × setup, ranked by net P&L"
        >
          {combos.length ? (
            <div className="lj-rank-list">
              {combos.slice(0, 8).map((r) => (
                <BucketRowView
                  key={r.key}
                  row={r}
                  max={maxCombo}
                  hidden={hidden}
                  onClick={() => openCombo(r.key)}
                />
              ))}
            </div>
          ) : (
            <JournalEmpty
              title="No symbol + setup combo yet"
              body="Tag a strategy on your trades and the combos that pay will show up here."
            />
          )}
        </JournalPanel>

        <JournalPanel
          className="lg:col-span-6"
          title="Win rate by strategy"
          subtitle="Your defined edges, one row each"
        >
          {strategies.length ? (
            <div className="lj-rank-list">
              {strategies.slice(0, 8).map((r) => (
                <BucketRowView
                  key={r.key}
                  row={r}
                  max={1}
                  hidden={hidden}
                  mode="winrate"
                  onClick={() => openTrades({ strategy: r.key })}
                />
              ))}
            </div>
          ) : (
            <JournalEmpty
              title="No trades tagged to a strategy yet"
              body="Tag them on a trade to see which of your defined edges is working."
            />
          )}
          {strategies.length > 0 && untagged > 0 && (
            <p className="lj-panel-foot">
              {untagged} untagged trade{untagged === 1 ? "" : "s"} excluded.
            </p>
          )}
        </JournalPanel>

        <JournalPanel
          className="lg:col-span-5"
          title="Playbook report card"
          subtitle="P&L and win rate by trade grade (setup quality)"
        >
          {grades.length ? (
            <div className="lj-rank-list">
              {grades.map((r) => (
                <RankedRow
                  key={r.key}
                  label={
                    <span className="inline-flex items-center gap-2">
                      <span className={cn("lj-grade-badge", r.key === "A+" && "is-plus")}>
                        {r.key}
                      </span>
                      Grade {r.key}
                    </span>
                  }
                  sub={`${countLabel(r.count)} · ${pctText(r.winRate)} win`}
                  value={hidden ? "••••" : formatMoney(r.pnl, { signed: true, whole: true })}
                  secondary={r.avgR !== null ? `avg ${signedR(r.avgR)}` : undefined}
                  ratio={Math.abs(r.pnl) / maxGrade}
                  tone={pnlTone(r.pnl)}
                  valueTone={`lj-val ${pnlTone(r.pnl)}`}
                  hidden={hidden}
                  onClick={r.key === "A+" ? () => openTrades({ aplus: true }) : undefined}
                />
              ))}
            </div>
          ) : (
            <JournalEmpty
              title="No grade yet"
              body="Score a setup from 1 to 5 stars on your trades to build the report card."
            />
          )}
        </JournalPanel>

        <JournalPanel
          className="lg:col-span-7"
          title="What you trade"
          subtitle="By symbol and by trade type"
        >
          <div className="lj-subblock">
            <p className="lj-subblock-title">By symbol</p>
            {symbols.length ? (
              <div className="lj-symbol-list">
                {symbols.slice(0, 6).map((r) => (
                  <button
                    key={r.key}
                    type="button"
                    className="lj-symbol-row"
                    onClick={() => openTrades({ symbol: r.key })}
                  >
                    <SymbolLogo symbol={r.key} size="sm" />
                    <span className="lj-symbol-name">{r.key}</span>
                    <span className="lj-symbol-share" aria-hidden="true">
                      <span
                        style={{
                          width: `${hidden ? 0 : clampRatio(r.count / totalCount) * 100}%`,
                        }}
                      />
                    </span>
                    <span className="lj-symbol-count">
                      {r.count} · {pctText(r.winRate)}
                    </span>
                    <span className={cn("lj-symbol-pnl", pnlTone(r.pnl))}>
                      {hidden ? "••••" : formatMoney(r.pnl, { signed: true, compact: true })}
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <EmptyMini>No symbol in this selection.</EmptyMini>
            )}
          </div>
          <div className="lj-subblock">
            <p className="lj-subblock-title">By trade type</p>
            {directions.length ? (
              <div className="lj-direction-grid">
                {directions.map((r) => (
                  <button
                    key={r.key}
                    type="button"
                    className="lj-direction-card"
                    onClick={() => openTrades({ direction: r.key as "long" | "short" | "be" })}
                  >
                    <span className="lj-direction-name">
                      {r.key === "long" ? "Long" : r.key === "short" ? "Short" : "Break-even"}
                    </span>
                    <span className="lj-direction-wr">{pctText(r.winRate)}</span>
                    <span className="lj-direction-sub">
                      {countLabel(r.count)} ·{" "}
                      {hidden ? "••••" : formatMoney(r.pnl, { signed: true, whole: true })}
                    </span>
                    <span className="lj-direction-track" aria-hidden="true">
                      <span
                        style={{
                          width: `${hidden ? 0 : clampRatio(r.winRate ?? 0) * 100}%`,
                        }}
                      />
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <EmptyMini>No long or short direction logged in this selection.</EmptyMini>
            )}
          </div>
        </JournalPanel>

        <JournalPanel
          className="lg:col-span-12"
          title="Confluences that pay"
          subtitle="Tick confluences on your trades to see which ones pay"
        >
          {confluences.length ? (
            <div className="lj-rank-list lj-rank-cols">
              {confluences.slice(0, 10).map((r) => (
                <RankedRow
                  key={r.key}
                  label={r.key}
                  sub={`${countLabel(r.count)} · ${pctText(r.winRate)} win`}
                  value={hidden ? "••••" : formatMoney(r.pnl, { signed: true, whole: true })}
                  secondary={r.avgR !== null ? `avg ${signedR(r.avgR)}` : undefined}
                  ratio={Math.abs(r.pnl) / maxConfluence}
                  tone={pnlTone(r.pnl)}
                  valueTone={`lj-val ${pnlTone(r.pnl)}`}
                  hidden={hidden}
                  onClick={() => openTrades({ confluence: r.key })}
                />
              ))}
            </div>
          ) : (
            <EmptyMini>No confluence tagged on these trades yet.</EmptyMini>
          )}
        </JournalPanel>
      </div>

      <JournalSectionHeading
        title="Execution & edge lab"
        sub="The advanced cuts: session context, intent, reflection and outcome testing."
      />
      <div className="lj-stack">
        <ExecutionMatrixSlot trades={trades} />
        <EdgeLabSlot
          trades={trades}
          allTrades={allTrades}
          accountId={accountId}
          accountName={accountName}
        />
      </div>
    </div>
  );
}

/* Deux slots minces : les composants avancés restent intacts et ne sont
   rendus que dans l'onglet Performance. */
function ExecutionMatrixSlot({ trades }: { trades: Trade[] }) {
  return <ExecutionMatrixCard trades={trades} />;
}

function EdgeLabSlot(props: {
  trades: Trade[];
  allTrades: Trade[];
  accountId: string | null;
  accountName: (id: string) => string;
}) {
  return <EdgeLabCard {...props} />;
}

/* ── TIME ─────────────────────────────────────────────────────────────────── */

const SESSION_LABEL: Record<SessionKey, string> = {
  asia: "Asia",
  london: "London",
  ny_am: "NY AM",
  ny_pm: "NY PM",
};

const CLOCK_SEGMENTS: { key: SessionKey; left: number; width: number }[] = [
  { key: "asia", left: 0, width: 8.333 },
  { key: "london", left: 8.333, width: 25 },
  { key: "ny_am", left: 33.333, width: 16.667 },
  { key: "ny_pm", left: 50, width: 25 },
  { key: "asia", left: 75, width: 25 },
];

function sessionToFilter(key: SessionKey): "asia" | "london" | "newyork" {
  if (key === "asia") return "asia";
  if (key === "london") return "london";
  return "newyork";
}
