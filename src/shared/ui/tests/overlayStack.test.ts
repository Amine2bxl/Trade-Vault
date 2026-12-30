import { describe, expect, it } from "bun:test";
import { isTopOverlay, pushOverlay } from "../overlayStack";

describe("overlayStack - une seule couche répond à Échap", () => {
  it("la dernière ouverte répond, puis celle d'en dessous", () => {
    const form = {};
    const shot = {};
    const closeForm = pushOverlay(form);
    const closeShot = pushOverlay(shot);
    expect([isTopOverlay(form), isTopOverlay(shot)]).toEqual([false, true]);
    closeShot();
    expect(isTopOverlay(form)).toBe(true);
    closeForm();
    expect(isTopOverlay(form)).toBe(false);
  });

  it("retirer deux fois la même couche n'enlève pas celle d'une autre", () => {
    const form = {};
    const shot = {};
    const closeForm = pushOverlay(form);
    const closeShot = pushOverlay(shot);
    closeShot();
    closeShot();
    expect(isTopOverlay(form)).toBe(true);
    closeForm();
  });
});
