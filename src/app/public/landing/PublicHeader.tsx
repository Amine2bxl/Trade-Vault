import { BrandWord } from "@/shared/ui/Brand";
import { LiquidCta } from "@/shared/ui/LiquidCta";
import { TradeVaultSymbol } from "@/shared/ui/TradeVaultSymbol";
import { PillNav, type PillNavItem } from "@/shared/ui/PillNav";
import { useLandingT } from "./i18n";
import { LangMenu } from "./LangMenu";
import { PILL_NAV_STYLE } from "./pillTheme";

/**
 * L'en-tête des pages publiques secondaires (`/pricing`, pages légales) :
 * la MÊME barre que la vitrine - logo à gauche, pilules de liens au centre
 * (sans fond derrière elles), actions à droite - pour que changer de page ne
 * change pas de site.
 */
export function PublicHeader({
  onLogin,
  onSignup,
  current = "pricing",
}: {
  onLogin: () => void;
  onSignup: () => void;
  /** L'entrée allumée ; `null` quand la page n'est dans aucune. */
  current?: "pricing" | null;
}) {
  const { t } = useLandingT();

  const items: PillNavItem[] = [
    { label: t("nav.product"), href: "/#product" },
    { label: t("pricing.tag"), href: "/pricing" },
    { label: t("faq.tag"), href: "/#faq" },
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
            <TradeVaultSymbol size={30} className="lp-logo h-[30px] w-[30px]" title="TradeVault" />
            <BrandWord className="text-[15px] text-white hidden sm:block" />
          </a>

          <div className="hidden lg:flex">
            <PillNav
              items={items}
              activeHref={current === "pricing" ? "/pricing" : ""}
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
