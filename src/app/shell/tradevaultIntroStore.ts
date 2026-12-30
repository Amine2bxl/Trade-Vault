/**
 * Qui retient l'intro TradeVault à l'écran.
 *
 * L'intro est UN écran unique, monté une fois à la racine (`TradeVaultIntro`). Les
 * portes de chargement de l'application (`LoadingScreen`) ne dessinent plus
 * rien d'elles-mêmes : elles « tiennent » l'intro tant qu'elles sont montées.
 * C'est ce qui supprime les à-coups : le voile pré-hydratation, la vérification
 * du compte et le chargement de l'onboarding se succèdent sous le même symbole,
 * qui ne se démonte jamais entre deux étapes.
 *
 * Module minuscule et sans dépendance : `LoadingScreen` l'importe sans tirer
 * le moteur WebGL.
 */

export interface TradeVaultIntroSnapshot {
  /** Nombre de portes de chargement actuellement montées. */
  holds: number;
  /** Message de la dernière porte, annoncé aux lecteurs d'écran. */
  message: string;
}

const SERVER: TradeVaultIntroSnapshot = { holds: 0, message: "" };
let snapshot: TradeVaultIntroSnapshot = SERVER;
const listeners = new Set<() => void>();

const emit = () => {
  for (const listener of listeners) listener();
};

/** Retient l'intro ; la fonction retournée la relâche (idempotente). */
export function holdTradeVaultIntro(message: string): () => void {
  snapshot = { holds: snapshot.holds + 1, message };
  emit();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    snapshot = { ...snapshot, holds: Math.max(0, snapshot.holds - 1) };
    emit();
  };
}

export function subscribeTradeVaultIntro(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const getTradeVaultIntroSnapshot = (): TradeVaultIntroSnapshot => snapshot;
export const getTradeVaultIntroServerSnapshot = (): TradeVaultIntroSnapshot => SERVER;

/* ── QUAND L'INTRO PEUT PARTIR ───────────────────────────────────────────
   La première entrée de l'onglet garde la mise en scène entière : présence
   minimale, puis le symbole construit (ou l'attente plafonnée). Une fois vue
   dans cet onglet, l'intro ne retient plus rien : elle part dès que
   l'application est prête - même image, aucune seconde imposée (D-028). */

/** Présence minimale, depuis l'apparition : le symbole a le temps de se construire. */
export const INTRO_MIN_VISIBLE_MS = 1700;
/** Au-delà, on entre même si le rendu 3D n'a jamais signalé la fin de sa construction. */
export const INTRO_MAX_WAIT_FOR_BUILD_MS = 4200;

const SEEN_KEY = "tv:intro-seen";

export function introCanLeave(s: {
  /** Plus aucune porte de chargement, plus de voile de session. */
  free: boolean;
  elapsedMs: number;
  built: boolean;
  /** L'intro a déjà été jouée en entier dans cet onglet. */
  seen: boolean;
}): boolean {
  if (!s.free) return false;
  if (s.seen) return true;
  return (
    s.elapsedMs >= INTRO_MIN_VISIBLE_MS && (s.built || s.elapsedMs >= INTRO_MAX_WAIT_FOR_BUILD_MS)
  );
}

export function introSeenThisTab(): boolean {
  try {
    return sessionStorage.getItem(SEEN_KEY) === "1";
  } catch {
    return false;
  }
}

export function markIntroSeen(): void {
  try {
    sessionStorage.setItem(SEEN_KEY, "1");
  } catch {
    /* stockage indisponible : l'intro rejouera sa mise en scène, rien de plus */
  }
}
