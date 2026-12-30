/**
 * Le manifeste FINAL et sa validation — partagés par le build et les tests.
 *
 * Le manifeste source (`extension/manifest.json`) est celui de production :
 * permissions minimales, seules les origines de TradeVault. Le build de
 * développement y ajoute les origines locales ; le build de test du pipeline
 * y ajoute sa source synthétique. Aucun des deux n'est publiable.
 */

export interface Manifest {
  manifest_version: number;
  name: string;
  version: string;
  description: string;
  icons: Record<string, string>;
  action: { default_popup?: string; default_icon: Record<string, string>; default_title?: string };
  side_panel?: { default_path: string };
  background: { service_worker: string; type?: string };
  permissions: string[];
  host_permissions: string[];
  content_scripts: { matches: string[]; js: string[]; run_at?: string }[];
  [k: string]: unknown;
}

export interface BuildFlavor {
  dev: boolean;
  /** Origine de la source synthétique du test de pipeline (`http://localhost:…`). */
  testAdapterOrigin: string | null;
}

const DEV_MATCHES = ["http://localhost:8080/*", "http://localhost:4173/*"];

export function finalManifest(source: Manifest, flavor: BuildFlavor): Manifest {
  const m: Manifest = structuredClone(source);
  if (flavor.dev || flavor.testAdapterOrigin) {
    m.name = `${m.name} (dev)`;
    m.host_permissions = [...m.host_permissions, ...DEV_MATCHES];
    m.content_scripts[0].matches = [...m.content_scripts[0].matches, ...DEV_MATCHES];
  }
  if (flavor.testAdapterOrigin) {
    const match = `${flavor.testAdapterOrigin}/*`;
    // Un test automatisé ne peut pas cliquer l'icône de l'extension (geste
    // qui accorde `activeTab`) : le build de TEST seul reçoit `<all_urls>` pour
    // éprouver le reste de la chaîne de capture. Jamais publiable.
    m.host_permissions = [...new Set([...m.host_permissions, match, "<all_urls>"])];
    m.content_scripts.push({ matches: [match], js: ["test-adapter.js"], run_at: "document_start" });
  }
  return m;
}

/** Les seules permissions que l'extension a le droit de demander. */
// `activeTab` : seule voie, sans avertissement, vers `captureVisibleTab` — une
// permission d'hôte ciblée ne suffit pas (vérifié dans Chromium par le test de
// pipeline : « Either the '<all_urls>' or 'activeTab' permission is required »).
// `scripting` : enregistrer le détecteur générique pour les seuls sites activés.
// `sidePanel` : le journal et la relecture restent ouverts à côté du graphique.
const ALLOWED_PERMISSIONS = new Set(["storage", "alarms", "activeTab", "scripting", "sidePanel"]);
const PROD_HOSTS = new Set(["https://tradevault.be/*", "https://www.tradevault.be/*"]);

/**
 * Valide un manifeste construit : MV3, fichiers présents, permissions
 * minimales. `exists` vérifie qu'un chemin du manifeste a bien été produit.
 */
export function validateManifest(
  m: Manifest,
  exists: (path: string) => boolean,
  opts: { production: boolean },
): string[] {
  const errors: string[] = [];
  if (m.manifest_version !== 3) errors.push("manifest_version must be 3");
  if (!/^\d+(\.\d+){0,3}$/.test(m.version)) errors.push(`invalid version ${m.version}`);
  if (!m.name || m.name.length > 75) errors.push("name missing or longer than 75 characters");
  if (!m.description || m.description.length > 132)
    errors.push("description missing or longer than 132 characters");
  for (const p of m.permissions)
    if (!ALLOWED_PERMISSIONS.has(p)) errors.push(`permission not allowed: ${p}`);
  if ("optional_permissions" in m || "externally_connectable" in m) {
    errors.push("unexpected permission surface");
  }
  // Les sites de backtest sont demandés UN PAR UN, au moment où le trader les
  // active (`chrome.permissions.request`) : rien n'est accordé à l'installation.
  const optionalHosts = (m.optional_host_permissions as string[] | undefined) ?? [];
  if (optionalHosts.some((h) => h !== "<all_urls>")) errors.push("unexpected optional host");
  if (opts.production) {
    if (
      m.host_permissions.some(
        (h) => h.includes("<all_urls>") || h.startsWith("*://") || h.includes("://*/"),
      )
    ) {
      errors.push("wildcard host permission");
    }
    for (const h of m.host_permissions)
      if (!PROD_HOSTS.has(h)) errors.push(`production host not allowed: ${h}`);
    for (const cs of m.content_scripts) {
      for (const h of cs.matches)
        if (!PROD_HOSTS.has(h)) errors.push(`production content script on ${h}`);
    }
  }
  const files = [
    m.background.service_worker,
    m.side_panel?.default_path ?? m.action.default_popup ?? "missing-panel",
    ...Object.values(m.icons),
    ...Object.values(m.action.default_icon),
    ...m.content_scripts.flatMap((c) => c.js),
  ];
  for (const f of files) if (!exists(f)) errors.push(`missing file: ${f}`);
  return errors;
}
