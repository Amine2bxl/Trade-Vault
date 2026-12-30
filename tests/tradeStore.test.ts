import { beforeEach, describe, expect, mock, test } from "bun:test";
import { readSource, requireIndex } from "./helpers/source";

/**
 * LA LECTURE DE L'HISTORIQUE, et à quel compte un trade appartient.
 *
 * Deux bugs de DONNÉES vivaient ici, tous deux silencieux :
 *   • une requête sans borne, donc tronquée par PostgREST à 1 000 lignes ;
 *   • le compte actif écrit sur le trade à chaque enregistrement, y compris
 *     lors d'une modification.
 *
 * Le premier se teste pour de vrai : on substitue le client Supabase et on
 * observe les pages demandées.
 */

// ── Client Supabase substitué ────────────────────────────────────────────────
// Ce n'est pas une simulation de Postgres : c'est un enregistreur de requêtes
// qui rend les lignes qu'on lui donne, page par page, comme le ferait
// PostgREST avec son plafond `db.max_rows`.
let allRows: Record<string, unknown>[] = [];
let ranges: [number, number][] = [];
let eqFilters: Record<string, unknown> = {};
/** Chemins réellement passés à la suppression du bucket. */
let removedPaths: string[] = [];
/** Lignes réellement envoyées à `upsert`. */
let upserted: Record<string, unknown>[] = [];
let transferMode = false;
let schemaMissing = false;
let writeError: { code: string; message: string } | null = null;
/** Quota mensuel de l'offre gratuite, comme le déclencheur Postgres. */
let monthlyLimit: number | null = null;
let copiedPaths: string[] = [];

/**
 * La suppression : `delete().eq().eq()` doit s'attendre à n'importe quel
 * maillon, puisque le filtre de compte n'est ajouté que s'il y a un compte
 * actif. Un objet « thenable » qui se rend lui-même le fait exactement.
 */
const del: { eq: () => typeof del; then: (r: (v: { error: null }) => void) => Promise<void> } = {
  eq: () => del,
  then: (r) => Promise.resolve({ error: null as null }).then(r),
};

function makeQuery(table: string) {
  const filters: Record<string, unknown> = {};
  const q = {
    select: () => q,
    // `delete()` rend une requête « terminale » : elle se résout sur le
    // dernier `.eq()`, comme le client réel.
    delete: () => del,
    eq: (col: string, value: unknown) => {
      eqFilters[col] = value;
      filters[col] = value;
      return q;
    },
    limit: () =>
      Promise.resolve({
        data: [],
        error: schemaMissing
          ? { code: "42703", message: "column copied_from does not exist" }
          : null,
      }),
    in: () => Promise.resolve({ data: [], error: null }),
    order: () => q,
    upsert: (row: Record<string, unknown> | Record<string, unknown>[]) => {
      const rows = Array.isArray(row) ? row : [row];
      upserted.push(...rows);
      if (monthlyLimit !== null) {
        const full = rows.some(
          (r) =>
            [...allRows, ...rows].filter((x) => x.trade_date === r.trade_date).length >
            monthlyLimit!,
        );
        if (!full) allRows.push(...rows);
        const error = full ? { code: "P0001", message: "PLAN_LIMIT_TRADES: limit" } : null;
        return Promise.resolve({ data: null, error });
      }
      if (transferMode && !writeError) {
        for (const r of rows) {
          const index = allRows.findIndex((old) => old.id === r.id);
          if (index === -1) allRows.push(r);
          else allRows[index] = { ...allRows[index], ...r };
        }
      }
      return Promise.resolve({ data: null, error: writeError });
    },
    range: (from: number, to: number) => {
      ranges.push([from, to]);
      const list = transferMode
        ? allRows.filter(
            (row) => table === "trades" && Object.entries(filters).every(([k, v]) => row[k] === v),
          )
        : allRows;
      const slice = list.slice(from, to + 1);
      return Promise.resolve({ data: slice, error: null });
    },
  };
  return q;
}

