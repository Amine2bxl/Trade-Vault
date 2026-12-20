/**
 * Design tokens — the TradeVault visual identity, centralized.
 *
 * Ils codifient l'identité « Vault » : UNE seule police (Inter) pour la parole
 * comme pour le chiffre, un accent vert unique et rare, des plaques opaques sur
 * un noir neutre, une seule échelle de mouvement. C'est la référence typée et
 * documentée sur laquelle chaque primitive et chaque nouvel écran s'appuient.
 *
 * Les trois règles que ce fichier fait tenir :
 *   1. La couleur est RARE — elle marque l'état actif, l'action principale et
 *      le signe du P&L. Une surface qui n'est ni l'un ni l'autre est grise.
 *   2. La profondeur vient de la VALEUR, pas de la lumière — une plaque plus
 *      claire est devant. Rien ne rayonne, rien ne flotte sans raison.
 *   3. Le chiffre suit la référence produit — Inter en 800, chiffres
 *      tabulaires — et garde donc la même carrure sur chaque appareil.
 *
 * IMPORTANT: this does not restyle anything. The visual source of truth is the
 * CSS in `src/styles.css` (custom properties + utility classes); these tokens
 * *point at* that CSS (class names + CSS variables) so code stays in sync with
 * the rendered theme instead of hardcoding divergent values.
 */

/** Typography — one identity across marketing site and product.
 *  Inter porte body ET display (la grotesque de référence côté 21st.dev /
 *  Linktree, le raffinement de Roboto côté Google/YouTube) : la hiérarchie
 *  vient de la graisse, de la taille et de l'approche, jamais d'un changement
 *  de police. */
export const font = {
  /** Inter body stack (applied to `body` in styles.css). */
  body: '"Inter",-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif',
  /** Inter display stack — use via the `font-display` utility class. */
  display: '"Inter",-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif',
  /** Roboto Mono stack for the rare technical spots (codes, session times). */
  mono: '"Roboto Mono",ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace',
  /** Exact figure stack used by `.tv-figure` and numeric fields. */
  figure: '"Inter",-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif',
  /** Utility class for display emphasis (headings + hero metrics). */
  displayClass: "font-display",
  /** Tabular figures for prices / R / stats. */
  tabularClass: "tabular-nums",
} as const;

/**
 * Color — semantic roles as Tailwind color *stems* (compose with a utility
 * prefix, e.g. `text-${color.profit}`, `bg-${color.brand}/15`). Brand accents
 * are runtime-themeable via the `--tv-*` variables (défaut = émeraude « Vault »).
 */
export const color = {
  // Les noms de rampe restent `cyan`/`teal` — ce sont les utilitaires Tailwind
  // que ~700 appels portent déjà — mais leurs valeurs sont RÉGÉNÉRÉES depuis
  // l'accent du thème (émeraude par défaut). Écrire `text-white/70` revient
  // donc à écrire « la couleur d'accent, cran 400 ».
  brand: "cyan", // primary accent ramp (regenerated from --tv-primary-*)
  brandAlt: "teal", // secondary accent ramp (--tv-secondary-*)
  profit: "white",
  loss: "red-500",
  warning: "amber-500",
} as const;

/** Brand accent CSS variables (themeable at runtime by the ThemeProvider). */
export const accentVar = {
  accent: "var(--tv-accent)", // #dfe3e7 par défaut
  accentAlt: "var(--tv-accent-2)", // #9aa1a8 par défaut
  highlight: "var(--tv-highlight)", // #ffffff par défaut
} as const;

/** Surfaces — les plaques opaques partagées par la landing et le produit. */
export const surface = {
  /** Base page background (html) — noir neutre, un seul à-plat. */
  base: "#07090a",
  /** La plaque standard. Le nom « glass » survit aux ~200 appels existants ;
   *  la matière, elle, est opaque depuis la refonte. */
  glassClass: "glass",
  /** Plaque des surfaces qui flottent réellement (modales, menus). */
  glassStrongClass: "glass-strong",
  /** Carte qui répond au survol (éclaircissement, jamais de soulèvement). */
  cardPremiumClass: "card-premium",
  /** Alias historique — rend exactement la même plaque que `glass`. */
  panelClass: "panel rounded-2xl",
  /** Surface creuse pour une section imbriquée. */
  insetClass: "bg-white/[0.025] border border-white/[0.06] rounded-xl",
} as const;

