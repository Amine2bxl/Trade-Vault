import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent, ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Search, X } from "@/shared/ui/icons";
import { cn } from "./cn";
import "./expanding-search.css";

export interface ExpandingSearchItem {
  id: string;
  title: string;
  /** Une courte ligne sous le titre (type, page, détail). */
  meta?: string;
  /** Les résultats se rangent sous ce titre, dans l'ordre d'apparition. */
  group?: string;
  icon?: ReactNode;
  /** D'autres mots qui doivent aussi trouver cet élément. */
  keywords?: string[];
}

export interface ExpandingSearchProps {
  /** Nomme le bouton, le champ et les résultats (« Rechercher une page… »). */
  label: string;
  items: ExpandingSearchItem[];
  /** Montrés avant toute saisie (récents, pages favorites). */
  suggestions?: ExpandingSearchItem[];
  suggestionsLabel?: string;
  placeholder?: string;
  onSelect?: (item: ExpandingSearchItem) => void;
  onExpandedChange?: (expanded: boolean) => void;
  /** Largeur maximale du champ ouvert, jamais au-delà du conteneur. */
  expandedWidth?: number;
  maxResults?: number;
  /** Côté d'où le champ grandit. */
  anchor?: "start" | "center" | "end";
  emptyHint?: string;
  className?: string;
}

type Group = { name: string; items: ExpandingSearchItem[] };

/** Le début du titre passe avant un mot, qui passe avant un fragment, puis les mots-clés. */
function rank(items: ExpandingSearchItem[], query: string, limit: number) {
  const q = query.toLocaleLowerCase();
  const scored: { item: ExpandingSearchItem; score: number; order: number }[] = [];
  items.forEach((item, order) => {
    const title = item.title.toLocaleLowerCase();
    const at = title.indexOf(q);
    const extra = [item.meta ?? "", ...(item.keywords ?? [])].some((w) =>
      w.toLocaleLowerCase().includes(q),
    );
    const score =
      at === 0 ? 0 : at > 0 && /[\s\-/]/.test(title[at - 1]!) ? 1 : at > 0 ? 2 : extra ? 3 : -1;
    if (score >= 0) scored.push({ item, score, order });
  });
  return scored
    .sort((a, b) => a.score - b.score || a.order - b.order)
    .slice(0, limit)
    .map((e) => e.item);
}

function groupBy(list: ExpandingSearchItem[], source: ExpandingSearchItem[]): Group[] {
  const order = new Map<string, number>();
  source.forEach((item, i) => {
    const name = item.group ?? "";
    if (!order.has(name)) order.set(name, i);
  });
  const groups = new Map<string, ExpandingSearchItem[]>();
  list.forEach((item) => {
    const name = item.group ?? "";
    groups.set(name, [...(groups.get(name) ?? []), item]);
  });
  return [...groups]
    .sort((a, b) => (order.get(a[0]) ?? 0) - (order.get(b[0]) ?? 0))
    .map(([name, items]) => ({ name, items }));
}

function Match({ text, query }: { text: string; query: string }) {
  const at = query ? text.toLocaleLowerCase().indexOf(query.toLocaleLowerCase()) : -1;
  if (at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <mark className="es-mark">{text.slice(at, at + query.length)}</mark>
      {text.slice(at + query.length)}
    </>
  );
}

/**
 * LA RECHERCHE QUI SE DÉPLOIE — reprise du composant « Expanding search » de
 * uiarc.dev (D-049).
 *
 * Une icône de loupe qui devient un champ, avec les résultats qui se déplient
 * dessous. La matière est celle de TradeVault : noir, blanc, argent — aucun
 * bleu. Clavier : Entrée/Espace ouvre, ↑/↓ parcourt, Entrée choisit, Échap
 * replie. Mouvement réduit : fondu sans déplacement.
 *
 * Règle de la maison : toute loupe qui ouvre une recherche (barre du haut,
 * futures barres d'outils) passe par ce composant.
 */