mock.module("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => makeQuery(table),
    storage: {
      from: () => ({
        copy: (_original: string, target: string) => {
          copiedPaths.push(target);
          return Promise.resolve({ error: null });
        },
        remove: (paths: string[]) => {
          removedPaths.push(...paths);
          return Promise.resolve({ data: null, error: null });
        },
      }),
    },
  },
}));

const { loadUserTrades, rowToTrade, deleteAllTrades, upsertTrade, importTrades } =
  await import("../src/app/store/trades");
const { setActiveAccountId } = await import("../src/app/store/accounts");
const { transferTrades } = await import("../src/app/store/tradeTransfer");

const row = (id: number, over: Record<string, unknown> = {}) => ({
  id: `t${id}`,
  user_id: "u1",
  account_id: "acc-1",
  trade_date: "2026-08-29",
  symbol: "EURUSD",
  direction: "long",
  pnl: 10,
  risk_amount: 100,
  r_multiple: 1,
  strategy: "s",
  mistakes: [],
  setup_quality: 70,
  notes: "",
  screenshots: [],
  entry_time: "",
  exit_time: "",
  confluences: [],
  confidence: 3,
  ...over,
});

beforeEach(() => {
  ranges = [];
  eqFilters = {};
  allRows = [];
  removedPaths = [];
  transferMode = false;
  schemaMissing = false;
  writeError = null;
  copiedPaths = [];
  upserted = [];
});

describe("loadUserTrades - plus de troncature silencieuse", () => {
  test("un historique court tient en une page", async () => {
    allRows = Array.from({ length: 42 }, (_, i) => row(i));
    const trades = await loadUserTrades("u1", { accountId: "acc-1" });
    expect(trades).toHaveLength(42);
    expect(ranges).toEqual([[0, 999]]);
  });

  test("AU-DELÀ DE MILLE LIGNES, les pages s'enchaînent", async () => {
    // Le bug : la requête n'avait aucune borne, et PostgREST plafonne toute
    // réponse à `db.max_rows` (1 000 chez Supabase). Un trader avec plus de
    // mille trades voyait donc un historique amputé - et tout ce que le produit
    // calcule dessus était faux, sans le moindre signal.
    allRows = Array.from({ length: 2350 }, (_, i) => row(i));
    const trades = await loadUserTrades("u1", { accountId: "acc-1" });
    expect(trades).toHaveLength(2350);
    expect(ranges).toEqual([
      [0, 999],
      [1000, 1999],
      [2000, 2999],
    ]);
  });

  test("s'arrête dès qu'une page est incomplète - pas de requête inutile", async () => {
    allRows = Array.from({ length: 1000 }, (_, i) => row(i));
    await loadUserTrades("u1", { accountId: "acc-1" });
    // Exactement 1 000 lignes : la première page est pleine, la seconde vide.
    // Deux requêtes, pas trois.
    expect(ranges).toEqual([
      [0, 999],
      [1000, 1999],
    ]);
  });

  test("le compte est celui qu'on lui passe, pas l'état de module", async () => {
    // C'est ce découplage qui empêche un refetch hors rendu (reconnexion,
    // nouvelle tentative) d'écrire les trades d'un compte sous la clé d'un autre.
    const hadWindow = "window" in globalThis;
    if (!hadWindow) (globalThis as { window?: unknown }).window = {};
    try {
      setActiveAccountId("acc-COURANT");
      allRows = [row(1)];
      await loadUserTrades("u1", { accountId: "acc-DEMANDE" });
      expect(eqFilters.account_id).toBe("acc-DEMANDE");
    } finally {
      setActiveAccountId(null);
      if (!hadWindow) delete (globalThis as { window?: unknown }).window;
    }
  });

  test("`accountId: null` lit TOUS les comptes, sans filtre", async () => {
    allRows = [row(1)];
    await loadUserTrades("u1", { accountId: null });
    expect(eqFilters.account_id).toBeUndefined();
    expect(eqFilters.user_id).toBe("u1");
  });

  test("sans option, on retombe sur le compte actif - compatibilité", async () => {
    // `setActiveAccountId` ne retient rien hors navigateur (garde
    // `typeof window === "undefined"`, pour que le rendu serveur ne partage
    // jamais l'état d'un utilisateur avec un autre). On simule donc la présence
    // d'un navigateur le temps de ce cas - c'est le seul où l'état de module
    // est censé servir.
    const hadWindow = "window" in globalThis;
    if (!hadWindow) (globalThis as { window?: unknown }).window = {};
    try {
      setActiveAccountId("acc-COURANT");
      allRows = [row(1)];
      await loadUserTrades("u1");
      expect(eqFilters.account_id).toBe("acc-COURANT");
    } finally {
      setActiveAccountId(null);
      if (!hadWindow) delete (globalThis as { window?: unknown }).window;
    }
  });
});

