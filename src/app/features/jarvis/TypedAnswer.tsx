import { useEffect, useRef, useState } from "react";
import MarkdownAnswer from "@/app/components/MarkdownAnswer";

/**
 * TypedAnswer — la réponse de Jarvis S'ÉCRIT sous les yeux du trader.
 *
 * Le serveur rend la réponse d'un bloc, une fois la réflexion terminée. La
 * poser d'un coup donnait un échange « question → pavé » : un formulaire, pas
 * une conversation. Ici le texte se dévoile mot à mot, au rythme d'une
 * écriture rapide, et le Markdown se met en forme au fil de l'eau.
 *
 * L'ÉCRITURE CODÉE : les derniers mots arrivés se « décodent » — leurs
 * lettres et leurs chiffres défilent un instant en glyphes au hasard, puis
 * se posent, sous un curseur de terminal. Seuls les lettres et les chiffres
 * changent : la ponctuation et le Markdown restent intacts, la mise en forme
 * ne saute pas.
 *
 * Trois garde-fous :
 *  • la durée est BORNÉE (≈ 0,5 s à 2,6 s selon la longueur) — un long rapport
 *    ne doit pas faire attendre dix secondes ce qui est déjà là ;
 *  • le bouton fixe sous le fil l'affiche en entier, tout de suite ;
 *  • `prefers-reduced-motion` : aucune animation, le texte arrive entier.
 */

/** 20 avancées par seconde : l'œil lit une écriture fluide, et chaque avancée
 *  re-analyse le Markdown — à 30 par seconde, c'était du temps de rendu perdu. */
const TICK_MS = 50;
/** Rythme d'une écriture rapide qu'on voit se décoder, borné des deux côtés :
 *  une phrase ne passe pas en un éclair, un rapport n'attend pas trois
 *  secondes. */
const MS_PER_TOKEN = 20;
const MIN_MS = 500;
const MAX_MS = 2600;

/** Découpe en jetons « mot + espaces » : le texte avance par mots entiers,
 *  jamais au milieu d'un mot ni d'une balise Markdown ouverte à moitié. */
function tokensOf(text: string): string[] {
  return text.match(/\S+\s*/g) ?? [text];
}

/** Ferme un gras resté ouvert pendant l'écriture : `**Win r` s'afficherait
 *  sinon avec ses astérisques bruts. */
function balance(partial: string): string {
  const bold = (partial.match(/\*\*/g) ?? []).length;
  return bold % 2 === 1 ? `${partial}**` : partial;
}

/* ── Le décodage ── */
const LETTERS = "abcdefghijklmnopqrstuvwxyz";
const DIGITS = "0123456789";

/** Hachage entier : le même tic donne les mêmes glyphes, un double rendu ne
 *  fait pas scintiller le texte. */
function hash(seed: number): number {
  let x = seed | 0;
  x = Math.imul(x ^ (x >>> 15), 0x2c1b3c6d);
  x = Math.imul(x ^ (x >>> 12), 0x297a2d39);
  return (x ^ (x >>> 15)) >>> 0;
}

/** Brouille une part `amount` (0..1) des lettres et chiffres d'un mot. */
function scramble(token: string, amount: number, seed: number): string {
  let out = "";
  let i = 0;
  for (const ch of token) {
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

function reducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export default function TypedAnswer({
  content,
  onProgress,
  onDone,
}: {
  content: string;
  /** Appelé à chaque avancée — sert à garder le fil collé en bas. */
  onProgress?: () => void;
  onDone?: () => void;
}) {
  const tokens = useRef(tokensOf(content));
  // Durée cible bornée → nombre de jetons par tic, fixé à l'arrivée.
  const perTick = useRef(
    Math.max(
      1,
      Math.ceil(
        tokens.current.length /
          (Math.min(MAX_MS, Math.max(MIN_MS, tokens.current.length * MS_PER_TOKEN)) / TICK_MS),
      ),
    ),
  );
  const [shown, setShown] = useState(() => (reducedMotion() ? tokens.current.length : 0));
  const doneRef = useRef(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    const all = tokens.current;
    if (shown >= all.length) return;
    const step = perTick.current;
    timerRef.current = window.setInterval(() => {
      setShown((n) => Math.min(all.length, n + step));
    }, TICK_MS);
    return () => {
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    onProgress?.();
    if (shown >= tokens.current.length && !doneRef.current) {
      doneRef.current = true;
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
      onDone?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown]);

  const typing = shown < tokens.current.length;
  let text = content;
  if (typing) {
    // Les mots des deux derniers tics se décodent : le plus récent est
    // presque entièrement brouillé, le plus ancien presque posé.
    const all = tokens.current;
    const span = Math.max(3, perTick.current * 2);
    const cut = Math.max(0, shown - span);
    const fresh = all.slice(cut, shown).map((token, k) => {
      const age = shown - 1 - (cut + k);
      return scramble(token, 0.9 * (1 - age / span), shown * 977 + cut + k);
    });
    text = balance(all.slice(0, cut).join("") + fresh.join(""));
  }

  return (
    <div className={typing ? "jarvis-typing" : undefined} aria-busy={typing}>
      <MarkdownAnswer content={text} />
    </div>
  );
}
