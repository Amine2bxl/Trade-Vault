/**
 * RECHERCHE FAÇON SPOTLIGHT — adapté d'Apple Spotlight (21st.dev).
 *
 * Le champ flotte au centre, les raccourcis ronds des actions du haut à
 * droite (montants masqués, boîte de réception, calendrier, apparence)
 * sortent au survol, et les résultats (trades, actions, pages) glissent
 * dessous. Recoloré en noir / blanc / argent (identité LUNEA) ; le verre
 * reste sur la couche de navigation (primitive `Modal`).
 */
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Modal } from "@/shared/ui";
import { cn } from "@/shared/ui/cn";
import {
  Bell,
  CalendarDays,
  ChevronRight,
  Download,
  Eye,
  EyeOff,
  Palette,
  Plus,
  Search,
  Upload,
} from "@/shared/ui/icons";
import type { Page, Trade } from "../types";
import { NAV_ITEMS, PAGE_DESC } from "./navigation";
import { formatPnl, formatShortDate } from "@/domain/tradeCalcs";
import { exportTradesCSV } from "../features/journal/exportCsv";
import { stripRichText } from "@/shared/richText";
import { useT } from "../i18n/LanguageContext";
import { SymbolLogo } from "../trading/SymbolLogo";
import { setFiguresHidden, useFiguresHidden } from "@/shared/currency";
import "./apple-spotlight.css";

export interface AppleSpotlightProps {
  open: boolean;
  onClose: () => void;
  trades: Trade[];
  setPage: (p: Page) => void;
  onAddTrade: () => void;
  onOpenImport: () => void;
  onViewTrade: (trade: Trade) => void;
}

interface Shortcut {
  id: string;
  label: string;
  icon: ReactNode;
  run: () => void;
}

interface ResultItem {
  id: string;
  label: string;
  description?: string;
  icon: ReactNode;
  right?: ReactNode;
  accent?: boolean;
  run: () => void;
}

interface ResultGroup {
  id: string;
  title: string;
  items: ResultItem[];
}

