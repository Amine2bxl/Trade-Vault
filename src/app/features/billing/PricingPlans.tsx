import {
  Clock,
  Check,
  FileText,
  Infinity as InfinityIcon,
  TriangleAlert,
} from "@/shared/ui/iconsPublic";
import { TvJarvis as Bot, TvMonteCarlo as Dices } from "@/shared/ui/tradeGlyphs";
import type { ComponentType } from "react";
import { cn } from "@/shared/ui/cn";
import PrixAnime from "./PrixAnime";
import type { OfferState } from "./OfferCard";
import VitraGlassPricing, { type GlassOffer } from "./VitraGlassPricing";
import {
  FULL_ACCESS_POINTS,
  LIFETIME_COPY,
  LIFETIME_PLAN,
  MONTHLY_COPY,
  MONTHLY_PLAN,
  breakEvenCopy,
  LIFETIME_EUR,
  MONTHLY_EUR,
  TIER_BY_ID,
  tierOf,
  type PaidPlan,
  type Plan,
} from "@/domain/plans";
import { eur } from "@/app/utils/pricing";

/**
 * LA GRILLE TARIFAIRE — deux cartes, six résultats, une ligne pour le gratuit.
 *
 * ── CE QUI A CHANGÉ (2026-11-15, retour du propriétaire) ──────────────────
 *
 * « Trop de cases, trop de blabla, pas assez de concret. » La grille posait
 * trois colonnes puis une quatrième carte de dix fonctionnalités nommées.
 * Elle pose maintenant :
 *
 *   1. les DEUX offres payantes côte à côte — prix, rythme, une phrase, un
 *      bouton ;
 *   2. ce qu'elles ouvrent, en six RÉSULTATS (`FULL_ACCESS_POINTS`), sans
 *      cadre : une grille d'icônes, pas une carte de plus ;
 *   3. le gratuit sur UNE ligne, quand il est utile de le rappeler
 *      (`/pricing`) — dans l'app, l'état du compte le dit déjà.
 *
 * Le même composant sert `/pricing` et la page Abonnement : un trader
 * retrouve exactement l'offre qui l'a convaincu.
 */
export interface PricingPlansProps {
  lang: "fr" | "en";
  /** Le plan actuel, pour marquer l'offre en cours. */
  currentPlan?: Plan | null;
  /** Clé de l'action en cours (désactive les boutons). */
  busy?: string | null;
  /** Achat — checkout carte (mensuel ou licence). */
  onChoose: (plan: PaidPlan) => void;
  /** Portail Stripe — pour un mensuel en cours. */
  onManage?: () => void;
  /** Action de la ligne gratuite. */
  onFree?: () => void;
  /** Ligne gratuite affichée ? Inutile à qui paie déjà, ou dans l'app où
   *  l'état du compte le dit. */
  showFree?: boolean;
  /** Masquer le mensuel (passage mensuel → licence : seule la licence
   *  reste à vendre). */
  lifetimeOnly?: boolean;
  /** Étiquette d'accessibilité de la section tarifaire. */
  label?: string;
  className?: string;
}

/** L'icône de chaque résultat — même ordre que `FULL_ACCESS_POINTS`. */
const ICONES: ComponentType<{ className?: string }>[] = [
  InfinityIcon,
  TriangleAlert,
  Clock,
  Bot,
  Dices,
  FileText,
];

export default function PricingPlans({
  lang,
  currentPlan,
  busy,
  onChoose,
  onManage,
  onFree,
  showFree = true,
  lifetimeOnly = false,
  label,
  className,
}: PricingPlansProps) {
  const free = TIER_BY_ID.free;
  const ownsLifetime = currentPlan === LIFETIME_PLAN;
  // Tout autre plan payant (mensuel, ancien Pro…) compte comme un abonnement
  // en cours : la licence reste achetable, le mensuel ne l'est plus.
  const subscribed = !ownsLifetime && tierOf(currentPlan) !== "free";
  const onFreePlan = !!currentPlan && tierOf(currentPlan) === "free";

  const monthlyState: OfferState = ownsLifetime ? "included" : subscribed ? "owned" : "buy";
  const lifetimeState: OfferState = ownsLifetime ? "owned" : "buy";

  /* Le symbole monétaire tel qu'Intl l'écrit pour cette langue. */
  const currency = eur(0, lang).replace(/[\d\s\u00a0.,]/g, "") || "€";
  const points = (trust: string) =>
    trust
      .split("·")
      .map((s) => s.trim())
      .filter(Boolean);

  const offers: GlassOffer[] = [];
  if (!lifetimeOnly) {
    offers.push({
      id: "monthly",
      name: MONTHLY_COPY.title[lang],
      badge: MONTHLY_COPY.badge[lang],
      price: MONTHLY_EUR,
      currency,
      priceNote: MONTHLY_COPY.priceNote[lang],
      features: [MONTHLY_COPY.note[lang], ...points(MONTHLY_COPY.trust[lang])],
      state: monthlyState,
      ownedLabel:
        monthlyState === "included" ? LIFETIME_COPY.owned[lang] : MONTHLY_COPY.owned[lang],
      ctaLabel: MONTHLY_COPY.cta[lang],
      onChoose: () => onChoose(MONTHLY_PLAN),
      manageLabel: MONTHLY_COPY.manage[lang],
      onManage,
    });
  }
  offers.push({
    id: "lifetime",
    name: LIFETIME_COPY.title[lang],
    badge: LIFETIME_COPY.badge[lang],
    price: LIFETIME_EUR,
    currency,
    priceNote: LIFETIME_COPY.priceNote[lang],
    features: [breakEvenCopy(lang), ...points(LIFETIME_COPY.trust[lang])],
    popular: true,
    state: lifetimeState,
    ownedLabel: LIFETIME_COPY.owned[lang],
    ctaLabel: LIFETIME_COPY.cta[lang],
    onChoose: () => onChoose(LIFETIME_PLAN),
  });

  return (
    <div className={cn("space-y-6", className)}>
      <VitraGlassPricing
        offers={offers}
        lang={lang}
        label={label ?? TIER_BY_ID.elite.name[lang]}
        busy={busy != null}
      />

      {/* SIX RÉSULTATS, SANS CADRE. Ils valent pour les deux offres : une
          seule liste, et pas une carte de plus autour. */}
      <ul className="offer-points" aria-label={TIER_BY_ID.elite.name[lang]}>
        {FULL_ACCESS_POINTS.map((p, i) => {
          const Ico = ICONES[i] ?? Check;
          return (
            <li key={p.en} className="offer-point">
              <span className="offer-point-icon" aria-hidden>
                <Ico className="h-4 w-4" />
              </span>
              {p[lang]}
            </li>
          );
        })}
      </ul>

      {showFree && (
        <div className="offer-free-row">
          <p className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-[13px] leading-snug text-slate-400">
            <span className="font-semibold text-white">{free.name[lang]}</span>
            <PrixAnime valeur={eur(0, lang)} className="tv-figure font-semibold text-white" />
            <span>— {free.tagline[lang]}</span>
          </p>
          {onFreePlan ? (
            <span className="shrink-0 text-[12px] font-semibold text-slate-500">
              {LIFETIME_COPY.current[lang]}
            </span>
          ) : (
            onFree && (
              <button
                type="button"
                onClick={onFree}
                disabled={busy != null}
                className="btn-ghost shrink-0 disabled:opacity-50"
              >
                {LIFETIME_COPY.free[lang]}
              </button>
            )
          )}
        </div>
      )}
    </div>
  );
}
