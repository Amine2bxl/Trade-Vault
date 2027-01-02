"use client";

// Lock Toggle — beUI (https://beui.dev) by Saurabh (starc007). MIT License.
import {
  AnimatePresence,
  animate,
  motion,
  useReducedMotion,
  type HTMLMotionProps,
  type Transition,
} from "motion/react";
import {
  useLayoutEffect,
  useRef,
  useState,
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useEffect,
  useId,
} from "react";
import { cn } from "@/shared/ui/cn";
import { pressSound, tapSound, useSound } from "./beui-sound";

export * from "./beui-sound";

// Shared motion tokens. Easing curves mirror the CSS custom properties in
// globals.css; springs are the canonical physics used across components.
// Strong custom variants - defaults like `ease-in`/`ease-out` feel weak.

export const EASE_OUT = [0.16, 1, 0.3, 1] as const;
/** Accelerating curve for things that fall (a dropped ball, a toppled block). Not for UI entrances. */
export const EASE_IN = [0.55, 0, 1, 0.45] as const;
export const EASE_IN_OUT = [0.77, 0, 0.175, 1] as const;
export const EASE_DRAWER = [0.32, 0.72, 0, 1] as const;

/** CSS string form of EASE_OUT for inline style transitions. */
export const EASE_OUT_CSS = "cubic-bezier(0.16, 1, 0.3, 1)";

/** Press feedback on buttons and other tappable surfaces. */
export const SPRING_PRESS = {
  type: "spring",
  stiffness: 500,
  damping: 30,
  mass: 0.6,
} as const;

/** Content swaps - label/icon slots trading places inside a control. */
export const SPRING_SWAP = {
  type: "spring",
  stiffness: 460,
  damping: 30,
  mass: 0.55,
} as const;

/** Overlay panel entrances - modals and sheets summoned by pointer. */
export const SPRING_PANEL = {
  type: "spring",
  stiffness: 420,
  damping: 40,
  mass: 0.5,
} as const;

/** Shared-layout glides - pills, indicators and panels morphing between positions. */
export const SPRING_LAYOUT = {
  type: "spring",
  stiffness: 360,
  damping: 32,
  mass: 0.6,
} as const;

/** Cursor-follow physics for decorative mouse tracking (magnetic, tilt, dock). */
export const SPRING_MOUSE = {
  stiffness: 200,
  damping: 15,
  mass: 0.3,
} as const;

/** Dragged handles and fills (sliders) - critically damped `useSpring` config,
 * so the value follows the pointer butterily and never rebounds off an end. */
export const SPRING_GLIDE = {
  stiffness: 700,
  damping: 50,
  mass: 0.5,
} as const;

/** Shared-surface morphs: a trigger growing into its panel and back on one
 * weighted spring, so opening and closing travel the same path. */
export const SPRING_MORPH = {
  type: "spring",
  duration: 0.5,
  bounce: 0.22,
} as const;

export interface TextMorphProps {
  /** The text to show. Changing it morphs from the previous string. */
  children: string;
  /** Classes merged onto the root element. */
  className?: string;
}

type Glyph = { id: number; char: string };

type Morph = {
  text: string;
  glyphs: Glyph[];
  nextId: number;
  /** For each new glyph, the kept neighbour it travels in with. */
  enterAnchor: Map<number, number>;
  /** For each leaving glyph, the kept neighbour it rides out with. */
  leaveAnchor: Map<number, number>;
  /** Arrival order of new glyphs, left to right. */
  enterOrder: Map<number, number>;
  /** Departure order of leaving glyphs, last letter first. */
  leaveOrder: Map<number, number>;
};

// Letters arrive one at a time and spring up into place. This spring is a
// little looser than SPRING_SWAP on purpose: a small settle on each letter is
// what makes the sequence read as letters landing rather than a fade.
const SPRING_LETTER = { type: "spring", stiffness: 520, damping: 22, mass: 0.6 } as const;
const STAGGER_IN = 0.035;
// Leaving letters go faster than new ones arrive, so the exit never holds up the entry.
const STAGGER_OUT = 0.02;
const RISE = 8;
const FADE_IN = { duration: 0.16, ease: EASE_OUT } as const;
const FADE_OUT = { duration: 0.12, ease: EASE_OUT } as const;

