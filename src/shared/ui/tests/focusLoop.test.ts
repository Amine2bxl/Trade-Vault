import { describe, expect, it } from "bun:test";
import { loopTarget } from "../focusLoop";

const items = ["fermer", "symbole", "enregistrer"];
const tab = (active: string | null, place: "inside" | "above" | "behind" = "inside") =>
  loopTarget(items, active, place, false);
const shiftTab = (active: string | null, place: "inside" | "above" | "behind" = "inside") =>
  loopTarget(items, active, place, true);

describe("focusLoop — Tab ne sort pas d'une fenêtre ouverte", () => {
  it("revient au début après le dernier, à la fin avant le premier", () => {
    expect(tab("enregistrer")).toBe("fermer");
    expect(shiftTab("fermer")).toBe("enregistrer");
  });

  it("laisse le navigateur avancer partout ailleurs", () => {
    expect(tab("fermer")).toBe(null);
    expect(tab("symbole")).toBe(null);
    expect(shiftTab("symbole")).toBe(null);
  });

  it("depuis le panneau lui-même, recule vers la fin", () => {
    expect(tab(null)).toBe(null);
    expect(shiftTab(null)).toBe("enregistrer");
  });

  it("ne bloque pas une liste ouverte par-dessus la fenêtre", () => {
    expect(tab("option", "above")).toBe(null);
    expect(shiftTab("option", "above")).toBe(null);
  });

  it("ramène dans la fenêtre un focus passé derrière", () => {
    expect(tab("menu de la page", "behind")).toBe("fermer");
    expect(shiftTab("menu de la page", "behind")).toBe("enregistrer");
  });

  it("une fenêtre sans contrôle ne choisit rien", () => {
    expect(loopTarget([], null, "inside", false)).toBe(null);
  });
});
