import { useEffect, useState } from "react";
import {
  ShieldCheck,
  Plus,
  Trash2,
  X,
  Clock,
  Percent,
  Hash,
  OctagonX,
  PenLine,
} from "@/shared/ui/icons";
import { useAuth } from "@/app/contexts/AuthContext";
import { useT } from "@/app/i18n/LanguageContext";
import { cn } from "@/shared/ui/cn";
import {
  type TradingRule,
  type RuleKind,
  loadTradingRules,
  saveTradingRules,
} from "@/app/trading/tradingRules";
import { addRule, isLinkedKind, linkedRuleText } from "@/domain/planRules";
import { Button } from "@/shared/ui";
import { useLiveTable } from "@/app/hooks/useLiveTable";

// "Mes règles de trading" card on the profile page. The trader writes their
// own rules; structured kinds are auto-checked on every trade save (the
// anti-bias push), custom ones stand as written commitments.

const KIND_META: Record<
  RuleKind,
  { icon: typeof Clock; needsValue: "time" | "number" | null; defFr: string; defEn: string }
> = {
  no_trade_after: {
    icon: Clock,
    needsValue: "time",
    defFr: "Pas de trade après {v}",
    defEn: "No trades after {v}",
  },
  no_trade_before: {
    icon: Clock,
    needsValue: "time",
    defFr: "Pas de trade avant {v}",
    defEn: "No trades before {v}",
  },
  max_risk_pct: {
    icon: Percent,
    needsValue: "number",
    defFr: "",
    defEn: "",
  },
  max_trades_day: {
    icon: Hash,
    needsValue: "number",
    defFr: "",
    defEn: "",
  },
  stop_after_losses: {
    icon: OctagonX,
    needsValue: "number",
    defFr: "",
    defEn: "",
  },
  custom: { icon: PenLine, needsValue: null, defFr: "", defEn: "" },
};