/** Radius scale (Tailwind `rounded-*`). `2xl`/`3xl` dominate the app. */
export const radius = ["sm", "md", "lg", "xl", "2xl", "3xl", "full"] as const;

/**
 * Motion — the shared animation language. All signature transitions use the
 * same ease-out-with-late-settle curve, so new components feel like one motion
 * system. Use the class names for entrances; use `easing` for JS/inline styles.
 */
export const motion = {
  /** Signature easing used across onboarding, cards, charts and modals. */
  easing: "cubic-bezier(0.16, 1, 0.3, 1)",
  fadeInUp: "animate-fade-in-up",
  fadeIn: "animate-fade-in",
  /** Modal / menu entrance (scale-in). */
  slideIn: "animate-slide-in",
  /** Bottom-sheet entrance (used by the Modal primitive on mobile). */
  slideUp: "animate-slide-up",
  /** Neutralisée par la refonte — ne peint plus rien. Conservée le temps que
   *  les derniers appels disparaissent ; ne pas en ajouter. */
  glow: "animate-glow",
} as const;

/**
 * Densité — le contrat d'espacement du produit.
 *
 * L'échelle précédente était celle d'un terminal : 14px de padding de carte,
 * 12px de gouttière. Sur des cartes désormais arrondies à 18-24px, ce serrage
 * donnait des angles qui mordaient sur le contenu — un rayon large a besoin
 * d'air pour se lire comme une forme, sinon il se lit comme un défaut. Chaque
 * cran monte donc d'une marche.
 *
 * Ce sont les SEULS paliers qu'un écran a le droit d'utiliser ; `Card`,
 * `PageContainer` et `PageHeader` les consomment, donc la densité du produit
 * entier se règle ici et nulle part ailleurs.
 */
/* LA LARGEUR DE PAGE — une seule pour toute l'app connectée : pages, en-tête
   et squelettes de chargement. Le calendrier avait 1400 px quand le reste
   avait 1200 : passer du Journal au Calendrier déplaçait tout le contenu (et
   l'en-tête) d'une centaine de pixels vers la gauche sur un grand écran, et
   le squelette, lui aussi à 1400, faisait sauter chaque page au chargement. */
//
// PLEINE LARGEUR (décision du propriétaire, 2026-11-15) : « utilise toute la
// largeur du site, pour toutes les pages ». Le cadre de l'app donne déjà les
// marges ; une colonne plafonnée à 1400 px laissait des bandes vides sur les
// grands écrans.
// COUPE ORBITA (décision du propriétaire, 2026-12-20) : Orbita est le modèle
// de « taille du site » — une colonne centrée de 1280 px, de l'air autour.
// Remplace la pleine largeur du 2026-11-15.
// TOUT L'ÉCRAN (décision du propriétaire, D-028, 2026-12-20) : « le site ne
// prend pas tout l'espace ». La colonne de 1280 px laissait plus d'un quart
// d'un écran de 1920 vide. Remplace la coupe Orbita pour la largeur : la page
// s'étend jusqu'à 1920 px, la barre du haut aussi (même bord gauche que le
// titre). Au-delà, l'œil perdrait la ligne. Un grand écran montre PLUS de
// colonnes, pas des blocs plus gros (la base typographique reste plafonnée).
export const PAGE_WIDTH = "max-w-[1920px]";

/* La marge latérale grandit avec l'écran (12 → 20 → 40 px). Partagée par la
   barre du haut et la page : un seul bord gauche, de haut en bas. */
export const PAGE_GUTTER = "px-3 md:px-5 2xl:px-10";

/* LES PAGES DE RÉGLAGES (Réglages, Profil, Apparence, Brokers, Abonnement)
   partagent UNE largeur de lecture : on passe de l'une à l'autre par les
   onglets de la section, rien ne doit changer de place. */
