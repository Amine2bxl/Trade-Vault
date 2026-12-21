import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { cn } from "@/shared/ui/cn";
import {
  Check,
  ChevronLeft,
  MoreHorizontal,
  RotateCcw,
  SlidersHorizontal,
} from "@/shared/ui/icons";
import type { Page } from "../types";
import { PAGE_DESC, PAGE_KEYS, PAGE_META, SECTION_META, sectionForPage } from "./navigation";
import {
  MAX_PINS,
  PINNABLE,
  activePinFor,
  resetPins,
  savePins,
  togglePin,
  usePins,
} from "./navPins";
import { preloadPage } from "./pageModules";
import { useT } from "../i18n/LanguageContext";
import NavFlight, { NAV_FLIGHT_MS } from "./NavFlight";

const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

/**
 * LE DOCK DE LA BARRE DU HAUT — les pages que le trader garde sous la main.
 *
 * Une icône par page épinglée, groupées par espace (un filet entre deux
 * espaces) ; la page ouverte affiche son nom sur une pastille qui GLISSE
 * d'une entrée à l'autre au lieu de clignoter. Le reste vit dans « Plus »
 * (phrase de la page, raccourci G + lettre) et « Personnaliser ton menu »
 * choisit ce qui reste dans la barre (`navPins.ts`).
 *
 * Les vues d'un espace restent des onglets sous le titre (`SpaceTabs`) : une
 * page non épinglée allume l'entrée épinglée de son espace.
 */
