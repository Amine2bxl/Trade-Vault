/**
 * LES CAPTURES DU PRODUIT, POUR LA VITRINE.
 *
 *   node scripts/capture-product.mjs --stub &          # doublure Supabase :5299
 *   VITE_SUPABASE_URL=http://127.0.0.1:5299 VITE_SUPABASE_PUBLISHABLE_KEY=stub \
 *   SUPABASE_URL=http://127.0.0.1:5299 SUPABASE_PUBLISHABLE_KEY=stub \
 *     bunx vite dev --host 127.0.0.1 --port 5281 &
 *   node scripts/capture-product.mjs src/assets/product
 *
 * C'est la vraie application, sur un compte de démonstration
 * (`scripts/fixtures/showcase.json`, trades d'exemple) : mêmes composants,
 * mêmes calculs. Les dates du jeu sont ramenées à la semaine en cours.
 *
 * Seule exception, Jarvis : sans clé de fournisseur d'IA, la conversation est
 * écrite ici. Ses chiffres sont CALCULÉS sur le jeu de données, et la vitrine
 * l'annonce comme un exemple.
 */
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ICI = dirname(fileURLToPath(import.meta.url));
const JOUR = 86_400_000;

/** Le jeu de données, décalé d'un nombre entier de semaines jusqu'à aujourd'hui. */
function donnees() {
  const brut = readFileSync(join(ICI, "fixtures/showcase.json"), "utf8");
  const dernier = JSON.parse(brut)
    .tables.trades.map((t) => t.trade_date)
    .sort()
    .at(-1);
  const semaines = Math.floor((Date.now() - Date.parse(dernier)) / (7 * JOUR));
  return JSON.parse(
    brut.replace(/20\d\d-\d\d-\d\d/g, (d) =>
      d < "2026-02-01"
        ? d
        : new Date(Date.parse(d) + semaines * 7 * JOUR).toISOString().slice(0, 10),
    ),
  );
}

if (process.argv[2] === "--stub") {
  const f = join(mkdtempSync(join(tmpdir(), "lunea-")), "seed.json");
  writeFileSync(f, JSON.stringify(donnees()));
  process.env.STUB_PORT ??= "5299";
  process.argv[2] = f;
  await import("./l0-ui-check/stub.mjs");
} else {
  await photographier(process.argv[2] ?? "src/assets/product");
}

function conversation(seed) {
  const trades = seed.tables.trades;
  const pnl = (l) => l.reduce((s, t) => s + Number(t.pnl), 0);
  const usd = (n) => `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("en-US")}`;
  const noms = [...new Set(trades.flatMap((t) => t.mistakes ?? []))];
  const pire = noms
    .map((nom) => {
      const l = trades.filter((t) => t.mistakes?.includes(nom));
      return { nom, n: l.length, cout: pnl(l) };
    })
    .sort((a, b) => a.cout - b.cout)[0];
  const gains = trades.filter((t) => t.pnl > 0);
  const pertes = trades.filter((t) => t.pnl < 0);
  const pf = (pnl(gains) / -pnl(pertes)).toFixed(2);
  const wr = ((gains.length / trades.length) * 100).toFixed(1);
  const createdAt = new Date().toISOString();
  return [
    {
      role: "user",
      id: "u1",
      createdAt,
      blocks: [{ type: "markdown", content: "What is my most expensive mistake?" }],
    },
    {
      role: "assistant",
      id: "a1",
      createdAt,
      blocks: [
        {
          type: "markdown",
          content: `The most expensive is **${pire.nom}**: **${usd(pire.cout)}** across **${pire.n}** trades. Your journal is at **${usd(pnl(trades))}**, win rate **${wr}%**, profit factor **${pf}**.`,
        },
        {
          type: "insight",
          patternLabel: "Costliest mistake",
          metrics: [
            { label: "Mistake", value: pire.nom },
            { label: "Occurrences", value: String(pire.n) },
            { label: "Net cost", value: usd(pire.cout), tone: "down" },
          ],
        },
        {
          type: "mission",
          title: "Recommended plan",
          items: [
            "After a loss, step away for 15 minutes.",
            `Goal: zero "${pire.nom}" in your next 10 trades.`,
          ],
          cta: {
            label: "Add this rule to my checklist",
            tool: "createChecklist",
            payload: { ruleText: "After a loss, step away for 15 minutes." },
          },
        },
      ],
    },
  ];
}