export function ExpandingSearch({
  label,
  items,
  suggestions = [],
  suggestionsLabel = "Recent",
  placeholder,
  onSelect,
  onExpandedChange,
  expandedWidth = 360,
  maxResults = 6,
  anchor = "end",
  emptyHint = "Try a shorter word or check the spelling.",
  className,
}: ExpandingSearchProps) {
  const reduced = useReducedMotion() ?? false;
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listboxId = useId();
  const [width, setWidth] = useState(expandedWidth);
  const rootRef = useRef<HTMLDivElement>(null);

  const setOpen = useCallback(
    (next: boolean) => {
      setExpanded((was) => {
        if (was === next) return was;
        onExpandedChange?.(next);
        return next;
      });
    },
    [onExpandedChange],
  );

  // Le champ grandit jusqu'à `expandedWidth`, sans dépasser son hôte (l'en-tête
  // ou la barre d'outils) ni la fenêtre.
  useEffect(() => {
    const host =
      rootRef.current?.closest("header, [data-es-host]") ?? rootRef.current?.parentElement;
    if (!expanded || !host) return;
    const measure = () => {
      const hostW = host.getBoundingClientRect().width;
      const viewportW = window.innerWidth - 24;
      setWidth(Math.max(160, Math.min(expandedWidth, hostW || viewportW, viewportW)));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(host);
    return () => ro.disconnect();
  }, [expanded, expandedWidth]);

  const trimmed = query.trim();
  const source = useMemo(
    () => (trimmed ? items : suggestions.length ? suggestions : []),
    [trimmed, items, suggestions],
  );
  const results = useMemo(
    () => (trimmed ? rank(items, trimmed, maxResults) : source.slice(0, maxResults)),
    [trimmed, items, source, maxResults],
  );
  const groups = useMemo(() => groupBy(results, source), [results, source]);
  const flat = useMemo(() => groups.flatMap((g) => g.items), [groups]);
  const activeItem = active >= 0 ? flat[active] : undefined;

  const collapse = useCallback(() => {
    setOpen(false);
    setQuery("");
    setActive(-1);
    buttonRef.current?.focus({ preventScroll: true });
  }, [setOpen]);

  const open = useCallback(() => {
    setOpen(true);
    requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
  }, [setOpen]);

  const choose = useCallback(
    (item: ExpandingSearchItem) => {
      onSelect?.(item);
      setOpen(false);
      setQuery("");
      setActive(-1);
    },
    [onSelect, setOpen],
  );

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      collapse();
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      if (flat.length) setActive((i) => (i + 1) % flat.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (flat.length) setActive((i) => (i <= 0 ? flat.length - 1 : i - 1));
    } else if (event.key === "Enter") {
      const target = activeItem ?? flat[0];
      if (target) {
        event.preventDefault();
        choose(target);
      }
    }
  };

  const mode: "suggestions" | "results" | "empty" =
    !trimmed && !flat.length
      ? "empty"
      : trimmed
        ? flat.length
          ? "results"
          : "empty"
        : "suggestions";
  const panelOpen = expanded && (suggestions.length > 0 || trimmed.length > 0);
  const optionId = (item: ExpandingSearchItem) => `${listboxId}-${item.id}`;
  const activeIndex = activeItem ? flat.indexOf(activeItem) : -1;

  const spring = reduced
    ? { duration: 0 }
    : { type: "spring" as const, stiffness: 420, damping: 36, mass: 0.7 };

  let flatIndex = -1;

  return (
    <div
      ref={rootRef}
      className={cn("es-root", className)}
      data-anchor={anchor}
      data-expanded={expanded || undefined}
    >
      <motion.div
        className="es-field"
        initial={false}
        animate={{ width: expanded ? width : 32 }}
        transition={spring}
      >
        <button
          ref={buttonRef}
          type="button"
          className="es-trigger"
          aria-label={label}
          title={label}
          aria-expanded={expanded}
          aria-controls={expanded ? listboxId : undefined}
          onClick={() => (expanded ? collapse() : open())}
          onKeyDown={(event) => {
            if (!expanded && (event.key === "Enter" || event.key === " ")) {
              event.preventDefault();
              open();
            }
          }}
        >
          <Search className="h-[16px] w-[16px]" strokeWidth={1.9} aria-hidden />
        </button>
        <motion.input
          ref={inputRef}
          className="es-input"
          type="text"
          role="combobox"
          inert={!expanded}
          value={query}
          placeholder={placeholder ?? label}
          aria-label={label}
          aria-expanded={panelOpen}
          aria-controls={panelOpen && mode !== "empty" ? listboxId : undefined}
          aria-autocomplete="list"
          aria-activedescendant={panelOpen && activeItem ? optionId(activeItem) : undefined}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="search"
          initial={false}
          animate={{ opacity: expanded ? 1 : 0 }}
          transition={{ duration: reduced ? 0 : expanded ? 0.2 : 0.08 }}
          onChange={(event) => {
            const next = event.target.value;
            setQuery(next);
            setActive(next.trim() ? 0 : -1);
          }}
          onFocus={() => {
            if (!expanded) open();
          }}
          onBlur={() => {
            if (typeof document !== "undefined" && !document.hasFocus()) return;
            if (expanded && !inputRef.current?.value.trim()) collapse();
          }}
          onKeyDown={onKeyDown}
        />
        <AnimatePresence initial={false}>
          {expanded && query && (
            <motion.button
              key="clear"
              type="button"
              tabIndex={-1}
              className="es-clear"
              aria-label="Clear"
              initial={{ opacity: 0, scale: 0.8 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.8 }}
              transition={{ duration: reduced ? 0 : 0.14 }}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                setQuery("");
                setActive(-1);
                inputRef.current?.focus({ preventScroll: true });
              }}
            >
              <X className="h-3.5 w-3.5" aria-hidden />
            </motion.button>
          )}
        </AnimatePresence>
      </motion.div>

      <AnimatePresence>
        {panelOpen && (
          <motion.div
            key="panel"
            className="es-panel"
            style={{ "--es-width": `${width}px` } as CSSProperties}
            initial={{ opacity: 0, height: 0, y: reduced ? 0 : -6 }}
            animate={{ opacity: 1, height: "auto", y: 0 }}
            exit={{ opacity: 0, height: 0, y: reduced ? 0 : -4 }}
            transition={
              reduced
                ? { duration: 0 }
                : {
                    type: "spring",
                    stiffness: 460,
                    damping: 38,
                    mass: 0.7,
                    opacity: { duration: 0.16 },
                  }
            }
          >
            <motion.div
              key={mode}
              className="es-body"
              initial={{ opacity: 0, filter: reduced ? "none" : "blur(3px)" }}
              animate={{ opacity: 1, filter: "blur(0px)" }}
              exit={{ opacity: 0 }}
              transition={{ duration: reduced ? 0 : 0.16 }}
            >
              {mode === "empty" ? (
                <div className="es-empty">
                  <p className="es-empty-title">No results for “{trimmed}”</p>
                  <p className="es-empty-hint">{emptyHint}</p>
                </div>
              ) : (
                <div
                  id={listboxId}
                  role="listbox"
                  aria-label={mode === "suggestions" ? suggestionsLabel : `Results for ${trimmed}`}
                >
                  {groups.map((group) => (
                    <div key={group.name || "__"} role="group" aria-label={group.name || undefined}>
                      {group.name && <div className="es-group-title">{group.name}</div>}
                      {group.items.map((item) => {
                        flatIndex += 1;
                        const index = flatIndex;
                        return (
                          <button
                            key={item.id}
                            id={optionId(item)}
                            type="button"
                            role="option"
                            tabIndex={-1}
                            aria-selected={index === activeIndex}
                            className="es-row"
                            data-active={index === activeIndex || undefined}
                            onMouseEnter={() => setActive(index)}
                            onMouseDown={(event) => event.preventDefault()}
                            onClick={() => choose(item)}
                          >
                            {item.icon && <span className="es-row-icon">{item.icon}</span>}
                            <span className="es-row-text">
                              <span className="es-row-title">
                                <Match
                                  text={item.title}
                                  query={mode === "results" ? trimmed : ""}
                                />
                              </span>
                              {item.meta && <span className="es-row-meta">{item.meta}</span>}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ))}
                </div>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <span className="es-sr" role="status" aria-live="polite">
        {expanded && trimmed ? (flat.length ? `${flat.length} results` : "No results") : ""}
      </span>
    </div>
  );
}

export default ExpandingSearch;
