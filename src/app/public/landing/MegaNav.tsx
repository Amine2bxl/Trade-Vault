import { useState, type MouseEvent as ReactMouseEvent, type RefObject } from "react";
import { BrandWord } from "@/shared/ui/Brand";
import { LiquidCta } from "@/shared/ui/LiquidCta";
import { TradeVaultSymbol } from "@/shared/ui/TradeVaultSymbol";
import { PillNav, type PillNavItem } from "@/shared/ui/PillNav";
import { useLandingT } from "./i18n";
import { LangMenu } from "./LangMenu";
import { LIENS_NAV as LINKS } from "./nav";
import { PILL_NAV_STYLE } from "./pillTheme";

/**
 * La barre de navigation de la vitrine : petite, posée en haut, le logo à
 * gauche, les quatre pilules de liens au centre (sans fond derrière elles),
 * les actions à droite. Elle ne change jamais de forme au défilement : seule
 * sa densité augmente.
 */

interface MegaNavProps {
  activeSec: string;
  go: (id: string) => void;
  open: (mode: "login" | "signup", plan?: string) => void;
  /** Vrai dès que la page a quitté le haut. */
  collee: boolean;
  /** La jauge est pilotée hors de React - le défilement écrit son
      `transform` directement, sans reconstruire la barre. */
  jauge: RefObject<HTMLDivElement | null>;
}

export default function MegaNav({ activeSec, go, open, collee, jauge }: MegaNavProps) {
  const { t } = useLandingT();
  const [mobile, setMobile] = useState(false);

  const goTo = (id: string) => {
    setMobile(false);
    go(id);
  };

  const items: PillNavItem[] = LINKS.map((l) => ({
    label: t(l.key),
    href: l.href ?? `#${l.id}`,
  }));

  // La section lue par le scrollspy peut être une ancre (`#faq`) ou une vraie
  // route (`/pricing`) : on retrouve l'entrée par son `id` pour que la pilule
  // « Tarifs » s'allume aussi quand sa section défile.
  const sectionActive = LINKS.find((l) => l.id === activeSec);
  const activeHref = sectionActive ? (sectionActive.href ?? `#${sectionActive.id}`) : "";

  // Les liens de section défilent en douceur (PillNav pose un `href="#id"` pour
  // suivre l'élément actif) ; « Tarifs » est une vraie route, on la laisse filer.
  const onItemClick = (_item: PillNavItem, index: number, event: ReactMouseEvent<HTMLElement>) => {
    const l = LINKS[index];
    if (!l || l.href) return;
    event.preventDefault();
    goTo(l.id);
  };

  return (
    <header
      className="fixed inset-x-0 top-0 z-[var(--tv-z-nav)]"
      style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
    >
      <div aria-hidden="true" className="lp-nav-scrim" data-on={collee ? "oui" : undefined} />
      <div className="lp-nav-shell relative" data-collee={collee ? "oui" : "non"}>
        <div className="lp-jauge" aria-hidden>
          <div ref={jauge} className="lp-jauge-fil" />
        </div>

        <div className="lp-nav-wrap">
          <a
            href="/"
            className="mr-auto flex shrink-0 items-center gap-2.5 lg:mr-0 lg:justify-self-start"
          >
            <TradeVaultSymbol size={30} className="lp-logo h-[30px] w-[30px]" title="TradeVault" />
            <BrandWord className="text-[15px] text-white hidden sm:block" />
          </a>

          <div className="hidden lg:flex">
            <PillNav
              items={items}
              activeHref={activeHref}
              onItemClick={onItemClick}
              theme="dark"
              size="md"
              surface="none"
              itemStyle="pill"
              hoverEffect="fill"
              indicator="dot"
              collapse="never"
              ariaLabel={t("nav.groupNavigate")}
              style={PILL_NAV_STYLE}
            />
          </div>

          <div className="ml-auto flex items-center gap-1 justify-self-end md:gap-1.5">
            <div className="hidden sm:block">
              <LangMenu />
            </div>
            <span className="hidden md:inline-flex">
              <LiquidCta variant="quiet" size="sm" onClick={() => open("login")}>
                {t("nav.signin")}
              </LiquidCta>
            </span>
            <LiquidCta
              variant="primary"
              size="sm"
              onClick={() => open("signup", t("nav.cta.plan"))}
            >
              {t("nav.cta")}
            </LiquidCta>
            <button
              type="button"
              onClick={() => setMobile((v) => !v)}
              aria-label={t("nav.menu")}
              aria-expanded={mobile}
              className="flex h-10 w-10 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-white/[0.06] hover:text-white lg:hidden"
            >
              {mobile ? (
                <svg viewBox="0 0 20 20" fill="currentColor" className="h-5 w-5" aria-hidden>
                  <path
                    fillRule="evenodd"
                    d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z"
                    clipRule="evenodd"
                  />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" fill="currentColor" className="h-5 w-5" aria-hidden>
                  <path
                    fillRule="evenodd"
                    d="M3 6.75A.75.75 0 013.75 6h16.5a.75.75 0 010 1.5H3.75A.75.75 0 013 6.75zM3 12a.75.75 0 01.75-.75h16.5a.75.75 0 010 1.5H3.75A.75.75 0 013 12zm8.25 5.25a.75.75 0 01.75-.75h8.25a.75.75 0 010 1.5H12a.75.75 0 01-.75-.75z"
                    clipRule="evenodd"
                  />
                </svg>
              )}
            </button>
          </div>
        </div>

        {mobile && (
          <div className="lp-nav-mobile border-t border-[var(--tv-border)] bg-[var(--tv-bg)] px-5 py-4 lg:hidden">
            <div className="flex flex-col">
              {LINKS.map((l) =>
                l.href ? (
                  <a key={l.id} href={l.href} className="mobile-nav-link">
                    {t(l.key)}
                  </a>
                ) : (
                  <button key={l.id} onClick={() => goTo(l.id)} className="mobile-nav-link">
                    {t(l.key)}
                  </button>
                ),
              )}
              <div className="mt-4 flex items-center justify-between">
                <span className="text-[12px] font-semibold text-slate-500">
                  {t("nav.language")}
                </span>
                <LangMenu />
              </div>
              <LiquidCta
                variant="primary"
                arrow
                onClick={() => {
                  setMobile(false);
                  open("signup", t("nav.cta.plan"));
                }}
                className="mt-4 w-full"
              >
                {t("nav.cta")}
              </LiquidCta>
              <LiquidCta
                variant="quiet"
                onClick={() => {
                  setMobile(false);
                  open("login");
                }}
                className="mt-2.5 w-full"
              >
                {t("nav.signin")}
              </LiquidCta>
            </div>
          </div>
        )}
      </div>
    </header>
  );
}