export default function TopNavDock({ page, setPage }: { page: Page; setPage: (p: Page) => void }) {
  const { t } = useT();
  const pins = usePins();
  const active = activePinFor(page, pins);
  const dockRef = useRef<HTMLElement>(null);
  const indRef = useRef<HTMLSpanElement>(null);
  const items = useRef(new Map<Page, HTMLButtonElement>());
  const moreBtnRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  /** Le vol d'épingle en cours : une « fenêtre » qui rejoint son nouveau logement. */
  const [flight, setFlight] = useState<{
    page: Page;
    dir: "pin" | "unpin";
    from: DOMRect;
    to?: DOMRect;
  } | null>(null);

  /* Épingler ou dépingler : on enregistre le choix TOUT DE SUITE, et la
     tuile de la page s'envole de son ancienne place vers sa nouvelle (onglet
     de l'espace → dock, ou icône du dock → onglet / « Plus »).
     La source est mesurée avant le changement ; la destination après, quand
     la liste des épingles a été relue. Aucun vol sous mouvement réduit. */
  const togglePinWithFlight = useCallback(
    (id: Page, rowRect: DOMRect) => {
      const pinning = !pins.includes(id);
      const next = togglePin(pins, id);
      const changed = pinning ? next.includes(id) : !next.includes(id);
      if (!changed) return; // plafond atteint ou dernière page verrouillée
      const reduce =
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (!reduce) {
        const dockEl = items.current.get(id);
        const tabEl = document.querySelector<HTMLElement>(`[data-space-tab="${id}"]`);
        const source = pinning ? tabEl : dockEl;
        const from = source?.getBoundingClientRect() ?? rowRect;
        setFlight({ page: id, dir: pinning ? "pin" : "unpin", from });
      }
      savePins(next);
    },
    [pins],
  );

  /* La destination : le DOM vient de changer, on la mesure une seule fois.
     Une impulsion d'arrivée sur la cible (l'onglet ou l'icône du dock) fait
     coïncider sa naissance avec l'atterrissage de la tuile. */
  useIsoLayoutEffect(() => {
    if (!flight || flight.to) return;
    const destEl =
      flight.dir === "pin"
        ? items.current.get(flight.page)
        : (document.querySelector<HTMLElement>(`[data-space-tab="${flight.page}"]`) ??
          moreBtnRef.current);
    const rect = destEl?.getBoundingClientRect();
    if (!destEl || !rect || rect.width === 0) {
      setFlight(null);
      return;
    }
    if (destEl !== moreBtnRef.current) {
      destEl.animate(
        [
          { opacity: 0.3, transform: "scale(0.78)" },
          { opacity: 1, transform: "none" },
        ],
        {
          duration: 240,
          delay: NAV_FLIGHT_MS - 110,
          easing: "cubic-bezier(0.16, 1, 0.3, 1)",
          fill: "backwards",
        },
      );
    }
    setFlight({ ...flight, to: rect });
  }, [flight, pins]);

  const go = useCallback(
    (target: Page) => {
      preloadPage(target);
      setPage(target);
    },
    [setPage],
  );

  /* LA PASTILLE QUI GLISSE. Mesurée après la mise en page (le libellé de la
     page ouverte élargit son entrée), posée en `transform` + `width` : la
     première fois sans transition, ensuite elle glisse. */
  const place = useCallback(() => {
    const ind = indRef.current;
    if (!ind) return;
    const btn = active ? items.current.get(active) : undefined;
    if (!btn) {
      ind.style.opacity = "0";
      return;
    }
    ind.style.opacity = "1";
    ind.style.width = `${btn.offsetWidth}px`;
    ind.style.transform = `translateX(${btn.offsetLeft}px)`;
  }, [active]);

  useIsoLayoutEffect(() => {
    place();
    const ind = indRef.current;
    if (ind && !ind.dataset.ready) {
      requestAnimationFrame(() => {
        ind.dataset.ready = "1";
      });
    }
  }, [place, pins]);

  useEffect(() => {
    const dock = dockRef.current;
    if (!dock || typeof ResizeObserver === "undefined") return;
    // Polices chargées, fenêtre redimensionnée : la pastille suit.
    const ro = new ResizeObserver(() => place());
    ro.observe(dock);
    return () => ro.disconnect();
  }, [place]);

  return (
    <nav ref={dockRef} className="top-nav-dock" aria-label={t("nav.groupNavigate")}>
      <span ref={indRef} className="top-nav-dock-ind" aria-hidden="true" />
      {pins.map((id, i) => {
        const meta = PAGE_META[id];
        const Icon = meta.icon;
        const label = t(meta.labelKey);
        const on = active === id;
        const newSpace = i > 0 && sectionForPage(pins[i - 1]) !== sectionForPage(id);
        return (
          <Fragment key={id}>
            {newSpace && <span className="top-nav-dock-sep" aria-hidden="true" />}
            <button
              ref={(el) => {
                if (el) items.current.set(id, el);
                else items.current.delete(id);
              }}
              type="button"
              className={cn("top-nav-dock-item", on && "top-nav-dock-item-on")}
              aria-label={label}
              data-tip={on ? undefined : label}
              aria-current={on ? "page" : undefined}
              onPointerEnter={() => preloadPage(id)}
              onFocus={() => preloadPage(id)}
              onClick={() => go(id)}
            >
              <Icon className="h-[16px] w-[16px]" strokeWidth={1.8} aria-hidden />
              <span className="top-nav-dock-label">{label}</span>
            </button>
          </Fragment>
        );
      })}
      <DockMore
        page={page}
        pins={pins}
        current={active === null}
        open={open}
        setOpen={setOpen}
        moreBtnRef={moreBtnRef}
        onToggle={togglePinWithFlight}
        onGo={(target) => {
          setOpen(false);
          go(target);
        }}
      />
      {flight?.to && (
        <NavFlight
          page={flight.page}
          dir={flight.dir}
          from={flight.from}
          to={flight.to}
          onDone={() => setFlight(null)}
        />
      )}
    </nav>
  );
}

