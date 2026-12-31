import { useCallback, useEffect, useRef, useState } from "react";
import { History, Plug, Unplug } from "@/shared/ui/icons";
import {
  Badge,
  Button,
  InfoTip,
  SelectPicker,
  SettingsFact,
  SettingsGroup,
  SettingsHero,
  SettingsRow,
} from "@/shared/ui";
import { cn } from "@/shared/ui/cn";
import { useT } from "@/app/i18n/LanguageContext";
import type { TKey } from "@/app/i18n/translations";
import { useAuth } from "@/app/contexts/AuthContext";
import { useAccounts } from "@/app/contexts/AccountContext";
import { useToast } from "@/app/contexts/ToastContext";
import { useLiveTable } from "@/app/hooks/useLiveTable";
import { createAccount, type Account } from "@/app/store/accounts";
import {
  createPairing,
  deleteConnection,
  loadPlatformSummary,
  PlatformsUnavailable,
  type PlatformSummary,
} from "@/app/store/platforms";
import { PlanLimitError } from "@/app/utils/planLimits";
import { Skeleton } from "@/app/components/Skeleton";

/**
 * RÉGLAGES → PLATEFORMES CONNECTÉES.
 *
 * Relie l'extension Chrome « TradeVault Backtest Sync » à un compte de
 * BACKTEST, séparé des comptes réels. Tout ce que l'écran montre est lu en
 * base (RLS) ou rapporté par l'extension elle-même ; rien n'est simulé.
 *
 * L'extension lit les trades sur les sites de backtest que le trader active
 * (détecteur générique) ; elle rapporte ici la liste de ces sites.
 * (Historique : l'adaptateur Alltra n'était pas livré, les conditions d'Alltra
 * exigent sa permission écrite pour un outil automatisé. L'écran le dit au
 * lieu de promettre une synchro qui n'a pas lieu (`docs/BACKTEST_SYNC.md`).
 */

export interface ExtensionStatus {
  installed: boolean;
  version: string | null;
  paired: boolean;
  accountId: string | null;
  /** Sites de backtest activés dans l'extension (noms d'hôte). */
  sites: string[];
}

/** Parle à l'extension par son pont (content script sur tradevault.be). */
function useExtension() {
  const [status, setStatus] = useState<ExtensionStatus>({
    installed: false,
    version: null,
    paired: false,
    accountId: null,
    sites: [],
  });
  const ping = useCallback(() => {
    window.postMessage({ source: "tradevault-app", type: "tv-ext-ping" }, location.origin);
  }, []);
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.source !== window || e.origin !== location.origin) return;
      const d = e.data as {
        source?: string;
        type?: string;
        version?: string;
        status?: unknown;
      } | null;
      if (d?.source !== "tradevault-extension") return;
      if (d.type === "tv-ext-ready") ping();
      if (d.type === "tv-ext-status") {
        const s = d.status as {
          paired?: boolean;
          version?: string;
          accountId?: string | null;
          sites?: unknown;
        } | null;
        setStatus({
          installed: true,
          version: s?.version ?? null,
          paired: Boolean(s?.paired),
          accountId: s?.accountId ?? null,
          sites: Array.isArray(s?.sites)
            ? s.sites.filter((x): x is string => typeof x === "string").slice(0, 20)
            : [],
        });
      }
    };
    window.addEventListener("message", onMessage);
    // Le content script pose cet attribut avant que l'app ne monte.
    if (document.documentElement.dataset.tvBacktestSync) ping();
    return () => window.removeEventListener("message", onMessage);
  }, [ping]);

  const pair = useCallback(
    (code: string) =>
      new Promise<{ ok: boolean; error?: string }>((resolve) => {
        const timer = setTimeout(() => {
          window.removeEventListener("message", onResult);
          resolve({ ok: false, error: "extension_timeout" });
        }, 15_000);
        function onResult(e: MessageEvent) {
          if (e.source !== window || e.origin !== location.origin) return;
          const d = e.data as {
            source?: string;
            type?: string;
            result?: { ok: boolean; error?: string };
          };
          if (d?.source !== "tradevault-extension" || d.type !== "tv-ext-pair-result") return;
          clearTimeout(timer);
          window.removeEventListener("message", onResult);
          resolve(d.result ?? { ok: false });
        }
        window.addEventListener("message", onResult);
        window.postMessage(
          { source: "tradevault-app", type: "tv-ext-pair", code },
          location.origin,
        );
      }),
    [],
  );
  return { status, ping, pair };
}

