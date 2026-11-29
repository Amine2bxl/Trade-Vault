/**
 * Build de l'extension : `bun run extension/scripts/build.ts [--dev] [--zip]
 * [--test-adapter=http://localhost:PORT] [--out=DIR]`.
 *
 * Produit un dossier chargeable (« Charger l'extension non empaquetée ») et,
 * avec `--zip`, l'archive installable `extension/release/…zip`. Le manifeste
 * construit est VALIDÉ avant d'écrire quoi que ce soit d'autre : un build qui
 * demanderait une permission de trop échoue.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { finalManifest, validateManifest, type Manifest } from "./manifest";

const ROOT = resolve(import.meta.dir, "..");
const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const value = (name: string) =>
  args
    .find((a) => a.startsWith(`--${name}=`))
    ?.split("=")
    .slice(1)
    .join("=") ?? null;

const testAdapterOrigin = value("test-adapter");
if (testAdapterOrigin && !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(testAdapterOrigin)) {
  throw new Error("--test-adapter must be a local http origin");
}
const flavor = { dev: flag("dev"), testAdapterOrigin };
const production = !flavor.dev && !testAdapterOrigin;
const out = resolve(value("out") ?? join(ROOT, production ? "dist" : "dist-dev"));

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const define = {
  __TV_DEV__: JSON.stringify(!production),
  ...(testAdapterOrigin ? { __TV_TEST_ADAPTER_ORIGIN__: JSON.stringify(testAdapterOrigin) } : {}),
};

async function bundle(entry: string, name: string, format: "esm" | "iife") {
  const result = await Bun.build({
    entrypoints: [join(ROOT, entry)],
    target: "browser",
    format,
    minify: production,
    sourcemap: production ? "none" : "inline",
    define,
  });
  if (!result.success) {
    for (const log of result.logs) console.error(log);
    throw new Error(`build failed: ${entry}`);
  }
  writeFileSync(join(out, name), await result.outputs[0].text());
}

await bundle("src/background/service-worker.ts", "background.js", "esm");
// Un content script n'est pas un module : format IIFE.
await bundle("src/content/pairing.ts", "pairing.js", "iife");
await bundle("src/content/detector.ts", "detector.js", "iife");
await bundle("src/popup/popup.ts", "popup.js", "esm");
if (testAdapterOrigin) await bundle("tests/e2e/test-adapter.ts", "test-adapter.js", "iife");
cpSync(join(ROOT, "src/popup/popup.html"), join(out, "popup.html"));
cpSync(join(ROOT, "src/popup/popup.css"), join(out, "popup.css"));
cpSync(join(ROOT, "icons"), join(out, "icons"), { recursive: true });

const source = JSON.parse(readFileSync(join(ROOT, "manifest.json"), "utf8")) as Manifest;
const manifest = finalManifest(source, flavor);
const errors = validateManifest(manifest, (p) => existsSync(join(out, p)), { production });
if (errors.length > 0) {
  console.error(errors.join("\n"));
  throw new Error("manifest validation failed");
}
writeFileSync(join(out, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`extension ${manifest.version} → ${out}${production ? "" : " (non publiable)"}`);

if (flag("zip")) {
  if (!production) throw new Error("--zip only packages the production build");
  const release = join(ROOT, "release");
  mkdirSync(release, { recursive: true });
  const zip = join(release, `tradevault-backtest-sync-${manifest.version}.zip`);
  rmSync(zip, { force: true });
  const r = spawnSync("zip", ["-r", "-X", "-q", zip, "."], { cwd: out, stdio: "inherit" });
  if (r.status !== 0) throw new Error("zip failed");
  console.log(`zip → ${zip}`);
}
