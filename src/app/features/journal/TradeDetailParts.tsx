import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Bold, Highlighter, Italic, Star, Underline } from "@/shared/ui/icons";
import { Trade, isBreakEven } from "@/app/types";
import { measuredR } from "@/domain/trade";
import { formatPnl, getDuration } from "@/domain/tradeCalcs";
import { cn } from "@/shared/ui/cn";
import { useT } from "@/app/i18n/LanguageContext";
import { useAuth } from "@/app/contexts/AuthContext";
import { upsertTrade } from "@/app/store/trades";
import type { TradeIntent, TradeReflection } from "@/app/store/tradeIntel";
import { RichTextarea } from "@/shared/ui";
import { formatMoney } from "@/shared/currency";
import { platformLabel } from "@/modules/platforms/types";

/**
 * LES BLOCS DE L'APERÇU D'UN TRADE — une seule écriture pour deux formes.
 *
 * L'aperçu existe en modale (bureau) et en feuille plein écran (téléphone).
 * Les deux montrent les mêmes informations, rangées différemment. Tout est à
 * plat, sans panneau encadré : des groupes séparés par l'espace, des libellés
 * discrets et des valeurs alignées.
 */

type TradeProps = { trade: Trade };
/** `label={false}` : le titre est déjà porté par la section repliable qui
 *  contient le bloc (feuille mobile) — on ne le répète pas. */
type LabeledProps = TradeProps & { label?: boolean };

/** Les repères du trade : entrée, sortie, durée et qualité. `quiet` : une
 *  rangée discrète sous la capture (bureau). */
export function TradeMetrics({
  trade,
  dense = false,
  includeRR = true,
  quiet = false,
}: TradeProps & { dense?: boolean; includeRR?: boolean; quiet?: boolean }) {
  const { t } = useT();
  const r = measuredR(trade);
  const cases: { key: string; label: string; value: ReactNode; tone?: string }[] = [
    { key: "entry", label: t("tradeDetail.entry"), value: trade.entryTime || "—" },
    { key: "exit", label: t("tradeDetail.exit"), value: trade.exitTime || "—" },
    {
      key: "duration",
      label: t("tradeDetail.duration"),
      value: getDuration(trade.entryTime, trade.exitTime),
    },
    ...(includeRR
      ? [
          {
            key: "rr",
            label: t("tradeDetail.rr"),
            value: r === null ? "—" : `${r.toFixed(2)}R`,
            tone:
              r === null ? "text-slate-500" : trade.pnl >= 0 ? "text-emerald-400" : "text-red-400",
          },
        ]
      : []),
    {
      key: "quality",
      label: t("tradeDetail.quality"),
      value: trade.reviewPending ? (
        "—"
      ) : (
        <span
          className="flex items-center gap-0.5 pt-0.5"
          role="img"
          aria-label={`${trade.setupQuality}/5`}
        >
          {Array.from({ length: 5 }, (_, i) => (
            <Star
              key={i}
              className={cn(
                quiet ? "h-3 w-3" : "h-3.5 w-3.5",
                i < trade.setupQuality ? "fill-current text-slate-200" : "text-slate-600",
              )}
            />
          ))}
        </span>
      ),
    },
  ];
  return (
    <div
      className={cn(
        "tv-tdetail-metrics",
        dense && "tv-tdetail-metrics-dense",
        quiet && "tv-tdetail-metrics-quiet",
      )}
    >
      {cases.map((c) => (
        <div key={c.key} className="tv-tdetail-metric">
          <div className="tv-label text-slate-500">{c.label}</div>
          <div className={cn("tv-figure mt-1 text-sm", c.tone ?? "text-white")}>{c.value}</div>
        </div>
      ))}
    </div>
  );
}

/** Un niveau de prix : « 11 990 » ou « 11 990 → 12 002 » s'il a bougé. */
function levelText(
  initial: number | null | undefined,
  current: number | null | undefined,
): string | null {
  if (initial == null && current == null) return null;
  const f = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 6 });
  if (initial != null && current != null && current !== initial)
    return `${f(initial)} → ${f(current)}`;
  return f((initial ?? current) as number);
}

