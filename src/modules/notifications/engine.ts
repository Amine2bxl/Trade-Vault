import { enCount, frCount } from "@/shared/plural";
import { todayLocalDate } from "@/shared/calendar-date";
import { generateId } from "@/domain";
import { events } from "@/modules/events";
import { afterTradeCopy } from "@/modules/coaching";
import type {
  AppNotification,
  NotificationAdapters,
  NotificationCategory,
  NotificationInput,
  NotificationKind,
} from "./types";

/**
 * Notification Engine — single funnel for everything the user is told.
 *
 * - Channels are adapters injected at app bootstrap (configure()): the
 *   engine has zero knowledge of React contexts or server functions.
 * - Domain listeners (discipline, AI…) are wired here, in ONE place —
 *   removing the scattered toast/push calls from pages.
 * - Each dispatched notification also emits NotificationCreated so any
 *   surface (badge counter, inbox page) can react live.
 */

let adapters: NotificationAdapters = {};
let currentUserId: string | null = null;

function toToastType(sev: AppNotification["severity"]): "success" | "error" | "info" {
  return sev === "success" ? "success" : sev === "info" ? "info" : "error";
}

/** UI language for notification copy — same source as the rule messages (tv.lang).
 *  Only fr/en, matching what the localized rule `body` actually produces. */
function isFr(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return (localStorage.getItem("tv.lang") ?? "en") === "fr";
  } catch {
    return false;
  }
}

/**
 * Catégorie par défaut, dérivée du kind — un seul endroit, jamais dupliqué.
 *
 * La SÉVÉRITÉ compte pour `pattern_detected`. Ce kind couvre deux réalités
 * opposées : un motif nuisible qui apparaît, et un motif nuisible qui RECULE.
 * Le classer systématiquement en `risk` affichait une félicitation
 * (« ton erreur X recule de 40 % ») en rouge, sous une icône de tendance
 * baissière, et la faisait remonter dans le filtre « risque ».
 *
 * Un produit dont la seule bonne nouvelle s'affiche comme une alerte apprend au
 * trader à redouter ses notifications — exactement l'inverse du levier de
 * rétention recherché. Un progrès est donc rangé avec les observations de
 * Jarvis, pas avec les risques.
 */
export function categoryOf(
  kind: NotificationKind,
  severity?: AppNotification["severity"],
): NotificationCategory {
  if (kind === "pattern_detected") return severity === "success" ? "jarvis" : "risk";
  if (kind.startsWith("discipline")) return "discipline";
  if (kind.startsWith("goal")) return "goals";
  if (kind.startsWith("risk")) return "risk";
  if (kind.startsWith("economic")) return "economic";
  if (kind.startsWith("activity")) return "activity";
  if (
    kind === "trade_analyzed" ||
    kind === "daily_brief" ||
    kind === "daily_review" ||
    kind === "after_trade_insight" ||
    kind === "weekly_review"
  )
    return "jarvis";
  return "system";
}

/**
 * Push anti-spam: at most one push per dedupKey per day. Stored in localStorage
 * so it survives reloads; the record resets each calendar day. Returns true if
 * a push for this key was already sent today (i.e. it should be suppressed).
 */
const PUSH_LOG_KEY = "tv.notif.pushed";
/** Même journal, pour la boîte de réception : une entrée par clé et par jour. */
const PERSIST_LOG_KEY = "tv.notif.persisted";
function alreadyPushedToday(dedupKey: string): boolean {
  return seenToday(PUSH_LOG_KEY, dedupKey);
}
function seenToday(logKey: string, dedupKey: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    const today = todayLocalDate();
    const raw = localStorage.getItem(logKey);
    const log = raw ? (JSON.parse(raw) as { date: string; keys: string[] }) : null;
    if (!log || log.date !== today) {
      localStorage.setItem(logKey, JSON.stringify({ date: today, keys: [dedupKey] }));
      return false;
    }
    if (log.keys.includes(dedupKey)) return true;
    log.keys.push(dedupKey);
    localStorage.setItem(logKey, JSON.stringify(log));
    return false;
  } catch {
    return false; // storage unavailable — fail open, never block a push
  }
}

