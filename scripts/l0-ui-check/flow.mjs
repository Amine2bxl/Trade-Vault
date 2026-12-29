import { mkdirSync, writeFileSync } from "node:fs";
import { BASE, STUB, chromium, introDone, login, newContext } from "./session.mjs";
const OUT = process.argv[2];
mkdirSync(OUT, { recursive: true });
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`);
};
const state = async () => (await fetch(`${STUB}/__state`)).json();
/** Relit la doublure jusqu'à l'état attendu ; rend le dernier état lu, atteint ou non. */
async function stateWhen(ready, timeout = 15000) {
  const end = Date.now() + timeout;
  let s = await state();
  while (!ready(s) && Date.now() < end) {
    await new Promise((r) => setTimeout(r, 250));
    s = await state();
  }
  return s;
}

const browser = await chromium.launch();
const ctx = await newContext(browser);
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
await login(page);
async function openJournal() {
  await page.goto(BASE + "/journal", { waitUntil: "domcontentloaded" });
  await introDone(page);
  await page.locator(".jr-row").first().waitFor({ timeout: 30000 });
}

// ── 1. Import CSV par l'interface ─────────────────────────────────────────
await openJournal();
const before = (await state()).trades.length;
await page.evaluate(() => window.dispatchEvent(new CustomEvent("tv:open-import")));

const csv =
  "Date,Symbol,Side,P&L,Risk\n" +
  "2026-10-21,NQ,Long,125.50,\n" + // P&L observé, risque absent
  "2026-10-22,ES,Short,-60,50\n" + // risque fourni
  "2026-10-23,NQ,,90,\n"; // direction absente : refusée par le Journal
await page
  .locator('input[type="file"]')
  .setInputFiles({ name: "l0.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
const importButton = page.getByRole("button", { name: /^Import \(\d+\)/ });
await importButton.waitFor();
await page.screenshot({ path: `${OUT}/10-import-preview.png` });
const preview = await page.locator("body").innerText();
check(
  "import: 2 lignes valides et 1 illisible annoncées",
  /\b2 valid\b/i.test(preview) && /\b1 unreadable\b/i.test(preview),
);
await importButton.click();
await page.waitForTimeout(800);
await page.screenshot({ path: `${OUT}/11-import-confirm.png` });
await page
  .getByRole("button", { name: /Confirm|Import/ })
  .last()
  .click();
await stateWhen((x) => x.trades.length >= before + 2);
// Un trade de trop arriverait juste après : on laisse le temps de le voir.
await page.waitForTimeout(1500);
await page.screenshot({ path: `${OUT}/12-import-result.png` });
let s = await state();
const added = s.trades.slice(before);
check(
  "import: exactement 2 trades écrits",
  added.length === 2,
  JSON.stringify(
    added.map((t) => [t.trade_date, t.pnl, t.risk_amount, t.r_multiple, t.review_pending]),
  ),
);
check(
  "import: trades marqués à relire",
  added.every((t) => t.review_pending === true),
);
check("import: ligne sans direction non écrite", !added.some((t) => t.trade_date === "2026-10-23"));
const noRisk = added.find((t) => t.trade_date === "2026-10-21");
check(
  "import: risque absent stocké 0, R 0 (compat), pas de risque inventé",
  noRisk && noRisk.risk_amount === 0 && noRisk.r_multiple === 0,
);
await page.keyboard.press("Escape").catch(() => {});
await page
  .getByRole("button", { name: /Done|Close|OK/ })
  .first()
  .click()
  .catch(() => {});

// ── 2. Relecture d'un import sans risque : le P&L observé survit ──────────
await openJournal();
// Le journal est une liste : chaque ligne porte un bouton nommé par le trade
// (symbole, sens, date, P&L), puis ses actions.
const row = page
  .locator(".jr-row")
  .filter({ has: page.getByRole("button", { name: /^NQ .*\+\$125\.50$/ }) });
await row.getByRole("button", { name: "Edit" }).click();
const risk = page.getByLabel(/Risk Amount/i).first();
await risk.waitFor();
await page.waitForTimeout(800); // fin du fondu, pour une image lisible
await page.screenshot({ path: `${OUT}/13-review-form.png` });
await risk.fill("50");
await page.waitForTimeout(500);
await page.screenshot({ path: `${OUT}/14-review-form-risk.png` });
await page
  .getByRole("button", { name: /^(Update Trade|Save Trade)$/i })
  .first()
  .click();
s = await stateWhen((x) => x.trades.find((t) => t.id === noRisk?.id)?.review_pending === false);
const reviewed = s.trades.find((t) => t.id === noRisk?.id);
check(
  "relecture: P&L importé conservé après saisie du risque",
  reviewed &&
    reviewed.pnl === 125.5 &&
    reviewed.risk_amount === 50 &&
    reviewed.review_pending === false,
  JSON.stringify(
    reviewed && [reviewed.pnl, reviewed.risk_amount, reviewed.r_multiple, reviewed.review_pending],
  ),
);

// ── 3. Rapport hérité : masqué, puis recalcul explicite ───────────────────
await page.goto(BASE + "/reports", { waitUntil: "domcontentloaded" });
await introDone(page);
const shownMonth = page.locator("main h2").filter({ hasText: /^[A-Z][a-z]+ \d{4}$/ });
await shownMonth.first().waitFor({ timeout: 30000 });
// Le rapport hérité est celui de septembre 2026 : on l'ouvre dans la frise des
// mois, en reculant d'année si la vérification tourne plus tard.
const september2026 = page.getByRole("button", { name: /^September 2026/ });
for (let year = new Date().getFullYear() - 1; year >= 2026; year--) {
  if (await september2026.count()) break;
  await page.getByRole("button", { name: String(year), exact: true }).click();
}
await september2026.click();
await shownMonth.filter({ hasText: "September 2026" }).waitFor({ timeout: 10000 });
await page
  .getByRole("button", { name: /Recalculate safely/i })
  .waitFor({ timeout: 10000 })
  .catch(() => {});
await page.screenshot({ path: `${OUT}/15-report-legacy.png`, fullPage: true });
let t = await page.locator("body").innerText();
writeFileSync(`${OUT}/15-report-legacy.txt`, t);
check("rapport hérité: avertissement visible", /recalculate safely/i.test(t));
check(
  "rapport hérité: PF 99 / Sortino 99 / synthèse IA non réaffichés",
  !/\b99(\.00)?\b/.test(t) && !t.includes("Your FOMO cost you"),
);
await page
  .getByRole("button", { name: /Recalculate safely/i })
  .first()
  .click()
  .catch(() => {});
const september = (x) => x.monthly_reports.find((r) => r.month === "2026-09");
s = await stateWhen((x) => september(x)?.report.reportMethodVersion === 3);
const sep = september(s);
check(
  "rapport recalculé: méthode v3, PF réel, pas de synthèse IA",
  sep &&
    sep.report.reportMethodVersion === 3 &&
    sep.report.profitFactor === 5.5 &&
    sep.report.aiSummary === null,
  JSON.stringify(
    sep && {
      v: sep.report.reportMethodVersion,
      pf: sep.report.profitFactor,
      r: sep.report.expectancyR,
      ai: sep.report.aiSummary,
    },
  ),
);
await page.screenshot({ path: `${OUT}/16-report-recalculated.png`, fullPage: true });
check("aucune exception de page", errors.length === 0, errors.slice(0, 3).join(" | "));
writeFileSync(`${OUT}/results2.json`, JSON.stringify(results, null, 1));
await browser.close();
process.exit(results.every((r) => r.ok) ? 0 : 1);
