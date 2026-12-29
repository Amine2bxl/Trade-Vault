import { useEffect, useState } from "react";
import { Plus, Trash2, Check, X } from "@/shared/ui/icons";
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
import { useLiveTable } from "@/app/hooks/useLiveTable";

// "Mes règles de trading" card on the profile page. The trader writes their
// own rules; structured kinds are auto-checked on every trade save (the
// anti-bias push), custom ones stand as written commitments.

const KIND_META: Record<
  RuleKind,
  { needsValue: "time" | "number" | null; defFr: string; defEn: string }
> = {
  no_trade_after: {
    needsValue: "time",
    defFr: "Pas de trade après {v}",
    defEn: "No trades after {v}",
  },
  no_trade_before: {
    needsValue: "time",
    defFr: "Pas de trade avant {v}",
    defEn: "No trades before {v}",
  },
  max_risk_pct: { needsValue: "number", defFr: "", defEn: "" },
  max_trades_day: { needsValue: "number", defFr: "", defEn: "" },
  stop_after_losses: { needsValue: "number", defFr: "", defEn: "" },
  custom: { needsValue: null, defFr: "", defEn: "" },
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

  /* Des lignes de texte, rien d'autre : une case carrée pour activer, le
     texte de la règle, sa nature en petit, une croix pour l'effacer. Le
     formulaire d'ajout est à plat lui aussi — un choix, une valeur, un
     texte, pas de cartes ni de pastilles. */
  return (
    <div className="tvplan-rules">
      {loaded && rules.length === 0 && !adding && (
        <p className="tvplan-empty">{t("rules.empty")}</p>
      )}
      {rules.length > 0 && (
        <ul className="tvplan-rulelist">
          {rules.map((r) => (
            <li key={r.id} className="tvplan-rule" data-off={r.enabled ? undefined : ""}>
              <button
                type="button"
                role="switch"
                aria-checked={r.enabled}
                aria-label={r.enabled ? t("rules.disable") : t("rules.enable")}
                onClick={() =>
                  persist(rules.map((x) => (x.id === r.id ? { ...x, enabled: !x.enabled } : x)))
                }
                className="tvplan-check"
                data-on={r.enabled ? "" : undefined}
              >
                {r.enabled && <Check className="h-3 w-3" aria-hidden />}
              </button>
              <div className="tvplan-rulebody">
                <div className="tvplan-ruletxt">{r.text}</div>
                <div className="tvplan-rulehint">
                  {r.kind === "custom" ? t("rules.manualCheck") : t("rules.autoCheck")}
                </div>
              </div>
              <button
                type="button"
                onClick={() => persist(rules.filter((x) => x.id !== r.id))}
                aria-label={t("common.delete")}
                title={t("common.delete")}
                className="tvplan-iconbtn"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {!adding && (
        <button type="button" onClick={() => setAdding(true)} className="tvplan-addbtn">
          <Plus className="h-3.5 w-3.5" aria-hidden /> {t("rules.add")}
        </button>
      )}

      {adding && (
        <div className="tvplan-ruleform">
          <div className="tvplan-ruleformrow">
            <label className="tvplan-field">
              <span className="tvplan-label">{t("rules.new")}</span>
              <select
                value={kind}
                onChange={(e) => {
                  setKind(e.target.value as RuleKind);
                  setText("");
                }}
                className="tvplan-input tvplan-select"
              >
                {(Object.keys(KIND_META) as RuleKind[]).map((k) => (
                  <option key={k} value={k}>
                    {kindLabel(k)}
                  </option>
                ))}
              </select>
            </label>
            {KIND_META[kind].needsValue && (
              <label className="tvplan-field">
                <span className="tvplan-label">{kindLabel(kind)}</span>
                <input
                  type={KIND_META[kind].needsValue === "time" ? "time" : "number"}
                  inputMode="decimal"
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                  placeholder={KIND_META[kind].needsValue === "time" ? "18:00" : "1"}
                  className="tvplan-input tv-figure"
                />
              </label>
            )}
          </div>
          <label className="tvplan-field">
            <span className="tvplan-label">{t("rules.new")}</span>
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={
                kind === "custom" ? t("rules.customPlaceholder") : defaultText(kind, value || "…")
              }
              maxLength={120}
              className="tvplan-input"
            />
          </label>
          <div className="tvplan-ruleformactions">
            <button type="button" onClick={add} className="tvplan-savebtn">
              {t("rules.save")}
            </button>
            <button
              type="button"
              onClick={() => setAdding(false)}
              aria-label={t("common.close")}
              className="tvplan-iconbtn"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
