import { describe, expect, test } from "bun:test";
import {
  MISSED_FAVORITES_PREF,
  TRADE_FAVORITES_PREF,
  favoriteAccountKey,
  favoriteIdsFor,
  isFavoriteId,
  normalizeFavoriteIds,
  parseFavoriteIdsStore,
  setFavoriteId,
  toggleFavoriteId,
} from "../src/app/features/favorites/favoriteIds";
import { readSource, stripComments } from "./helpers/source";

describe("favorites by id — pure store", () => {
  test("preference keys are stable and distinct per element type", () => {
    expect(TRADE_FAVORITES_PREF).toBe("journal.favorites.v1");
    expect(MISSED_FAVORITES_PREF).toBe("missed.favorites.v1");
    expect(TRADE_FAVORITES_PREF).not.toBe(MISSED_FAVORITES_PREF);
  });

  test("valid ids only", () => {
    expect(isFavoriteId("trade-123")).toBe(true);
    expect(isFavoriteId("  trade-123  ")).toBe(true);
    expect(isFavoriteId("   ")).toBe(false);
    expect(isFavoriteId("")).toBe(false);
    expect(isFavoriteId(42)).toBe(false);
    expect(isFavoriteId("x".repeat(201))).toBe(false);
  });

  test("normalization trims, dedupes, sorts and drops invalid entries", () => {
    expect(normalizeFavoriteIds(["b", " a ", "b", "", null, 7])).toEqual(["a", "b"]);
    expect(normalizeFavoriteIds("a")).toEqual([]);
    expect(normalizeFavoriteIds(null)).toEqual([]);
  });

  test("parsing tolerates a corrupt or legacy preference value", () => {
    expect(parseFavoriteIdsStore(null)).toEqual({});
    expect(parseFavoriteIdsStore(["a"])).toEqual({});
    expect(parseFavoriteIdsStore({ A: ["t2", "t1", "t2", ""], B: [], C: "x" })).toEqual({
      A: ["t1", "t2"],
    });
  });

  test("account keys separate sub-accounts and the no-account bucket", () => {
    expect(favoriteAccountKey("acc-1")).toBe("acc-1");
    expect(favoriteAccountKey(null)).toBe("none");
    expect(favoriteAccountKey(undefined)).toBe("none");
  });

  test("toggling one id leaves other accounts untouched and never mutates the input", () => {
    const start = { A: ["trade-1"], B: ["trade-9"] };
    const added = toggleFavoriteId(start, "A", "trade-2");
    expect(added).toEqual({ A: ["trade-1", "trade-2"], B: ["trade-9"] });
    expect(start).toEqual({ A: ["trade-1"], B: ["trade-9"] });

    const removed = toggleFavoriteId(added, "A", "trade-1");
    expect(favoriteIdsFor(removed, "A")).toEqual(["trade-2"]);
    expect(favoriteIdsFor(removed, "B")).toEqual(["trade-9"]);
    expect(favoriteIdsFor(removed, "C")).toEqual([]);

    const emptied = setFavoriteId(removed, "A", "trade-2", false);
    expect(emptied).toEqual({ B: ["trade-9"] });
    expect("A" in emptied).toBe(false);
  });

  test("an invalid id cannot enter the store", () => {
    const start = { A: ["trade-1"] };
    expect(toggleFavoriteId(start, "A", "   ")).toBe(start);
  });
});

describe("favorites by id — wiring", () => {
  test("the shared hook persists per user with live sync", () => {
    const hook = stripComments(
      readSource(import.meta.dir, "../src/app/features/favorites/useFavoriteIds.ts"),
    );
    expect(hook).toContain("loadUserPref<unknown>(userId, prefKey)");
    expect(hook).toContain("saveUserPref(userId, prefKey, next)");
    expect(hook).toContain("USER_PREFS_EVENT");
    expect(hook).toContain("favoriteAccountKey(activeId)");
    expect(hook).toContain("toggleFavoriteId(storeRef.current, accountKey, id)");
  });

  test("journal, library and missed setups all expose a favorite star", () => {
    const journal = stripComments(
      readSource(import.meta.dir, "../src/app/features/journal/Journal.tsx"),
    );
    expect(journal).toContain("useFavoriteIds(TRADE_FAVORITES_PREF)");
    expect(journal).toContain("<FavoriteButton");
    expect(journal).toContain("<FavoriteFilterToggle");
    expect(journal).toContain("favoriteTradeIds.has(t.id)");

    const library = stripComments(
      readSource(import.meta.dir, "../src/app/features/library/LibraryPage.tsx"),
    );
    expect(library).toContain("useFavoriteIds(TRADE_FAVORITES_PREF)");
    expect(library).toContain("<FavoriteButton");
    expect(library).toContain("<FavoriteFilterToggle");
    expect(library).toContain("favoriteTradeIds.has(tr.id)");

    const missed = stripComments(
      readSource(import.meta.dir, "../src/app/features/missed/MissedOpportunities.tsx"),
    );
    expect(missed).toContain("useFavoriteIds(MISSED_FAVORITES_PREF)");
    expect(missed).toContain("<FavoriteButton");
    expect(missed).toContain("<FavoriteFilterToggle");
    expect(missed).toContain("favoriteMissedIds.has(m.id)");

    const missedModal = stripComments(
      readSource(import.meta.dir, "../src/app/features/missed/MissedSetupDetailModal.tsx"),
    );
    expect(missedModal).toContain("useFavoriteIds(MISSED_FAVORITES_PREF)");
    expect(missedModal).toContain("<FavoriteButton");

    const calendar = stripComments(
      readSource(import.meta.dir, "../src/app/features/calendar/CalendarPage.tsx"),
    );
    expect(calendar).toContain("<FavoriteFilterToggle");
  });

  test("trade detail modal and mobile sheet both offer a per-trade star", () => {
    const modal = stripComments(
      readSource(import.meta.dir, "../src/app/features/journal/TradeDetailModal.tsx"),
    );
    expect(modal).toContain("useFavoriteIds(TRADE_FAVORITES_PREF)");
    expect(modal).toContain("<FavoriteButton");
    expect(modal).toContain("isTradeFavorite={isTradeFavorite}");
    expect(modal).toContain("onToggleTradeFavorite={toggleTradeFavorite}");

    const sheet = stripComments(
      readSource(import.meta.dir, "../src/app/features/journal/TradeDetailSheet.tsx"),
    );
    expect(sheet).toContain("<FavoriteButton");
    expect(sheet).toContain("isTradeFavorite?: (id: string) => boolean");
    expect(sheet).toContain("onToggleTradeFavorite?: (id: string) => void");
  });

  test("the star never bubbles its click to a clickable row or card", () => {
    const button = stripComments(
      readSource(import.meta.dir, "../src/app/features/favorites/FavoriteButton.tsx"),
    );
    expect(button).toContain("e.stopPropagation()");
    expect(button).toContain("aria-pressed={active}");
    expect(button).toContain('active && "fill-current"');
    expect(button).toContain('t("favorites.add")');
    expect(button).toContain('t("favorites.remove")');
  });
});
