import { fill } from "@/shared/plural";
import { useState } from "react";
import { openTrades } from "@/app/utils/navigate";
import {
  TrendingDown,
  CheckCircle2,
  Ban,
  Wrench,
  TrendingUp,
  ChevronDown,
} from "@/shared/ui/icons";
import { cn } from "@/shared/ui/cn";
import { useT } from "@/app/i18n/LanguageContext";
import { MISTAKE_CLUSTERS } from "@/app/trading/mistakeClusters";
import type { PlanItem } from "./mistakePlan";

/* ────────────────────────────────────────────────────────────────────────────
   UNE VOIE DU PLAN
   ──────────────────────────────────────────────────────────────────────────*/

/**
 * LE TON D'UNE VOIE — sa couleur, son icône, et ce que la colonne demande.
 *
 * Trois voies, trois registres : on INTERDIT, on TRAVAILLE, on FÉLICITE. La
 * couleur porte cette différence avant que le titre ne soit lu — c'est tout ce
 * qu'on lui demande, et c'est la raison pour laquelle « arrêtées » est en argent
 * plein alors que rien d'autre sur cette page ne l'est.
 */
export type VoieId = "banish" | "work" | "stopped";

export const TON_VOIE = {
  banish: { Icone: Ban, texte: "text-red-400", pastille: "bg-red-400" },
  work: { Icone: Wrench, texte: "text-amber-400", pastille: "bg-amber-400" },
  stopped: { Icone: CheckCircle2, texte: "text-slate-200", pastille: "bg-slate-300" },
} as const satisfies Record<VoieId, unknown>;

/**
 * UNE COLONNE DU PLAN.
 *
 * Elle affiche TOUJOURS quelque chose. Une colonne vide qui disparaîtrait
 * laisserait croire que la page n'a rien mesuré, alors qu'elle a mesuré et n'a
 * rien trouvé — deux choses différentes, et la seconde est une bonne nouvelle
 * dans deux colonnes sur trois.
 */
