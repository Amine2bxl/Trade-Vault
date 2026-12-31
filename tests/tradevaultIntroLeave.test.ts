import { describe, expect, test } from "bun:test";
import {
  INTRO_MAX_WAIT_FOR_BUILD_MS,
  INTRO_MIN_VISIBLE_MS,
  introCanLeave,
} from "../src/app/shell/tradevaultIntroStore";

// L'intro TradeVault : la première entrée de l'onglet garde sa mise en scène,
// les suivantes partent dès que l'application est prête (D-028).
describe("introCanLeave", () => {
  test("ne part jamais tant qu'une porte de chargement la retient", () => {
    expect(introCanLeave({ free: false, elapsedMs: 99_999, built: true, seen: true })).toBe(false);
    expect(introCanLeave({ free: false, elapsedMs: 99_999, built: true, seen: false })).toBe(false);
  });

  test("première entrée : présence minimale puis symbole construit", () => {
    const base = { free: true, built: true, seen: false };
    expect(introCanLeave({ ...base, elapsedMs: INTRO_MIN_VISIBLE_MS - 1 })).toBe(false);
    expect(introCanLeave({ ...base, elapsedMs: INTRO_MIN_VISIBLE_MS })).toBe(true);
  });

  test("première entrée : sans signal du rendu 3D, l'attente est plafonnée", () => {
    const base = { free: true, built: false, seen: false };
    expect(introCanLeave({ ...base, elapsedMs: INTRO_MIN_VISIBLE_MS })).toBe(false);
    expect(introCanLeave({ ...base, elapsedMs: INTRO_MAX_WAIT_FOR_BUILD_MS })).toBe(true);
  });

  test("déjà vue dans l'onglet : aucune seconde imposée", () => {
    expect(introCanLeave({ free: true, elapsedMs: 0, built: false, seen: true })).toBe(true);
  });
});
