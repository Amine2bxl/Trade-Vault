import { useLayoutEffect, useRef } from "react";
import { ArrowUp, AudioLines, Mic, Square } from "@/shared/ui/icons";
import { VoiceMound } from "@/shared/ui/particle/VoiceMound";
import { useT } from "@/app/i18n/LanguageContext";
import { cn } from "@/shared/ui/cn";

/**
 * LE CHAMP DE DISCUSSION.
 *
 * ══ CE QU'IL REMPLACE ══
 *
 * `MorphingInput` : un `<input>` d'UNE SEULE LIGNE, précédé d'un bouton qui
 * faisait tourner un placeholder animé lettre par lettre, en anglais codé en
 * dur, avec une animation `rotateX` + `blur` sur chaque caractère.
 *
 * Trois choses ne vont pas là-dedans, et elles se voient toutes à l'usage :
 *
 *   • UNE SEULE LIGNE. On écrit à un coach « j'ai pris trois trades hier
 *     après une perte, j'ai augmenté la taille et je ne comprends pas
 *     pourquoi » : dans un champ d'une ligne, on ne relit jamais ce qu'on
 *     vient d'écrire. Le champ grandit maintenant avec le texte, jusqu'à huit
 *     lignes, puis défile.
 *   • ENTRÉE ENVOYAIT, ET RIEN NE PERMETTAIT D'ALLER À LA LIGNE. Maj+Entrée
 *     le fait ; c'est la convention de tous les assistants, et l'indication
 *     est écrite sous le champ.
 *   • LE BOUTON QUI FAIT TOURNER LE PLACEHOLDER. Une cible de 40px, à gauche
 *     du champ, dont l'unique effet est de changer un texte gris que
 *     l'utilisateur va effacer en tapant. Il occupait la place du micro.
 *
 * ══ CE QUI EST GARDÉ ══
 *
 * Le micro — la dictée est le vrai raccourci d'un journal de trading, on parle
 * plus vite qu'on ne tape après une séance — et l'envoi, qui ne s'allume que
 * lorsqu'il y a quelque chose à envoyer.
 *
 * ══ CE QUI EST AJOUTÉ ══
 *
 * La CONVERSATION VOCALE (`onVoice`) : dicter remplit le champ ; parler à
 * Jarvis enchaîne question, réponse dite et écoute suivante, mains libres.
 * Deux gestes différents, deux boutons : la dictée reste pour qui veut relire.
 *
 * ══ LA DICTÉE EN GRAINS (D-024) ══
 *
 * Pendant la dictée, le champ cède la place à `VoiceMound` : la voix soulève
 * un monticule de points et chaque mot entendu en sort pour se poser dans le
 * champ. Au relâchement, le texte rejoint le champ, où il se relit et se
 * corrige avant l'envoi.
 */
export default function Composer({
  value,
  onChange,
  onSubmit,
  disabled,
  listening,
  onMic,
  micAvailable,
  onVoice,
  heard = "",
  closing = false,
}: {
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  disabled?: boolean;
  listening?: boolean;
  onMic?: () => void;
  micAvailable?: boolean;
  /** Ouvre la conversation vocale. Absent : navigateur sans reconnaissance. */
  onVoice?: () => void;
  /** Ce que la dictée en cours a entendu (provisoire puis final). */
  heard?: string;
  /** Micro coupé, texte final en route. */
  closing?: boolean;
}) {
  const { t } = useT();
  const ref = useRef<HTMLTextAreaElement | null>(null);

  /* LA HAUTEUR SUIT LE TEXTE.
     `useLayoutEffect` et non `useEffect` : la mesure doit tomber avant la
     peinture, sinon le champ affiche une frame à l'ancienne hauteur et le
     texte « saute » à chaque retour à la ligne. On remet `auto` avant de lire
     `scrollHeight`, sinon la hauteur ne redescend jamais quand on efface. */
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 8 * 24)}px`;
  }, [value]);

  const pret = !disabled && value.trim().length > 0;

  return (
    <div>
      <div
        /* Le compositeur s'allume quand on écrit : liseré d'accent et halo
           discret, pour que le champ se lise comme l'endroit où tout commence. */
        className="jarvis-composer flex items-end gap-1.5"
      >
        {micAvailable && onMic && (
          <button
            type="button"
            onClick={onMic}
            aria-label={listening ? t("jarvis.dictation.stop") : t("common.voiceInput")}
            aria-pressed={!!listening}
            disabled={closing}
            className={cn(
              "jarvis-composer-action grid shrink-0 place-items-center rounded-full transition-colors",
              listening
                ? "bg-white/[0.1] text-white"
                : "text-slate-400 hover:bg-white/[0.07] hover:text-white",
            )}
          >
            {listening ? (
              <Square className="h-3.5 w-3.5 fill-current" />
            ) : (
              <Mic className="h-4 w-4" />
            )}
          </button>
        )}

        {listening ? (
          <VoiceMound
            transcript={heard}
            closing={closing}
            label={t("jarvis.dictation.listening")}
          />
        ) : (
          <textarea
            ref={ref}
            rows={1}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => {
              // Entrée envoie ; Maj+Entrée va à la ligne. La composition IME
              // (japonais, chinois) valide aussi avec Entrée : envoyer pendant
              // qu'elle est en cours couperait le mot en train d'être composé.
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                if (pret) onSubmit();
              }
            }}
            disabled={disabled}
            placeholder={t("jarvis.composerPlaceholder")}
            aria-label={t("assistant.title")}
            title={`${t("jarvis.reassure")} ${t("jarvis.composerHint")}`}
            className="jarvis-composer-input min-h-8 min-w-0 flex-1 resize-none bg-transparent px-1.5 py-1 leading-6 text-white outline-none placeholder:text-slate-500 disabled:opacity-50"
          />
        )}

        {/* CHAMP VIDE : LA VOIX PREND LA PLACE DE L'ENVOI. Un bouton
            « envoyer » grisé ne sert à rien tant qu'il n'y a rien à envoyer ;
            à sa place, la conversation vocale — dès qu'on tape, l'envoi
            revient. Un seul bouton d'action à droite, jamais deux. */}
        {listening ? null : !pret && onVoice ? (
          <button
            type="button"
            onClick={onVoice}
            disabled={disabled}
            aria-label={t("jarvis.voice.start")}
            title={t("jarvis.voice.start")}
            className="jarvis-composer-action tv-accent-fill grid shrink-0 place-items-center rounded-full active:scale-95 disabled:opacity-50"
          >
            <AudioLines className="h-4 w-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => pret && onSubmit()}
            disabled={!pret}
            aria-label={t("jarvis.send")}
            className={cn(
              "jarvis-composer-action grid shrink-0 place-items-center rounded-full transition-colors",
              pret
                ? "tv-accent-fill jarvis-send-ready active:scale-95"
                : "cursor-not-allowed bg-white/[0.05] text-slate-600",
            )}
          >
            <ArrowUp className="h-4 w-4" strokeWidth={2.5} />
          </button>
        )}
      </div>
    </div>
  );
}