async function photographier(sortie) {
  const { chromium } = createRequire(import.meta.url)("playwright");
  const base = process.env.SHOWCASE_BASE ?? "http://127.0.0.1:5281";
  mkdirSync(sortie, { recursive: true });
  const seed = donnees();
  const uid = seed.user.id;
  const stockage = {
    "tv.cookies.choice": "accepted",
    "tv.trustpilot.dismissed": "1",
    "tv.lang": "en",
    "tv.dashboard.period": "all",
    [`tv:jarvis:conv:${uid}:index`]: JSON.stringify([
      {
        id: "demo",
        title: "Most expensive mistake",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ]),
    [`tv:jarvis:conv:${uid}:demo`]: JSON.stringify(conversation(seed)),
  };
  for (const { trade_date } of seed.tables.trades.slice(-60))
    stockage[`tv-chk-${uid}-${trade_date}`] = JSON.stringify({ locked: true, checked: [] });

  /* `h` : hauteur montrée, en px CSS, depuis le haut du contenu. Le héros est
     montré entier, barre comprise. */
  const PAGES = [
    { page: "dashboard", nom: "dashboard", w: 2400, entier: true },
    { page: "journal", nom: "journal", w: 2112, h: 790 },
    { page: "calendar", nom: "calendar", w: 2112, h: 790 },
    { page: "analytics", nom: "analytics", w: 2112, h: 790 },
    { page: "mistakes", nom: "mistakes", w: 2112, h: 660 },
    { page: "checklist", nom: "checklist", w: 2112, h: 460 },
    { page: "insights", nom: "jarvis", w: 2400, h: 690 },
  ];
  const navigateur = await chromium.launch();
  const encodeur = await navigateur.newPage();
  const encoder = async (png, nom, w) => {
    const url = await encodeur.evaluate(
      async ([b64, large]) => {
        const img = new Image();
        img.src = `data:image/png;base64,${b64}`;
        await img.decode();
        const r = Math.min(1, large / img.width);
        const c = document.createElement("canvas");
        c.width = Math.round(img.width * r);
        c.height = Math.round(img.height * r);
        const g = c.getContext("2d");
        g.imageSmoothingQuality = "high";
        g.drawImage(img, 0, 0, c.width, c.height);
        return c.toDataURL("image/webp", 0.86);
      },
      [png.toString("base64"), w],
    );
    const bin = Buffer.from(url.split(",")[1], "base64");
    writeFileSync(join(sortie, `${nom}.webp`), bin);
    console.log(`✓ ${nom}.webp ${(bin.length / 1024).toFixed(0)} Ko`);
  };

  const passe = async (mobile) => {
    const ctx = await navigateur.newContext({
      viewport: mobile ? { width: 390, height: 900 } : { width: 1280, height: 800 },
      deviceScaleFactor: 2,
      isMobile: mobile,
      hasTouch: mobile,
      colorScheme: "dark",
      locale: "en-US",
      timezoneId: "Europe/Brussels",
    });
    await ctx.addInitScript((s) => {
      for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v);
    }, stockage);
    const p = await ctx.newPage();
    p.on("pageerror", (e) => console.log("  [erreur page]", String(e).slice(0, 160)));
    await p.goto(base, { waitUntil: "domcontentloaded", timeout: 90_000 });
    await p.waitForTimeout(7000);
    if (mobile) await p.getByRole("button", { name: "Menu" }).first().click();
    await p
      .getByRole("button", { name: /^(Log in|Sign in)$/ })
      .first()
      .click();
    await p.locator("input[type=email]").fill(seed.user.email);
    await p.locator("input[type=password]").fill("stub-password");
    await p
      .getByRole("button", { name: /^(Sign in|Log in)$/ })
      .last()
      .click();
    await p.waitForTimeout(8000);
    const seules = process.env.ONLY?.split(",");
    for (const o of PAGES.filter((x) => !seules || seules.includes(x.nom))) {
      await p.goto(`${base}/${o.page}`, { waitUntil: "domcontentloaded" });
      // Le curseur décoratif et la pastille d'offre ne font pas partie du sujet.
      await p.addStyleTag({
        content: `.lu-cursor3d,.lu-cursor-glow,.cursor-orb{display:none!important}${
          o.entier || mobile ? "" : ".top-nav{visibility:hidden!important}"
        }`,
      });
      await p.waitForTimeout(6000);
      await p.keyboard.press("Escape");
      if (o.page === "checklist") {
        for (const nom of ["Long", "Focused"])
          await p
            .locator("main button")
            .filter({ hasText: new RegExp(`^${nom}$`) })
            .first()
            .click({ timeout: 4000 });
        await p.waitForTimeout(800);
      }
      // L'intro rejoue sur une page lente : on attend l'application, pas une durée.
      await p.waitForFunction(() => {
        const i = document.querySelector(".lunea-intro");
        return (
          !i ||
          getComputedStyle(i).visibility === "hidden" ||
          getComputedStyle(i).opacity === "0" ||
          getComputedStyle(i).display === "none"
        );
      });
      if (o.page !== "insights")
        await p.evaluate(() => {
          document.activeElement?.blur?.();
          for (const e of document.querySelectorAll("*")) if (e.scrollTop > 0) e.scrollTop = 0;
        });
      await p.waitForTimeout(500);
      let clip;
      if (!mobile && !o.entier) {
        const y = await p.locator("main h1").first().boundingBox();
        clip = { x: 0, y: Math.max(0, y.y - 22), width: 1280, height: o.h };
        clip.height = Math.min(clip.height, 800 - clip.y);
      }
      await encoder(
        await p.screenshot(clip ? { clip } : {}),
        mobile ? `${o.nom}-m` : o.nom,
        mobile ? 780 : o.w,
      );
    }
    await ctx.close();
  };
  await Promise.all([passe(false), passe(true)]);
  await navigateur.close();
}