describe("le compte d'un trade voyage avec le trade", () => {
  test("rowToTrade rend `accountId`", () => {
    expect(rowToTrade(row(1, { account_id: "acc-7" }) as never).accountId).toBe("acc-7");
  });

  test("une ligne sans compte donne `null`, pas `undefined`", () => {
    expect(rowToTrade(row(1, { account_id: null }) as never).accountId).toBeNull();
  });
});

describe("invariants d'écriture", () => {
  const SOURCE = readSource(import.meta.dir, "../src/app/store/trades.ts");

  test("l'enregistrement préfère le compte DU TRADE au compte actif", () => {
    // `account_id: getActiveAccountId()` sans condition réaffectait le trade au
    // compte sélectionné à cet instant - donc modifier une note sur un trade du
    // compte « Prop » depuis le compte « Perso » le faisait disparaître du
    // premier. La migration des captures d'écran, qui réécrit chaque trade
    // concerné, pouvait déplacer un lot entier d'un coup.
    expect(SOURCE).toContain("account_id: t.accountId ?? getActiveAccountId() ?? null");
  });

  test("la lecture est triée de façon STABLE", () => {
    // `trade_date` seul laisse l'ordre des trades du même jour à la discrétion
    // de Postgres : entre deux pages, une ligne pourrait sortir deux fois et
    // une autre jamais.
    const read = SOURCE.slice(requireIndex(SOURCE, "export async function loadUserTrades"));
    expect(read).toContain('.order("trade_date", { ascending: false })');
    expect(read).toContain('.order("id", { ascending: false })');
  });

  test("un refus de quota de la base devient une offre, pas une erreur SQL", () => {
    expect(SOURCE).toContain("planLimitFromDbError(error)");
  });

  test("un mois plein n'empêche pas les autres mois d'un import", async () => {
    // Base où `20261228120000_unlimited_free_trades` n'est pas encore passée :
    // dix trades par MOIS, 150 lignes de septembre puis 5 d'octobre. Les
    // lignes de septembre du second lot ne partent même pas en requête.
    monthlyLimit = 10;
    upserted = [];
    allRows = [];
    const trade = (id: number, trade_date: string) => rowToTrade(row(id, { trade_date }) as never);
    const file = [
      ...Array.from({ length: 150 }, (_, i) => trade(i, "2026-09-10")),
      ...Array.from({ length: 5 }, (_, i) => trade(200 + i, "2026-10-10")),
    ];
    const seen: number[] = [];
    const res = await importTrades("u1", file, (done) => seen.push(done));
    monthlyLimit = null;
    expect(res.saved.filter((t) => t.date.startsWith("2026-09"))).toHaveLength(10);
    expect(res.saved.filter((t) => t.date.startsWith("2026-10"))).toHaveLength(5);
    expect(res.failed).toBe(140);
    expect(res.planLimitReached).toBe(true);
    expect(upserted).toHaveLength(100 + 100 + 5);
    expect(seen).toEqual([100, 155]);
  });
});

