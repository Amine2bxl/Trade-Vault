import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Layers } from "@/shared/ui/icons";
import { useAccounts } from "../contexts/AccountContext";
import { useT } from "../i18n/LanguageContext";
import { cn } from "@/shared/ui/cn";
import { TYPE_LABEL_KEY, getAccountIcon } from "./accountVisuals";
import { formatMoney, useCurrency } from "@/shared/currency";

/** La teinte du compte : celle du thème, jamais une couleur figée. */
const TINT = {
  fg: "var(--tv-accent)",
  bg: "rgb(var(--tv-accent-rgb) / 0.14)",
};

/**
 * LE COMPTE DE LA BARRE DU HAUT — coin haut droit, façon Orbita : pastille du
 * compte actif, menu des comptes et sous-comptes (le principal en tête), puis
 * « Gérer les comptes » qui ouvre les réglages Comptes.
 */
export default function TopAccount({ onManage }: { onManage: () => void }) {
  const { accounts, activeAccount, mainAccount, switchAccount } = useAccounts();
  const { t } = useT();
  useCurrency(); // redessine les soldes quand la devise change
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!activeAccount) {
    return <div className="top-account-skeleton" aria-hidden="true" />;
  }

  const ActiveIcon = getAccountIcon(activeAccount);
  const balance = formatMoney(activeAccount.startingBalance, { whole: true });
  const ordered = mainAccount
    ? [mainAccount, ...accounts.filter((a) => a.id !== mainAccount.id)]
    : accounts;

  return (
    <div className="top-account" ref={ref}>
      <button
        type="button"
        className="top-account-btn"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${activeAccount.name} — ${balance} — ${t("account.switch")}`}
        title={t("account.switch")}
      >
        <span className="top-account-dot" style={{ background: TINT.bg, color: TINT.fg }}>
          <ActiveIcon className="h-3.5 w-3.5" aria-hidden />
        </span>
        <span className="top-account-name">{activeAccount.name}</span>
        <ChevronDown
          className={cn("top-account-caret h-3.5 w-3.5", open && "rotate-180")}
          aria-hidden
        />
      </button>

      {open && (
        <div className="top-account-menu" role="menu" aria-label={t("account.title")}>
          <div className="top-account-head">
            <span>{t("account.title")}</span>
            <span className="tv-num">{accounts.length}</span>
          </div>
          <div className="top-account-list">
            {ordered.map((a) => {
              const Icon = getAccountIcon(a);
              const active = a.id === activeAccount.id;
              return (
                <button
                  key={a.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={active}
                  className={cn("top-account-row", active && "top-account-row-on")}
                  onClick={() => {
                    switchAccount(a.id);
                    setOpen(false);
                  }}
                >
                  <span className="top-account-dot" style={{ background: TINT.bg, color: TINT.fg }}>
                    <Icon className="h-3.5 w-3.5" aria-hidden />
                  </span>
                  <span className="top-account-row-main">
                    <span className="top-account-row-name">
                      <span className="truncate">{a.name}</span>
                      {a.id === mainAccount?.id && (
                        <em className="top-account-tag">{t("account.mainBadge")}</em>
                      )}
                    </span>
                    <span className="top-account-row-type">{t(TYPE_LABEL_KEY[a.type])}</span>
                  </span>
                  <span className="top-account-row-bal tv-figure">
                    {formatMoney(a.startingBalance, { whole: true })}
                  </span>
                  {active && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden />}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            className="top-account-manage"
            onClick={() => {
              setOpen(false);
              onManage();
            }}
          >
            <Layers className="h-3.5 w-3.5" aria-hidden />
            {t("account.manage")}
          </button>
        </div>
      )}
    </div>
  );
}