//
// Pleine largeur elles aussi (même décision) : les formulaires gardent leurs
// propres colonnes à l'intérieur.
export const SETTINGS_WIDTH = "max-w-none";

/* Un cran plus serré que la première version : les cartes se lisaient
   « épaisses » — beaucoup de marge autour de peu de contenu. Ces pas se
   multiplient en plus par la base fluide de l'app (`html.tv-app`). */
export const density = {
  /** Card/panel inner padding. */
  cardPad: "p-3 md:p-4",
  /** Tighter variant for list rows and compact tiles. */
  cardPadTight: "p-2.5 md:p-3",
  /** Roomier variant, reserved for hero/feature surfaces. */
  cardPadLoose: "p-4 md:p-5",
  /** Page gutters — mobile reste un cran plus serré, l'écran est étroit. */
  pagePad: "px-3 py-2 md:px-5 md:py-3 2xl:px-10",
  /** Vertical rhythm between page sections. */
  sectionGap: "mb-2 md:mb-3",
  /** Grid gap between sibling cards. */
  gridGap: "gap-2 md:gap-3",
} as const;

/**
 * Typography roles — sept étapes nommées remplaçant les `text-[Npx]` ad hoc.
 *
 * PLANCHER RÉEL : 10px (`micro`), et rien en dessous dans l'UI produit.
 *
 * Ce fichier annonçait auparavant un plancher de 11px que ~200 appels en 10px
 * contredisaient : deux sources de vérité, donc aucune. Le 10px est le palier
 * de chrome dense réellement utilisé (badges, unités, méta de cellule) et il
 * reste lisible ; le supprimer aurait été une réécriture visuelle massive et
 * invérifiable, pas une amélioration. Le palier 8px, lui, a été éliminé de
 * l'UI produit — il ne subsiste que dans la maquette miniature décorative de
 * la landing, où le texte est un motif et non une information à lire.
 *
 * Toute nouvelle surface utilise ces rôles, jamais une classe en pixels.
 */
export const type = {
  /** Hero / display — titres d'en-tête à très forte présence. */
  display: "font-display text-[30px] md:text-[34px] font-bold tracking-[-0.025em]",
  /** Page title — calm, not massive. */
  h1: "tv-title",
  /** Titre de section — même rôle que le titre de carte. Le produit n'a plus
   *  qu'UN titre : la calculatrice n'en tient qu'un, à 14px, et ça suffit. */
  h2: "tv-title",
  /** Titre de carte. */
  h3: "tv-title",
  /** Prose : explication, état vide, phrase d'aide. 12px, interligne ouvert. */
  body: "tv-prose",
  /** Mention secondaire. */
  caption: "tv-prose",
  /** Mention fine, sourde par définition (sous un titre, sous un champ). */
  hint: "tv-hint",
  /** Libellé de ligne, en face d'un chiffre. */
  rowLabel: "tv-row-label",
  /** Le libellé LARGE — la légende sous un chiffre héros. */
  labelWide: "tv-label-wide",
  /** Libellé de case — petites capitales espacées. C'est LE rôle d'étiquetage
   *  du produit : il nomme une case, il ne la décrit pas. Toute étiquette de
   *  KPI, de colonne ou de champ le porte. Les valeurs viennent de la page
   *  Calculatrice de lot, référence typographique du produit. La couleur reste
   *  au point d'appel (un libellé peut porter un état). */
  label: "tv-label",
  /** Chrome dense : badges, unités, méta de cellule. Le plancher — rien en dessous. */
  micro: "text-[10px]",
  /** LE CHIFFRE — Inter 800, chiffres tabulaires. Le « Capital » de la
   *  Calculatrice de lot, appliqué à TOUTE donnée chiffrée du produit. */
  fin: "tv-figure text-base",
  /** Le même chiffre, taille de tuile KPI. */
  figure: "tv-figure text-lg md:text-xl leading-none",
  /** Le même chiffre, taille héros (P&L du mois, solde du compte). */
  figureLg: "tv-figure text-[30px] md:text-[38px] leading-none",
  /** Navigation (rail, onglets). */
  nav: "text-[13px] font-medium tracking-[-0.01em]",
  /** Boutons. */
  button: "text-sm font-semibold",
} as const;

