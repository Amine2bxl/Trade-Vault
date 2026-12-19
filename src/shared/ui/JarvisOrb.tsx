import { lazy, Suspense } from "react";
import { cn } from "./cn";
import { StaticBust } from "./particle/StaticBust";
import type { BustMode } from "./particle/ParticleAgent";

export type JarvisOrbState = "idle" | "listening" | "thinking" | "speaking";

/**
 * JARVIS — LE BONHOMME EN PARTICULES.
 *
 * L'ancienne orbe CSS est remplacée par le buste en particules (le même
 * personnage que la carte des erreurs). Le composant garde son contrat
 * (`state`, `size`, `className`, `label`) : tous les appels existants
 * (barre, chat, conversation, en-tête) affichent désormais le personnage,
 * et son mode suit automatiquement l'activité de Jarvis.
 *
 * Chargé en `lazy` : le shader WebGL ne part pas dans le paquet initial. Le
 * `Suspense` et l'absence de WebGL retombent sur `StaticBust` (même buste en
 * points SVG), donc jamais d'écran vide.
 */
const ParticleAgent = lazy(() => import("./particle/ParticleAgent"));

const STATE_MODE: Record<JarvisOrbState, BustMode> = {
  idle: "breathing",
  listening: "listening",
  thinking: "thinking",
  speaking: "speaking",
};

export function JarvisOrb({
  state = "idle",
  size = 40,
  className,
  label,
}: {
  state?: JarvisOrbState;
  size?: number;
  className?: string;
  /** Nom accessible — sinon le personnage est décoratif. */
  label?: string;
}) {
  return (
    <span
      className={cn("inline-block shrink-0 overflow-hidden align-middle", className)}
      style={{ width: size, height: size }}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <Suspense fallback={<StaticBust className="h-full w-full" />}>
        <ParticleAgent
          state={STATE_MODE[state]}
          auto={false}
          followCursor={false}
          className="h-full w-full"
        />
      </Suspense>
    </span>
  );
}
