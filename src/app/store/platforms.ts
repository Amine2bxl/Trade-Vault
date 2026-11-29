import { supabase } from "@/integrations/supabase/client";
import { sha256Hex } from "@/domain/importKey";

/**
 * Plateformes de backtest connectées (extension Chrome) — lecture sous RLS,
 * création d'une demande d'appairage, déconnexion. L'écriture des positions et
 * des trades n'est JAMAIS faite d'ici : elle passe par l'ingestion serveur
 * (`backend/platform-ingest.server.ts`).
 *
 * Les tables viennent de la migration `backtest_platforms` : tant qu'elle n'a
 * pas tourné, la lecture échoue et l'écran le dit (`PlatformsUnavailable`).
 */

/** Connexion de l'extension générique : elle écrit pour tout site activé. */
export const PLATFORM_ID = "web" as const;
const PLATFORM_TABLES = ["platform_connections", "platform_positions"] as const;

export class PlatformsUnavailable extends Error {}

// Tables absentes des types générés tant que la migration n'est pas passée.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export interface PlatformConnection {
  id: string;
  accountId: string;
  pairedAt: string | null;
  lastSeenAt: string | null;
  tokenExpiresAt: string | null;
  extensionVersion: string | null;
  createdAt: string;
}

export interface OpenPosition {
  id: string;
  /** Site (nom d'hôte) ou plateforme nommée. */
  platform: string;
  symbol: string;
  direction: "long" | "short";
  openQuantity: number | null;
  avgEntryPrice: number | null;
  openedAt: string;
  /** Fuseau d'affichage de la plateforme : l'ouverture est un instant REJOUÉ. */
  sourceTimezone: string;
  updatedAt: string;
}

export interface PlatformEvent {
  id: string;
  receivedAt: string;
  status: string;
  symbol: string | null;
  positionStatus: string | null;
  revision: number | null;
}

export interface PlatformSummary {
  connections: PlatformConnection[];
  open: OpenPosition[];
  importedTrades: number;
  events: PlatformEvent[];
}

const missingTable = (e: unknown) => {
  const text = `${(e as { code?: string })?.code ?? ""} ${(e as { message?: string })?.message ?? ""}`;
  return (
    /42P01|PGRST205|PGRST204|42703/.test(text) || PLATFORM_TABLES.some((t) => text.includes(t))
  );
};

function fail(e: unknown): never {
  if (missingTable(e)) throw new PlatformsUnavailable();
  throw e;
}

/** Tout ce que l'écran affiche, en quatre lectures parallèles. */
export async function loadPlatformSummary(userId: string): Promise<PlatformSummary> {
  const [conns, open, trades, events] = await Promise.all([
    db
      .from("platform_connections")
      .select(
        "id, account_id, paired_at, last_seen_at, token_expires_at, extension_version, created_at",
      )
      .eq("user_id", userId)
      .eq("platform", PLATFORM_ID)
      .order("created_at", { ascending: false }),
    db
      .from("platform_positions")
      .select(
        "id, platform, symbol, direction, open_quantity, avg_entry_price, opened_at, source_timezone, updated_at",
      )
      .eq("user_id", userId)
      .eq("status", "open")
      .order("updated_at", { ascending: false })
      .limit(20),
    db
      .from("trades")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("source", "backtest")
      .not("platform", "is", null),
    db
      .from("raw_ingest_events")
      .select("id, received_at, status, payload")
      .eq("user_id", userId)
      .eq("source_kind", "platform")
      .order("received_at", { ascending: false })
      .limit(8),
  ]);
  for (const r of [conns, open, trades]) if (r.error) fail(r.error);
  return {
    connections: (conns.data ?? []).map(
      (r: Record<string, string | null>): PlatformConnection => ({
        id: r.id as string,
        accountId: r.account_id as string,
        pairedAt: r.paired_at,
        lastSeenAt: r.last_seen_at,
        tokenExpiresAt: r.token_expires_at,
        extensionVersion: r.extension_version,
        createdAt: r.created_at as string,
      }),
    ),
    open: (open.data ?? []).map(
      (r: Record<string, unknown>): OpenPosition => ({
        id: r.id as string,
        platform: r.platform as string,
        symbol: r.symbol as string,
        direction: r.direction as "long" | "short",
        openQuantity: r.open_quantity == null ? null : Number(r.open_quantity),
        avgEntryPrice: r.avg_entry_price == null ? null : Number(r.avg_entry_price),
        openedAt: r.opened_at as string,
        sourceTimezone: (r.source_timezone as string) || "UTC",
        updatedAt: r.updated_at as string,
      }),
    ),
    importedTrades: trades.count ?? 0,
    // Le journal des faits reçus est secondaire : une lecture en échec ne
    // masque pas le reste de l'écran.
    events: events.error
      ? []
      : (events.data ?? []).map(
          (r: {
            id: string;
            received_at: string;
            status: string;
            payload: Record<string, unknown>;
          }) => ({
            id: r.id,
            receivedAt: r.received_at,
            status: r.status,
            symbol: typeof r.payload?.symbol === "string" ? r.payload.symbol : null,
            positionStatus: typeof r.payload?.status === "string" ? r.payload.status : null,
            revision: typeof r.payload?.revision === "number" ? r.payload.revision : null,
          }),
        ),
  };
}

/** 32 octets aléatoires en base64url : le code d'appairage (usage unique, 10 min). */
function pairingCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

/**
 * Crée une demande d'appairage pour un compte de backtest et rend le code à
 * transmettre à l'extension. Seule son EMPREINTE est en base ; les demandes
 * précédentes jamais abouties de l'utilisateur sont retirées.
 */
export async function createPairing(userId: string, accountId: string): Promise<string> {
  const code = pairingCode();
  await db
    .from("platform_connections")
    .delete()
    .eq("user_id", userId)
    .eq("platform", PLATFORM_ID)
    .is("paired_at", null);
  const { error } = await db.from("platform_connections").insert({
    platform: PLATFORM_ID,
    account_id: accountId,
    pairing_code_hash: await sha256Hex(code),
  });
  if (error) fail(error);
  return code;
}

/** Déconnexion : la ligne supprimée, le jeton de l'extension cesse d'exister. */
export async function deleteConnection(userId: string, id: string): Promise<void> {
  const { error } = await db
    .from("platform_connections")
    .delete()
    .eq("user_id", userId)
    .eq("id", id);
  if (error) fail(error);
}
