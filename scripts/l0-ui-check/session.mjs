/**
 * SESSION DE VÉRIFICATION - connexion à la doublure et attente de l'intro,
 * partagées par `render.mjs`, `flow.mjs` et `pages.mjs`.
 *
 * On ouvre le formulaire par son adresse (`/?auth=login`) plutôt que par le
 * bouton de la vitrine : un clic donné avant l'hydratation se perd.
 */
import { createRequire } from "node:module";

// Playwright est préinstallé globalement dans les conteneurs d'agent ; ailleurs,
// `PLAYWRIGHT_ROOT` désigne le dossier node_modules qui le contient.
export const { chromium } = createRequire(
  process.env.PLAYWRIGHT_ROOT ?? "/opt/node22/lib/node_modules/",
)("playwright");

export const BASE = process.env.L0_BASE ?? "http://127.0.0.1:5181";
export const STUB = process.env.L0_STUB ?? "http://127.0.0.1:5199";

/** Contexte sans bandeau ni fenêtre d'accueil, dans la langue demandée. */
export async function newContext(browser, { mobile = false, lang = "en", storageState } = {}) {
  const ctx = await browser.newContext({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    isMobile: mobile,
    hasTouch: mobile,
    colorScheme: "dark",
    storageState,
  });
  // La doublure n'a pas de temps réel : une prise muette évite de noyer les
  // vraies erreurs console sous des reconnexions.
  await ctx.routeWebSocket(/\/realtime\//, () => {});
  await ctx.addInitScript((l) => {
    localStorage.setItem("tv.cookies.choice", "accepted");
    localStorage.setItem("tv.trustpilot.dismissed", "1");
    localStorage.setItem("tv.dashboard.period", "all");
    localStorage.setItem("tv.lang", l);
    // Intro déjà vue : elle part dès que l'application est prête.
    sessionStorage.setItem("tv:intro-seen", "1");
  }, lang);
  return ctx;
}

/** Langue du COMPTE : à la connexion, elle prime sur celle du navigateur. */
export async function setAccountLanguage(lang) {
  await fetch(`${STUB}/rest/v1/profiles?id=not.is.null`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ language: lang }),
  });
}

/** Attend la fin de l'intro TradeVault : sans cela, on capture un écran noir. */
export async function introDone(page) {
  await page
    .waitForFunction(
      () => {
        const el = document.querySelector(".tradevault-intro");
        const veil = document.getElementById("tradevault-intro-on");
        return !veil && (!el || getComputedStyle(el).display === "none");
      },
      undefined,
      { timeout: 30000 },
    )
    .catch(() => console.log(`intro encore visible sur ${page.url()}`));
}

export async function login(page) {
  await page.goto(`${BASE}/?auth=login`, { waitUntil: "load", timeout: 90000 });
  // Une saisie donnée pendant l'hydratation peut être effacée : on recommence
  // tant que l'application n'est pas là.
  for (let attempt = 0; attempt < 4; attempt++) {
    const email = page.locator('input[type="email"]');
    await email.waitFor({ timeout: 20000 });
    await email.fill("tv-l0-ui@test.dev");
    await page.locator('input[type="password"]').fill("stub-password");
    await page.locator('form button[type="submit"]').click();
    const ok = await page
      .locator(".top-nav")
      .waitFor({ timeout: 8000 })
      .then(() => true)
      .catch(() => false);
    if (ok) {
      await introDone(page);
      return;
    }
  }
  throw new Error("connexion impossible : la barre de l'application n'apparaît pas");
}

export async function go(page, path, wait = 1500) {
  await page.goto(BASE + path, { waitUntil: "domcontentloaded", timeout: 90000 });
  await introDone(page);
  await page.waitForLoadState("networkidle", { timeout: 4000 }).catch(() => {});
  await page.waitForTimeout(wait);
}
