import { memo, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, MouseEvent as ReactMouseEvent } from "react";
import { radioKeys } from "@/shared/ui/radioKeys";
import { Check, Plus, SlidersHorizontal } from "@/shared/ui/icons";
import { Button } from "@/shared/ui/Button";
import { TradeVaultSymbol } from "@/shared/ui/TradeVaultSymbol";
import { PillNav, type PillNavItem } from "@/shared/ui/PillNav";
import "@/shared/ui/liquid-glass.css";
import type { Page } from "../types";
import { HIDDEN_PAGES, PAGES, SECTIONS } from "../types";
import { PAGE_META, SECTION_META, sectionForPage } from "./navigation";
import { preloadPage } from "./pageModules";
import { useT } from "../i18n/LanguageContext";
import {
  currencySymbol,
  setMoneyUnit,
  useCurrency,
  useMoneyUnit,
  type MoneyUnit,
  flashMoneySwap,
} from "@/shared/currency";
import { JarvisMark } from "@/shared/ui/JarvisMark";
import AccountSwitcher from "./AccountSwitcher";
import TopNavDockTools from "./TopNavDockTools";
import { ALL_NAV_PAGES, readNavPages, writeNavPages } from "./navPages";
import { PILL_NAV_STYLE } from "../public/landing/pillTheme";
import "./TopAccount.css";

interface TopNavProps {
  page: Page;
  setPage: (p: Page) => void;
}

/** Bascule SANS rechargement ni remontage : seuls les montants se réécrivent. */
function swapInstantly(apply: () => void) {
  flashMoneySwap();
  apply();
}

/* LA MATIÈRE DE LA BARRE - celle de la bascule % / $ (`--tv-tile-*`,
   `TopAccount.css`) : un dégradé sombre, un filet à 8 %, une arête haute. Les
   pilules reprennent les animations de la vitrine (remplissage au survol,
   point qui glisse) et la page ouverte monte d'un cran, en graphite. */
const APP_PILL_STYLE = {
  ...PILL_NAV_STYLE,
  "--pn-tile": "var(--tv-tile-body)",
  "--pn-tile-rim": "var(--tv-tile-shadow)",
  // Les trois états rapprochés (voir `TopAccount.css`) : le survol est un
  // voile blanc (10 % → 5 %), pas le blanc plein à encre noire de la vitrine.
  // Ces variables sont posées en style en ligne par PillNav : elles passent
  // ici, pas par une règle CSS, sinon le thème sombre les écrase.
  "--pn-pill": "linear-gradient(180deg, rgb(255 255 255 / 0.1) 0%, rgb(255 255 255 / 0.05) 100%)",
  "--pn-pill-ink": "#f4f4f5",
  "--pn-pill-shadow": "inset 0 1px 0 rgb(255 255 255 / 0.12)",
  "--pn-dot": "#f4f4f5",
  "--pn-ring": "rgb(244 244 245 / 0.45)",
} as CSSProperties;

/* LA BARRE DU HAUT - la barre de la vitrine, dans l'app.
   Gauche : la marque et la bascule % / devise. Centre : les pilules des PAGES
   D'APP (PillNav de la vitrine : remplissage au survol, point qui glisse,
   même tuile sombre que la bascule % / $), et le bouton qui ajoute ou retire
   des pages. Droite : le dock (recherche, boîte de réception, apparence,
   compte, réglages, musique) et le CTA « Add trade ».

   Les réglages, le profil, l'apparence, l'abonnement et Brokers ne sont pas
   dans la barre : ils vivent déjà dans le dock et le menu du compte. Le
   stockage local garde la sélection (`tv:nav-pages`) ; sans sélection, la
   barre montre toutes les pages d'app. Une jauge d'argent au bas de la barre
   suit la lecture de la page, comme sur la vitrine. */