export function Voie({
  ton,
  titre,
  sous,
  items,
  vide,
  tipDe,
  semainesDe,
  ouvrirPremier = false,
  masqueMobile = false,
}: {
  ton: VoieId;
  titre: string;
  sous: string;
  items: PlanItem[];
  vide: string;
  tipDe: (mistake: string) => string;
  /** La série hebdomadaire d'une erreur, sur l'axe commun à la page. */
  semainesDe: (mistake: string) => number[];
  ouvrirPremier?: boolean;
  /** Sur téléphone, seule la voie choisie au tableau de score est montrée. */
  masqueMobile?: boolean;
}) {
  const { Icone, texte, pastille } = TON_VOIE[ton];
  return (
    <div
      role="tabpanel"
      className={cn("min-w-0 px-4 py-4 sm:px-5", masqueMobile && "max-md:hidden")}
    >
      <div className="hidden items-center gap-2 md:flex">
        <Icone className={cn("h-4 w-4 shrink-0", texte)} />
        <h3 className={cn("text-sm font-bold", texte)}>{titre}</h3>
        {items.length > 0 && (
          <span className="tv-figure tv-figure-secondary ml-auto shrink-0 text-xs text-slate-500">
            {items.length}
          </span>
        )}
      </div>
      <p className="tv-row-label md:mt-0.5">{sous}</p>

      {items.length === 0 ? (
        <p className="tv-prose mt-3 text-slate-500">{vide}</p>
      ) : (
        <div className="mt-3 space-y-1">
          {items.map((item, i) => (
            <ItemPlan
              key={item.mistake}
              item={item}
              semaines={semainesDe(item.mistake)}
              pastille={pastille}
              tip={tipDe(item.mistake)}
              /* La consigne ne s'affiche pas partout : douze erreurs × deux
                 lignes de conseil rendraient la colonne illisible, ce qui est
                 exactement le reproche fait à la version précédente. Une seule
                 est ouverte — celle sur laquelle on demande d'agir. */
              ouvert={ouvrirPremier && i === 0}
              /* Rien à corriger sur une erreur arrêtée : elle porte son nom et
                 sa preuve, pas une consigne. */
              consigne={ton !== "stopped"}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * UNE ERREUR DANS SA VOIE.
 *
 * Trois faits, jamais plus : combien de fois SUR LA FENÊTRE (pas depuis
 * toujours — une habitude morte n'a rien à corriger), dans quel sens elle va,
 * et la consigne pour l'arrêter.
 *
 * Le COÛT n'y figure plus. Il était le héros de cette page, et c'est la seule
 * chose qu'on ne peut pas changer : il décrit un passé. Il reste lisible dans
 * le journal, où il qualifie des trades.
 */
/**
 * LA PENTE — huit semaines, huit barres.
 *
 * ── POURQUOI UN DESSIN PLUTÔT QU'UN POURCENTAGE ─────────────────────────────
 *
 * « −40 % » est un verdict : on le lit, on le croit ou non, on l'oublie. Une
 * suite de barres qui descendent est une HISTOIRE, et c'est elle qui donne
 * envie de tenir la semaine suivante. Cette page est la seule du produit dont
 * le but est d'encourager : elle doit montrer le chemin parcouru, pas
 * seulement l'écart entre deux moyennes.
 *
 * ── CE QUI EST VOLONTAIRE ───────────────────────────────────────────────────
 *
 *  • L'AXE EST PARTAGÉ avec toutes les autres erreurs (voir `axeSemaines` dans
 *    `behavioral.ts`) : deux pentes côte à côte couvrent les mêmes semaines,
 *    sinon la comparaison qu'elles invitent à faire serait fausse.
 *  • UNE SEMAINE SANS ERREUR EST UNE BARRE À ZÉRO, pas une barre absente. Un
 *    trou se lit comme une donnée manquante ; un socle vide se lit comme une
 *    semaine réussie — et c'est bien de cela qu'il s'agit.
 *  • LA COULEUR SUIT LE SENS, pas la gravité : la dernière semaine sous la
 *    précédente teinte la série en vert. Le rouge reste possible, parce qu'une
 *    page qui ne sait dire que « bravo » ne se lit plus.
 *  • AUCUNE ÉCHELLE AFFICHÉE. C'est une forme, pas une mesure ; le compte
 *    exact vit dans l'infobulle et dans le « n× » juste à côté.
 */
function Pente({ semaines, legende }: { semaines: number[]; legende: string }) {
  // Sous trois semaines, il n'y a pas de pente — il y a deux points. On se tait
  // plutôt que de dessiner une tendance que la donnée ne porte pas.
  if (semaines.length < 3) return null;
  const max = Math.max(...semaines);
  if (max === 0) return null;

  const dernier = semaines[semaines.length - 1];
  const avant = semaines[semaines.length - 2];
  const ton =
    dernier < avant
      ? "bg-[var(--tv-chart-green)]/70"
      : dernier > avant
        ? "bg-[var(--tv-chart-red)]/60"
        : "bg-slate-600";

  return (
    <span
      className="flex h-4 shrink-0 items-end gap-[2px]"
      title={`${legende} : ${semaines.join(" · ")}`}
      aria-label={`${legende} : ${semaines.join(", ")}`}
    >
      {semaines.map((n, i) => (
        <span
          key={i}
          className={cn("w-[3px] rounded-[1px]", n === 0 ? "bg-white/[.07]" : ton)}
          /* Une occurrence ne doit pas rendre une barre invisible : le plancher
             à 2px dit « il s'est passé quelque chose », la hauteur dit combien. */
          style={{ height: n === 0 ? 2 : `${Math.max(2, (n / max) * 16)}px` }}
        />
      ))}
    </span>
  );
}

function ItemPlan({
  item,
  semaines,
  pastille,
  tip,
  ouvert: ouvertParDefaut,
  consigne,
}: {
  item: PlanItem;
  /** Les occurrences semaine par semaine — l'axe est commun à toute la page. */
  semaines: number[];
  pastille: string;
  tip: string;
  ouvert: boolean;
  consigne: boolean;
}) {
  const { t } = useT();
  const [ouvert, setOuvert] = useState(ouvertParDefaut);
  /* Une erreur arrêtée n'est pas cliquable : il n'y a rien à déplier. Un
     bouton qui ne fait rien coûte plus qu'il ne rapporte. */
  const cliquable = consigne;
  const compte = consigne ? item.recent : item.previous;

  const corps = (
    <span className="flex w-full flex-wrap items-baseline gap-x-2 gap-y-1">
      <span aria-hidden className={cn("h-1.5 w-1.5 shrink-0 self-center rounded-full", pastille)} />
      <span className="min-w-0 flex-1 truncate text-sm font-semibold text-white">
        {item.mistake}
      </span>
      <span className="tv-figure tv-figure-secondary shrink-0 text-xs text-slate-500">
        {compte}×
      </span>
      <Pente semaines={semaines} legende={t("mistakes.weeklySlope")} />

      {item.deltaPct !== null && item.deltaPct !== 0 && (
        <span
          className={cn(
            "tv-num",
            "inline-flex shrink-0 items-center gap-0.5 text-[11px] font-bold",
            item.deltaPct < 0 ? "rp-pos" : "rp-neg",
          )}
          title={t("mistakes.trendWindow")}
        >
          {item.deltaPct < 0 ? (
            <TrendingDown className="h-3 w-3" />
          ) : (
            <TrendingUp className="h-3 w-3" />
          )}
          {item.deltaPct > 0 ? "+" : ""}
          {item.deltaPct}%
        </span>
      )}
      {cliquable && (
        <ChevronDown
          aria-hidden
          className={cn(
            "h-3.5 w-3.5 shrink-0 self-center text-slate-600 transition-transform",
            ouvert && "rotate-180",
          )}
        />
      )}
    </span>
  );

  return (
    <article>
      {cliquable ? (
        <button
          type="button"
          onClick={() => setOuvert((v) => !v)}
          aria-expanded={ouvert}
          className="tv-row-toggle -mx-2 block w-[calc(100%+1rem)] rounded-lg px-2 py-1.5 text-left"
        >
          {corps}
        </button>
      ) : (
        <div className="px-2 py-1.5">{corps}</div>
      )}
      {cliquable && ouvert && (
        <div className="animate-fade-in mt-0.5 px-2 pb-1">
          <p className="tv-prose text-slate-400">{tip}</p>
          <button
            type="button"
            onClick={() => openTrades({ mistake: item.mistake })}
            className="mt-1 inline-flex min-h-[32px] items-center text-[12px] font-semibold text-[var(--tv-highlight)] underline-offset-2 hover:underline"
          >
            {t("links.seeTrades")}
          </button>
        </div>
      )}
    </article>
  );
}

/* ────────────────────────────────────────────────────────────────────────────
   D'OÙ ÇA VIENT — LES QUATRE FAMILLES
   ──────────────────────────────────────────────────────────────────────────*/

/** La teinte d'une famille. La gravité de `MISTAKE_CLUSTERS` donne l'ordre du
 *  rouge au gris : le risque d'abord, la sortie en dernier. */
const FAM_TEINTE: Record<string, string> = {
  risk: "#f87171",
  fomo: "#fb923c",
  plan_violation: "#f59e0b",
  exit: "#94a3b8",
};

/**
 * LES QUATRE FAMILLES, EN UNE SEULE BARRE.
 *
 * Une barre segmentée plutôt que quatre lignes : la question est « laquelle
 * pèse le plus », et une proportion se lit d'un coup d'œil sur un segment,
 * jamais sur quatre nombres alignés.
 *
 * Les familles à ZÉRO ne prennent aucun segment mais gardent leur entrée de
 * légende, en gris : « aucune erreur de ce type » est une information, et une
 * famille disparue se lirait comme « pas de données ».
 */
export function BandeFamilles({ counts }: { counts: Record<string, number> }) {
  const { t } = useT();
  const total = Object.values(counts).reduce((s, n) => s + n, 0);
  if (total === 0) return null;

  const rangs = [...MISTAKE_CLUSTERS]
    .map((c) => ({ ...c, n: counts[c.id] ?? 0 }))
    .sort((a, b) => b.n - a.n);

  return (
    <div>
      <div className="flex h-2 overflow-hidden rounded-full bg-white/[0.06]">
        {rangs
          .filter((c) => c.n > 0)
          .map((c) => (
            <span
              key={c.id}
              style={{ width: `${(c.n / total) * 100}%`, background: FAM_TEINTE[c.id] }}
              className="h-full"
            />
          ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-3.5 gap-y-1">
        {rangs.map((c) => (
          <span key={c.id} className="flex items-center gap-1.5">
            <span
              aria-hidden
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ background: c.n > 0 ? FAM_TEINTE[c.id] : "rgb(255 255 255 / 0.14)" }}
            />
            <span className={cn("tv-row-label", c.n === 0 && "opacity-50")}>{t(c.labelKey)}</span>
            {c.n > 0 && (
              <span className="tv-figure tv-figure-secondary text-[11px] text-slate-400">
                {Math.round((c.n / total) * 100)}%
              </span>
            )}
          </span>
        ))}
      </div>
    </div>
  );
}

/* ────────────────────────────────────────────────────────────────────────────
   CE QUI SE PASSE JUSTE APRÈS UNE PERTE
   ──────────────────────────────────────────────────────────────────────────*/

/**
 * DEUX TAUX, CÔTE À CÔTE — et une phrase qui ne promet pas de cause.
 *
 * Le produit observe une ASSOCIATION sur des erreurs que le trader coche
 * lui-même. « Après une perte, X % de tes trades portent une erreur, contre
 * Y % des autres » est un constat ; « une perte te fait commettre des erreurs »
 * serait une affirmation que la donnée ne porte pas. La taille d'échantillon
 * est écrite dessous, pour la même raison.
 */
export function ApresPerte({
  data,
}: {
  data: {
    apres: { avecErreur: number; total: number };
    autres: { avecErreur: number; total: number };
  };
}) {
  const { t } = useT();
  const a = Math.round((data.apres.avecErreur / data.apres.total) * 100);
  const b = Math.round((data.autres.avecErreur / data.autres.total) * 100);
  const ecart = a - b;

  return (
    <div>
      <div className="flex items-end gap-4">
        <Colonne pct={a} ton={ecart > 0 ? "neg" : "neutre"} />
        <Colonne pct={b} ton="neutre" />
        <p className="tv-prose min-w-0 flex-1 text-slate-300">
          {Math.abs(ecart) < 5
            ? t("mistakes.afterLossFlat")
            : t("mistakes.afterLossBody").replace("{a}", String(a)).replace("{b}", String(b))}
        </p>
      </div>
      <p className="tv-row-label mt-2">
        {fill(t("mistakes.observed"), { n: data.apres.total + data.autres.total })}
      </p>
    </div>
  );
}

/** Une des deux colonnes du comparatif — sa hauteur EST son pourcentage. */
function Colonne({ pct, ton }: { pct: number; ton: "neg" | "neutre" }) {
  return (
    <span className="flex w-8 shrink-0 flex-col items-center gap-1">
      <span
        className={cn(
          "tv-figure tv-figure-secondary text-xs",
          ton === "neg" ? "rp-neg" : "text-slate-400",
        )}
      >
        {pct}%
      </span>
      <span className="flex h-10 w-4 items-end overflow-hidden rounded-sm bg-white/[0.05]">
        <span
          className={cn("w-full rounded-sm", ton === "neg" ? "bg-red-400/70" : "bg-slate-400/50")}
          style={{ height: `${Math.max(4, pct)}%` }}
        />
      </span>
    </span>
  );
}
