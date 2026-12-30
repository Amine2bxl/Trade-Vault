import { mkdirSync, writeFileSync } from "node:fs";
import { chromium, go, login, newContext, setAccountLanguage } from "./session.mjs";
const OUT = process.argv[2];
mkdirSync(OUT, { recursive: true });
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " - " + detail : ""}`);
};

await setAccountLanguage("en");
const browser = await chromium.launch();
const text = (page) => page.locator("main, body").first().innerText();

// Bureau et téléphone de front : cette vérification ne fait que lire.
async function verify(mobile) {
  const tag = mobile ? "mobile" : "desktop";
  const ctx = await newContext(browser, { mobile });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await login(page);
  await page.screenshot({ path: `${OUT}/${tag}-00-after-login.png`, fullPage: false });

  await go(page, "/dashboard");
  await page.screenshot({ path: `${OUT}/${tag}-01-dashboard.png`, fullPage: true });
  let t = await text(page);
  writeFileSync(`${OUT}/${tag}-01-dashboard.txt`, t);
  check(
    `${tag} dashboard: R moyen sur les seuls risques connus, avec son n`,
    /\+0\.59 R/.test(t) && (mobile ? /n 14/ : /14 of 20/).test(t),
  );
  check(`${tag} dashboard: PF 3.06`, t.includes("3.06"));
  check(`${tag} dashboard: win rate 65.0%`, t.includes("65.0%"));
  if (!mobile)
    check("desktop dashboard: objectif de 5 % du solde, soit $1,361", t.includes("$1,361"));
  check(`${tag} dashboard: courbe nommée P&L cumulé`, t.includes("Cumulative P&L"));
  check(
    `${tag} titre de l'onglet`,
    (await page.title()) === "Dashboard · TradeVault",
    await page.title(),
  );
  const bells = await page.locator('button[aria-label="Inbox"]:visible').count();
  check(`${tag} une seule cloche`, bells === 1, `${bells}`);

  await go(page, "/analytics");
  await page.screenshot({ path: `${OUT}/${tag}-02-analytics.png`, fullPage: true });
  t = await text(page);
  writeFileSync(`${OUT}/${tag}-02-analytics.txt`, t);
  // 14 R mesurés : octobre 3,8R + septembre 4,5R = 8,3R → 0,59R.
  check(`${tag} analytics: R moyen 0.59R (8,3R / 14)`, t.includes("0.59R"));
  check(`${tag} analytics: n du R affiché`, t.includes("14 of 20 trades with known risk"));

  await go(page, "/journal");
  await page.screenshot({ path: `${OUT}/${tag}-03-journal.png`, fullPage: true });
  t = await text(page);
  writeFileSync(`${OUT}/${tag}-03-journal.txt`, t);
  check(
    `${tag} journal: aucun « 0.0R » pour un risque inconnu`,
    !/(^|\s)0\.0R/.test(t) && !/(^|\s)0\.00R/.test(t),
  );
  // Le rappel vit dans le menu « More » de la page (PageControls).
  await page
    .locator(".tv-page-controls-trigger")
    .first()
    .click()
    .catch(() => {});
  await page.waitForTimeout(800);
  check(
    `${tag} journal: rappel des imports à relire (menu More)`,
    (await page.locator('[title="1 imported trade to review"]').count()) > 0,
  );

  await go(page, "/reports", 6000);
  await page.screenshot({ path: `${OUT}/${tag}-04-reports.png`, fullPage: true });
  t = await text(page);
  writeFileSync(`${OUT}/${tag}-04-reports.txt`, t);
  check(`${tag} reports: PF 99 hérité masqué`, !t.includes("99.00") && !/PF\s*99\b/.test(t));
  check(`${tag} reports: synthèse IA héritée masquée`, !t.includes("Your FOMO cost you"));

  await go(page, "/seasonality");
  t = await text(page);
  check(`${tag} saisonnalité: le meilleur jour est mardi`, /Tue\s+\+\$1,250/.test(t));

  await go(page, "/subscription");
  t = await text(page);
  check(
    `${tag} abonnement: accès offert, sans prix annuel`,
    t.includes("Complimentary access until") && !t.includes("Next billing"),
  );

  // Rien ne dépasse du téléphone, page par page (Réglages était coupée à droite).
  for (const path of ["/settings", "/subscription", "/checklist", "/reports"]) {
    await go(page, path);
    const over = await page.evaluate(() => {
      const main = document.querySelector("main");
      return main ? main.scrollWidth - main.clientWidth : -1;
    });
    check(`${tag} ${path}: aucun débordement latéral`, over === 0, `${over}px`);
  }

  await go(page, "/goals");
  await page.screenshot({ path: `${OUT}/${tag}-05-goals.png`, fullPage: true });
  await go(page, "/calendar");
  await page.screenshot({ path: `${OUT}/${tag}-06-calendar.png`, fullPage: true });
  t = await text(page);
  writeFileSync(`${OUT}/${tag}-06-calendar.txt`, t);
  await go(page, "/insights", 6000);
  await page.screenshot({ path: `${OUT}/${tag}-07-jarvis.png`, fullPage: false });
  check(`${tag} aucune exception de page`, errors.length === 0, errors.slice(0, 3).join(" | "));
  await ctx.close();
}
await Promise.all([verify(false), verify(true)]);
writeFileSync(`${OUT}/results.json`, JSON.stringify(results, null, 1));
await browser.close();