/* LA BASCULE ÉLASTIQUE ENTRE DEUX PAGES (2026-12-31).
   Au clic sur une pilule, l'ancienne page sort et la nouvelle entre dans le
   sens du déplacement dans la barre (vers la droite : elle arrive de la
   droite ; vers la gauche : l'inverse), avec un fin dépassement élastique.
   View Transitions capture l'ancienne page avant le changement et la nouvelle
   quand elle est posée : la promesse ne se résout que lorsque le DOM porte
   `data-tv-page` de la page d'arrivée (ou après 600 ms, pour ne jamais
   rester bloqué). Sans View Transitions ou en mouvement réduit, la navigation
   reste celle d'avant (`PageTransition`). Rend `false` si la bascule n'a pas
   démarré : l'appelant navigue alors normalement. */
let switchRunning = false;
type ViewTransitionDocument = Document & {
  startViewTransition?: (update: () => Promise<void> | void) => { finished: Promise<void> };
};
function startElasticSwitch(next: Page, current: Page, setPage: (p: Page) => void): boolean {
  if (typeof document === "undefined") return false;
  const doc = document as ViewTransitionDocument;
  if (typeof doc.startViewTransition !== "function" || switchRunning) return false;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
  const root = document.documentElement;
  const from = ALL_NAV_PAGES.indexOf(current);
  const to = ALL_NAV_PAGES.indexOf(next);
  root.dataset.navDir = from >= 0 && to >= 0 && to < from ? "prev" : "next";
  root.dataset.vt = "1";
  switchRunning = true;
  const marker = `[data-tv-page="${next}"]`;
  const vt = doc.startViewTransition(
    () =>
      new Promise<void>((resolve) => {
        setPage(next);
        let obs: MutationObserver | null = null;
        let timer = 0;
        const done = () => {
          obs?.disconnect();
          window.clearTimeout(timer);
          resolve();
        };
        if (document.querySelector(marker)) {
          done();
          return;
        }
        obs = new MutationObserver(() => {
          if (document.querySelector(marker)) done();
        });
        obs.observe(document.body, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ["data-tv-page"],
        });
        timer = window.setTimeout(done, 600);
      }),
  );
  vt.finished
    .catch(() => {})
    .finally(() => {
      switchRunning = false;
      delete root.dataset.vt;
      delete root.dataset.navDir;
    });
  return true;
}

