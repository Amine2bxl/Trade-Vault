import { fill } from "@/shared/plural";
import { useCallback, useEffect, useState } from "react";
import { Gift, Plus, Trash2, ShieldCheck } from "@/shared/ui/icons";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/app/i18n/LanguageContext";
import { useToast } from "@/app/contexts/ToastContext";
import { Button, Input, SelectPicker } from "@/shared/ui";
import { PAID_TIERS, TIER_BY_ID, planId, type PaidPlan } from "@/domain/plans";

/**
 * Accès offert — le panneau du propriétaire.
 *
 * Donner le premium à un influenceur, un collègue ou à soi-même sans passer
 * par un paiement. La liste est tenue par adresse e-mail, ce qui permet
 * d'ouvrir l'accès à quelqu'un qui n'a pas encore de compte : il l'aura à son
 * inscription.
 *
 * Le panneau ne s'affiche que pour un administrateur, mais ce n'est PAS ce qui
 * protège : chaque appel est revérifié côté serveur contre `ADMIN_EMAILS`.
 * Masquer un bouton n'a jamais été un contrôle d'accès.
 */

interface Grant {
  email: string;
  plan: string;
  note: string | null;
  granted_by: string | null;
  expires_at: string | null;
  created_at: string;
}

async function api<T>(path: string, method: "GET" | "POST", body?: unknown): Promise<T | null> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return null;
  const res = await fetch(path, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) return null;
  return (await res.json().catch(() => null)) as T | null;
}

/** L'utilisateur courant est-il administrateur ? Réponse du serveur, pas du client. */
export function useIsAdmin(): boolean {
  const [admin, setAdmin] = useState(false);
  useEffect(() => {
    let active = true;
    void api<{ admin: boolean }>("/api/admin/me", "GET").then((r) => {
      if (active) setAdmin(!!r?.admin);
    });
    return () => {
      active = false;
    };
  }, []);
  return admin;
}

export default function CompAccessSection() {
  const { t, lang } = useT();
  const fr = lang === "fr";
  const { toast } = useToast();
  const [grants, setGrants] = useState<Grant[]>([]);
  const [email, setEmail] = useState("");
  const [plan, setPlan] = useState<PaidPlan>("lifetime");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const [converting, setConverting] = useState(false);
  /** Convertit les abonnés Stripe actifs en licence à vie (renouvellement
   *  coupé). Une confirmation d'abord : l'action touche Stripe. */
  const convertSubscribers = async () => {
    if (converting || !window.confirm(t("comp.convertConfirm"))) return;
    setConverting(true);
    const r = await api<{ converted: number }>("/api/admin/convert-lifetime", "POST");
    setConverting(false);
    if (!r) {
      toast(t("comp.convertFailed"), "error");
      return;
    }
    toast(fill(t("comp.convertDone"), { n: r.converted }), "success");
  };

  const reload = useCallback(async () => {
    const r = await api<{ grants: Grant[] }>("/api/admin/grants", "GET");
    setGrants(r?.grants ?? []);
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const add = async () => {
    const clean = email.trim().toLowerCase();
    if (!clean.includes("@")) {
      toast(t("comp.invalidEmailAddress"), "error");
      return;
    }
    setBusy(true);
    const r = await api<{ ok: boolean; applied: boolean }>("/api/admin/grants", "POST", {
      email: clean,
      plan,
      note: note.trim() || undefined,
    });
    setBusy(false);
    if (!r?.ok) {
      toast(t("comp.grantFailed"), "error");
      return;
    }
    toast(
      r.applied ? t("comp.accessGrantedImmediately") : t("comp.savedAppliesWhenThey"),
      "success",
    );
    setEmail("");
    setNote("");
    void reload();
  };

  const revoke = async (target: string) => {
    setBusy(true);
    await api("/api/admin/grants/revoke", "POST", { email: target });
    setBusy(false);
    void reload();
  };

  return (
    <div className="glass space-y-4 rounded-3xl p-5">
      <div className="flex items-center gap-2.5">
        <span className="grid h-8 w-8 place-items-center rounded-lg tv-accent-fill">
          <Gift className="h-4 w-4" />
        </span>
        <div className="min-w-0">
          <h2 className="tv-title">{t("comp.complimentaryAccess")}</h2>
          <p className="tv-row-label">{t("comp.freePremiumForAn")}</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--tv-border)] bg-[var(--tv-plate-2)] px-4 py-3">
        <p className="min-w-0 flex-1 text-[13px] text-slate-300">{t("comp.convertHint")}</p>
        <Button
          variant="subtle"
          size="sm"
          onClick={() => void convertSubscribers()}
          disabled={converting}
        >
          {converting ? t("comp.converting") : t("comp.convert")}
        </Button>
      </div>

      <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto]">
        <Input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="influenceur@exemple.com"
          autoComplete="off"
        />
        <SelectPicker
          variant="field"
          label={t("comp.plan")}
          value={plan}
          onChange={(v) => setPlan(v as PaidPlan)}
          className="h-10"
          width="12rem"
          // Une seule offre aujourd'hui : la licence à vie. Les anciens paliers
          // restent proposés pour reproduire un accès d'avant si besoin.
          options={[
            { value: "lifetime", label: TIER_BY_ID.elite.name[fr ? "fr" : "en"] },
            ...PAID_TIERS.map((t) => ({
              value: planId(t, "yearly"),
              label: `${TIER_BY_ID[t].name[fr ? "fr" : "en"]} · ${fr ? "ancien" : "legacy"}`,
            })),
          ]}
        />
        <Button onClick={add} disabled={busy}>
          <Plus className="h-4 w-4" />
          {t("comp.add")}
        </Button>
      </div>

      <Input
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder={t("comp.noteOptional")}
      />

      {grants.length === 0 ? (
        <p className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-4 py-3 text-[13px] text-slate-500">
          {t("comp.noComplimentaryAccessYet")}
        </p>
      ) : (
        <div className="space-y-1.5">
          {grants.map((g) => (
            <div
              key={g.email}
              className="flex items-center gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3.5 py-2.5"
            >
              <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--tv-highlight)]" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] font-semibold text-white">{g.email}</div>
                <div className="truncate text-[11px] text-slate-500">
                  {TIER_BY_ID[g.plan.split("_")[0] as "pro"]?.name[fr ? "fr" : "en"] ?? g.plan}
                  {g.note ? ` · ${g.note}` : ""}
                </div>
              </div>
              <button
                onClick={() => revoke(g.email)}
                disabled={busy}
                aria-label={t("comp.revokeAccess")}
                className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-500 transition hover:bg-red-500/10 hover:text-red-400 disabled:opacity-50"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