/**
 * Semantic layer — the seven levels of the TradeVault visual language.
 *
 * `color` above answers "which Tailwind ramp"; this answers "what is this
 * surface FOR". Every entry points at a CSS variable defined in `styles.css`,
 * so a theme swap retints all of them at once and no theme can drift into
 * looking like a different product.
 */
export const level = {
  /** L1 — the page itself. */
  background: "var(--tv-bg)",
  /** L2 — primary surface: a card, a section, a list. Class: `tv-l2`. */
  surface: "var(--tv-surface-1)",
  /** L3 — secondary surface: a panel inside a panel. Class: `tv-l3`. */
  surfaceElevated: "var(--tv-surface-2)",
  /** L4 — interactive at rest: buttons, chips, toggles. Class: `tv-l4`. */
  interactive: "var(--tv-surface-3)",
  /** L5 — data emphasis: the accent, used on what the trader must read first. */
  emphasis: "var(--tv-accent)",
  /** L6 — risk. */
  warning: "var(--tv-warning)",
  danger: "var(--tv-danger)",
  /** L7 — discipline kept. */
  success: "var(--tv-success)",
} as const;

/** Text roles — three steps. Nothing readable lives below `muted`. */
export const text = {
  primary: "var(--tv-text-primary)",
  secondary: "var(--tv-text-secondary)",
  muted: "var(--tv-text-muted)",
} as const;

/** Borders — three weights, no more. */
export const border = {
  hairline: "var(--tv-border)",
  strong: "var(--tv-border-strong)",
  accent: "var(--tv-border-accent)",
} as const;

/** Élévation — et le premier cran est `none` : sur un fond quasi noir, une
 *  ombre portée assombrit du noir. Ce qui sépare deux plans, c'est la valeur
 *  de la plaque et son liseré. Les ombres ne restent que sous ce qui flotte
 *  vraiment (modales, menus, docks). `glow` ne vaut plus rien : l'accent est
 *  une couleur, pas une source de lumière. */
export const elevation = {
  low: "var(--tv-elev-1)",
  medium: "var(--tv-elev-2)",
  high: "var(--tv-elev-3)",
  glow: "var(--tv-glow-accent)",
} as const;

/**
 * Durations — four steps, and every transition in the product picks one.
 * 1 = pointer feedback · 2 = state/page change · 3 = entrance · 4 = deliberate.
 */
export const duration = {
  feedback: "var(--tv-dur-1)",
  transition: "var(--tv-dur-2)",
  entrance: "var(--tv-dur-3)",
  deliberate: "var(--tv-dur-4)",
} as const;

/** Stacking order — declared once so no component guesses a z-index. */
export const zIndex = {
  rail: 30,
  float: 40,
  nav: 50,
  modal: 70,
  toast: 80,
  palette: 90,
} as const;

/** Signature interaction/animation classes from `styles.css`. */
export const behavior = {
  /** Une donnée chiffrée (Inter 800, tabulaire). */
  figure: "tv-figure",
  /** Un libellé de case (petites capitales espacées). */
  label: "tv-label",
  /** Shared hover/press/focus contract for anything clickable. */
  interactive: "tv-interactive",
  /** Page-change reveal (applied by `PageTransition`). */
  pageIn: "page-in",
  /** A value that just changed. */
  tick: "tv-tick",
  /** A completed action acknowledged. */
  confirm: "tv-confirm",
  /** Numbers that carry meaning. */
  numeric: "tv-num",
} as const;

/** The full token set, for ergonomic single-import access. */
export const tokens = {
  font,
  color,
  accentVar,
  surface,
  radius,
  motion,
  density,
  type,
  level,
  text,
  border,
  elevation,
  duration,
  zIndex,
  behavior,
} as const;
