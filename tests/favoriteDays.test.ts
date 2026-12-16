import { describe, expect, test } from "bun:test";
import {
  CALENDAR_FAVORITES_PREF,
  favoriteAccountKey,
  favoriteDaysFor,
  isFavoriteDay,
  normalizeFavoriteDays,
  parseFavoriteStore,
  setFavoriteDay,
  toggleFavoriteDay,
} from "../src/app/features/calendar/favoriteDays";
import { readSource, stripComments } from "./helpers/source";

describe("calendar favorites — pure store", () => {
  test("valid civil dates only", () => {
    expect(isFavoriteDay("2026-12-16")).toBe(true);
    expect(isFavoriteDay("2024-02-29")).toBe(true);
    expect(isFavoriteDay("2026-02-29")).toBe(false);
    expect(isFavoriteDay("2026-13-01")).toBe(false);
    expect(isFavoriteDay("2026-12-16T12:00:00")).toBe(false);
    expect(isFavoriteDay(20261216)).toBe(false);
  });

  test("normalization dedupes, sorts and drops invalid entries", () => {
    expect(normalizeFavoriteDays(["2026-03-02", "2026-01-05", "2026-03-02", "bad", null])).toEqual([
      "2026-01-05",
      "2026-03-02",
    ]);
    expect(normalizeFavoriteDays("2026-01-05")).toEqual([]);
  });

  test("parsing tolerates a corrupt or legacy preference value", () => {
    expect(parseFavoriteStore(null)).toEqual({});
    expect(parseFavoriteStore(["2026-01-05"])).toEqual({});
    expect(parseFavoriteStore({ A: ["2026-01-05", "nope"], B: [], C: "x" })).toEqual({
      A: ["2026-01-05"],
    });
  });

  test("account keys separate sub-accounts and the no-account bucket", () => {
    expect(favoriteAccountKey("acc-1")).toBe("acc-1");
    expect(favoriteAccountKey(null)).toBe("none");
    expect(favoriteAccountKey(undefined)).toBe("none");
  });

  test("toggling one day leaves other accounts untouched and never mutates the input", () => {
    const start = { A: ["2026-01-05"], B: ["2026-02-03"] };
    const added = toggleFavoriteDay(start, "A", "2026-01-09");
    expect(added).toEqual({ A: ["2026-01-05", "2026-01-09"], B: ["2026-02-03"] });
    expect(start).toEqual({ A: ["2026-01-05"], B: ["2026-02-03"] });

    const removed = toggleFavoriteDay(added, "A", "2026-01-05");
    expect(favoriteDaysFor(removed, "A")).toEqual(["2026-01-09"]);
    expect(favoriteDaysFor(removed, "B")).toEqual(["2026-02-03"]);
    expect(favoriteDaysFor(removed, "C")).toEqual([]);

    const emptied = setFavoriteDay(removed, "A", "2026-01-09", false);
    expect(emptied).toEqual({ B: ["2026-02-03"] });
    expect("A" in emptied).toBe(false);
  });

  test("an invalid date cannot enter the store", () => {
    const start = { A: ["2026-01-05"] };
    expect(toggleFavoriteDay(start, "A", "2026-02-30")).toBe(start);
  });
});

describe("calendar favorites — wiring", () => {
  test("favorites persist in user preferences under their own key", () => {
    expect(CALENDAR_FAVORITES_PREF).toBe("calendar.favorites.v1");
    const page = stripComments(
      readSource(import.meta.dir, "../src/app/features/calendar/CalendarPage.tsx"),
    );
    expect(page).toContain("loadUserPref<unknown>(userId, CALENDAR_FAVORITES_PREF)");
    expect(page).toContain("saveUserPref(userId, CALENDAR_FAVORITES_PREF, next)");
    expect(page).toContain("USER_PREFS_EVENT");
    expect(page).toContain("toggleFavoriteDay(favoriteStoreRef.current, favoriteAccount, date)");
  });

  test("each tradable day carries a separate favorite button", () => {
    const page = stripComments(
      readSource(import.meta.dir, "../src/app/features/calendar/CalendarPage.tsx"),
    );
    expect(page).toContain("const canFavorite = Boolean(data && data.count > 0)");
    expect(page).toContain("aria-pressed={isFavorite}");
    expect(page).toContain('isFavorite && "fill-current"');
    expect(page).toContain('t("calendar.favoriteAdd")');
    expect(page).toContain('t("calendar.favoriteRemove")');
    expect(page).toContain("favorite={favoriteDays.has(selectedDate)}");
    expect(page).toContain("onToggleFavorite={() => toggleFavorite(selectedDate)}");
  });
});
