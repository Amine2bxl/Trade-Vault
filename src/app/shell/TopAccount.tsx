import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Layers, Palette, Settings, User } from "@/shared/ui/icons";
import { useAccounts } from "../contexts/AccountContext";
import { useT } from "../i18n/LanguageContext";
import { cn } from "@/shared/ui/cn";
import { TYPE_LABEL_KEY, getAccountIcon } from "./accountVisuals";
import { formatMoney, setDisplayCapital, useCurrency } from "@/shared/currency";
import type { Page } from "../types";

/** La teinte du compte : celle du thème, jamais une couleur figée. */
const TINT = {
  fg: "var(--tv-accent)",
  bg: "rgb(var(--tv-accent-rgb) / 0.14)",
};

/** Initiales de l'avatar : « Compte principal » → « CP », « Amine » → « AM ». */
function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "A";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/**
 * LE COMPTE DE LA BARRE DU HAUT — avatar rond façon Orbita. Le menu donne le
 * compte actif et les sous-comptes (le principal en tête, avec leur solde),
 * puis « Gérer les comptes », Apparence et Profil. Le capital du compte actif
 * est publié pour la bascule `% / $` de la barre.
 */
export default function TopAccount({ onNavigate }: { onNavigate: (page: Page) => void }) {
  const { accounts, activeAccount, mainAccount, switchAccount } = useAccounts();
  const { t } = useT();
  useCurrency(); // redessine les soldes quand la devise change
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const startingBalance = activeAccount?.startingBalance ?? 0;
  useEffect(() => {
    if (startingBalance > 0) setDisplayCapital(startingBalance);
  }, [startingBalance]);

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

  const balance = formatMoney(activeAccount.startingBalance, { whole: true, unit: "money" });
  const ordered = mainAccount
    ? [mainAccount, ...accounts.filter((a) => a.id !== mainAccount.id)]
    : accounts;
  const go = (page: Page) => {
    setOpen(false);
    onNavigate(page);
  };

  return (
    <div className="top-account" ref={ref}>
      <button
        type="button"
        className="top-account-avatar"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${activeAccount.name} — ${balance} — ${t("account.switch")}`}
        title={activeAccount.name}
      >
        {initialsOf(activeAccount.name)}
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
                    {formatMoney(a.startingBalance, { whole: true, unit: "money" })}
                  </span>
                  {active && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden />}
                </button>
              );
            })}
          </div>

          <div className="top-account-foot">
            <button type="button" className="top-account-link" onClick={() => go("settings")}>
              <Layers className="h-3.5 w-3.5" aria-hidden />
              {t("account.manage")}
              <ChevronDown className="ml-auto h-3.5 w-3.5 -rotate-90" aria-hidden />
            </button>
            <button type="button" className="top-account-link" onClick={() => go("settings")}>
              <Settings className="h-3.5 w-3.5" aria-hidden />
              {t("nav.settings")}
            </button>
            <button type="button" className="top-account-link" onClick={() => go("appearance")}>
              <Palette className="h-3.5 w-3.5" aria-hidden />
              {t("appearance.title")}
            </button>
            <button type="button" className="top-account-link" onClick={() => go("profile")}>
              <User className="h-3.5 w-3.5" aria-hidden />
              {t("nav.profile")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
