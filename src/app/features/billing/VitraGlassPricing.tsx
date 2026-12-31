/**
 * TABLE TARIFAIRE EN VERRE - adapté de Vitra (21st.dev / Code and Chill).
 *
 * Repris pour la page Tarifs : deux offres posées sur une photo sombre que le
 * verre déforme, avec inclinaison au curseur, reflet, prix qui roule et bouton
 * à ondulation. Recoloré en noir / blanc / argent (identité TradeVault), sans
 * abonnement mensuel / annuel : TradeVault vend un mensuel et une licence.
 * Le prix, les textes et l'action viennent du catalogue (`domain/plans`).
 */
import {
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { motion, useMotionValue, useReducedMotion, useSpring } from "motion/react";
import { ArrowRight, Check } from "@/shared/ui/iconsPublic";
import { cn } from "@/shared/ui/cn";
import "./vitra-pricing.css";

export type GlassOfferState = "buy" | "owned" | "included";

export interface GlassOffer {
  id: string;
  name: string;
  badge: string;
  /** Montant dans la devise de la page (9, 49…). */
  price: number;
  /** Symbole affiché à côté du prix (« € »). */
  currency: string;
  priceNote: string;
  features: string[];
  trust?: string;
  popular?: boolean;
  state?: GlassOfferState;
  ownedLabel?: string;
  ctaLabel: string;
  onChoose?: () => void;
  manageLabel?: string;
  onManage?: () => void;
}

export interface VitraGlassPricingProps {
  offers: GlassOffer[];
  label: string;
  lang: "fr" | "en";
  /** Photo derrière les cartes. */
  image?: string;
  /** Déforme la photo à travers le verre (Chromium). */
  water?: boolean;
  /** Inclinaison max en degrés au survol. 0 la coupe. */
  tilt?: number;
  busy?: boolean;
  className?: string;
}

const EASE = [0.16, 1, 0.3, 1] as const;
const DIGITS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"];
const DEFAULT_IMAGE = "/branding/pricing-backdrop.webp";

function useFinePointer() {
  const [fine, setFine] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(hover: hover) and (pointer: fine)");
    setFine(mq.matches);
    const on = () => setFine(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return fine;
}

/* ───────────────────────── prix qui roule ───────────────────────── */

function PriceRoll({
  value,
  currency,
  lang,
  live,
}: {
  value: number;
  currency: string;
  lang: "fr" | "en";
  live: boolean;
}) {
  const decimals = Number.isInteger(value) ? 0 : 2;
  const template = value.toFixed(decimals);
  const chars = (live ? value : 0).toFixed(decimals).padStart(template.length, "0").split("");
  let wheel = 0;
  const symbol = <span>{currency}</span>;
  const digits = (
    <span className="vtp-price" aria-hidden="true">
      {chars.map((c, i) => {
        if (c === ".") return <span key={i}>.</span>;
        const delay = 0.06 * wheel++;
        return (
          <span key={i} className="vtp-odo">
            <span
              className="vtp-odo-col"
              style={{
                transform: `translateY(${-Number(c) * 10}%)`,
                transitionDelay: `${delay}s`,
              }}
            >
              {DIGITS.map((n) => (
                <span key={n}>{n}</span>
              ))}
            </span>
          </span>
        );
      })}
    </span>
  );
  return (
    <span className="vtp-price-wrap">
      {lang === "fr" ? (
        <>
          {digits}
          {symbol}
        </>
      ) : (
        <>
          {symbol}
          {digits}
        </>
      )}
    </span>
  );
}

/* ───────────────────────── bouton ───────────────────────── */

type Phase = "idle" | "busy";
type Ripple = { id: number; x: number; y: number; to: number };

function CtaButton({
  label,
  name,
  fine,
  reduce,
  disabled,
  index,
  onConfirm,
}: {
  label: string;
  name: string;
  fine: boolean;
  reduce: boolean;
  disabled?: boolean;
  index: number;
  onConfirm?: () => void;
}) {
  const body = useRef<HTMLSpanElement>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [pressed, setPressed] = useState(false);
  const [ripples, setRipples] = useState<Ripple[]>([]);
  const lx = useSpring(0, { stiffness: 220, damping: 26 });
  const ly = useSpring(0, { stiffness: 220, damping: 26 });
  const timer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );

  const move = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (!fine || reduce) return;
    const r = e.currentTarget.getBoundingClientRect();
    lx.set(((e.clientX - r.left) / r.width - 0.5) * 10);
    ly.set(((e.clientY - r.top) / r.height - 0.5) * 6);
  };
  const release = () => {
    setPressed(false);
    lx.set(0);
    ly.set(0);
  };
  const down = (e: ReactPointerEvent<HTMLButtonElement>) => {
    setPressed(true);
    if (reduce || phase !== "idle" || disabled || !body.current) return;
    const r = body.current.getBoundingClientRect();
    setRipples((rs) => [
      ...rs,
      {
        id: e.timeStamp,
        x: e.clientX - r.left,
        y: e.clientY - r.top,
        to: (r.width / 40) * 2.4,
      },
    ]);
  };

  const text = (
    <>
      <span>{label}</span>
      <span>{label}</span>
    </>
  );

  return (
    <button
      type="button"
      className={cn("vtp-cta", phase === "busy" && "is-busy")}
      style={{ "--vtp-d": `${0.9 + index * 0.1}s` } as CSSProperties}
      aria-label={`${label} · ${name}`}
      aria-busy={phase === "busy"}
      aria-disabled={disabled || phase !== "idle"}
      onPointerMove={move}
      onPointerDown={down}
      onPointerUp={() => setPressed(false)}
      onPointerLeave={release}
      onPointerCancel={release}
      onClick={() => {
        if (phase !== "idle" || disabled || !onConfirm) return;
        setPhase("busy");
        timer.current = window.setTimeout(
          () => {
            onConfirm();
            setPhase("idle");
          },
          reduce ? 0 : 420,
        );
      }}
    >
      <motion.span
        ref={body}
        className="vtp-cta-body"
        aria-hidden="true"
        style={{ x: lx, y: ly }}
        animate={{ scale: pressed && !reduce ? 0.965 : 1 }}
        transition={
          pressed
            ? { duration: 0.18, ease: "easeOut" }
            : { type: "spring", stiffness: 420, damping: 20 }
        }
      >
        <span className="vtp-cta-fill" />
        <span className="vtp-cta-shine" />
        {ripples.map((r) => (
          <motion.span
            key={r.id}
            className="vtp-ripple"
            style={{ left: r.x, top: r.y }}
            initial={{ scale: 0, opacity: 0.5 }}
            animate={{ scale: r.to, opacity: 0 }}
            transition={{ duration: 0.85, ease: [0.25, 1, 0.5, 1] }}
            onAnimationComplete={() => setRipples((rs) => rs.filter((x) => x.id !== r.id))}
          />
        ))}
        <span className="vtp-labels vtp-labels-light">{text}</span>
        <span className="vtp-labels vtp-labels-dark">{text}</span>
        <span className="vtp-chip">
          <span className="vtp-chip-bg" />
          <span className="vtp-arrows">
            <ArrowRight size={14} strokeWidth={2} />
            <ArrowRight size={14} strokeWidth={2} />
          </span>
        </span>
        <span className="vtp-spin" />
      </motion.span>
    </button>
  );
}

