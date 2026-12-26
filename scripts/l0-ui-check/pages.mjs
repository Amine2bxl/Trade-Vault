/**
 * CAPTURE DE TOUTES LES PAGES CONNECTÉES — 1440 px et 390 px.
 *
 *   node scripts/l0-ui-check/pages.mjs <dossier hors du dépôt> [fr|en] [page,page…]
 *
 * Écrit pour chaque page une image et son texte, et `report.json` : erreurs
 * console, exceptions, débordement horizontal. Sortie 1 si une page lève.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium, go, login, newContext, setAccountLanguage } from "./session.mjs";

const OUT = process.argv[2];
const LANG = process.argv[3] ?? "fr";
const PAGES = (
  process.argv[4] ??
  "dashboard,inbox,journal,checklist,calendar,library,analytics,mistakes,missed,insights,profile,news,seasonality,settings,reports,tradingplan,appearance,subscription,montecarlo"
).split(",");
mkdirSync(OUT, { recursive: true });

await setAccountLanguage(LANG);
const browser = await chromium.launch();
const auth = await newContext(browser, { lang: LANG });
await login(await auth.newPage());
const storageState = await auth.storageState();
await auth.close();

const report = [];
async function shoot(ctx, tag, name) {
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(`exception: ${e}`));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text().slice(0, 240));
  });
  await go(page, `/${name}`);
  // La page défile dans <main> : c'est lui qui rogne ce qui dépasse, sans que
  // le document s'élargisse. On mesure les deux.
  const overflow = await page.evaluate(() => {
    const main = document.querySelector("main");
    return Math.max(
      document.documentElement.scrollWidth - document.documentElement.clientWidth,
      main ? main.scrollWidth - main.clientWidth : 0,
    );
  });
  // La page défile dans <main> : on agrandit la fenêtre pour tout voir d'un coup.
  const { width } = page.viewportSize();
  const height = await page.evaluate(() => {
    const main = document.querySelector("main");
    const hidden = main ? main.scrollHeight - main.clientHeight : 0;
    return Math.min(6000, window.innerHeight + Math.max(0, hidden));
  });
  writeFileSync(`${OUT}/${tag}-${name}.txt`, await page.locator("body").innerText());
  await page.setViewportSize({ width, height });
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${OUT}/${tag}-${name}.png` });
  report.push({ tag, page: name, title: await page.title(), overflow, errors });
  await page.close();
}

const jobs = [];
for (const mobile of [false, true]) {
  const ctx = await newContext(browser, { mobile, lang: LANG, storageState });
  for (const name of PAGES) jobs.push(() => shoot(ctx, mobile ? "390" : "1440", name));
}
// Quatre onglets de front : au-delà, le rendu 3D ralentit et fausse les captures.
await Promise.all(
  Array.from({ length: 4 }, async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) await job();
  }),
);
await browser.close();

writeFileSync(`${OUT}/report.json`, JSON.stringify(report, null, 1));
for (const r of report)
  if (r.errors.length || r.overflow > 0)
    console.log(`${r.tag} ${r.page} débord ${r.overflow}px`, r.errors.slice(0, 3));
console.log(`${report.length} captures dans ${OUT}`);
process.exit(report.some((r) => r.errors.some((e) => e.startsWith("exception"))) ? 1 : 0);