describe("miroir de session", () => {
  const SOURCE = readSource(import.meta.dir, "../src/app/trading/useTrades.ts");

  test("jamais de miroir PARTIEL", () => {
    // Le miroir sert d'`initialData` : il est peint tel quel, et tout ce que le
    // produit calcule le serait sur cet échantillon. Au-delà du seuil, on ne
    // miroite rien plutôt que d'afficher un instant des chiffres faux.
    expect(SOURCE).toContain("if (payload.length > MIRROR_MAX_CHARS)");
    const guard = SOURCE.slice(requireIndex(SOURCE, "if (payload.length > MIRROR_MAX_CHARS)"));
    expect(guard.slice(0, 300)).toContain("drop();");
  });

  test("un échec de quota EFFACE le miroir au lieu de laisser une version périmée", () => {
    expect(SOURCE).toContain("const drop = () => {");
    expect(SOURCE).toContain("sessionStorage.removeItem(sKey)");
  });

  test("la donnée initiale est déclarée périmée pour que le refetch parte", () => {
    // Sans `initialDataUpdatedAt: 0`, React Query considère `initialData` comme
    // fraîche à l'instant du montage : combinée à `staleTime`, elle empêchait
    // TOUT rafraîchissement pendant trente secondes après un F5.
    expect(SOURCE).toContain("initialDataUpdatedAt: 0");
  });

  test("la requête reçoit le compte de la CLÉ de cache", () => {
    expect(SOURCE).toContain("loadUserTrades(userId as string, { accountId })");
  });
});

describe("deleteAllTrades - les captures d'écran suivent les lignes", () => {
  test("efface les images des trades AU-DELÀ du millième", async () => {
    // Même défaut que la lecture de l'historique, dans la même fonction du même
    // fichier : la requête n'avait pas de `.range()`, PostgREST s'arrêtait donc
    // à `db.max_rows` SANS erreur. Les lignes, elles, étaient toutes
    // supprimées ensuite - les captures des trades suivants restaient dans le
    // bucket, orphelines et définitives. Ce ne sont pas des octets perdus :
    // ce sont les images d'un journal que le trader vient d'effacer.
    allRows = Array.from({ length: 2_500 }, (_, i) => ({
      id: `t${i}`,
      screenshots: [`u1/shot-${i}.png`],
    }));

    await deleteAllTrades("u1");

    expect(removedPaths).toHaveLength(2_500);
    expect(removedPaths).toContain("u1/shot-0.png");
    // Celles-là étaient exactement les oubliées.
    expect(removedPaths).toContain("u1/shot-1000.png");
    expect(removedPaths).toContain("u1/shot-2499.png");
  });

  test("pagine par tranches de mille, sans en sauter", async () => {
    allRows = Array.from({ length: 2_500 }, (_, i) => ({
      id: `t${i}`,
      screenshots: [`u1/shot-${i}.png`],
    }));
    await deleteAllTrades("u1");
    expect(ranges).toEqual([
      [0, 999],
      [1000, 1999],
      [2000, 2999],
    ]);
  });

  test("un journal sans capture ne déclenche aucune suppression de fichier", () => {
    // `removeScreenshotFiles` sort tôt sur une liste vide ; on vérifie qu'on ne
    // lui envoie pas non plus un appel pour rien.
    allRows = Array.from({ length: 3 }, (_, i) => ({ id: `t${i}`, screenshots: [] }));
    return deleteAllTrades("u1").then(() => {
      expect(removedPaths).toEqual([]);
    });
  });
});

describe("exécution d'un trade importé", () => {
  test("un champ d'exécution VIDÉ s'écrit vide - l'upsert ne garde pas l'ancienne valeur", async () => {
    upserted = [];
    const base = rowToTrade({
      id: "t-1",
      user_id: "u-1",
      trade_date: "2026-10-08",
      symbol: "MNQ",
      direction: "long",
      pnl: 47.52,
      risk_amount: 40,
      r_multiple: 1.188,
      quantity: 2,
      entry_price: 20000,
      exit_price: 20012.5,
      fees: 2.48,
      broker: "tradovate",
      external_id: "tradovate:900:1",
    } as never);
    await upsertTrade("u-1", { ...base, fees: null, quantity: null });
    const row = upserted.at(-1)!;
    // Nommées explicitement à `null` : sans la colonne, ON CONFLICT DO UPDATE
    // conservait les frais et la quantité du broker.
    expect("fees" in row && row.fees === null).toBe(true);
    expect("quantity" in row && row.quantity === null).toBe(true);
    expect(row.entry_price).toBe(20000);
  });

  test("un trade manuel sans exécution ne nomme toujours aucune de ces colonnes", async () => {
    upserted = [];
    const manual = rowToTrade({
      id: "t-2",
      user_id: "u-1",
      trade_date: "2026-10-08",
      symbol: "ES",
      direction: "short",
      pnl: 100,
      risk_amount: 50,
      r_multiple: 2,
    } as never);
    await upsertTrade("u-1", manual);
    const row = upserted.at(-1)!;
    for (const col of ["quantity", "entry_price", "exit_price", "fees"]) {
      expect(col in row).toBe(false);
    }
  });
});

