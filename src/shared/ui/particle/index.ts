/**
 * MODULES EN PARTICULES — la DA de `ParticleAgent` portée sur d'autres formes.
 *
 *   • `ParticleGlobe`        la Terre en poudre, arcs néon entre villes ;
 *   • `ParticleEquityCurve`  une courbe d'equity en grains, drawdown en rouge ;
 *   • `ParticleAnalytics`    des colonnes en solides de poussière, éclairage du buste.
 *
 * Le socle commun (`runtime.ts`) tient le contexte WebGL, la boucle et le
 * respect de `prefers-reduced-motion`. La spécification complète de la DA est
 * dans `docs/design/PARTICLE_DA.md`.
 */

export { ParticleGlobe } from "./ParticleGlobe";
export type {
  ParticleGlobeCity,
  ParticleGlobeFocus,
  ParticleGlobeLink,
  ParticleGlobeProps,
} from "./ParticleGlobe";
export { ParticleEquityCurve } from "./ParticleEquityCurve";
export type { ParticleEquityCurveProps } from "./ParticleEquityCurve";
export { ParticleAnalytics } from "./ParticleAnalytics";
export type { ParticleAnalyticsProps } from "./ParticleAnalytics";
