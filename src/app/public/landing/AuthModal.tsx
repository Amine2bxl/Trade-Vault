/* Modale d'authentification (login/signup) affichée par-dessus la landing.
 * Layout split-screen : marque + confiance à gauche, formulaire à droite.
 *
 * TRADUITE. Ce composant était intégralement en français, sans passer par le
 * dictionnaire de la landing — alors que celle-ci s'ouvre en ANGLAIS pour tout
 * navigateur non francophone. Un visiteur anglophone traversait donc une page
 * de vente anglaise et tombait sur un formulaire français au moment exact de la
 * conversion : le seul écran où l'on demande quelque chose. */
import { FormEvent, useEffect, useState } from "react";
import { EnsureAuthProvider, useAuth, useIsStandaloneAuth } from "@/app/contexts/AuthContext";
import { classifyAuthError } from "@/app/utils/authErrors";
import logoSrc from "@/assets/tradevault-logo-128.png";
import { Icon } from "./Icon";
import { useLandingT } from "./i18n";
import type { LandingKey } from "./i18n";
import { TRUSTPILOT_URL } from "@/shared/site";
import { LiquidCta } from "@/shared/ui";

interface AuthModalProps {
  onClose: () => void;
  initialMode?: "login" | "signup";
  plan?: string;
  /** Un code d'erreur à afficher dès l'ouverture (retour d'OAuth raté). */
  initialError?: string;
}

/**
 * LA MODALE PORTE SON PROPRE FOURNISSEUR D'AUTH.
 *
 * Elle appelle `useAuth()`, qui lève sans fournisseur au-dessus. Sur `/`,
 * l'application en monte un ; sur `/fr` et `/pricing`, personne. N'importe
 * quel appel à l'action y finissait donc en écran 500 - sur le clic le plus
 * important du site, et seulement après un changement de langue, qui emmène
 * précisément sur `/fr`.
 *
 * Le fournisseur est posé ICI plutôt que sur chaque page : la modale est la
 * seule chose qui en a besoin hors de l'application, et une page ne peut pas
 * oublier ce qu'elle n'a pas à faire. `EnsureAuthProvider` ne pose rien quand
 * un fournisseur existe déjà - dans l'application, il n'y a donc toujours
 * qu'une seule session, un seul `onAuthStateChange`.
 */
export function AuthModal(props: AuthModalProps) {
  return (
    <EnsureAuthProvider>
      <AuthModalInterne {...props} />
    </EnsureAuthProvider>
  );
}