export default memo(function TopNav({ page, setPage }: TopNavProps) {
  const { t } = useT();
  const unit = useMoneyUnit();
  useCurrency();
  const symbol = currencySymbol();

  const [navPages, setNavPages] = useState<Page[]>(() => readNavPages());
  const [customOpen, setCustomOpen] = useState(false);
  const customRef = useRef<HTMLDivElement>(null);

  // La jauge de lecture : le conteneur qui défile dans l'app est `.app-main`.
  const jaugeRef = useRef<HTMLDivElement>(null);
  const seuilRef = useRef<boolean | null>(null);
  const [collee, setCollee] = useState(false);

  useEffect(() => {
    const scroller = document.querySelector<HTMLElement>(".app-main");
    if (!scroller) return undefined;
    let raf = 0;
    const ecrire = () => {
      raf = 0;
      const y = scroller.scrollTop;
      const max = scroller.scrollHeight - scroller.clientHeight;
      if (jaugeRef.current) {
        jaugeRef.current.style.transform = `scaleX(${max > 0 ? Math.min(y / max, 1) : 0})`;
      }
      const seuil = y > 10;
      if (seuil !== seuilRef.current) {
        seuilRef.current = seuil;
        setCollee(seuil);
      }
    };
    const auDefilement = () => {
      if (!raf) raf = requestAnimationFrame(ecrire);
    };
    ecrire();
    scroller.addEventListener("scroll", auDefilement, { passive: true });
    window.addEventListener("resize", auDefilement);
    return () => {
      cancelAnimationFrame(raf);
      scroller.removeEventListener("scroll", auDefilement);
      window.removeEventListener("resize", auDefilement);
    };
  }, []);

  // Le panneau de personnalisation : ferme au clic dehors ou sur Échap.
  useEffect(() => {
    if (!customOpen) return undefined;
    const onDown = (event: PointerEvent) => {
      if (!customRef.current?.contains(event.target as Node)) setCustomOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setCustomOpen(false);
    };
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey);
    };
  }, [customOpen]);

  const pick = (p: Page) => {
    preloadPage(p);
    // Même page : rien à basculer, rien à rejouer.
    if (p !== page && startElasticSwitch(p, page, setPage)) return;
    setPage(p);
  };

  /* ── La personnalisation de la barre : ajouter / retirer une page ─────── */
  const togglePage = (p: Page) => {
    setNavPages((current) => {
      const has = current.includes(p);
      if (has && current.length === 1) return current;
      const next = has ? current.filter((x) => x !== p) : [...current, p];
      const ordered = ALL_NAV_PAGES.filter((x) => next.includes(x));
      writeNavPages(ordered);
      return ordered;
    });
  };
  const showAllPages = () => {
    const all = [...ALL_NAV_PAGES];
    writeNavPages(all);
    setNavPages(all);
  };

  // Les pages proposées par la personnalisation : les espaces de travail
  // seulement, jamais les réglages (ils vivent dans le dock et le compte).
  const groups = useMemo(
    () =>
      SECTIONS.filter((s) => s.id !== "settings").map((s) => ({
        id: s.id as string,
        label: t(SECTION_META[s.id].labelKey),
        pages: [...s.pages] as Page[],
      })),
    [t],
  );

  // Les pilules de la barre : les pages choisies, avec leur icône et leur nom.
  const pillItems: PillNavItem[] = useMemo(
    () =>
      navPages.map((p) => {
        const { labelKey, icon: Icon } = PAGE_META[p];
        return { label: t(labelKey), href: `#${p}`, icon: <Icon aria-hidden /> };
      }),
    [navPages, t],
  );
  const onPillClick = (_item: PillNavItem, index: number, event: ReactMouseEvent<HTMLElement>) => {
    event.preventDefault();
    const target = navPages[index];
    if (target) pick(target);
  };

  // Les pages proposées par la loupe : toutes les destinations visibles,
  // rangées sous leur section (D-052).
  const searchItems = useMemo(
    () =>
      PAGES.filter((p) => !HIDDEN_PAGES.includes(p)).map((p) => {
        const Icon = PAGE_META[p].icon;
        const section = sectionForPage(p);
        return {
          id: p,
          title: t(PAGE_META[p].labelKey),
          group: section ? t(SECTION_META[section].labelKey) : undefined,
          keywords: [p],
          icon: <Icon className="h-[15px] w-[15px]" strokeWidth={1.8} aria-hidden />,
        };
      }),
    [t],
  );
  // Les six premières pages, à plat, montrées dès l'ouverture du champ.
  const suggestionItems = useMemo(
    () => searchItems.slice(0, 6).map((item) => ({ ...item, group: undefined })),
    [searchItems],
  );

  // Tous les écrans lisent `formatMoney` : changer l'unité réécrit les
  // montants sur place, la page garde son état (filtres, ligne ouverte…).
  const changeUnit = (next: MoneyUnit) => {
    if (next === unit) return;
    swapInstantly(() => setMoneyUnit(next));
  };

  return (
    <header
      className="top-nav relative z-[var(--tv-z-nav)] shrink-0"
      data-collee={collee ? "oui" : undefined}
    >
      <div className="top-nav-wrap tv-frame flex h-[50px] items-center gap-3 md:h-[54px]">
        <div className="top-nav-start">
          <button
            type="button"
            onClick={() => pick("dashboard")}
            aria-label="TradeVault"
            className="top-nav-brand"
          >
            <TradeVaultSymbol className="h-[30px] w-[30px]" />
            <span className="top-nav-wordmark">TradeVault</span>
          </button>
          <div className="top-nav-phone-account">
            <AccountSwitcher variant="pill" compact />
          </div>
          <div
            className="top-nav-scope"
            role="radiogroup"
            onKeyDown={radioKeys}
            aria-label={t("common.viewMode")}
            title={t("common.viewMode")}
          >
            <button
              type="button"
              role="radio"
              aria-checked={unit === "percent"}
              tabIndex={unit === "percent" ? 0 : -1}
              className="top-nav-scope-btn"
              onClick={() => changeUnit("percent")}
            >
              %
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={unit === "money"}
              tabIndex={unit === "money" ? 0 : -1}
              className="top-nav-scope-btn"
              onClick={() => changeUnit("money")}
            >
              {symbol}
            </button>
          </div>
        </div>

        <div className="top-nav-center">
          <div className="top-nav-pills">
            <PillNav
              items={pillItems}
              activeHref={`#${page}`}
              onItemClick={onPillClick}
              theme="dark"
              size="sm"
              surface="none"
              itemStyle="pill"
              hoverEffect="fill"
              indicator="dot"
              collapse="never"
              foldLabels
              ariaLabel={t("nav.groupNavigate")}
              style={APP_PILL_STYLE}
            />
          </div>

          <div className="top-nav-custom" ref={customRef}>
            <button
              type="button"
              className="top-nav-customize"
              aria-label={t("nav.customize")}
              title={t("nav.customize")}
              aria-haspopup="dialog"
              aria-expanded={customOpen}
              onClick={() => setCustomOpen((v) => !v)}
            >
              <SlidersHorizontal className="h-[15px] w-[15px]" strokeWidth={1.8} aria-hidden />
            </button>
            {customOpen && (
              <div
                className="top-nav-custom-pop"
                role="dialog"
                aria-label={t("nav.customizeTitle")}
              >
                <div className="top-nav-custom-head">
                  <span className="top-nav-custom-title">{t("nav.customizeTitle")}</span>
                  <button type="button" className="top-nav-custom-reset" onClick={showAllPages}>
                    {t("nav.showAll")}
                  </button>
                </div>
                <p className="top-nav-custom-hint">{t("nav.customizeHint")}</p>
                <div className="top-nav-custom-scroll">
                  {groups.map((g) => (
                    <div key={g.id} className="top-nav-custom-group">
                      <div className="top-nav-custom-group-label">{g.label}</div>
                      {g.pages.map((p) => {
                        const on = navPages.includes(p);
                        const { labelKey, icon: Icon } = PAGE_META[p];
                        return (
                          <button
                            key={p}
                            type="button"
                            role="menuitemcheckbox"
                            aria-checked={on}
                            className="top-nav-custom-row"
                            data-on={on ? "oui" : undefined}
                            onClick={() => togglePage(p)}
                          >
                            <span className="top-nav-custom-check" aria-hidden>
                              {on && <Check className="h-[12px] w-[12px]" strokeWidth={2.4} />}
                            </span>
                            <Icon className="h-[15px] w-[15px]" strokeWidth={1.8} aria-hidden />
                            <span className="top-nav-custom-name">{t(labelKey)}</span>
                          </button>
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="top-nav-right">
          <div className="top-nav-tools">
            {page !== "insights" && (
              <button
                type="button"
                className="top-nav-tool top-nav-tool-phone"
                aria-label={t("assistant.open")}
                title={t("assistant.open")}
                onClick={() => window.dispatchEvent(new CustomEvent("tv:open-jarvis"))}
              >
                <JarvisMark className="h-[17px] w-[17px]" />
              </button>
            )}
            <TopNavDockTools
              page={page}
              onNavigate={pick}
              searchItems={searchItems}
              suggestionItems={suggestionItems}
            />
          </div>

          <Button
            variant="primary"
            size="sm"
            className="top-nav-cta"
            aria-label={t("common.addTrade")}
            onClick={() => window.dispatchEvent(new CustomEvent("tv:new-trade"))}
          >
            <Plus className="h-4 w-4" strokeWidth={2.1} aria-hidden />
            <span className="top-nav-cta-label">{t("common.addTrade")}</span>
          </Button>
        </div>
      </div>
      <div className="top-nav-jauge" aria-hidden="true">
        <div ref={jaugeRef} className="top-nav-jauge-fil" />
      </div>
    </header>
  );
});
