import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Page } from "../types";
import { PAGE_META } from "./navigation";
import { useT } from "../i18n/LanguageContext";
import "./navFlight.css";

/**
 * LE VOL D'ÉPINGLE — une « fenêtre » qui se referme vers son nouveau logement.
 *
 * Comme une fenêtre macOS qui se range dans le Dock : la tuile de la page
 * quitte sa place, se contracte en cloche et disparaît dans sa destination
 * (l'icône du dock quand on épingle, l'onglet de l'espace ou « Plus » quand on
 * dépingl). Pendant le vol, le libellé se décode en glyphes blancs — le même
 * brouillage que la réponse de Jarvis (`TypedAnswer`) — puis se recompose en
 * s'assemblant, de gauche à droite, jusqu'au vrai nom.
 *
 * Trois garde-fous : `prefers-reduced-motion` ne joue aucun vol (le dock
 * change, simplement) ; la tuile est un portail `pointer-events: none`, elle
 * n'intercepte aucun clic ; l'animation est en `transform` + `opacité` et se
 * retire d'elle-même à la fin (`onDone`).
 */

/** Durée du vol, partagée avec `TopNavDock` (impulsion d'arrivée). */
export const NAV_FLIGHT_MS = 460;
const DURATION = NAV_FLIGHT_MS;
/** Même longueur que le décodage de Jarvis : 20 avancées par seconde. */
const TICK_MS = 50;
const LETTERS = "abcdefghijklmnopqrstuvwxyz";
const DIGITS = "0123456789";

function hash(seed: number): number {
  let x = seed | 0;
  x = Math.imul(x ^ (x >>> 15), 0x2c1b3c6d);
  x = Math.imul(x ^ (x >>> 12), 0x297a2d39);
  return (x ^ (x >>> 15)) >>> 0;
}

/** Brouille une part `amount` (0..1) des lettres et chiffres d'un libellé. */
function scramble(text: string, amount: number, seed: number): string {
  let out = "";
  let i = 0;
  for (const ch of text) {
    i += 1;
    const h = hash(seed * 131 + i);
    if (h % 1000 >= amount * 1000) {
      out += ch;
    } else if (ch >= "0" && ch <= "9") {
      out += DIGITS[h % 10];
    } else if (/\p{L}/u.test(ch)) {
      const c = LETTERS[h % 26];
      out += ch === ch.toLowerCase() ? c : c.toUpperCase();
    } else {
      out += ch;
    }
  }
  return out;
}

export interface NavFlightProps {
  page: Page;
  /** `pin` : un onglet rejoint le dock. `unpin` : une icône du dock rejoint ses onglets. */
  dir: "pin" | "unpin";
  from: DOMRect;
  to: DOMRect;
  onDone: () => void;
}

export default function NavFlight({ page, dir, from, to, onDone }: NavFlightProps) {
  const { t } = useT();
  const meta = PAGE_META[page];
  const Icon = meta.icon;
  const label = t(meta.labelKey);
  const ref = useRef<HTMLDivElement>(null);
  const doneRef = useRef(false);
  const [tick, setTick] = useState(0);

  // Le libellé se décode puis se recompose pendant le vol ; à 0,85 du trajet
  // il est entièrement posé.
  useEffect(() => {
    const id = window.setInterval(() => setTick((n) => n + 1), TICK_MS);
    window.setTimeout(() => window.clearInterval(id), DURATION);
    return () => window.clearInterval(id);
  }, []);

  const progress = Math.min(1, (tick * TICK_MS) / DURATION);
  const amount = Math.max(0, 1 - progress / 0.85);
  const glyphs = useMemo(
    () => (amount > 0 ? scramble(label, amount, tick * 977 + 13) : label),
    [amount, label, tick],
  );

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const box = el.getBoundingClientRect();
    const dx = to.left + to.width / 2 - (box.left + box.width / 2);
    const dy = to.top + to.height / 2 - (box.top + box.height / 2);
    const s = Math.max(0.14, Math.min(1, to.width / Math.max(1, box.width)));
    // La cloche : la tuile part franchement, retombe un peu, puis se range.
    const lift = dir === "pin" ? -18 : 14;
    const anim = el.animate(
      [
        { transform: "translate3d(0, 0, 0) scale(1, 1)", opacity: 1, offset: 0 },
        {
          transform: `translate3d(${dx * 0.55}px, ${dy * 0.55 + lift}px) scale(${(1 + s) * 0.42}, ${(1 + s) * 0.48})`,
          opacity: 0.96,
          offset: 0.55,
        },
        {
          transform: `translate3d(${dx}px, ${dy}px) scale(${s}, ${s})`,
          opacity: 0.2,
          offset: 1,
        },
      ],
      { duration: DURATION, easing: "cubic-bezier(0.33, 1, 0.68, 1)", fill: "forwards" },
    );
    const finish = () => {
      if (doneRef.current) return;
      doneRef.current = true;
      onDone();
    };
    anim.addEventListener("finish", finish);
    // Filet de sécurité : un onglet caché peut geler l'animation.
    const guard = window.setTimeout(finish, DURATION + 400);
    return () => {
      window.clearTimeout(guard);
      anim.cancel();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (typeof document === "undefined") return null;
  return createPortal(
    <div
      ref={ref}
      className="nav-flight"
      style={{ left: from.left, top: from.top, minWidth: from.width }}
      aria-hidden="true"
    >
      <Icon className="nav-flight-icon" width={14} height={14} strokeWidth={1.9} />
      <span className="nav-flight-glyph">{glyphs}</span>
    </div>,
    document.body,
  );
}