/* ───────────────────────── carte ───────────────────────── */

function OfferCard({
  offer,
  index,
  lang,
  live,
  ready,
  fine,
  reduce,
  tilt,
  busy,
  filterId,
}: {
  offer: GlassOffer;
  index: number;
  lang: "fr" | "en";
  live: boolean;
  ready: boolean;
  fine: boolean;
  reduce: boolean;
  tilt: number;
  busy?: boolean;
  filterId: string | null;
}) {
  const rx = useSpring(0, { stiffness: 120, damping: 20 });
  const ry = useSpring(0, { stiffness: 120, damping: 20 });
  const gx = useSpring(0, { stiffness: 260, damping: 30 });
  const gy = useSpring(0, { stiffness: 260, damping: 30 });
  const [glare, setGlare] = useState(false);
  const canTilt = fine && !reduce && ready && tilt > 0;
  const state = offer.state ?? "buy";

  const move = (e: ReactPointerEvent<HTMLElement>) => {
    if (!canTilt) return;
    const r = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width;
    const py = (e.clientY - r.top) / r.height;
    ry.set((px - 0.5) * tilt);
    rx.set((0.5 - py) * tilt * 0.82);
    gx.set(e.clientX - r.left);
    gy.set(e.clientY - r.top);
    if (!glare) setGlare(true);
  };
  const leave = () => {
    rx.set(0);
    ry.set(0);
    setGlare(false);
  };
  const d = (s: number) => ({ "--vtp-d": `${s}s` }) as CSSProperties;

  return (
    <article
      className={cn("vtp-slot", offer.popular && "is-popular")}
      aria-labelledby={`${offer.id}-vtp-name`}
      onPointerMove={move}
      onPointerLeave={leave}
    >
      <div className="vtp-lift" style={d(0.25 + index * 0.12)}>
        <motion.div
          className="vtp-card"
          style={{
            rotateX: rx,
            rotateY: ry,
            transformPerspective: 1100,
            ...d(0.25 + index * 0.12),
            ...(filterId ? { backdropFilter: `url(#${filterId}) brightness(1.03)` } : undefined),
          }}
        >
          <div className="vtp-rim" aria-hidden="true">
            <i />
          </div>
          <div className="vtp-sheen" aria-hidden="true" />
          <motion.div
            className="vtp-glare"
            aria-hidden="true"
            style={{ x: gx, y: gy }}
            animate={{ opacity: glare ? 1 : 0 }}
            transition={{ duration: glare ? 0.45 : 0.7, ease: EASE }}
          />
          {!reduce && (
            <div className="vtp-sweep" aria-hidden="true" style={{ animationDelay: "0.5s" }} />
          )}

          <span className="vtp-badge" style={d(1.05)}>
            {offer.badge}
          </span>

          <header className="vtp-head">
            <h3 className="vtp-amount">
              <PriceRoll value={offer.price} currency={offer.currency} lang={lang} live={live} />
              <span className="vtp-sr">
                {offer.price} {offer.currency}
              </span>
            </h3>
            <p className="vtp-name" id={`${offer.id}-vtp-name`}>
              {offer.name}
              <span className="vtp-meta"> · {offer.priceNote}</span>
            </p>
          </header>

          <hr className="vtp-rule" />

          <ul className="vtp-feats">
            {offer.features.map((f) => (
              <li className="vtp-feat" key={f}>
                <span className="vtp-feat-ic" aria-hidden="true">
                  <Check size={12} strokeWidth={2.4} />
                </span>
                <span>{f}</span>
              </li>
            ))}
          </ul>

          {state === "buy" ? (
            <CtaButton
              label={offer.ctaLabel}
              name={offer.name}
              fine={fine}
              reduce={reduce}
              disabled={busy}
              index={index}
              onConfirm={offer.onChoose}
            />
          ) : (
            <div className="vtp-owned">
              <p className={cn("vtp-owned-label", state === "included" && "is-muted")}>
                {state === "owned" && <Check className="h-4 w-4 shrink-0" aria-hidden />}
                {offer.ownedLabel ?? ""}
              </p>
              {state === "owned" && offer.onManage && offer.manageLabel && (
                <button
                  type="button"
                  onClick={offer.onManage}
                  disabled={busy}
                  className="vtp-manage"
                >
                  {offer.manageLabel}
                </button>
              )}
            </div>
          )}
          {offer.trust && <p className="vtp-trust">{offer.trust}</p>}
        </motion.div>
      </div>
    </article>
  );
}