function AuthModalInterne({ onClose, initialMode = "signup", plan, initialError }: AuthModalProps) {
  const { t } = useLandingT();
  const { user, login, signup, loginWithGoogle, requestPasswordReset } = useAuth();
  const standalone = useIsStandaloneAuth();
  /** Un code de `AuthContext` → une phrase de la langue de la vitrine. */
  const errorText = (code: string): string =>
    t(`auth.err.${classifyAuthError(code)}` as LandingKey);
  const [mode, setMode] = useState<"login" | "signup">(initialMode);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState(() => (initialError ? errorText(initialError) : ""));
  const [info, setInfo] = useState("");
  const [loading, setLoading] = useState(false);

  /* HORS DE L'APPLICATION, LA CONNEXION DOIT MENER QUELQUE PART.
   *
   * Sur `/`, l'application tient la session et remplace la vitrine dès que
   * le trader est connecté. Sur `/fr` et `/pricing`, personne ne la recevait :
   * le bouton restait sur « Un instant… » pour toujours. On y emmène donc le
   * trader dans l'application dès que la session existe — y compris s'il
   * était déjà connecté en ouvrant la modale. `replace` : « retour » ne doit
   * pas ramener à une modale de connexion devenue sans objet. */
  useEffect(() => {
    if (!standalone || !user) return;
    setInfo(t("auth.info.entering"));
    window.location.replace("/");
  }, [standalone, user, t]);

  useEffect(() => {
    const el = document.documentElement;
    const prev = el.style.overflow;
    el.style.overflow = "hidden";
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", k);
    return () => {
      el.style.overflow = prev;
      window.removeEventListener("keydown", k);
    };
  }, [onClose]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setInfo("");
    setLoading(true);
    if (mode === "login") {
      const err = await login(email, password);
      if (err) {
        setError(errorText(err));
        setLoading(false);
      }
    } else {
      const err = await signup(name, email, password);
      if (err === "confirm_email") {
        // Inscription réussie, confirmation d'e-mail requise : une INFO, pas
        // une erreur — et la suite logique est de se connecter.
        setInfo(t("auth.info.confirmEmail"));
        setMode("login");
        setPassword("");
        setLoading(false);
      } else if (err) {
        setError(errorText(err));
        if (err === "user_exists") setMode("login");
        setLoading(false);
      }
    }
  };

  const oauth = async () => {
    setError("");
    setInfo("");
    setLoading(true);
    const err = await loginWithGoogle();
    if (err) {
      setError(errorText(err));
      setLoading(false);
    }
  };

  const forgot = async () => {
    setError("");
    setInfo("");
    if (!email) {
      setError(t("auth.err.needEmail"));
      return;
    }
    const err = await requestPasswordReset(email);
    if (err) setError(errorText(err));
    else setInfo(t("auth.info.resetSent"));
  };

  const field =
    "w-full h-11 rounded-xl border border-white/[.1] bg-white/[.03] px-3.5 text-sm text-white placeholder:text-slate-600 outline-none transition focus:border-[rgb(var(--tv-accent-rgb)/0.6)] focus:bg-white/[.05] focus:ring-2 focus:ring-[rgb(var(--tv-accent-rgb)/0.18)]";
  const toggleMode = () => {
    setMode(mode === "login" ? "signup" : "login");
    setError("");
    setInfo("");
  };

  return (
    /* ══ PLEIN ÉCRAN, PLUS UNE FENÊTRE ════════════════════════════════════
       C'était une carte de 880px flottant au centre d'un voile noir flouté :
       une boîte de dialogue posée SUR la vitrine, qu'on lisait comme une
       interruption. Or l'inscription n'est pas une interruption du parcours,
       c'en est la fin — le moment où le visiteur décide.

       C'est maintenant un écran entier, bord à bord : fond opaque, aucun
       rayon, aucune bordure, aucune ombre. La colonne de gauche porte la
       marque et la preuve sur toute la hauteur, celle de droite le
       formulaire. Rien ne rappelle qu'il y a une page derrière, donc rien ne
       distrait de la seule chose à faire.

       Le clic sur le fond ne ferme plus : sur un plein écran il n'y a pas de
       « fond », et fermer par mégarde au milieu d'une saisie coûterait le
       mot de passe déjà tapé. La croix reste, et elle est le seul chemin. */
    /* `auth-veil` et `modal-in` portent la TRANSITION D'ENTRÉE.
       `modal-in` était déjà posée ici et n'était définie NULLE PART : la
       classe existait, l'animation non. L'écran de connexion apparaissait
       donc d'un coup, sans transition - ce qui se lit comme un changement de
       page raté plutôt que comme un passage. */
    <div className="auth-veil fixed inset-0 z-[var(--tv-z-top)] overflow-y-auto bg-[var(--tv-bg)]">
      <div className="modal-in relative min-h-full">
        <button
          onClick={onClose}
          aria-label={t("auth.close")}
          className="absolute right-4 top-4 z-10 grid h-9 w-9 place-items-center rounded-lg text-slate-500 transition hover:bg-white/[.06] hover:text-white"
        >
          <Icon n="close" cls="h-4 w-4" />
        </button>

        <div className="grid min-h-screen md:grid-cols-2">
          {/* ── Colonne gauche : marque + confiance (masquée sur mobile) ── */}
          <div className="relative hidden overflow-hidden bg-[var(--tv-plate-1)] p-8 md:flex md:flex-col md:justify-between lg:p-12">
            <div className="pointer-events-none absolute -top-24 left-1/2 h-56 w-72 -translate-x-1/2 rounded-full bg-[rgb(var(--tv-accent-rgb)/0.05)] blur-3xl" />

            <div className="relative">
              <div className="flex items-center gap-2.5">
                <img
                  src={logoSrc}
                  alt=""
                  width={32}
                  height={32}
                  className="h-8 w-8 object-contain"
                />
                <span className="font-display text-[1.1rem] font-bold leading-none tracking-[-0.03em] text-white">
                  TradeVault
                </span>
              </div>

              <h2 className="mt-8 font-display text-2xl font-bold leading-tight tracking-[-0.02em] text-white">
                {mode === "login" ? t("auth.brandTitle.login") : t("auth.brandTitle.signup")}
              </h2>
              <p className="mt-3 text-sm leading-6 text-slate-400">{t("auth.brandSub")}</p>

              {/* QUATRE promesses DISTINCTES. Deux laissaient la colonne aux
               * trois quarts vide, et le regard filait vers le formulaire
               * sans les lire.
               * Toujours pas l'absence de carte ni l'annulation : elles
               * vivent dans le sous-titre du formulaire, à droite, là où la
               * décision se prend. Les répéter ici ne rassure pas deux fois,
               * ça dilue les arguments que cette colonne porte seule. */}
              <div className="mt-7 space-y-2.5">
                {[
                  t("auth.promise1"),
                  t("auth.promise2"),
                  t("auth.promise3"),
                  t("auth.promise4"),
                ].map((line) => (
                  <p
                    key={line}
                    className="flex items-start gap-2 text-[13px] leading-5 text-slate-300"
                  >
                    <span className="mt-[3px] grid h-4 w-4 shrink-0 place-items-center rounded-full bg-[rgb(var(--tv-accent-rgb)/0.14)] text-[var(--tv-highlight)]">
                      <Icon n="check" cls="h-2.5 w-2.5" />
                    </span>
                    {line}
                  </p>
                ))}
              </div>
            </div>

            {/* Trustpilot - preuve sociale.
                REMONTÉ DU BAS. Le bandeau cookies est `fixed` en bas à
                gauche : il se posait exactement sur ce bloc, et les deux se
                touchaient. Un pavé de marge basse dégage la hauteur du
                bandeau, cookies acceptés ou non - on ne peut pas savoir
                lequel des deux sera affiché, donc on réserve la place. */}
            <div className="relative mt-8 mb-[72px]">
              <a
                href={TRUSTPILOT_URL}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2.5 rounded-full border border-white/[.08] bg-white/[.03] py-1.5 pl-2 pr-3.5 transition hover:border-[#00b67a]/40 hover:bg-white/[.05]"
              >
                <span className="flex gap-0.5">
                  {[0, 1, 2, 3, 4].map((i) => (
                    <span
                      key={i}
                      className="grid h-4 w-4 place-items-center rounded-[2px] bg-[#00b67a]"
                    >
                      <Icon n="star" cls="h-2.5 w-2.5 text-white fill-white" />
                    </span>
                  ))}
                </span>
                <span className="text-xs font-semibold text-slate-300">
                  {t("auth.trustpilot")} <span className="text-white font-bold">Trustpilot</span>
                </span>
              </a>
            </div>
          </div>

          {/* ── Colonne droite : formulaire ──
              CENTRÉ, ET BORNÉ. Sur un plein écran, un formulaire qui suit la
              largeur de sa colonne s'étire à 700px sur un moniteur large : des
              champs de cette largeur se lisent mal et se remplissent encore
              moins bien. Il garde donc sa mesure (`max-w-[420px]`) et se pose
              au centre de la colonne — c'est la colonne qui grandit, pas les
              champs. */}
          <div className="relative flex items-center justify-center p-6 sm:p-8 lg:p-12">
            <div className="w-full max-w-[420px]">
              {/* Logo mobile */}
              <div className="flex items-center gap-2.5 md:hidden mb-6">
                <img
                  src={logoSrc}
                  alt=""
                  width={28}
                  height={28}
                  className="h-7 w-7 object-contain"
                />
                <span className="font-display text-[1.05rem] font-bold leading-none tracking-[-0.03em] text-white">
                  TradeVault
                </span>
              </div>

              {plan && (
                <div className="inline-flex items-center gap-1.5 rounded-full border border-[rgb(var(--tv-accent-rgb)/0.45)] bg-[rgb(var(--tv-accent-rgb)/0.1)] px-2.5 py-1 text-[11px] font-semibold text-[var(--tv-highlight)]">
                  <Icon n="sparkle" cls="h-3 w-3" />
                  {plan}
                </div>
              )}
              <h2 className="mt-3 font-display text-[1.4rem] font-bold tracking-[-0.02em] text-white">
                {mode === "login" ? t("auth.title.login") : t("auth.title.signup")}
              </h2>
              <p className="mt-1 text-sm text-slate-400">
                {mode === "login" ? t("auth.sub.login") : t("auth.sub.signup")}
              </p>

              {/* SSO Google */}
              <div className="mt-6">
                <button
                  onClick={oauth}
                  disabled={loading}
                  className="flex w-full items-center justify-center gap-2.5 rounded-xl border border-white/[.1] bg-white/[.05] py-3 text-sm font-semibold text-slate-100 transition hover:border-white/25 hover:bg-white/[.09] disabled:opacity-60"
                >
                  <svg className="h-[18px] w-[18px] shrink-0" viewBox="0 0 24 24">
                    <path
                      fill="#4285F4"
                      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 01-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                    />
                  </svg>
                  {t("auth.google")}
                </button>
              </div>

              <div className="my-5 flex items-center gap-3">
                <div className="h-px flex-1 bg-white/[.07]" />
                <span className="text-[11px] uppercase tracking-wider text-slate-600">
                  {t("auth.orEmail")}
                </span>
                <div className="h-px flex-1 bg-white/[.07]" />
              </div>

              {error && (
                <div className="mb-3 rounded-lg border border-red-500/20 bg-red-500/10 px-3.5 py-2.5 text-[13px] text-red-400">
                  {error}
                </div>
              )}
              {info && (
                <div className="mb-3 rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-3.5 py-2.5 text-[13px] text-emerald-400">
                  {info}
                </div>
              )}

              <form onSubmit={submit} className="space-y-3">
                {mode === "signup" && (
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-slate-400">
                      {t("auth.name")}
                    </label>
                    <input
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      autoComplete="name"
                      placeholder={t("auth.namePlaceholder")}
                      className={field}
                    />
                  </div>
                )}
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-400">
                    {t("auth.email")}
                  </label>
                  <input
                    required
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    autoComplete="email"
                    placeholder={t("auth.emailPlaceholder")}
                    className={field}
                  />
                </div>
                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <label className="text-xs font-medium text-slate-400">
                      {t("auth.password")}
                    </label>
                    {mode === "login" && (
                      <button
                        type="button"
                        onClick={forgot}
                        className="text-[11px] text-slate-500 hover:text-[var(--tv-highlight)] transition"
                      >
                        {t("auth.forgot")}
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      required
                      type={show ? "text" : "password"}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      autoComplete={mode === "signup" ? "new-password" : "current-password"}
                      minLength={6}
                      placeholder={t("auth.passwordPlaceholder")}
                      className={`${field} pr-10`}
                    />
                    <button
                      type="button"
                      onClick={() => setShow((s) => !s)}
                      aria-label={show ? t("auth.hidePassword") : t("auth.showPassword")}
                      className="absolute right-2 top-1/2 -translate-y-1/2 grid h-7 w-7 place-items-center rounded-md text-slate-500 hover:text-slate-300 transition"
                    >
                      <Icon n="eye" cls="h-4 w-4" />
                    </button>
                  </div>
                </div>
                <LiquidCta
                  type="submit"
                  variant="primary"
                  arrow={!loading}
                  disabled={loading}
                  className="mt-1 w-full disabled:cursor-wait"
                >
                  {loading
                    ? t("auth.submitting")
                    : mode === "login"
                      ? t("auth.submit.login")
                      : t("auth.submit.signup")}
                </LiquidCta>
              </form>

              <p className="mt-5 text-center text-[13px] text-slate-500">
                {mode === "login" ? t("auth.switch.toSignup") : t("auth.switch.toLogin")}{" "}
                <button
                  onClick={toggleMode}
                  className="font-semibold text-[var(--tv-highlight)] hover:brightness-125 transition"
                >
                  {mode === "login" ? t("auth.switchCta.signup") : t("auth.switchCta.login")}
                </button>
              </p>

              <p className="mt-4 text-center text-[11px] leading-4 text-slate-600">
                {t("auth.legal.prefix")}{" "}
                <a href="/terms" className="underline hover:text-slate-400">
                  {t("auth.legal.terms")}
                </a>{" "}
                {t("auth.legal.and")}{" "}
                <a href="/privacy" className="underline hover:text-slate-400">
                  {t("auth.legal.privacy")}
                </a>
                .
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
