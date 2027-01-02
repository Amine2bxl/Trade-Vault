import { expect, test } from "bun:test";
import { CHUNK_RELOAD_KEY, isChunkError, reloadForStaleChunk } from "../src/shared/lazy-page";

test("la récupération Vite et React.lazy partage le rechargement sans afficher 500", () => {
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const originalStorage = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  const values = new Map<string, string>();
  let reloads = 0;
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { location: { reload: () => reloads++ } },
  });
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    },
  });
  try {
    // Le nouveau document ne boucle pas si le rechargement précédent a échoué.
    values.set(CHUNK_RELOAD_KEY, String(Date.now()));
    expect(reloadForStaleChunk()).toBe(false);
    expect(reloads).toBe(0);
    values.delete(CHUNK_RELOAD_KEY);

    // Vite lance le rechargement et annule l'import. React.lazy reçoit ensuite
    // ce résultat vide : son second appel doit patienter, pas lever une erreur.
    expect(reloadForStaleChunk()).toBe(true);
    expect(reloadForStaleChunk()).toBe(true);
    expect(reloadForStaleChunk()).toBe(true);
    expect(reloads).toBe(1);
  } finally {
    if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
    else Reflect.deleteProperty(globalThis, "window");
    if (originalStorage) Object.defineProperty(globalThis, "sessionStorage", originalStorage);
    else Reflect.deleteProperty(globalThis, "sessionStorage");
  }
});

test("seul un fichier de code introuvable déclenche le rechargement de l'écran 500", () => {
  // Messages réels de Chrome, Safari et Firefox, et l'import annulé par Vite.
  expect(
    isChunkError(
      new TypeError(
        "Failed to fetch dynamically imported module: https://x.app/assets/App-C2xo6w36.js",
      ),
    ),
  ).toBe(true);
  expect(isChunkError(new TypeError("Importing a module script failed."))).toBe(true);
  expect(isChunkError(new TypeError("error loading dynamically imported module"))).toBe(true);
  expect(isChunkError(new Error("missing default export"))).toBe(true);
  // Une panne de rendu ordinaire garde « Réessayer » sans rechargement.
  expect(isChunkError(new TypeError("Cannot read properties of undefined (reading 'map')"))).toBe(
    false,
  );
  expect(isChunkError(new Error("INVALID_PROJECTION"))).toBe(false);
  expect(isChunkError(undefined)).toBe(false);
});