/** Le risque du trade : une liste de couples libellé / valeur, sans cadre. */
export function TradeRisk({ trade }: TradeProps) {
  const { t } = useT();
  const stop = levelText(trade.initialStopLoss, trade.currentStopLoss);
  const target = levelText(trade.initialTakeProfit, trade.currentTakeProfit);
  const rows: { key: string; label: string; value?: string; tone?: string }[] = [
    ...(trade.source === "backtest"
      ? [
          {
            key: "backtest",
            label: t("trade.backtestFrom").replace("{platform}", platformLabel(trade.platform)),
          },
        ]
      : []),
    ...(stop ? [{ key: "stop", label: t("tradeDetail.stopLoss"), value: stop }] : []),
    ...(target ? [{ key: "target", label: t("tradeDetail.takeProfit"), value: target }] : []),
    ...(trade.riskAmount > 0
      ? [{ key: "risk", label: t("tradeDetail.risk"), value: formatMoney(trade.riskAmount) }]
      : []),
    ...(trade.mae != null
      ? [
          {
            key: "mae",
            label: "MAE",
            value: formatMoney(-Math.abs(trade.mae)),
            tone: "text-red-400",
          },
        ]
      : []),
    ...(trade.mfe != null
      ? [
          {
            key: "mfe",
            label: "MFE",
            value: formatMoney(Math.abs(trade.mfe), { signed: true }),
            tone: "text-emerald-400",
          },
        ]
      : []),
    ...(trade.slippage != null
      ? [
          {
            key: "slippage",
            label: t("trade.slippage"),
            value: formatMoney(trade.slippage),
            tone: "text-slate-300",
          },
        ]
      : []),
  ];
  if (rows.length === 0) return null;
  return (
    <dl className="tv-tdetail-list">
      {rows.map((row) => (
        <div key={row.key} className="tv-tdetail-row">
          <dt>{row.label}</dt>
          {row.value !== undefined && <dd className={row.tone ?? "text-white"}>{row.value}</dd>}
        </div>
      ))}
    </dl>
  );
}

/** Le niveau de confiance : un pourcentage et un filet qui se remplit. */
export function TradeConfidence({ trade }: TradeProps) {
  const { t } = useT();
  if (trade.reviewPending || trade.confidence == null) return null;
  const level = Math.min(100, Math.max(0, trade.confidence));
  const tone = level >= 75 ? "text-emerald-400" : level >= 50 ? "text-slate-200" : "text-red-400";
  const fill =
    level >= 75 ? "bg-emerald-400/85" : level >= 50 ? "bg-amber-400/85" : "bg-red-400/85";
  return (
    <div className="tv-tdetail-conf">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-xs text-slate-500">{t("tradeDetail.confidenceLevel")}</span>
        <span className={cn("tv-figure text-sm font-semibold", tone)}>{level}%</span>
      </div>
      <div className="tv-tdetail-conftrack" aria-hidden>
        <div
          className={cn("tv-tdetail-conffill", fill)}
          style={{ transform: `scaleX(${level / 100})` }}
        />
      </div>
    </div>
  );
}