/** Index pairs (old, new) of the longest common subsequence of two lists. */
function lcsPairs(a: string[], b: string[]): [number, number][] {
  const cols = b.length + 1;
  const table = new Uint16Array((a.length + 1) * cols);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i * cols + j] =
        a[i] === b[j]
          ? table[(i + 1) * cols + j + 1] + 1
          : Math.max(table[(i + 1) * cols + j], table[i * cols + j + 1]);
    }
  }
  const pairs: [number, number][] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      pairs.push([i, j]);
      i++;
      j++;
    } else if (table[(i + 1) * cols + j] >= table[i * cols + j + 1]) i++;
    else j++;
  }
  return pairs;
}

/** The nearest id in `ids` that is kept, searching one way first and then the other. */
function nearestKept(index: number, ids: number[], kept: Set<number>, forwardFirst: boolean) {
  const scan = (step: number) => {
    for (let k = index + step; k >= 0 && k < ids.length; k += step) {
      if (kept.has(ids[k])) return ids[k];
    }
    return undefined;
  };
  return forwardFirst ? (scan(1) ?? scan(-1)) : (scan(-1) ?? scan(1));
}

function firstMorph(text: string): Morph {
  const glyphs = Array.from(text, (char, id) => ({ id, char }));
  return {
    text,
    glyphs,
    nextId: glyphs.length,
    enterAnchor: new Map(),
    leaveAnchor: new Map(),
    enterOrder: new Map(),
    leaveOrder: new Map(),
  };
}

/**
 * Pairs the old glyphs with the new string by their longest common
 * subsequence: paired glyphs keep their id (and their element), the rest
 * leave or arrive, each tied to the nearest glyph that stays.
 */
function nextMorph(previous: Morph, text: string): Morph {
  const chars = Array.from(text);
  const pairs = lcsPairs(
    previous.glyphs.map((glyph) => glyph.char),
    chars,
  );
  const reuse = new Map(pairs.map(([o, n]) => [n, previous.glyphs[o].id]));
  let nextId = previous.nextId;
  const glyphs = chars.map((char, index) => ({ id: reuse.get(index) ?? nextId++, char }));

  const kept = new Set(reuse.values());
  const oldIds = previous.glyphs.map((glyph) => glyph.id);
  const newIds = glyphs.map((glyph) => glyph.id);
  const leaveAnchor = new Map<number, number>();
  oldIds.forEach((id, index) => {
    if (kept.has(id)) return;
    const anchor = nearestKept(index, oldIds, kept, true);
    if (anchor !== undefined) leaveAnchor.set(id, anchor);
  });
  const enterAnchor = new Map<number, number>();
  newIds.forEach((id, index) => {
    if (kept.has(id)) return;
    const anchor = nearestKept(index, newIds, kept, false);
    if (anchor !== undefined) enterAnchor.set(id, anchor);
  });
  const enterOrder = new Map(newIds.filter((id) => !kept.has(id)).map((id, order) => [id, order]));
  const leaveOrder = new Map(
    oldIds
      .filter((id) => !kept.has(id))
      .reverse()
      .map((id, order) => [id, order]),
  );
  return { text, glyphs, nextId, enterAnchor, leaveAnchor, enterOrder, leaveOrder };
}

/** The x a glyph is drawn at right now, mid-slide included. */
function drawnX(el: HTMLElement) {
  const transform = getComputedStyle(el).transform;
  return transform && transform !== "none" ? new DOMMatrixReadOnly(transform).m41 : 0;
}

/**
 * Morphs one string into another. Letters the two strings share (paired by
 * their longest common subsequence) glide on a spring from where they are
 * drawn to their new place. Letters that leave ride along with their nearest
 * neighbour that stays while they shrink and fade; new letters grow in from
 * where theirs came from; the box springs to the new width. A change mid-morph
 * retargets every spring from where it is.
 */