export default function TradingRulesSection({
  onEdit,
}: {
  /** Prévient le plan affiché au-dessus : il montre les mêmes limites. */
  onEdit?: (before: TradingRule[], after: TradingRule[]) => void;
}) {
  const { user } = useAuth();
  const { t, lang } = useT();
  const fr = lang === "fr";
  const [rules, setRules] = useState<TradingRule[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [adding, setAdding] = useState(false);
  const [kind, setKind] = useState<RuleKind>("no_trade_after");
  const [value, setValue] = useState("");
  const [text, setText] = useState("");

  useEffect(() => {
    if (!user) return;
    let active = true;
    loadTradingRules(user.id)
      .then((r) => active && setRules(r))
      .catch(() => {})
      .finally(() => active && setLoaded(true));
    return () => {
      active = false;
    };
  }, [user]);

  // Règles changées sur un autre appareil (ou acceptées depuis Jarvis) : relues
  // depuis la ligne du profil en cache.
  useLiveTable("profiles", () => {
    if (!user) return;
    loadTradingRules(user.id)
      .then((r) => setRules(r))
      .catch(() => {});
  });

  // Une limite changée dans le plan, juste au-dessus, change la règle ici.
  useEffect(() => {
    const onUpdate = (e: Event) => setRules((e as CustomEvent<TradingRule[]>).detail ?? []);
    window.addEventListener("tv-rules-updated", onUpdate);
    return () => window.removeEventListener("tv-rules-updated", onUpdate);
  }, []);

  const persist = async (next: TradingRule[]) => {
    onEdit?.(rules, next);
    setRules(next);
    if (!user) return;
    try {
      await saveTradingRules(user.id, next);
      // The app-level rule checker caches rules in a ref — tell it to refresh.
      window.dispatchEvent(new CustomEvent("tv-rules-updated", { detail: next }));
    } catch (e) {
      console.error("Failed to save rules", e);
    }
  };

  const defaultText = (k: RuleKind, v: string) =>
    isLinkedKind(k)
      ? linkedRuleText(k, v || "…", fr)
      : (fr ? KIND_META[k].defFr : KIND_META[k].defEn).replace("{v}", v || "…");

  const add = () => {
    const meta = KIND_META[kind];
    if (meta.needsValue && !value.trim()) return;
    const finalText = text.trim() || defaultText(kind, value.trim());
    if (!finalText || finalText.includes("…")) return;
    const rule: TradingRule = {
      id: crypto.randomUUID(),
      kind,
      value: value.trim(),
      text: finalText,
      enabled: true,
    };
    void persist(addRule(rules, rule));
    setAdding(false);
    setValue("");
    setText("");
  };

  const kindLabel = (k: RuleKind) => t(`rules.kind.${k}` as Parameters<typeof t>[0]);

  return (
    <div className="glass rounded-3xl p-3 md:p-4 space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="tv-title flex items-center gap-2.5">
          <span className="card-header-icon shrink-0">
            <ShieldCheck className="h-4 w-4" />
          </span>
          {t("rules.title")}
        </h2>
        {!adding && (
          <button
            onClick={() => setAdding(true)}
            className="flex items-center gap-1.5 h-8 px-3 rounded-lg bg-white/10 border border-white/12 text-xs font-bold text-white hover:bg-white/15 transition"
          >
            <Plus className="w-3.5 h-3.5" /> {t("rules.add")}
          </button>
        )}
      </div>
      {/* Existing rules */}
      {loaded && rules.length === 0 && !adding && (
        <div className="rounded-xl border border-dashed border-white/[0.1] px-4 py-5 text-center text-xs text-slate-500">
          {t("rules.empty")}
        </div>
      )}
      <div className="space-y-2">
        {rules.map((r) => {
          const Icon = KIND_META[r.kind].icon;
          return (
            <div
              key={r.id}
              className={cn(
                "flex items-center gap-3 px-3.5 py-2.5 rounded-xl border transition",
                r.enabled
                  ? "bg-white/[0.03] border-white/[0.07]"
                  : "bg-white/[0.015] border-white/[0.04] opacity-55",
              )}
            >
              <span className="w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center text-white/70 shrink-0">
                <Icon className="w-4 h-4" />
              </span>
              <div className="flex-1 min-w-0">
                <div className="text-[13px] font-semibold text-white truncate">{r.text}</div>
                <div className="text-[10px] text-slate-500">
                  {r.kind === "custom" ? t("rules.manualCheck") : t("rules.autoCheck")}
                </div>
              </div>
              <button
                onClick={() =>
                  persist(rules.map((x) => (x.id === r.id ? { ...x, enabled: !x.enabled } : x)))
                }
                aria-label={r.enabled ? t("rules.disable") : t("rules.enable")}
                className={cn(
                  "w-10 h-5.5 rounded-full p-0.5 shrink-0 transition-colors",
                  r.enabled ? "bg-white/10" : "bg-white/[0.12]",
                )}
              >
                <div
                  className={cn(
                    "w-4.5 h-4.5 rounded-full bg-white transition-transform",
                    r.enabled && "translate-x-[18px]",
                  )}
                />
              </button>
              <button
                onClick={() => persist(rules.filter((x) => x.id !== r.id))}
                aria-label={t("common.delete")}
                className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-600 hover:text-red-400 hover:bg-red-500/10 shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          );
        })}
      </div>

      {/* Add form */}
      {adding && (
        <div className="rounded-2xl border border-white/12 bg-white/[0.03] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-white uppercase tracking-wider">
              {t("rules.new")}
            </span>
            <button
              onClick={() => setAdding(false)}
              aria-label={t("common.close")}
              className="text-slate-500 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {(Object.keys(KIND_META) as RuleKind[]).map((k) => {
              const Icon = KIND_META[k].icon;
              return (
                <button
                  key={k}
                  onClick={() => {
                    setKind(k);
                    setText("");
                  }}
                  className={cn(
                    "flex items-center gap-2 rounded-xl px-3 py-2 border text-left text-xs font-semibold transition",
                    kind === k
                      ? "bg-white/15 border-white/25 text-white"
                      : "bg-white/[0.04] border-white/[0.08] text-slate-400 hover:border-white/20",
                  )}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{kindLabel(k)}</span>
                </button>
              );
            })}
          </div>
          {KIND_META[kind].needsValue && (
            <input
              type={KIND_META[kind].needsValue === "time" ? "time" : "number"}
              inputMode="decimal"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder={KIND_META[kind].needsValue === "time" ? "18:00" : "1"}
              className="w-full h-10 bg-white/[0.04] border border-white/[0.08] rounded-xl px-3 text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-white/20"
            />
          )}
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={
              kind === "custom" ? t("rules.customPlaceholder") : defaultText(kind, value || "…")
            }
            maxLength={120}
            className="w-full h-10 bg-white/[0.04] border border-white/[0.08] rounded-xl px-3 text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-white/20"
          />
          <Button onClick={add}>{t("rules.save")}</Button>
        </div>
      )}
    </div>
  );
}