const PAIR_ERRORS: Record<string, TKey> = {
  pairing_invalid: "platforms.errPairing",
  extension_timeout: "platforms.errTimeout",
  network: "platforms.errNetwork",
};

function relative(iso: string | null, t: (k: TKey) => string, lang: string): string {
  if (!iso) return t("platforms.never");
  const s = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
  if (s < 60) return t("platforms.justNow");
  const m = Math.round(s / 60);
  if (m < 60) return t("platforms.minutesAgo").replace("{n}", String(m));
  return new Date(iso).toLocaleString(lang, { dateStyle: "medium", timeStyle: "short" });
}

/** Banc `/dev/ui?screen=platforms` : l'écran rendu sans session ni base. */
export interface PlatformsPreview {
  summary: PlatformSummary;
  extension: ExtensionStatus;
  accounts: Pick<Account, "id" | "name" | "type">[];
}

export default function ConnectedPlatforms({ preview }: { preview?: PlatformsPreview }) {
  const { t, lang } = useT();
  const { user } = useAuth();
  const ctx = useAccounts();
  const { mainAccount, refresh } = ctx;
  const accounts = preview?.accounts ?? ctx.accounts;
  const { toast } = useToast();
  const bridge = useExtension();
  const ext = preview ? { ...bridge, status: preview.extension } : bridge;
  const [summary, setSummary] = useState<PlatformSummary | null>(preview?.summary ?? null);
  const [state, setState] = useState<"loading" | "ready" | "unavailable" | "error">(
    preview ? "ready" : "loading",
  );
  const [busy, setBusy] = useState(false);
  const [pulse, setPulse] = useState(false);
  const lastSeen = useRef<string | null>(null);

  const backtestAccounts = accounts.filter((a) => a.type === "backtest");
  const [accountId, setAccountId] = useState<string | null>(null);
  const selected = accountId ?? backtestAccounts[0]?.id ?? null;

  // Un booléen, pas l'objet d'aperçu (recréé à chaque rendu du banc).
  const isPreview = Boolean(preview);
  const load = useCallback(async () => {
    if (!user || isPreview) return;
    try {
      const next = await loadPlatformSummary(user.id);
      const seen = next.connections.find((c) => c.pairedAt)?.lastSeenAt ?? null;
      // Le lien se trace quand un relevé vient RÉELLEMENT d'arriver.
      if (lastSeen.current && seen && seen !== lastSeen.current) {
        setPulse(false);
        requestAnimationFrame(() => setPulse(true));
      }
      lastSeen.current = seen;
      setSummary(next);
      setState("ready");
    } catch (e) {
      setState(e instanceof PlatformsUnavailable ? "unavailable" : "error");
    }
  }, [user, isPreview]);

  useEffect(() => {
    void load();
  }, [load]);
  useLiveTable("platform_connections", () => void load());
  useLiveTable("platform_positions", () => void load());

  const connection = summary?.connections.find((c) => c.pairedAt) ?? null;
  const connectedAccount = accounts.find((a) => a.id === connection?.accountId) ?? null;
  const live = Boolean(
    connection?.lastSeenAt && Date.now() - Date.parse(connection.lastSeenAt) < 120_000,
  );

  async function createBacktestAccount() {
    if (!user) return;
    setBusy(true);
    try {
      const acc = await createAccount(user.id, {
        name: t("platforms.defaultAccountName"),
        type: "backtest",
        startingBalance: mainAccount?.startingBalance ?? 25000,
      });
      await refresh();
      setAccountId(acc.id);
    } catch (e) {
      if (e instanceof PlanLimitError) window.dispatchEvent(new CustomEvent("tv:upgrade"));
      else toast(t("platforms.errAccount"), "error");
    } finally {
      setBusy(false);
    }
  }

  async function connect() {
    if (!user || !selected) return;
    setBusy(true);
    try {
      const code = await createPairing(user.id, selected);
      const result = await ext.pair(code);
      if (result.ok) {
        toast(t("platforms.connected"), "success");
        ext.ping();
        await load();
      } else {
        toast(t(PAIR_ERRORS[result.error ?? ""] ?? "platforms.errGeneric"), "error");
      }
    } catch {
      toast(t("platforms.errGeneric"), "error");
    } finally {
      setBusy(false);
    }
  }

  async function disconnect() {
    if (!user || !connection) return;
    setBusy(true);
    try {
      await deleteConnection(user.id, connection.id);
      await load();
      ext.ping();
    } catch {
      toast(t("platforms.errGeneric"), "error");
    } finally {
      setBusy(false);
    }
  }

  if (state === "unavailable") {
    return (
      <SettingsGroup title={t("platforms.title")}>
        <p className="px-4 py-4 text-sm text-slate-400">{t("platforms.unavailable")}</p>
      </SettingsGroup>
    );
  }

  const appState = connection ? "on" : "idle";
  return (
    <div className="space-y-5">
      <SettingsHero
        media={<History className="h-5 w-5" />}
        mediaTone="accent"
        title={
          <span className="inline-flex items-center gap-1.5">
            {t("platforms.heroTitle")}
            <InfoTip text={t("platforms.heroSub")} />
          </span>
        }
        aside={
          <Badge variant={connection ? "accent" : "neutral"}>
            {connection ? t("platforms.stateConnected") : t("platforms.stateNotConnected")}
          </Badge>
        }
      >
        {/* Le chemin du signal : un fait réel par nœud et par lien. */}
        <ol className="tv-platform-path mt-4" aria-label={t("platforms.pathLabel")}>
          <li className="tv-platform-node" data-state={ext.status.sites.length ? "on" : "idle"}>
            <span className="tv-platform-dot" aria-hidden />
            <span className="text-[13px] font-semibold text-white">{t("platforms.sites")}</span>
            <span className="tv-hint">
              {ext.status.sites.length
                ? ext.status.sites.slice(0, 2).join(", ") +
                  (ext.status.sites.length > 2 ? ` +${ext.status.sites.length - 2}` : "")
                : t("platforms.sitesNone")}
            </span>
          </li>
          <li
            className="tv-platform-link"
            data-state={ext.status.sites.length && ext.status.installed ? "on" : "idle"}
            aria-hidden
          />
          <li className="tv-platform-node" data-state={ext.status.installed ? "on" : "idle"}>
            <span className="tv-platform-dot" aria-hidden />
            <span className="text-[13px] font-semibold text-white">{t("platforms.extension")}</span>
            <span className="tv-hint">
              {ext.status.installed
                ? t("platforms.extensionVersion").replace("{v}", ext.status.version ?? "?")
                : t("platforms.extensionMissing")}
            </span>
          </li>
          <li
            className="tv-platform-link"
            data-state={appState}
            data-pulse={pulse ? "1" : "0"}
            onAnimationEnd={() => setPulse(false)}
            aria-hidden
          />
          <li className="tv-platform-node" data-state={appState}>
            <span className="tv-platform-dot" aria-hidden />
            <span className="text-[13px] font-semibold text-white">TradeVault</span>
            <span className="tv-hint">
              {connectedAccount?.name ?? t("platforms.notConnectedShort")}
            </span>
          </li>
        </ol>
        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <SettingsFact
            label={t("platforms.factImported")}
            value={state === "ready" ? (summary?.importedTrades ?? 0) : "-"}
          />
          <SettingsFact
            label={t("platforms.factOpen")}
            value={state === "ready" ? (summary?.open.length ?? 0) : "-"}
          />
          <SettingsFact
            label={t("platforms.factLastSync")}
            value={
              <span className="inline-flex items-center gap-1.5">
                {live && <span className="tv-platform-live" aria-hidden />}
                {relative(connection?.lastSeenAt ?? null, t, lang)}
              </span>
            }
          />
          <SettingsFact label={t("platforms.factAccount")} value={connectedAccount?.name ?? "-"} />
        </div>
      </SettingsHero>

      <p className="rounded-2xl border border-[var(--tv-border)] bg-[var(--tv-plate-1)] px-4 py-3 text-[13px] leading-relaxed text-slate-400">
        {t("platforms.howItWorks")}
      </p>

      <SettingsGroup title={t("platforms.connection")}>
        {!connection && (
          <SettingsRow label={t("platforms.account")} hint={t("platforms.accountHint")}>
            {backtestAccounts.length > 0 ? (
              <SelectPicker
                variant="field"
                label={t("platforms.account")}
                value={selected ?? ""}
                options={backtestAccounts.map((a) => ({ value: a.id, label: a.name }))}
                onChange={setAccountId}
              />
            ) : (
              <Button variant="accent" size="sm" onClick={createBacktestAccount} disabled={busy}>
                {t("platforms.createAccount")}
              </Button>
            )}
          </SettingsRow>
        )}
        {!ext.status.installed && (
          <SettingsRow label={t("platforms.install")} hint={t("platforms.installHint")}>
            <span className="text-[13px] text-slate-400">{t("platforms.extensionMissing")}</span>
          </SettingsRow>
        )}
        {connection ? (
          <SettingsRow
            label={t("platforms.linkedTo").replace("{account}", connectedAccount?.name ?? "-")}
            hint={t("platforms.tokenHint").replace(
              "{date}",
              connection.tokenExpiresAt
                ? new Date(connection.tokenExpiresAt).toLocaleDateString(lang)
                : "-",
            )}
          >
            <Button variant="danger" size="sm" onClick={disconnect} disabled={busy}>
              <Unplug className="h-3.5 w-3.5" /> {t("platforms.disconnect")}
            </Button>
          </SettingsRow>
        ) : (
          <SettingsRow label={t("platforms.connect")} hint={t("platforms.connectHint")}>
            <Button
              size="sm"
              onClick={connect}
              disabled={busy || !selected || !ext.status.installed}
            >
              <Plug className="h-3.5 w-3.5" /> {t("platforms.connect")}
            </Button>
          </SettingsRow>
        )}
      </SettingsGroup>

      <SettingsGroup title={t("platforms.openPositions")}>
        {state === "loading" && <Skeleton className="mx-4 my-3 h-10" />}
        {state === "error" && (
          <p className="px-4 py-3 text-sm text-amber-400">{t("platforms.errLoad")}</p>
        )}
        {state === "ready" && summary && summary.open.length === 0 && (
          <p className="px-4 py-3 text-sm text-slate-500">{t("platforms.noOpen")}</p>
        )}
        {summary?.open.map((p) => (
          <SettingsRow
            key={p.id}
            label={
              <span className="inline-flex min-w-0 items-center gap-2">
                <span className="font-semibold text-white">{p.symbol}</span>
                <Badge variant="neutral">
                  {p.direction === "long" ? t("common.long") : t("common.short")}
                </Badge>
                <span className="tv-hint truncate">
                  {t("platforms.openSince")}{" "}
                  {new Date(p.openedAt).toLocaleString(lang, { timeZone: p.sourceTimezone })}
                </span>
              </span>
            }
          >
            <span className="tv-figure text-right text-sm text-slate-300">
              {p.openQuantity ?? "-"} @ {p.avgEntryPrice?.toLocaleString("en-US") ?? "-"}
            </span>
          </SettingsRow>
        ))}
      </SettingsGroup>

      <SettingsGroup title={t("platforms.recent")}>
        {state === "ready" && summary && summary.events.length === 0 && (
          <p className="px-4 py-3 text-sm text-slate-500">{t("platforms.noEvents")}</p>
        )}
        {summary?.events.map((e) => (
          <SettingsRow
            key={e.id}
            label={
              <span className="inline-flex min-w-0 items-center gap-2">
                <span className="font-semibold text-white">{e.symbol ?? "-"}</span>
                <span className="text-slate-400">{e.positionStatus ?? ""}</span>
                <span className="tv-hint truncate">
                  {new Date(e.receivedAt).toLocaleTimeString(lang)}
                </span>
              </span>
            }
          >
            <span
              className={cn(
                "tv-label text-right",
                e.status === "accepted"
                  ? "text-[var(--tv-highlight)]"
                  : e.status === "conflict"
                    ? "text-amber-400"
                    : "text-slate-500",
              )}
            >
              {t(
                e.status === "accepted"
                  ? "platforms.evAccepted"
                  : e.status === "conflict"
                    ? "platforms.evConflict"
                    : "platforms.evDuplicate",
              )}
            </span>
          </SettingsRow>
        ))}
      </SettingsGroup>
    </div>
  );
}