export function TextMorph({ children: text, className }: TextMorphProps) {
  const reduce = Boolean(useReducedMotion());
  const [morph, setMorph] = useState(() => firstMorph(text));
  // Derive the next morph during render, so the new glyphs and their ids
  // land in the same commit as the text.
  let current = morph;
  if (morph.text !== text) {
    current = nextMorph(morph, text);
    setMorph(current);
  }

  const rootRef = useRef<HTMLSpanElement>(null);
  const nodes = useRef(new Map<number, HTMLSpanElement>());
  // Each glyph's layout x inside the root from the last commit, transforms excluded.
  const layout = useRef(new Map<number, number>());
  const [width, setWidth] = useState<number>();

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const origin = root.getBoundingClientRect().left;
    const next = new Map<number, number>();
    for (const glyph of current.glyphs) {
      const el = nodes.current.get(glyph.id);
      if (el) next.set(glyph.id, el.getBoundingClientRect().left - origin - drawnX(el));
    }
    const before = layout.current;
    layout.current = next;
    setWidth(root.offsetWidth);
    if (reduce || before.size === 0) return;

    const travel = (id: number) => {
      const from = before.get(id);
      const to = next.get(id);
      return from === undefined || to === undefined ? 0 : to - from;
    };

    for (const glyph of current.glyphs) {
      const el = nodes.current.get(glyph.id);
      if (!el) continue;
      if (before.has(glyph.id)) {
        // Kept: jump back to where it is drawn, then spring to the new place.
        const from = drawnX(el) - travel(glyph.id);
        if (Math.abs(from) > 0.5) animate(el, { x: [from, 0] }, SPRING_LAYOUT);
      } else {
        // New: start where its anchor came from and travel in with it.
        const anchor = current.enterAnchor.get(glyph.id);
        const from = anchor === undefined ? 0 : -travel(anchor);
        if (Math.abs(from) > 0.5) animate(el, { x: [from, 0] }, SPRING_LAYOUT);
      }
    }
    // Leaving: popLayout has pinned them where they were; ride the anchor out.
    for (const [id, anchor] of current.leaveAnchor) {
      const el = nodes.current.get(id);
      const shift = travel(anchor);
      if (el && Math.abs(shift) > 0.5) animate(el, { x: drawnX(el) + shift }, SPRING_LAYOUT);
    }
  }, [current, reduce]);

  return (
    <motion.span
      initial={false}
      animate={width === undefined ? undefined : { width }}
      transition={reduce ? { duration: 0 } : SPRING_SWAP}
      className={cn("inline-block whitespace-pre", className)}
    >
      <span className="sr-only">{text}</span>
      <span ref={rootRef} aria-hidden="true" className="relative inline-flex whitespace-pre">
        {/* `custom` hands the latest morph to leaving letters too, so each
            one knows its place in the departure order. */}
        <AnimatePresence initial={false} mode="popLayout" custom={current}>
          {current.glyphs.map((glyph) => (
            <motion.span
              key={glyph.id}
              ref={(node: HTMLSpanElement | null) => {
                if (node) nodes.current.set(glyph.id, node);
                else nodes.current.delete(glyph.id);
              }}
              className="inline-block"
              custom={current}
              variants={{
                // Each new letter springs up from just below, on its own beat.
                enter: { opacity: 0, y: reduce ? 0 : RISE },
                shown: (morph: Morph) => {
                  const delay = reduce ? 0 : (morph.enterOrder.get(glyph.id) ?? 0) * STAGGER_IN;
                  return {
                    opacity: 1,
                    y: 0,
                    transition: { y: { ...SPRING_LETTER, delay }, opacity: { ...FADE_IN, delay } },
                  };
                },
                // Leaving letters drop back down the way new ones rise, last letter first.
                gone: (morph: Morph) => {
                  const delay = reduce ? 0 : (morph.leaveOrder.get(glyph.id) ?? 0) * STAGGER_OUT;
                  return {
                    opacity: 0,
                    y: reduce ? 0 : RISE,
                    transition: { y: { ...SPRING_LETTER, delay }, opacity: { ...FADE_OUT, delay } },
                  };
                },
              }}
              initial="enter"
              animate="shown"
              exit="gone"
            >
              {glyph.char}
            </motion.span>
          ))}
        </AnimatePresence>
      </span>
    </motion.span>
  );
}

/**
 * A component's messages. Plain strings with `{name}` placeholders, so a
 * dictionary stays JSON-serializable and can be passed from a server layout.
 * There are no plural forms: write messages that read correctly for any count.
 */
export type Messages = Record<string, string>;

/** A language file: component namespace → any subset of that component's messages. */
export type LocaleMessages = Record<string, Partial<Messages>>;

type LocaleContextValue = {
  locale?: string;
  messages: LocaleMessages;
};

const NO_MESSAGES: LocaleMessages = {};

const LocaleContext = createContext<LocaleContextValue>({ messages: NO_MESSAGES });

/** Without a locale, digits stay plain so server and client render the same text. */
export function formatNumber(value: number, locale?: string) {
  return locale ? new Intl.NumberFormat(locale).format(value) : String(value);
}

export interface LocaleProviderProps {
  /** BCP 47 tag, e.g. `de`, `pt-BR`. Drives `Intl` number formatting. */
  locale: string;
  /**
   * Component namespace → translated strings. Missing keys fall back to English.
   * Pass a stable object (a module constant, imported JSON or a memoized value):
   * a new object each render gives every translated component a new `t`.
   */
  messages?: LocaleMessages;
  children: ReactNode;
}

