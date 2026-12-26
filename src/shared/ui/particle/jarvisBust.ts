import type { BustMode } from "./ParticleAgent";

/** Les quatre états d'activité de Jarvis (repos, écoute, réflexion, parole). */
export type JarvisOrbState = "idle" | "listening" | "thinking" | "speaking";

/** Le geste du buste pour chaque état de Jarvis — partagé entre la petite
    orbe (`JarvisOrb`) et la scène de la page Jarvis, pour que les deux disent
    la même chose. Fichier à part : un module de composant React n'exporte
    que des composants (rafraîchissement à chaud). */
export const JARVIS_BUST_MODE: Record<JarvisOrbState, BustMode> = {
  idle: "breathing",
  listening: "listening",
  thinking: "thinking",
  speaking: "speaking",
};
