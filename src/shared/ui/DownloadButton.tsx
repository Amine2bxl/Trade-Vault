import { useEffect, useRef, useState } from "react";
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useMotionValueEvent,
  useReducedMotion,
  useSpring,
  useTransform,
} from "motion/react";
import { Check, Download } from "@/shared/ui/icons";
import { TextMorph } from "@/components/ui/beui-lock-toggle";
import { cn } from "./cn";
import "./download-button.css";

/**
 * LE BOUTON DE TÉLÉCHARGEMENT - le bouton entier sert de barre de progression.
 *
 * Pendant le téléchargement, la couleur balaie la pilule de gauche à droite
 * avec un bord avant lumineux et des rayures qui défilent. Le libellé et
 * l'icône passent de l'encre au blanc exactement là où le remplissage passe :
 * le contenu est dessiné deux fois, la copie du dessus est découpée à la
 * progression (`clip-path`). Le pourcentage vit dans une case fixe, le libellé
 * ne bouge pas pendant qu'il compte. À la fin, la pilule se replie en pastille
 * ronde où une coche éclot, puis se rouvre pendant que la couleur se vide.
 *
 * La progression suit les appels réels à `report(0..1)`. Sans `onDownload`,
 * le remplissage tourne seul, comme une démonstration. En mouvement réduit,
 * rien ne défile, le remplissage suit la valeur sans ressort et le repli n'a
 * pas de ressort.
 */
export interface DownloadButtonLabels {
  download: string;
  downloading: string;
  downloaded: string;
  progress: string;
}

const DEFAULT_LABELS: DownloadButtonLabels = {
  download: "Download",
  downloading: "Downloading",
  downloaded: "Downloaded",
  progress: "Download progress",
};

type Phase = "idle" | "working" | "done";

const clamp01 = (n: number) => Math.max(0, Math.min(1, Number.isFinite(n) ? n : 0));

export interface DownloadButtonProps {
  /** Lance le téléchargement. Appeler `report(0..1)` fait avancer le remplissage. Une promesse rejetée remet le bouton sur « Download ». */
  onDownload?: (report: (progress: number) => void) => unknown;
  labels?: Partial<DownloadButtonLabels>;
  className?: string;
}

export function DownloadButton({ onDownload, labels, className }: DownloadButtonProps) {
  const text = { ...DEFAULT_LABELS, ...labels };
  const reduce = useReducedMotion() ?? false;
  const [phase, setPhase] = useState<Phase>("idle");
  const [pct, setPct] = useState(0);
  const aliveRef = useRef(true);

  // La cible rapportée par le code, lissée par un ressort pour un balayage
  // régulier même quand les rapports arrivent par à-coups.
  const raw = useMotionValue(0);
  const spring = useSpring(raw, { stiffness: 170, damping: 26, mass: 0.5 });
  const progress = reduce ? raw : spring;
  useMotionValueEvent(progress, "change", (v) => setPct(Math.round(clamp01(v) * 100)));
  const fillWidth = useTransform(progress, (v) => `${clamp01(v) * 100}%`);
  const clip = useTransform(progress, (v) => `inset(0 ${Math.max(0, 1 - clamp01(v)) * 100}% 0 0)`);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  // À la fin : la pastille tient un instant, puis le bouton se rouvre pendant
  // que la couleur se vide (la largeur revient à zéro en même temps).
  useEffect(() => {
    if (phase !== "done") return;
    const t = setTimeout(() => {
      raw.set(0);
      setPct(0);
      setPhase("idle");
    }, 1400);
    return () => clearTimeout(t);
  }, [phase, raw]);

  const run = async () => {
    if (phase !== "idle") return;
    setPhase("working");
    setPct(0);
    raw.set(0);
    try {
      if (onDownload) {
        await onDownload((p) => raw.set(clamp01(p)));
      } else {
        // Démonstration sans téléchargement réel.
        for (let step = 1; step <= 10; step++) {
          await new Promise((r) => setTimeout(r, 140));
          raw.set(step / 10);
        }
      }
      if (!aliveRef.current) return;
      raw.set(1);
      setPhase("done");
    } catch {
      if (!aliveRef.current) return;
      raw.set(0);
      setPct(0);
      setPhase("idle");
    }
  };

  const working = phase === "working";
  const done = phase === "done";
  const content = (
    <span className="tv-dl-layer">
      <motion.span
        className="tv-dl-icon"
        animate={working && !reduce ? { y: [-1.5, 2.5, -1.5] } : { y: 0 }}
        transition={
          working && !reduce
            ? { duration: 0.9, repeat: Infinity, ease: "easeInOut" }
            : { duration: 0.18 }
        }
        aria-hidden
      >
        <Download className="h-3.5 w-3.5" />
      </motion.span>
      <span className="tv-dl-text">
        <TextMorph>{working ? text.downloading : text.download}</TextMorph>
      </span>
      {working && (
        <span className="tv-dl-pct tv-figure" aria-hidden>
          {pct}%
        </span>
      )}
    </span>
  );

  return (
    <motion.button
      type="button"
      layout
      onClick={run}
      whileTap={reduce ? undefined : { scale: 0.95 }}
      data-phase={phase}
      aria-busy={working || undefined}
      aria-label={done ? text.downloaded : undefined}
      className={cn("tv-dl", className)}
      transition={
        reduce
          ? { duration: 0.16, ease: "linear" }
          : { type: "spring", stiffness: 420, damping: 34, mass: 0.7 }
      }
    >
      <span className="tv-dl-track" aria-hidden>
        {phase !== "idle" && (
          <motion.span className="tv-dl-fill" style={{ width: fillWidth }}>
            <span className="tv-dl-stripes" />
            <span className="tv-dl-edge" />
          </motion.span>
        )}
      </span>

      <AnimatePresence initial={false} mode="popLayout">
        {done ? (
          <motion.span
            key="badge"
            className="tv-dl-badge"
            initial={reduce ? { opacity: 0 } : { scale: 0.5, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={reduce ? { opacity: 0 } : { scale: 0.5, opacity: 0 }}
            transition={
              reduce
                ? { duration: 0.14 }
                : { type: "spring", stiffness: 520, damping: 22, mass: 0.6 }
            }
            aria-hidden
          >
            <Check className="h-4 w-4" strokeWidth={2.75} />
          </motion.span>
        ) : (
          <motion.span
            key="content"
            className="tv-dl-content"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.12 }}
          >
            {content}
            <motion.span
              className="tv-dl-layer tv-dl-layer-on"
              style={{ clipPath: clip }}
              aria-hidden
            >
              <motion.span
                className="tv-dl-icon"
                animate={working && !reduce ? { y: [-1.5, 2.5, -1.5] } : { y: 0 }}
                transition={
                  working && !reduce
                    ? { duration: 0.9, repeat: Infinity, ease: "easeInOut" }
                    : { duration: 0.18 }
                }
              >
                <Download className="h-3.5 w-3.5" />
              </motion.span>
              <span className="tv-dl-text">
                <TextMorph>{working ? text.downloading : text.download}</TextMorph>
              </span>
              {working && (
                <span className="tv-dl-pct tv-figure" aria-hidden>
                  {pct}%
                </span>
              )}
            </motion.span>
          </motion.span>
        )}
      </AnimatePresence>

      {working && (
        <span
          role="progressbar"
          aria-label={text.progress}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
          className="sr-only"
        />
      )}
      <span aria-live="polite" className="sr-only">
        {done ? text.downloaded : ""}
      </span>
    </motion.button>
  );
}

export default DownloadButton;