export default function AppleSpotlight({
  open,
  onClose,
  trades,
  setPage,
  onAddTrade,
  onOpenImport,
  onViewTrade,
}: AppleSpotlightProps) {
  const { t } = useT();
  const reduce = useReducedMotion() ?? false;
  const hideFigures = useFiguresHidden();
  const inputRef = useRef<HTMLInputElement>(null);
  const titleId = `asp-title-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const listId = `asp-list-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");

  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const [barHovered, setBarHovered] = useState(false);
  const [hoveredShortcut, setHoveredShortcut] = useState<number | null>(null);
  const [hoveredItem, setHoveredItem] = useState<number | null>(null);

  useEffect(() => {
    if (open) {
      const id = window.setTimeout(() => inputRef.current?.focus(), 40);
      return () => window.clearTimeout(id);
    }
    setQuery("");
    setSelected(0);
    setBarHovered(false);
    setHoveredShortcut(null);
    setHoveredItem(null);
  }, [open]);

  /* Même bascule que la barre du haut : la page se redessine d'un geste. */
  const toggleFigures = () => {
    const root = document.documentElement;
    root.classList.add("tv-swap");
    setFiguresHidden(!hideFigures);
    window.setTimeout(() => root.classList.remove("tv-swap"), 420);
  };

  const shortcuts: Shortcut[] = useMemo(
    () => [
      {
        id: "figures",
        label: hideFigures ? t("nav.showFigures") : t("nav.hideFigures"),
        icon: hideFigures ? <EyeOff /> : <Eye />,
        run: toggleFigures,
      },
      {
        id: "inbox",
        label: t("nav.inbox"),
        icon: <Bell />,
        run: () => setPage("inbox"),
      },
      {
        id: "calendar",
        label: t("nav.calendar"),
        icon: <CalendarDays />,
        run: () => setPage("calendar"),
      },
      {
        id: "appearance",
        label: t("appearance.title"),
        icon: <Palette />,
        run: () => setPage("appearance"),
      },
    ],
    // toggleFigures lit `hideFigures` : la liste se rebuild au basculement.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hideFigures, t, setPage],
  );

  const groups: ResultGroup[] = useMemo(() => {
    const q = query.trim().toLowerCase();
    const match = (s?: string) => !q || (s ?? "").toLowerCase().includes(q);

    const tradeItems: ResultItem[] = q
      ? trades
          .filter(
            (tr) =>
              tr.symbol.toLowerCase().includes(q) ||
              tr.strategy.toLowerCase().includes(q) ||
              stripRichText(tr.notes).toLowerCase().includes(q),
          )
          .slice(0, 8)
          .map((tr) => ({
            id: `trade-${tr.id}`,
            label: tr.symbol,
            description: `${formatShortDate(tr.date)}${tr.strategy ? ` · ${tr.strategy}` : ""}`,
            icon: <SymbolLogo symbol={tr.symbol} size="sm" />,
            right: (
              <span
                className={cn(
                  "tv-figure text-[0.8125rem]",
                  tr.direction === "be"
                    ? "text-slate-300"
                    : tr.pnl >= 0
                      ? "text-emerald-400"
                      : "text-red-400",
                )}
              >
                {formatPnl(tr.pnl)}
              </span>
            ),
            run: () => onViewTrade(tr),
          }))
      : [];

    const actions: ResultItem[] = [
      {
        id: "add",
        label: t("common.addTrade"),
        icon: <Plus />,
        accent: true,
        run: onAddTrade,
      },
      {
        id: "import",
        label: t("palette.import"),
        icon: <Upload />,
        run: onOpenImport,
      },
      {
        id: "export",
        label: t("common.exportCsv"),
        icon: <Download />,
        run: () => exportTradesCSV(trades),
      },
    ].filter((a) => match(a.label));

    const pages: ResultItem[] = NAV_ITEMS.filter(({ id, labelKey }) => {
      const descKey = PAGE_DESC[id];
      return match(t(labelKey)) || match(id) || (descKey ? match(t(descKey)) : false);
    }).map(({ id, labelKey, icon: Icon }) => {
      const descKey = PAGE_DESC[id];
      return {
        id: `page-${id}`,
        label: t(labelKey),
        description: descKey ? t(descKey) : undefined,
        icon: <Icon />,
        run: () => setPage(id),
      };
    });

    return [
      { id: "trades", title: t("common.trades"), items: tradeItems },
      { id: "actions", title: t("palette.actions"), items: actions },
      { id: "pages", title: t("palette.goTo"), items: pages },
    ].filter((g) => g.items.length > 0);
  }, [query, trades, t, onAddTrade, onOpenImport, onViewTrade, setPage]);

  // Liste plate pour le clavier (flèches + Entrée).
  const flat = useMemo(() => groups.flatMap((g) => g.items), [groups]);

  useEffect(() => {
    setSelected(0);
  }, [query]);

  useEffect(() => {
    if (selected >= flat.length) setSelected(flat.length > 0 ? flat.length - 1 : 0);
  }, [flat.length, selected]);

  const run = (item: ResultItem) => {
    onClose();
    item.run();
  };

  const placeholder =
    hoveredShortcut !== null
      ? shortcuts[hoveredShortcut]?.label
      : hoveredItem !== null && flat[hoveredItem]
        ? flat[hoveredItem].label
        : t("palette.placeholder");

  const onKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (flat.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelected((i) => (i + 1) % flat.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelected((i) => (i - 1 + flat.length) % flat.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const item = flat[selected];
      if (item) run(item);
    }
  };

  let cursor = -1;

  return (
    <Modal
      open={open}
      onClose={onClose}
      focusPanel={false}
      wrapperClassName="asp-wrap"
      backdropClassName="asp-backdrop"
      className="asp-panel"
      labelledBy={titleId}
    >
      <motion.div
        className="asp-root"
        initial={
          reduce
            ? { opacity: 0 }
            : { opacity: 0, y: -10, scaleX: 1.04, scaleY: 1.03, filter: "blur(14px)" }
        }
        animate={
          reduce ? { opacity: 1 } : { opacity: 1, y: 0, scaleX: 1, scaleY: 1, filter: "blur(0px)" }
        }
        transition={reduce ? { duration: 0.15 } : { type: "spring", stiffness: 550, damping: 50 }}
      >
        <h2 id={titleId} className="asp-sr">
          {t("palette.title")}
        </h2>

        <div
          className="asp-bar"
          onMouseEnter={() => setBarHovered(true)}
          onMouseLeave={() => {
            setBarHovered(false);
            setHoveredShortcut(null);
            setHoveredItem(null);
          }}
        >
          <motion.div layoutId={`asp-field-${uid}`} className="asp-field">
            <motion.span layoutId={`asp-icon-${uid}`} className="asp-search-ic" aria-hidden>
              <Search />
            </motion.span>
            <div className="asp-input-wrap">
              <AnimatePresence mode="popLayout">
                {query === "" && (
                  <motion.span
                    key={placeholder}
                    layoutId={`asp-ph-${uid}`}
                    className="asp-placeholder"
                    initial={{ opacity: 0, y: 8, filter: "blur(4px)" }}
                    animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                    exit={{ opacity: 0, y: -8, filter: "blur(4px)" }}
                    transition={{ duration: reduce ? 0 : 0.18, ease: "easeOut" }}
                  >
                    {placeholder}
                  </motion.span>
                )}
              </AnimatePresence>
              <input
                ref={inputRef}
                type="text"
                role="combobox"
                aria-expanded="true"
                aria-controls={listId}
                aria-autocomplete="list"
                aria-activedescendant={
                  flat[selected] ? `asp-opt-${uid}-${flat[selected].id}` : undefined
                }
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={onKeyDown}
                className="asp-input"
              />
            </div>
            <kbd className="asp-kbd">esc</kbd>
          </motion.div>

          {/* Les raccourcis ronds des actions du haut à droite, au survol. */}
          <AnimatePresence mode="popLayout">
            {barHovered &&
              query === "" &&
              shortcuts.map((s, index) => (
                <motion.button
                  key={s.id}
                  type="button"
                  className="asp-shortcut"
                  aria-label={s.label}
                  title={s.label}
                  onMouseEnter={() => setHoveredShortcut(index)}
                  onMouseLeave={() => setHoveredShortcut(null)}
                  onFocus={() => setHoveredShortcut(index)}
                  onBlur={() => setHoveredShortcut(null)}
                  initial={reduce ? { opacity: 0 } : { scale: 0.7, opacity: 0, x: -10 }}
                  animate={reduce ? { opacity: 1 } : { scale: 1, opacity: 1, x: 0 }}
                  exit={reduce ? { opacity: 0 } : { scale: 0.7, opacity: 0, x: 8 }}
                  transition={{
                    type: "spring",
                    stiffness: 420,
                    damping: 32,
                    delay: reduce ? 0 : index * 0.04,
                  }}
                  onClick={() => {
                    onClose();
                    s.run();
                  }}
                >
                  {s.icon}
                </motion.button>
              ))}
          </AnimatePresence>
        </div>

        <motion.div layout className="asp-results">
          {flat.length === 0 ? (
            <p className="asp-empty">{t("palette.noResults")}</p>
          ) : (
            <div id={listId} role="listbox" aria-label={t("palette.title")} className="asp-list">
              {groups.map((group) => (
                <div key={group.id} className="asp-group">
                  <div className="asp-group-label">{group.title}</div>
                  {group.items.map((item) => {
                    cursor += 1;
                    const index = cursor;
                    const active = index === selected;
                    return (
                      <motion.button
                        key={item.id}
                        id={`asp-opt-${uid}-${item.id}`}
                        type="button"
                        role="option"
                        aria-selected={active}
                        className={cn("asp-row", active && "is-active")}
                        onMouseEnter={() => {
                          setHoveredItem(index);
                          setSelected(index);
                        }}
                        onClick={() => run(item)}
                        initial={reduce ? false : { opacity: 0 }}
                        animate={{ opacity: 1 }}
                        transition={{
                          delay: reduce ? 0 : Math.min(index, 8) * 0.04,
                          duration: 0.2,
                          ease: "easeOut",
                        }}
                      >
                        <span className={cn("asp-row-ic", item.accent && "is-accent")}>
                          {item.icon}
                        </span>
                        <span className="asp-row-main">
                          <span className="asp-row-label">{item.label}</span>
                          {item.description && (
                            <span className="asp-row-desc">{item.description}</span>
                          )}
                        </span>
                        {item.right && <span className="asp-row-right">{item.right}</span>}
                        <ChevronRight className="asp-row-go" aria-hidden />
                      </motion.button>
                    );
                  })}
                </div>
              ))}
            </div>
          )}

          <div className="asp-foot" aria-hidden>
            <span>
              <kbd className="asp-kbd">↑</kbd>
              <kbd className="asp-kbd">↓</kbd>
              {t("palette.navigate")}
            </span>
            <span>
              <kbd className="asp-kbd">↵</kbd>
              {t("palette.open")}
            </span>
            <span>
              <kbd className="asp-kbd">esc</kbd>
              {t("palette.close")}
            </span>
          </div>
        </motion.div>
      </motion.div>
    </Modal>
  );
}
