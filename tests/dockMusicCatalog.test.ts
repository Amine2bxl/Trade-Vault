import { describe, expect, test } from "bun:test";
import { readFileSync, existsSync } from "node:fs";

/**
 * Dock « îlot dynamique » (D-067, D-069) : six entrées dans l'ordre demandé
 * (recherche, boîte de réception, apparence, compte, réglages, musique), réglages
 * rapides dans l'onglet Musique, et vrais titres via le catalogue public -
 * plus aucune boucle audio locale.
 */
describe("dock morphant : ordre, îlot dynamique et musique réelle", () => {
  const src = readFileSync("src/app/shell/TopNavDockTools.tsx", "utf8");
  test("ordre des entrées : recherche, inbox, apparence, compte, réglages, musique", () => {
    const ids = [
      ...src.matchAll(/^\s+id: "(search|notifications|appearance|account|settings|music)",$/gm),
    ].map((m) => m[1]);
    expect(ids).toEqual(["search", "notifications", "appearance", "account", "settings", "music"]);
  });

  test("les réglages rapides vivent dans l'onglet Musique", () => {
    expect(src).toContain('role="switch"');
    expect(src).toContain('t("dock.doNotDisturb")');
    expect(src).toContain('t("dock.sound")');
    expect(src).toContain("tv-dk-qtiles");
    expect(src).toContain('id: "settings"');
    expect(existsSync("src/app/shell/soundcloud.ts")).toBe(true);
  });

  test("plus de fausses pistes locales : catalogue public, historique persistant", () => {
    expect(src).not.toContain("/audio/");
    expect(src).not.toContain("TRACKS");
    expect(src).toContain("loadMoodTracks");
    expect(src).toContain("pushMusicHistory");
    expect(existsSync("src/app/shell/dockMusic.ts")).toBe(true);
    const api = readFileSync("src/app/shell/dockMusic.ts", "utf8");
    expect(api).toContain("https://itunes.apple.com/search");
    expect(api).toContain("tv:music-history");
    expect(api).toContain("tv:music-current");
    expect(existsSync("public/audio/focus-loop.wav")).toBe(false);
  });

  test("la coque garde la largeur/le ressort de la base React Bits", () => {
    const dock = readFileSync("src/shared/ui/MorphingDock.tsx", "utf8");
    expect(dock).toContain("stiffness = 380");
    expect(dock).toContain("damping = 34");
    expect(dock).toContain("HEADER_ICON_X");
  });
});