export function LocaleProvider({ locale, messages = NO_MESSAGES, children }: LocaleProviderProps) {
  const value = useMemo(() => ({ locale, messages }), [locale, messages]);
  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

export function useLocale(): { locale?: string } {
  return { locale: useContext(LocaleContext).locale };
}

/**
 * Resolves a component's strings: `labels` prop, then the provider's
 * messages for `namespace`, then the component's English `defaults`.
 * Numbers passed as values are formatted for the provider's locale.
 */
export function useMessages<T extends Messages>(
  namespace: string,
  defaults: T,
  labels?: Partial<T>,
) {
  const { locale, messages } = useContext(LocaleContext);
  const provided = messages[namespace];
  // Inline `labels={{ … }}` is a new object every render. Keying it by content
  // keeps `t` one identity until a label changes, so effects and memos that
  // depend on `t` don't re-run per render, and render-time reads never lag.
  const labelsKey = labels ? JSON.stringify(labels) : "";
  const stableLabels = useMemo(
    () => (labelsKey ? (JSON.parse(labelsKey) as Partial<T>) : undefined),
    [labelsKey],
  );

  return useCallback(
    (key: keyof T & string, values?: Record<string, string | number>) => {
      const template = stableLabels?.[key] ?? provided?.[key] ?? defaults[key];
      if (!values) return template;
      return template.replace(/\{(\w+)\}/g, (match, name: string) => {
        const value = values[name];
        if (value === undefined) return match;
        return typeof value === "number" ? formatNumber(value, locale) : value;
      });
    },
    [defaults, stableLabels, locale, provided],
  );
}

// beui.dev/micro-interactions/lock-toggle

export const lockToggleMessages = {
  lock: "Lock",
  locked: "Locked",
  unlocked: "Unlocked",
};

export type LockToggleMessages = typeof lockToggleMessages;

export interface LockToggleProps extends Omit<HTMLMotionProps<"button">, "children" | "onChange"> {
  /** Whether the padlock is locked, for controlled use. */
  locked?: boolean;
  /** Whether it starts locked when uncontrolled. Default: true */
  defaultLocked?: boolean;
  /** Called with the next state when the padlock is toggled. */
  onLockedChange?: (locked: boolean) => void;
  /** Show Locked / Unlocked next to the padlock. */
  showLabel?: boolean;
  /** Override any built-in string, e.g. for translation. */
  labels?: Partial<LockToggleMessages>;
  /** Play a low press on lock and a light tap on unlock. Off by default; a `SoundProvider` can mute it app-wide. */
  sound?: boolean;
}

// How far the shackle lifts clear of the body, how far it swings open on
// its right leg, and how far it overshoots when it drops home.
const LIFT = -3.5;
const SWING = -34;
const SEAT = 1;
// Locking: swing back over the body, drop in past home, settle.
const CLOSE: Transition = { duration: 0.5, ease: EASE_OUT, times: [0, 0.42, 0.7, 1] };
// Unlocking: a short press down, pop up, then swing open.
const OPEN: Transition = { duration: 0.46, ease: EASE_OUT, times: [0, 0.14, 0.42, 1] };
// The body knocks down as the shackle seats.
const KNOCK: Transition = { duration: 0.5, ease: EASE_OUT, times: [0, 0.62, 0.78, 1] };
const TWIST = { duration: 0.34, ease: EASE_IN_OUT } as const;
const FILL = { duration: 0.2, ease: EASE_OUT } as const;
// The body fills once the shackle has seated, and the key turns after.
const FILL_DELAY = 0.3;
const TWIST_DELAY = 0.34;

const KEYHOLE = (
  <>
    <circle cx="12" cy="15.25" r="1.5" stroke="none" />
    <path d="M12 15.25v2.5" strokeWidth={1.6} />
  </>
);

/**
 * A padlock toggle. Locking swings the shackle back over the body and drops
 * it in with a knock, then the body fills solid around a cut-out keyhole and
 * the key turns. Unlocking turns the key back, drains the fill, and pops the
 * shackle up and open, while the label morphs between Locked and Unlocked.
 */
export function LockToggle({
  locked: lockedProp,
  defaultLocked = true,
  onLockedChange,
  showLabel = true,
  labels,
  sound = false,
  className,
  onClick,
  ...rest
}: LockToggleProps) {
  const t = useMessages("LockToggle", lockToggleMessages, labels);
  const reduce = Boolean(useReducedMotion());
  const [internal, setInternal] = useState(defaultLocked);
  const locked = lockedProp ?? internal;
  const playLock = useSound(pressSound, { enabled: sound });
  const playUnlock = useSound(tapSound, { enabled: sound });
  const mask = `lock-keyhole-${useId().replace(/:/g, "")}`;

  const instant = { duration: 0 };
  const shackle = reduce
    ? { y: 0, rotate: locked ? 0 : SWING }
    : locked
      ? { y: [LIFT, LIFT, SEAT, 0], rotate: [SWING, 0, 0, 0] }
      : { y: [0, 0.75, LIFT, LIFT], rotate: [0, 0, 0, SWING] };
  const body = reduce || !locked ? { y: 0 } : { y: [0, 0, 0.75, 0] };
  // The key turns a quarter and back: clockwise to lock, back to open.
  const twist = reduce ? { rotate: 0 } : { rotate: [0, locked ? 90 : -90, 0] };
  const twistTransition = reduce ? instant : { ...TWIST, delay: locked ? TWIST_DELAY : 0 };
  const fill = locked ? 1 : 0;
  const fillTransition = { ...FILL, delay: locked && !reduce ? FILL_DELAY : 0 };
  // Origins are fractions of each shape's own box (motion owns
  // transform-origin on SVG). The keyhole spans y 13.75 to 17.75 and turns
  // about its round head at 15.25.
  const keyholeOrigin = { transformBox: "fill-box", originX: 0.5, originY: 0.375 } as const;

  return (
    <motion.button
      type="button"
      aria-pressed={locked}
      aria-label={t("lock")}
      whileTap={reduce ? undefined : { scale: 0.95 }}
      transition={SPRING_PRESS}
      onClick={(event) => {
        onClick?.(event);
        if (event.defaultPrevented) return;
        const next = !locked;
        if (next) playLock();
        else playUnlock();
        if (lockedProp === undefined) setInternal(next);
        onLockedChange?.(next);
      }}
      className={cn(
        "inline-flex h-9 items-center rounded-full border text-sm font-medium transition-colors duration-200",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
        "disabled:pointer-events-none disabled:opacity-50",
        showLabel ? "pr-2 pl-2.5" : "w-9 justify-center",
        locked
          ? "border-primary/30 bg-primary/10 text-primary"
          : "border-border text-muted-foreground hover:bg-muted/60 hover:text-foreground",
        className,
      )}
      {...rest}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className="size-4 shrink-0 overflow-visible"
      >
        <defs>
          {/* The keyhole, cut out of the solid body, turning with the key. */}
          <mask id={mask} maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24">
            <rect width="24" height="24" fill="white" stroke="none" />
            <motion.g
              fill="black"
              stroke="black"
              style={keyholeOrigin}
              initial={false}
              animate={twist}
              transition={twistTransition}
            >
              {KEYHOLE}
            </motion.g>
          </mask>
        </defs>
        <motion.path
          d="M8 11V7a4 4 0 0 1 8 0v4"
          // Hinged on the right leg, where it meets the body.
          style={{ transformBox: "fill-box", originX: 1, originY: 1 }}
          initial={false}
          animate={shackle}
          transition={reduce ? instant : locked ? CLOSE : OPEN}
        />
        <motion.g initial={false} animate={body} transition={reduce ? instant : KNOCK}>
          <motion.rect
            x="4.5"
            y="11"
            width="15"
            height="10"
            rx="2"
            fill="currentColor"
            stroke="none"
            mask={`url(#${mask})`}
            initial={false}
            animate={{ fillOpacity: fill }}
            transition={fillTransition}
          />
          <rect x="4.5" y="11" width="15" height="10" rx="2" />
          {/* The keyhole drawn in ink while the body is open. */}
          <motion.g
            fill="currentColor"
            stroke="currentColor"
            style={keyholeOrigin}
            initial={false}
            animate={{ ...twist, opacity: 1 - fill }}
            transition={{ rotate: twistTransition, opacity: fillTransition }}
          >
            {KEYHOLE}
          </motion.g>
        </motion.g>
      </svg>
      {showLabel ? (
        // The button's name stays "Lock"; the state is aria-pressed.
        <span aria-hidden="true" className="px-1.5">
          <TextMorph>{locked ? t("locked") : t("unlocked")}</TextMorph>
        </span>
      ) : null}
    </motion.button>
  );
}

export default LockToggle;