describe("un import CSV reste « à relire » en base", () => {
  test("`review_pending` s'écrit pour un import sans broker", async () => {
    // Le défaut : la colonne n'était nommée que pour un trade broker. Un CSV
    // importé repartait donc sans elle et, relu depuis la base, passait pour
    // une saisie manuelle relue (qualité et confiance par défaut comprises).
    upserted = [];
    const csv = { ...rowToTrade(row(9) as never), reviewPending: true, broker: null };
    await upsertTrade("u1", csv);
    expect(upserted.at(-1)!.review_pending).toBe(true);
  });

  test("l'enregistrer depuis le formulaire l'efface explicitement", async () => {
    upserted = [];
    const reviewed = {
      ...rowToTrade(row(10, { review_pending: true }) as never),
      reviewPending: false,
    };
    await upsertTrade("u1", reviewed);
    expect(upserted.at(-1)!.review_pending).toBe(false);
  });
});

describe("transfert entre comptes - lecture, écriture et reprise", () => {
  const req = {
    sourceAccountId: "source",
    targetAccountId: "target",
    mode: "copy" as const,
    factor: 2,
    from: null,
    to: null,
    skipAlreadyCopied: true,
  };
  const seed = () => {
    transferMode = true;
    allRows = [
      row(1, {
        account_id: "source",
        screenshots: ["u1/original.png"],
        pnl: 10,
        risk_amount: 5,
        r_multiple: 2,
      }),
    ];
  };
  test("copie vers la cible, conserve l'original et ne double pas au rejeu", async () => {
    seed();
    const result = await transferTrades("u1", req);
    expect(result.transferred).toBe(1);
    expect(allRows).toHaveLength(2);
    const copy = allRows.find((t) => t.account_id === "target")!;
    expect(copy.copied_from).toBe("t1");
    expect(copy.pnl).toBe(20);
    expect(copy.r_multiple).toBe(2);
    expect(copy.screenshots).not.toEqual(["u1/original.png"]);
    expect(allRows.find((t) => t.id === "t1")?.account_id).toBe("source");
    expect((await transferTrades("u1", req)).skipped).toBe(1);
    expect(allRows).toHaveLength(2);
  });
  test("déplace les mêmes identifiants et les retire du compte source", async () => {
    seed();
    const result = await transferTrades("u1", { ...req, mode: "move" });
    expect(result.transferred).toBe(1);
    expect(allRows).toHaveLength(1);
    expect(allRows[0].id).toBe("t1");
    expect(allRows[0].account_id).toBe("target");
    expect(allRows[0].pnl).toBe(20);
    expect(allRows[0].screenshots).toEqual(["u1/original.png"]);
    expect(copiedPaths).toHaveLength(0);
  });
  test("une colonne absente est signalée AVANT toute copie de capture ou écriture", async () => {
    seed();
    schemaMissing = true;
    await expect(transferTrades("u1", req)).rejects.toThrow("Account transfer schema");
    expect(copiedPaths).toHaveLength(0);
    expect(upserted).toHaveLength(0);
    expect(allRows).toHaveLength(1);
  });
  test("un refus d'écriture laisse les originaux et nettoie seulement les captures copiées", async () => {
    seed();
    writeError = { code: "42501", message: "permission denied" };
    const result = await transferTrades("u1", req);
    expect(result.transferred).toBe(0);
    expect(result.failed).toBe(1);
    expect(allRows).toHaveLength(1);
    expect(removedPaths).toEqual(copiedPaths);
    expect(removedPaths).not.toContain("u1/original.png");
  });
});