/** Les confluences : des étiquettes lisibles, sans lien de redirection. */
export function TradeConfluences({ trade, label = true }: LabeledProps) {
  const { t } = useT();
  if (trade.confluences.length === 0) return null;
  return (
    <div>
      {label && (
        <span className="tv-label mb-2 block text-slate-500">{t("tradeDetail.confluences")}</span>
      )}
      <div className="flex flex-wrap gap-1.5">
        {trade.confluences.map((c) => (
          <span key={c} className="tv-tdetail-chip">
            {c}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Les erreurs : mêmes étiquettes, teinte rouge très douce, sans lien. */
export function TradeMistakes({ trade, label = true }: LabeledProps) {
  const { t } = useT();
  if (trade.mistakes.length === 0) return null;
  return (
    <div>
      {label && (
        <span className="tv-label mb-2 block text-slate-500">{t("tradeDetail.mistakes")}</span>
      )}
      <div className="flex flex-wrap gap-1.5">
        {trade.mistakes.map((m) => (
          <span key={m} className="tv-tdetail-chip tv-tdetail-chip-mistake">
            {m}
          </span>
        ))}
      </div>
    </div>
  );
}

/** AVANT → APRÈS (Phase 0b Step 6I). Absent si rien n'a été capturé. */
export function TradeIntentFlow({
  trade,
  intent,
  reflection,
  label = true,
  stacked = false,
  showResult = true,
}: {
  trade: Trade;
  intent: TradeIntent | null;
  reflection: TradeReflection | null;
  label?: boolean;
  stacked?: boolean;
  /** Le résultat est déjà dans l'en-tête du trade : pas de doublon. */
  showResult?: boolean;
}) {
  const { t } = useT();
  const be = isBreakEven(trade);
  const emotionKey = (e: string) => `session.state${e.charAt(0).toUpperCase() + e.slice(1)}`;
  const planRespectedLabel = (p: TradeReflection["planRespected"]) =>
    p === "yes"
      ? t("tradeDetail.planYes")
      : p === "partial"
        ? t("tradeDetail.planPartial")
        : p === "no"
          ? t("tradeDetail.planNo")
          : "—";
  if (!intent && !reflection) return null;
  const rows = (items: { key: string; label: string; value: ReactNode; italic?: boolean }[]) => (
    <dl className="tv-tdetail-list">
      {items.map((item) => (
        <div key={item.key} className="tv-tdetail-row">
          <dt>{item.label}</dt>
          <dd className={cn(item.italic && "font-sans font-normal italic")}>{item.value}</dd>
        </div>
      ))}
    </dl>
  );
  return (
    <div className="space-y-3">
      {label && (
        <span className="tv-label block text-slate-500">{t("tradeDetail.intentFlow")}</span>
      )}
      <div className={cn("grid grid-cols-1 gap-x-8 gap-y-5", !stacked && "sm:grid-cols-2")}>
        {intent ? (
          <div>
            <div className="tv-label mb-2 text-white/70">{t("tradeDetail.intent")}</div>
            {rows([
              ...(intent.setup
                ? [{ key: "setup", label: t("tradeDetail.intentSetup"), value: intent.setup }]
                : []),
              ...(intent.reasoning
                ? [
                    {
                      key: "reasoning",
                      label: t("tradeDetail.intentReasoning"),
                      value: intent.reasoning,
                    },
                  ]
                : []),
              ...(intent.confidence != null
                ? [
                    {
                      key: "confidence",
                      label: t("tradeDetail.intentConfidence"),
                      value: `${intent.confidence}%`,
                    },
                  ]
                : []),
              ...(intent.plannedRisk != null
                ? [
                    {
                      key: "risk",
                      label: t("tradeDetail.intentRisk"),
                      value: formatMoney(intent.plannedRisk),
                    },
                  ]
                : []),
              ...(intent.plan
                ? [
                    {
                      key: "plan",
                      label: t("tradeDetail.intentPlan"),
                      value: intent.plan,
                      italic: true,
                    },
                  ]
                : []),
              ...(intent.emotion
                ? [
                    {
                      key: "emotion",
                      label: t("tradeDetail.intentEmotion"),
                      value: t(emotionKey(intent.emotion) as never),
                    },
                  ]
                : []),
            ])}
          </div>
        ) : null}
        {reflection ? (
          <div>
            <div className="tv-label mb-2 text-amber-300/90">{t("tradeDetail.reflection")}</div>
            {rows([
              {
                key: "plan",
                label: t("tradeDetail.reflectionPlan"),
                value: planRespectedLabel(reflection.planRespected),
              },
              ...(reflection.reason
                ? [
                    {
                      key: "reason",
                      label: t("tradeDetail.reflectionReason"),
                      value: t(`trade.reason.${reflection.reason}` as never),
                    },
                  ]
                : []),
              ...(reflection.note
                ? [
                    {
                      key: "note",
                      label: t("tradeDetail.reflectionNote"),
                      value: reflection.note,
                      italic: true,
                    },
                  ]
                : []),
            ])}
          </div>
        ) : null}
      </div>
      {showResult && (
        <div className="flex items-center gap-2 text-xs text-slate-300">
          <span className="tv-label text-slate-500">{t("tradeDetail.result")}</span>
          <span
            className={cn(
              "tv-figure",
              be ? "text-slate-300" : trade.pnl >= 0 ? "text-emerald-400" : "text-red-400",
            )}
          >
            {formatPnl(trade.pnl)}
          </span>
          <span className="text-slate-500">·</span>
          <span className="tv-figure text-white">
            {(() => {
              const r = measuredR(trade);
              return r === null ? "—" : `${r.toFixed(2)}R`;
            })()}
          </span>
        </div>
      )}
    </div>
  );
}

/** Les styles de la note : la même barre fixe que la mini-barre de sélection. */
const NOTE_TOOLS = [
  { cmd: "bold", icon: Bold },
  { cmd: "italic", icon: Italic },
  { cmd: "underline", icon: Underline },
  { cmd: "highlight", icon: Highlighter },
] as const;
type NoteCommand = (typeof NOTE_TOOLS)[number]["cmd"];

/**
 * LES NOTES, MODIFIABLES SUR PLACE — dans la modale comme dans la feuille.
 *
 * Pas de cadre : le texte vit directement sur la fiche, la barre de mise en
 * forme est toujours là (gras, italique, souligné, surligner) et la note
 * s'enregistre quand le champ perd le focus. Le surlignage reste aussi
 * accessible par la mini-barre qui suit la sélection et par ⌘/Ctrl + Maj + H.
 */
export function TradeNotesEditor({
  trade,
  label = true,
  className,
}: TradeProps & { label?: boolean; className?: string }) {
  const { t } = useT();
  const { user } = useAuth();
  const userId = user?.id;
  const id = useId();
  const [draft, setDraft] = useState(trade.notes ?? "");
  const [state, setState] = useState<"idle" | "saving" | "saved">("idle");
  const formatRef = useRef<((cmd: NoteCommand) => void) | null>(null);
  const baseline = useRef(trade.notes ?? "");

  // Le brouillon suit le trade affiché, pas chaque réaffichage de la liste.
  useEffect(() => {
    baseline.current = trade.notes ?? "";
    setDraft(baseline.current);
    setState("idle");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trade.id]);

  const save = async () => {
    if (!userId || draft === baseline.current) return;
    setState("saving");
    try {
      await upsertTrade(userId, { ...trade, notes: draft });
      baseline.current = draft;
      setState("saved");
    } catch {
      setState("idle");
    }
  };

  // Fermer la fiche juste après avoir tapé (sans quitter le champ) enregistre
  // quand même la note : le dernier brouillon part au démontage.
  const latest = useRef({ draft, trade });
  latest.current = { draft, trade };
  useEffect(() => {
    return () => {
      const { draft: d, trade: tr } = latest.current;
      if (userId && d !== baseline.current) void upsertTrade(userId, { ...tr, notes: d });
    };
  }, [userId]);

  const labels = {
    toolbar: t("richText.toolbar"),
    bold: t("richText.bold"),
    italic: t("richText.italic"),
    underline: t("richText.underline"),
    highlight: t("richText.highlight"),
  };

  return (
    <div className={cn("flex min-h-0 flex-col", className)}>
      {label && (
        <div className="mb-2 flex items-center justify-between gap-3">
          <span className="tv-label text-slate-500">{t("tradeDetail.notes")}</span>
          <div className="flex items-center gap-2">
            <span className="tv-tdetail-notestate" aria-live="polite">
              {state === "saved" ? t("common.saved") : ""}
            </span>
            <div role="toolbar" aria-label={labels.toolbar} className="tv-tdetail-notetools">
              {NOTE_TOOLS.map(({ cmd, icon: Icon }) => (
                <button
                  key={cmd}
                  type="button"
                  aria-label={labels[cmd]}
                  title={labels[cmd]}
                  // Garde la sélection et le focus dans l'éditeur.
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => formatRef.current?.(cmd)}
                  className="tv-tdetail-notetool"
                >
                  <Icon className="h-3.5 w-3.5" strokeWidth={2.25} aria-hidden />
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
      <div
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            void save();
          }
        }}
      >
        <RichTextarea
          id={id}
          value={draft}
          onChange={(v) => {
            setDraft(v);
            setState("idle");
          }}
          labels={labels}
          aria-label={t("tradeDetail.notes")}
          placeholder={t("trade.notesPlaceholder")}
          className="tv-tdetail-noteedit"
          maxGrowPx={0}
          formatRef={formatRef}
        />
      </div>
    </div>
  );
}