export const NotificationEngine = {
  /** Called once at app bootstrap (and again when the user changes). */
  configure(userId: string | null, next: NotificationAdapters): void {
    currentUserId = userId;
    adapters = next;
  },

  /** Central dispatch — every channel fans out from here. */
  async notify(userId: string, input: NotificationInput): Promise<AppNotification> {
    const notification: AppNotification = {
      id: generateId(),
      userId,
      kind: input.kind,
      title: input.title,
      body: input.body,
      url: input.url,
      severity: input.severity ?? "info",
      // Plus de toast par défaut : une notification va dans la boîte (et sur
      // le téléphone si elle le demande). Le seul popup du produit est
      // l'alerte économique d'une heure — voir `policy.shouldInterrupt`.
      channels: input.channels ?? ["dashboard"],
      // La sévérité est passée : elle décide de la catégorie d'un progrès.
      category: input.category ?? categoryOf(input.kind, input.severity ?? "info"),
      createdAt: new Date().toISOString(),
      readAt: null,
      // La clé voyage avec la notification : elle permet de dédupliquer
      // depuis la BASE (tous appareils), pas seulement depuis ce navigateur.
      data: input.dedupKey ? { ...(input.data ?? {}), dedupKey: input.dedupKey } : input.data,
    };

    // Catégorie coupée par le trader : rien ne part, nulle part.
    if (adapters.allow && !adapters.allow(notification)) return notification;

    if (notification.channels.includes("toast")) {
      adapters.toast?.(notification.body, toToastType(notification.severity));
    }
    /* LA BOÎTE NE REÇOIT UNE MÊME ALERTE QU'UNE FOIS PAR JOUR.
       Un rappel de règle part à chaque trade qui s'en approche : le toast est
       le bon retour immédiat (le trader vient d'agir), mais dix exemplaires
       identiques dans la boîte de réception n'apprennent rien de plus et
       gonflaient le compteur. Les règles codées passent leur propre clé
       d'événement (voir `rules.ts`) et ne sont pas concernées ici. */
    const persistDedup = input.dedupKey && !input.data?.codedRule;
    const suppressPersist = persistDedup ? seenToday(PERSIST_LOG_KEY, input.dedupKey!) : false;
    /* UN PUSH PAR ALERTE, PAS UN PAR APPAREIL. Chaque appareil ouvert évalue
       les mêmes règles ; la base n'accepte la ligne qu'une fois
       (`notifications.dedup_key`). L'écriture passe donc AVANT le push, et un
       appareil dont la ligne a été refusée comme doublon n'envoie rien : celui
       qui l'a créée s'en charge. */
    let createdHere = true;
    if (!input.ephemeral && !suppressPersist && notification.channels.includes("dashboard")) {
      const created = await adapters.persist?.(notification).catch((e) => {
        console.error("[notifications] persist failed", e);
      });
      createdHere = created !== false;
    }
    // Push is deduplicated (once per key per day); toast + persist are not.
    const suppressPush = input.dedupKey ? alreadyPushedToday(input.dedupKey) : false;
    if (notification.channels.includes("push") && !suppressPush && createdHere) {
      await adapters
        .push?.({ title: notification.title, body: notification.body, url: notification.url })
        .catch(() => {});
    }

    events.emit("NotificationCreated", { userId, notification });
    return notification;
  },
};

// ── Domain wiring — the ONLY place discipline events become user-facing ──────

let wired = false;
export function initNotificationListeners(): void {
  if (wired) return;
  wired = true;

  events.on("DISCIPLINE_WARNING", async ({ userId, violation }) => {
    await NotificationEngine.notify(userId, {
      kind: "discipline_warning",
      title: isFr() ? "Rappel de règle" : "Rule check",
      body: violation.message,
      severity: "warning",
      channels: ["dashboard", "push"],
      url: "/",
      dedupKey: `discipline_warning:${violation.rule.kind}`,
    });
  });

  events.on("DISCIPLINE_LIMIT_REACHED", async ({ userId, violation }) => {
    await NotificationEngine.notify(userId, {
      kind: "discipline_limit",
      title: isFr() ? "Limite atteinte" : "Limit reached",
      body: violation.message,
      severity: "error",
      channels: ["dashboard", "push"],
      url: "/",
      dedupKey: `discipline_limit:${violation.rule.kind}`,
    });
  });

  events.on("DISCIPLINE_SUCCESS", async ({ userId, summary }) => {
    await NotificationEngine.notify(userId, {
      kind: "discipline_success",
      title: isFr() ? "Séance propre" : "Clean session",
      body: isFr()
        ? `Journée clôturée : ${frCount(summary.tradesToday, "trade", "trades")}, zéro écart.`
        : `Day closed with ${enCount(summary.tradesToday, "trade", "trades")} and zero rule breaks.`,
      severity: "success",
      channels: ["dashboard"],
    });
  });

  // ── Après-trade (Step 6B) : l'écart intention → exécution, notifié seulement
  // quand il compte. LOW ne remonte jamais ici (le build l'écarte déjà) ; la
  // médium reste dans la boîte, la haute peut sonner (push, dédupée / jour).
  events.on("AfterTradeInsight", async ({ userId, observation }) => {
    if (observation.priority !== "high" && observation.priority !== "medium") return;
    const fr = isFr();
    const { title, body, plan } = afterTradeCopy(observation, fr);
    const high = observation.priority === "high";
    const tradeIds = observation.affectedTradeIds.slice(0, 50);
    await NotificationEngine.notify(userId, {
      kind: "after_trade_insight",
      title,
      body,
      severity: high ? "warning" : "info",
      channels: high ? ["dashboard", "push"] : ["dashboard"],
      // Deep-link ACTIONNABLE : ouvre le journal filtré sur CE trade, et le
      // détail du popup propose le même filtre via `ctaPage` + `filter`.
      url: `/journal?f=${encodeURIComponent("trades=" + encodeURIComponent(tradeIds.join(",")))}`,
      dedupKey: `after_trade_insight:${observation.kind}`,
      data: {
        plan,
        ctaLabel: fr ? "Voir ce trade" : "View this trade",
        ctaPage: "journal",
        filter: { trades: tradeIds },
        tradeIds,
        priority: observation.priority,
      },
    });
  });
}

export function activeNotificationUser(): string | null {
  return currentUserId;
}
