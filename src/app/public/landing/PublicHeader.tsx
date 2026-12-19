import { LiquidCta } from "@/shared/ui";
import { GlassPillNav, type GlassPillItem } from "@/shared/ui/GlassPillNav";
import logoSrc from "@/assets/tradevault-logo-128.png";
import { useLandingT } from "./i18n";
import { LangMenu } from "./LangMenu";

/**
 * L'en-tête des pages publiques secondaires (`/pricing`, pages légales) :
 * la MÊME barre que la vitrine — logo à gauche, capsule de verre au centre,
 * actions à droite — pour que changer de page ne change pas de site.
 */
export function PublicHeader({ onLogin, onSignup }: { onLogin: () => void; onSignup: () => void }) {
  const { t } = useLandingT();

  const items: GlassPillItem[] = [
    { id: "product", label: t("nav.product"), href: "/#product" },
    { id: "pricing", label: t("pricing.tag"), href: "/pricing", active: true },
    { id: "faq", label: t("faq.tag"), href: "/#faq" },
  ];

  return (
    <header className="sticky top-0 z-[var(--tv-z-nav)]">
      <div aria-hidden="true" className="lp-nav-scrim" data-on="oui" />
      <div className="lp-nav-shell relative" data-collee="oui">
        <div className="lp-nav-wrap">
          <a
            href="/"
            className="mr-auto flex shrink-0 items-center gap-2.5 lg:mr-0 lg:justify-self-start"
          >
            <img
              src={logoSrc}
              alt="TradeVault"
              width={30}
              height={30}
              className="lp-logo h-[30px] w-[30px] object-contain"
            />
            <span className="lp-mot hidden text-[19px] font-semibold leading-none tracking-[-0.03em] text-white sm:block">
              TradeVault
            </span>
          </a>

          <GlassPillNav
            items={items}
            ariaLabel={t("nav.groupNavigate")}
            className="hidden lg:inline-flex"
          />

          <div className="ml-auto flex items-center gap-1 justify-self-end md:gap-1.5">
            <div className="hidden sm:block">
              <LangMenu />
            </div>
            <LiquidCta variant="quiet" size="sm" onClick={onLogin}>
              {t("nav.signin")}
            </LiquidCta>
            <LiquidCta variant="primary" size="sm" onClick={onSignup}>
              {t("nav.cta")}
            </LiquidCta>
          </div>
        </div>
      </div>
    </header>
  );
}