/* ───────────────────────── section ───────────────────────── */

export default function VitraGlassPricing({
  offers,
  label,
  lang,
  image = DEFAULT_IMAGE,
  water = true,
  tilt = 9,
  busy,
  className,
}: VitraGlassPricingProps) {
  /* La préférence n'est connue que du navigateur : appliquée APRÈS le montage,
     sinon le premier rendu contredit le HTML du serveur (erreur d'hydratation). */
  const prefersReduced = useReducedMotion() ?? false;
  const [reduce, setReduce] = useState(false);
  useEffect(() => setReduce(prefersReduced), [prefersReduced]);
  const fine = useFinePointer();
  const [live, setLive] = useState(false);
  const [ready, setReady] = useState(false);
  const filterId = `vtp-water-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const waterOn = water && fine && !reduce;

  useEffect(() => {
    if (reduce) {
      setLive(true);
      setReady(true);
      return;
    }
    const a = window.setTimeout(() => setLive(true), 450);
    const b = window.setTimeout(() => setReady(true), 1800);
    return () => {
      window.clearTimeout(a);
      window.clearTimeout(b);
    };
  }, [reduce]);

  // La photo penche à l'opposé du curseur, sous le verre.
  const px = useMotionValue(0);
  const py = useMotionValue(0);
  const sx = useSpring(px, { stiffness: 40, damping: 18 });
  const sy = useSpring(py, { stiffness: 40, damping: 18 });
  const lean = (e: ReactPointerEvent<HTMLElement>) => {
    if (!fine || reduce || !ready) return;
    const r = e.currentTarget.getBoundingClientRect();
    px.set(((e.clientX - r.left) / r.width - 0.5) * -28);
    py.set(((e.clientY - r.top) / r.height - 0.5) * -16);
  };

  return (
    <section
      className={cn("vtp-stage", reduce && "vtp-still", className)}
      aria-label={label}
      onPointerMove={lean}
    >
      <div className="vtp-photo" aria-hidden="true">
        <div className="vtp-drift">
          <motion.img
            className="vtp-photo-img"
            src={image}
            alt=""
            style={{ x: sx, y: sy }}
            draggable={false}
          />
        </div>
      </div>
      <div className="vtp-shade" aria-hidden="true" />

      {waterOn && (
        <svg className="vtp-defs" aria-hidden="true" width="0" height="0">
          <filter
            id={filterId}
            x="0"
            y="0"
            width="100%"
            height="100%"
            colorInterpolationFilters="sRGB"
          >
            <feTurbulence
              type="fractalNoise"
              baseFrequency="0.006 0.011"
              numOctaves={2}
              seed={7}
              result="n"
            />
            <feDisplacementMap
              in="SourceGraphic"
              in2="n"
              scale={38}
              xChannelSelector="R"
              yChannelSelector="G"
              result="d"
            />
            <feGaussianBlur in="d" stdDeviation={6} result="b" />
            <feColorMatrix in="b" type="saturate" values="0.15" />
          </filter>
        </svg>
      )}

      <div className="vtp-grid">
        {offers.map((offer, i) => (
          <OfferCard
            key={offer.id}
            offer={offer}
            index={i}
            lang={lang}
            live={live}
            ready={ready}
            fine={fine}
            reduce={reduce}
            tilt={tilt}
            busy={busy}
            filterId={waterOn ? filterId : null}
          />
        ))}
      </div>
      {/* Rappel à voix haute pour les lecteurs d'écran de l'action en cours. */}
      {busy && (
        <p className="vtp-sr" aria-live="polite">
          {label}…
        </p>
      )}
    </section>
  );
}
