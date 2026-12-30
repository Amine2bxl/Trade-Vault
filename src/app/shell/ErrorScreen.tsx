import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Home, RotateCw } from "@/shared/ui/iconsPublic";
import { TradeVaultSymbol } from "@/shared/ui/TradeVaultSymbol";

/**
 * L'IDENTITÉ D'ERREUR, PARTAGÉE PAR LES FRONTIÈRES 404 ET 500.
 *
 * Volontairement pauvre en dépendances (ni i18n, ni contexte, ni primitive
 * de formulaire) : elle doit rendre alors même que l'arbre applicatif est
 * cassé. C'est la jumelle de `src/shared/error-page.ts`, qui fait la même
 * chose en HTML nu quand le SSR lui-même échoue - les deux doivent se
 * ressembler, sinon la même panne n'a pas le même visage selon l'endroit où
 * elle survient.
 *
 * ── CE QUI A CHANGÉ ───────────────────────────────────────────────────────
 *
 * Le « 500 » faisait 9rem - la moitié de l'écran pour une information qui
 * n'aide personne. Ce qu'on veut lire quand une page casse, c'est ce qui
 * s'est passé et quoi faire ; le code n'est utile que pour le rapporter. Il
 * devient une étiquette en émeraude au-dessus du titre, et la place rendue
 * va au message et aux actions.
 *
 * L'action principale reprend exactement le bouton de la vitrine : aplat
 * `--tv-accent`, texte blanc, ombre courte qui ancre les lettres sur un vert
 * clair. Elle utilisait `Button` (donc `tv-accent-fill`, l'accent à
 * luminosité verrouillée de l'application) : correct dans un tableau de
 * bord dense, terne sur un écran vide où il est le seul objet coloré.
 */
const COPY = {
  en: {
    label: "Error",
    "404": ["This page doesn't exist", "The link may be old, or the address mistyped."],
    "500": ["Something went wrong", "Your data is safe. Try again, or go back to TradeVault."],
    offlineLabel: "Offline",
    offline: ["You are offline", "Your data is safe. This page reloads as soon as you are back."],
    retry: "Try again",
    home: "Back to TradeVault",
  },
  fr: {
    label: "Erreur",
    "404": ["Cette page n'existe pas", "Le lien est peut-être ancien, ou l'adresse mal tapée."],
    "500": [
      "Un problème est survenu",
      "Tes données sont intactes. Réessaie, ou reviens à TradeVault.",
    ],
    offlineLabel: "Hors ligne",
    offline: ["Tu es hors ligne", "Tes données sont intactes. La page se recharge dès ton retour."],
    retry: "Réessayer",
    home: "Revenir à TradeVault",
  },
} as const;

/** La langue du visiteur, lue SANS contexte (l'arbre est peut-être cassé) :
 *  son choix dans l'app ou sur la vitrine. Sans choix, l'anglais, comme la vitrine. */
function visitorLang(): keyof typeof COPY {
  let stored: string | null = null;
  try {
    stored = localStorage.getItem("tv.lang") ?? localStorage.getItem("tv.landing.lang");
  } catch {
    /* stockage inaccessible */
  }
  return stored?.startsWith("fr") ? "fr" : "en";
}

export default function ErrorScreen({
  code,
  onRetry,
}: {
  code: "404" | "500";
  onRetry?: () => void;
}) {
  // Anglais au rendu serveur, puis la langue du visiteur : pas de divergence
  // d'hydratation.
  const [lang, setLang] = useState<keyof typeof COPY>("en");
  useEffect(() => setLang(visitorLang()), []);
  // Sans réseau, une page jamais ouverte sur cet appareil ne peut pas se
  // charger : ce n'est pas une panne de TradeVault, et l'écran ne doit pas le dire.
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    if (code !== "500" || navigator.onLine !== false) return;
    setOffline(true);
    const back = () => window.location.reload();
    window.addEventListener("online", back);
    return () => window.removeEventListener("online", back);
  }, [code]);
  const copy = COPY[lang];
  const [title, subtitle] = offline ? copy.offline : copy[code];
  return (
    <div className="err-ecran">
      {/* Le fond de la vitrine : une grille fine, une nappe d'accent en haut à
          droite, une autre en bas à gauche. Fixe - rien ne dérive derrière un
          message d'échec. */}
      <div className="err-grille" aria-hidden />
      <div className="err-nappe" aria-hidden />
      <div className="err-nappe-2" aria-hidden />

      <div className="err-bloc">
        <div className="mb-9 flex items-center justify-center gap-2.5">
          <TradeVaultSymbol size={32} />
          <span className="text-[1rem] font-bold tracking-tight text-white">TradeVault</span>
        </div>

        <div className="err-carte">
          <span className="err-etiquette">
            {offline ? copy.offlineLabel : `${copy.label} ${code}`}
          </span>

          <svg className="err-spark" viewBox="0 0 200 44" fill="none" aria-hidden="true">
            <path
              d="M2 34 L28 30 L46 36 L70 14 L96 22 L120 8 L150 26 L176 12 L198 20"
              stroke="url(#errlg)"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <defs>
              <linearGradient id="errlg" x1="0" y1="0" x2="200" y2="0">
                <stop stopColor="var(--tv-accent)" stopOpacity="0.25" />
                <stop offset="1" stopColor="var(--tv-accent)" />
              </linearGradient>
            </defs>
          </svg>

          <h1 className="text-[1.45rem] font-semibold tracking-[-0.025em] text-white">{title}</h1>
          <p className="mx-auto mt-2.5 max-w-[24rem] text-balance text-[0.9rem] leading-7 text-[var(--tv-text-secondary)]">
            {subtitle}
          </p>

          <div className="mt-8 flex flex-wrap justify-center gap-2.5">
            {onRetry && (
              <button onClick={onRetry} className="err-cta">
                <RotateCw className="h-4 w-4" /> {copy.retry}
              </button>
            )}
            {/* « Back to dashboard » supposait un compte. Cette page s'atteint
              aussi depuis la vitrine et les pages publiques, où la personne
              n'en a pas encore. */}
            <Link to="/" className="err-cta-2">
              <Home className="h-4 w-4" /> {copy.home}
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