/** « Plus » : les pages hors de la barre, puis le réglage de la barre. */
function DockMore({
  page,
  pins,
  current,
  open,
  setOpen,
  moreBtnRef,
  onToggle,
  onGo,
}: {
  page: Page;
  pins: Page[];
  current: boolean;
  open: boolean;
  setOpen: (v: boolean) => void;
  moreBtnRef: RefObject<HTMLButtonElement | null>;
  /** Épingle / dépingle une page, avec le rectangle de la ligne comme repli. */
  onToggle: (id: Page, rowRect: DOMRect) => void;
  onGo: (page: Page) => void;
}) {
  const { t } = useT();
  const ref = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<"pages" | "customize">("pages");

  useEffect(() => {
    if (!open) {
      setView("pages");
      return;
    }
    panelRef.current?.focus();
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, setOpen]);

  const rest = PINNABLE.filter((p) => !pins.includes(p));
  const full = pins.length >= MAX_PINS;

  return (
    <div className="top-nav-more" ref={ref}>
      <button
        ref={moreBtnRef}
        type="button"
        className={cn("top-nav-dock-item top-nav-more-btn", (open || current) && "top-nav-more-on")}
        aria-label={t("nav.more")}
        data-tip={open ? undefined : t("nav.more")}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-current={current ? "page" : undefined}
        onClick={() => setOpen(!open)}
      >
        <MoreHorizontal className="h-[17px] w-[17px]" aria-hidden />
      </button>
      {open && (
        <div
          ref={panelRef}
          tabIndex={-1}
          role="menu"
          aria-label={view === "pages" ? t("nav.more") : t("nav.customize")}
          className="top-nav-more-panel glass-strong"
        >
          {view === "pages" ? (
            <>
              {rest.length === 0 && <p className="top-nav-more-empty">{t("nav.allPinned")}</p>}
              {rest.map((id) => {
                const meta = PAGE_META[id];
                const Icon = meta.icon;
                const desc = PAGE_DESC[id];
                const key = PAGE_KEYS[id];
                return (
                  <button
                    key={id}
                    type="button"
                    role="menuitem"
                    className={cn("top-nav-more-row", page === id && "top-nav-more-row-on")}
                    onPointerEnter={() => preloadPage(id)}
                    onClick={() => onGo(id)}
                  >
                    <Icon className="top-nav-more-icon" aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="top-nav-more-title">{t(meta.labelKey)}</span>
                      {desc && <span className="top-nav-more-desc">{t(desc)}</span>}
                    </span>
                    {key && (
                      <span
                        className="top-nav-more-keys"
                        aria-label={t("nav.shortcutHint").replace("{k}", key)}
                      >
                        <kbd>G</kbd>
                        <kbd>{key}</kbd>
                      </span>
                    )}
                  </button>
                );
              })}
              <div className="top-nav-more-rule" aria-hidden="true" />
              <button
                type="button"
                role="menuitem"
                className="top-nav-more-row"
                onClick={() => setView("customize")}
              >
                <SlidersHorizontal className="top-nav-more-icon" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="top-nav-more-title">{t("nav.customize")}</span>
                  <span className="top-nav-more-desc">{t("nav.customizeHint")}</span>
                </span>
              </button>
            </>
          ) : (
            <>
              <div className="top-nav-more-head">
                <button
                  type="button"
                  className="top-nav-more-back"
                  aria-label={t("nav.customizeDone")}
                  onClick={() => setView("pages")}
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden />
                </button>
                <span className="min-w-0 flex-1">
                  <span className="top-nav-more-title">{t("nav.customize")}</span>
                  <span className="top-nav-more-desc">
                    {t("nav.customizeLimit").replace("{n}", String(MAX_PINS))}
                  </span>
                </span>
              </div>
              <div className="top-nav-more-list">
                {PINNABLE.map((id, i) => {
                  const meta = PAGE_META[id];
                  const Icon = meta.icon;
                  const pinned = pins.includes(id);
                  const locked = pinned ? pins.length <= 1 : full;
                  const section = sectionForPage(id);
                  const first = i === 0 || sectionForPage(PINNABLE[i - 1]) !== section;
                  // Un espace d'une seule page (le tableau de bord) n'a pas d'en-tête :
                  // il répéterait le nom de la ligne.
                  const titled = PINNABLE.filter((p) => sectionForPage(p) === section).length > 1;
                  return (
                    <Fragment key={id}>
                      {first && titled && section && (
                        <span className="top-nav-more-group">
                          {t(SECTION_META[section].labelKey)}
                        </span>
                      )}
                      <button
                        type="button"
                        role="menuitemcheckbox"
                        aria-checked={pinned}
                        disabled={locked}
                        className="top-nav-more-row top-nav-more-pin"
                        onClick={(e) => {
                          const row = e.currentTarget;
                          const icon = row.querySelector<HTMLElement>(".top-nav-more-icon") ?? row;
                          onToggle(id, icon.getBoundingClientRect());
                        }}
                      >
                        <Icon className="top-nav-more-icon" aria-hidden />
                        <span className="top-nav-more-title min-w-0 flex-1">
                          {t(meta.labelKey)}
                        </span>
                        <span
                          className={cn("top-nav-more-switch", pinned && "top-nav-more-switch-on")}
                        >
                          {pinned && <Check className="h-3 w-3" aria-hidden />}
                        </span>
                      </button>
                    </Fragment>
                  );
                })}
              </div>
              <div className="top-nav-more-foot">
                <button type="button" className="top-nav-more-reset" onClick={resetPins}>
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden />
                  {t("nav.customizeReset")}
                </button>
                <button
                  type="button"
                  className="top-nav-more-done"
                  onClick={() => setView("pages")}
                >
                  {t("nav.customizeDone")}
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
