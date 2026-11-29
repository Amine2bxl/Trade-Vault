import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { finalManifest, validateManifest, type Manifest } from "../scripts/manifest";
import { ADAPTERS, adapterFor, isAppOrigin } from "../src/shared/config";

const SOURCE = JSON.parse(
  readFileSync(join(import.meta.dir, "../manifest.json"), "utf8"),
) as Manifest;
const all = () => true;

describe("manifeste publié", () => {
  test("MV3, permissions minimales, aucune origine hors TradeVault", () => {
    const m = finalManifest(SOURCE, { dev: false, testAdapterOrigin: null });
    expect(validateManifest(m, all, { production: true })).toEqual([]);
    expect(m.permissions.sort()).toEqual([
      "activeTab",
      "alarms",
      "scripting",
      "sidePanel",
      "storage",
    ]);
    expect(m.side_panel?.default_path).toBe("popup.html");
    // Aucun site de backtest n'est accordé à l'installation : chacun est
    // demandé au trader quand il l'active.
    expect(m.optional_host_permissions).toEqual(["<all_urls>"]);
    expect(m.host_permissions).toEqual(["https://tradevault.be/*", "https://www.tradevault.be/*"]);
  });

  test("aucun site tiers nommé dans le manifeste : tout passe par l'activation", () => {
    const text = JSON.stringify(SOURCE);
    expect(text).not.toContain("alltra");
    expect(ADAPTERS).toEqual([]);
    expect(adapterFor("https://alltra.app")).toBeNull();
  });

  test("le validateur refuse une permission de trop, un joker, un fichier manquant", () => {
    const bad = {
      ...SOURCE,
      permissions: [...SOURCE.permissions, "tabs"],
      host_permissions: ["<all_urls>"],
    };
    const errors = validateManifest(bad, (p) => p !== "background.js", { production: true });
    expect(errors).toContain("permission not allowed: tabs");
    expect(errors).toContain("wildcard host permission");
    expect(errors).toContain("missing file: background.js");
  });

  test("les builds de dev et de test ne sont pas publiables", () => {
    const dev = finalManifest(SOURCE, { dev: true, testAdapterOrigin: null });
    expect(dev.name).toContain("(dev)");
    expect(validateManifest(dev, all, { production: true })).toContain(
      "production host not allowed: http://localhost:8080/*",
    );
    const t = finalManifest(SOURCE, { dev: false, testAdapterOrigin: "http://localhost:5179" });
    expect(t.content_scripts.at(-1)).toEqual({
      matches: ["http://localhost:5179/*"],
      js: ["test-adapter.js"],
      run_at: "document_start",
    });
    expect(validateManifest(t, all, { production: false })).toEqual([]);
  });

  test("le build publié n'accepte d'appairage que de TradeVault", () => {
    expect(isAppOrigin("https://tradevault.be")).toBe(true);
    expect(isAppOrigin("http://localhost:8080")).toBe(false);
    expect(isAppOrigin("https://evil.example")).toBe(false);
  });
});
