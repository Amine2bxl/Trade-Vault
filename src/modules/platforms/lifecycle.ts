import { closedAtOf, positionFigures } from "./snapshot";
import type { PositionSnapshot } from "./types";

/**
 * LE CYCLE DE VIE D'UNE POSITION, tel que deux relevés successifs le prouvent.
 *
 * Pur et déterministe : la même suite de relevés donne toujours la même suite
 * d'événements, ce qui rend la file de l'extension rejouable après un
 * redémarrage du service worker ou un rechargement de la page.
 *
 *   detected          première fois qu'on voit cette position
 *   opened            vue ouverte dès le premier relevé
 *   scaled_in         une entrée de plus sur la même position
 *   partially_closed  une sortie partielle, la position reste ouverte
 *   stops_updated     stop ou objectif courant déplacé
 *   closed            la position est revenue à plat
 *   edited            position déjà close, modifiée sur la plateforme
 *   deleted           position supprimée sur la plateforme
 *   reversed          clôture et ouverture inverse au même instant, même séance
 */
export type LifecycleKind =
  | "detected"
  | "opened"
  | "scaled_in"
  | "partially_closed"
  | "stops_updated"
  | "closed"
  | "edited"
  | "deleted"
  | "reversed";

/** Les champs d'exécution dont un changement constitue une modification. */
function executionFingerprint(s: PositionSnapshot): string {
  return JSON.stringify([
    s.status,
    s.symbol,
    s.contract ?? null,
    s.direction,
    s.legs.map((l) => [l.side, l.quantity, l.price, l.at]),
    s.netPnl ?? null,
    s.grossPnl ?? null,
    s.fees ?? null,
    s.initialStopLoss ?? null,
    s.currentStopLoss ?? null,
    s.initialTakeProfit ?? null,
    s.currentTakeProfit ?? null,
    s.mae ?? null,
    s.mfe ?? null,
  ]);
}

/** Deux relevés décrivent-ils la même chose ? (sans révision ni horloges) */
export function sameExecution(a: PositionSnapshot, b: PositionSnapshot): boolean {
  return executionFingerprint(a) === executionFingerprint(b);
}

/**
 * Les événements que le passage de `prev` à `next` établit. Un relevé de
 * révision inférieure ou égale ne prouve rien : aucun événement.
 */
export function diffPosition(
  prev: PositionSnapshot | null,
  next: PositionSnapshot,
): LifecycleKind[] {
  if (prev && next.revision <= prev.revision) return [];
  if (next.status === "deleted") return prev?.status === "deleted" ? [] : prev ? ["deleted"] : [];
  if (!prev) return next.status === "open" ? ["detected", "opened"] : ["detected", "closed"];
  if (prev.status !== "open") return sameExecution(prev, next) ? [] : ["edited"];

  const before = positionFigures(prev.direction, prev.legs);
  const after = positionFigures(next.direction, next.legs);
  const events: LifecycleKind[] = [];
  if (after.entryQuantity > before.entryQuantity) events.push("scaled_in");
  if (next.status === "closed") {
    events.push("closed");
    return events;
  }
  if (after.exitQuantity > before.exitQuantity) events.push("partially_closed");
  if (
    (prev.currentStopLoss ?? null) !== (next.currentStopLoss ?? null) ||
    (prev.currentTakeProfit ?? null) !== (next.currentTakeProfit ?? null)
  ) {
    events.push("stops_updated");
  }
  return events;
}

/**
 * Les positions de la séance qui ont DISPARU de la liste complète que la
 * plateforme affiche : supprimées à la source. Seules les positions déjà
 * connues comme closes comptent — une position ouverte absente d'une liste
 * d'historique est simplement encore ouverte.
 */
export function missingFromSession(
  known: readonly PositionSnapshot[],
  sessionId: string,
  listedExternalIds: ReadonlySet<string>,
): PositionSnapshot[] {
  return known.filter(
    (s) =>
      s.sessionId === sessionId && s.status === "closed" && !listedExternalIds.has(s.externalId),
  );
}

/**
 * Retournement : une position se ferme et une position INVERSE de la même
 * séance s'ouvre au même instant rejoué. La plateforme en fait deux trades ;
 * l'événement le dit, pour que l'interface ne montre pas deux trades isolés.
 */
export function isReversal(closed: PositionSnapshot, opened: PositionSnapshot): boolean {
  const closedAt = closedAtOf(closed);
  return (
    closedAt !== null &&
    closed.sessionId === opened.sessionId &&
    closed.externalId !== opened.externalId &&
    closed.direction !== opened.direction &&
    Date.parse(opened.legs[0].at) === Date.parse(closedAt)
  );
}

/** Écart maximal, en temps REJOUÉ, entre l'événement et la capture. */
export const CAPTURE_MAX_REPLAY_DRIFT_MS = 60_000;

/**
 * Faut-il capturer le graphique MAINTENANT ? Seulement si l'image montrera
 * l'état du marché à l'événement : position vue à son ouverture (ou à sa
 * clôture), et horloge du rejeu encore à moins d'une minute rejouée de
 * l'exécution. Une position découverte déjà close, ou un rejeu qui a avancé,
 * ne donne pas de capture — mieux vaut aucune image qu'une image fausse.
 */
export function capturesFor(
  events: readonly LifecycleKind[],
  next: PositionSnapshot,
): ("entry" | "exit")[] {
  const near = (at: string) =>
    next.replayAt == null ||
    Math.abs(Date.parse(next.replayAt) - Date.parse(at)) <= CAPTURE_MAX_REPLAY_DRIFT_MS;
  const out: ("entry" | "exit")[] = [];
  if (events.includes("opened") && near(next.legs[0].at)) out.push("entry");
  const closedAt = closedAtOf(next);
  if (events.includes("closed") && !events.includes("detected") && closedAt && near(closedAt)) {
    out.push("exit");
  }
  return out;
}
