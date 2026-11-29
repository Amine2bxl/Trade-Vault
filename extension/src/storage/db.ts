import type { LedgerEntry } from "./ledger";

/**
 * Persistance DURABLE du registre (IndexedDB) : elle survit au redémarrage du
 * service worker, du navigateur et à une coupure réseau. Trois magasins :
 *   positions — une entrée par position (`ledger.ts`)
 *   shots     — captures en attente d'envoi (Blob JPEG)
 *   events    — journal des derniers événements, pour la fenêtre
 */

export interface PendingShot {
  key: string;
  sessionId: string;
  externalId: string;
  kind: "entry" | "exit";
  /** `null` : capture IMPOSSIBLE à l'événement (la raison est dans `skipped`). */
  blob: Blob | null;
  capturedAt: number;
  attempts: number;
  nextAttemptAt: number | null;
  error: string | null;
  /** Accusé du serveur : l'image reste ici, pour la fenêtre de revue. */
  uploadedAt?: number | null;
  /** Pourquoi aucune image : onglet masqué, fenêtre réduite, permission… */
  skipped?: string | null;
  /** Refusée par le serveur (413, 415) : gardée, en attente de « Retry ». */
  held?: boolean;
}

/** La revue du trader : gardée ici jusqu'à l'accusé de TradeVault. */
export interface PendingReview {
  /** Clé de la position (`entryKey`). */
  key: string;
  platform: string;
  sessionId: string;
  externalId: string;
  /** Qualité du setup, 1 à 5 étoiles. */
  quality: number;
  /** Plan respecté ? */
  plan: "yes" | "no";
  notes: string;
  /** Le trade était-il encore « à relire » quand le trader a commencé ? */
  expectPending: boolean;
  editedAt: number;
  sync: "pending" | "synced" | "conflict" | "error";
  attempts: number;
  nextAttemptAt: number | null;
  error: string | null;
}

export interface LogEvent {
  id?: number;
  at: number;
  symbol: string;
  kind: string;
  detail?: string;
}

const DB_NAME = "tv-backtest-sync";
const VERSION = 2;
export const EVENTS_KEPT = 50;

let opening: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  opening ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("positions"))
        db.createObjectStore("positions", { keyPath: "key" });
      if (!db.objectStoreNames.contains("shots")) db.createObjectStore("shots", { keyPath: "key" });
      if (!db.objectStoreNames.contains("events")) {
        db.createObjectStore("events", { keyPath: "id", autoIncrement: true });
      }
      if (!db.objectStoreNames.contains("reviews")) {
        db.createObjectStore("reviews", { keyPath: "key" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      opening = null;
      reject(req.error);
    };
  });
  return opening;
}

function run<T>(
  store: string,
  mode: IDBTransactionMode,
  fn: (s: IDBObjectStore) => IDBRequest<T> | void,
): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(store, mode);
        const req = fn(tx.objectStore(store));
        tx.oncomplete = () => resolve(req ? (req.result as T) : (undefined as T));
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      }),
  );
}

export const db = {
  positions: {
    all: () => run<LedgerEntry[]>("positions", "readonly", (s) => s.getAll()),
    get: (key: string) => run<LedgerEntry | undefined>("positions", "readonly", (s) => s.get(key)),
    put: (e: LedgerEntry) => run<IDBValidKey>("positions", "readwrite", (s) => s.put(e)),
    /**
     * Lecture-modification-écriture ATOMIQUE (une transaction) : une synchro
     * qui accuse une révision ne doit jamais réécrire sa copie périmée par-dessus
     * une révision plus récente arrivée entre-temps.
     */
    update: (key: string, fn: (cur: LedgerEntry | undefined) => LedgerEntry | undefined) =>
      open().then(
        (db) =>
          new Promise<LedgerEntry | undefined>((resolve, reject) => {
            const tx = db.transaction("positions", "readwrite");
            const store = tx.objectStore("positions");
            let result: LedgerEntry | undefined;
            const req = store.get(key);
            req.onsuccess = () => {
              result = fn(req.result as LedgerEntry | undefined);
              if (result) store.put(result);
            };
            tx.oncomplete = () => resolve(result);
            tx.onerror = () => reject(tx.error);
            tx.onabort = () => reject(tx.error);
          }),
      ),
    clear: () => run<undefined>("positions", "readwrite", (s) => s.clear()),
  },
  shots: {
    all: () => run<PendingShot[]>("shots", "readonly", (s) => s.getAll()),
    put: (shot: PendingShot) => run<IDBValidKey>("shots", "readwrite", (s) => s.put(shot)),
    delete: (key: string) => run<undefined>("shots", "readwrite", (s) => s.delete(key)),
    clear: () => run<undefined>("shots", "readwrite", (s) => s.clear()),
  },
  reviews: {
    all: () => run<PendingReview[]>("reviews", "readonly", (s) => s.getAll()),
    get: (key: string) => run<PendingReview | undefined>("reviews", "readonly", (s) => s.get(key)),
    put: (r: PendingReview) => run<IDBValidKey>("reviews", "readwrite", (s) => s.put(r)),
    clear: () => run<undefined>("reviews", "readwrite", (s) => s.clear()),
  },
  events: {
    recent: async (n = 10): Promise<LogEvent[]> => {
      const all = await run<LogEvent[]>("events", "readonly", (s) => s.getAll());
      return all.slice(-n).reverse();
    },
    add: async (e: LogEvent) => {
      await run<IDBValidKey>("events", "readwrite", (s) => s.add(e));
      // Journal borné : on ne garde que les derniers événements.
      const keys = await run<IDBValidKey[]>("events", "readonly", (s) => s.getAllKeys());
      if (keys.length > EVENTS_KEPT) {
        const cut = keys[keys.length - EVENTS_KEPT - 1];
        await run<undefined>("events", "readwrite", (s) => s.delete(IDBKeyRange.upperBound(cut)));
      }
    },
    clear: () => run<undefined>("events", "readwrite", (s) => s.clear()),
  },
};
