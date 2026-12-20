/**
 * Qui retient l'intro LUNEA à l'écran.
 *
 * L'intro est UN écran unique, monté une fois à la racine (`LuneaIntro`). Les
 * portes de chargement de l'application (`LoadingScreen`) ne dessinent plus
 * rien d'elles-mêmes : elles « tiennent » l'intro tant qu'elles sont montées.
 * C'est ce qui supprime les à-coups : le voile pré-hydratation, la vérification
 * du compte et le chargement de l'onboarding se succèdent sous le même symbole,
 * qui ne se démonte jamais entre deux étapes.
 *
 * Module minuscule et sans dépendance : `LoadingScreen` l'importe sans tirer
 * le moteur WebGL.
 */

export interface LuneaIntroSnapshot {
  /** Nombre de portes de chargement actuellement montées. */
  holds: number;
  /** Message de la dernière porte, annoncé aux lecteurs d'écran. */
  message: string;
}

const SERVER: LuneaIntroSnapshot = { holds: 0, message: "" };
let snapshot: LuneaIntroSnapshot = SERVER;
const listeners = new Set<() => void>();

const emit = () => {
  for (const listener of listeners) listener();
};

/** Retient l'intro ; la fonction retournée la relâche (idempotente). */
export function holdLuneaIntro(message: string): () => void {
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

export function subscribeLuneaIntro(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const getLuneaIntroSnapshot = (): LuneaIntroSnapshot => snapshot;
export const getLuneaIntroServerSnapshot = (): LuneaIntroSnapshot => SERVER;
