# Design system

Le système visuel existant, tel qu'il est dans le code.

## 0. L'instrument (D-042, 2026-12-29)

Cette section passe devant tout ce qui la contredit plus bas.

| Matière | Où | Règle |
| --- | --- | --- |
| **Obsidienne** | la page | lumière brossée fixe, aucune étoile par défaut |
| **Graphite** | les feuilles (`.glass`, `.ins-stage`, `.ins-block`) | opaque, un filet, une arête haute d'1 px ; une feuille dans une feuille perd sa surface |
| **Argent poli** | trait de la courbe, `btn-primary`, entrée ouverte de la barre | rare : une seule action polie par écran |

- **Boutons** : `primary` blanc poli, un par écran ; `accent` pour l'action d'un
  bloc ; `ghost` et `subtle` mats.
  La barre du haut cède la sienne dès que la page porte un `btn-primary` actif.
- **Montant principal** : `PnlFigure`, montant blanc et pastille de sens.
- **Chiffres groupés** : `KpiGrid` rend une réglette divisée par des filets. Pas
  de tuiles séparées, pas d'anneaux.
- **Proportion** : `Graduation` (`value`, `mark`), le repère étant le seuil à passer.
- **R d'un trade** : `RBar`, gain plein à droite, perte hachurée à gauche.
- **Courbe** : `EquityChart`, trait d'argent, aire verte au-dessus de zéro et
  rouge en dessous ; `underwater` ajoute le creux hachuré, `marks` des losanges
  sur les jours à signaler.
- **Résultat** : le vert et le rouge ne sont jamais seuls ; un signe, un côté ou
  une hachure les double.
- **Longue saisie** : une feuille en rangées, le nom et sa coche à gauche, les
  champs à droite, ce qui manque à côté du bouton final (`tvchk-*`, checklist).
- **Réglages** : titre de groupe à gauche, champs à droite dès 1100 px.
- **État vide** : `EmptyState`, une phrase, une action, la réglette en pied.
- **Vitrine** : `LiquidCta` moyen et grand est poli, le petit format reste
  graphite. Ses captures viennent de `scripts/capture-product.mjs` : les refaire
  après tout changement visible d'écran.
- **Fichiers** : matière dans `src/app/theme/argent.css`, compositions dans
  `src/app/theme/instrument.css`, chargé après.

## 0 bis. TradeVault - le système précédent (D-024, 2026-12-20)

Synthèse de deux références étudiées en direct (LiquidJournal : studio
d'apparence à aperçu vivant, thèmes métal, fonds personnels ; Orbita : fonds
monochromes immersifs, profondeur fond / contenu / flottant, apparitions au
défilement, traînée de curseur), traduite dans l'univers TradeVault : particules,
métal liquide, IA, profondeur. **Moins d'éléments, mieux exécutés.**

### Trois plans, trois matières

| Plan | Matière | Où | Règle |
| --- | --- | --- | --- |
| **Sol** | l'environnement (`html[data-scene]`) | derrière tout, fixe | un seul par écran, jamais derrière un composant |
| **Contenu** | le **voile** : remplissage blanc 1,8 %, arête haute d'1 px, aucun liseré complet, aucun flou | blocs de `.app-main` | un voile dans un voile redevient transparent |
| **Solide** | `--tv-plate-0/1` opaque | champs, pistes, cellules | ce qu'on saisit ou qu'on mesure |
| **Flottant** | verre : `--lu-float-fill` + flou 18 px, repli opaque | menus, feuilles, modales, palette, toasts | seul endroit où le flou existe |

### Environnements (le sol)

Cinq scènes procédurales, sans image ni réseau, choisies dans Apparence
(survol = aperçu sur toute l'app, clic = appliquer) : **Cosmos** (étoiles et
poussière d'argent), **Obsidienne** (défaut : minéral, grain fixe, une lumière
haute), **Horizon** (crêtes abstraites dans la brume), **Mercure** (nappes de
métal liquide), **Éclipse** (halo de lune, signature TradeVault). La photo
personnelle reste possible par-dessus. Le sol bouge à peine : la scène suit
le pointeur de quelques pixels (`transform`, aucun repeint) et, depuis D-025,
**suit la page** : la tuile d'étoiles glisse à mi-vitesse du défilement de
`<main>` (`.tv-ambient__sky`), la poussière selon sa profondeur, la pièce de
scène de 48 px au plus. Une **étoile filante** (60 à 110 px, 1 px, ~1,1 s)
passe toutes les 9 à 13 s dans les scènes étoilées (Cosmos, Éclipse, Horizon),
jamais en mouvement réduit, sur appareil modeste ou sur photo sans étoiles.

### Mouvement

1. Apparition : `lu-rise` (montée 18 px, 0,56 s) ; sous la ligne de
   flottaison, l'animation attend que le bloc entre à l'écran (un seul
   `IntersectionObserver`, `src/app/shell/useReveal.ts`).
2. Pages : même geste, cascade de 40 ms par rang.
3. Survol : le voile s'éclaircit d'un cran, rien ne décolle.
4. Curseur : celui du système, dans l'app comme sur la vitrine (D-036).
5. Parallaxe : scène seulement, amplitude ≤ 14 px au pointeur, ≤ 48 px au
   défilement ; le ciel suit la page à mi-vitesse (D-025).
6. Barre : la pastille de la page ouverte glisse d'une entrée à l'autre
   (`transform` + `width`, 420 ms, `cubic-bezier(.22,1,.36,1)`), aucune
   transition au premier rendu ni en mouvement réduit.

### La page coule (D-025)

Plus de page logée dans la fenêtre : `<main>` défile et la page descend avec
son fond. Ce qui est long s'allonge avec la page (`ScrollArea` n'est plus
qu'un repère). Deux exceptions voulues gardent une hauteur mesurée
(`hooks/useAvailableHeight`) : Jarvis (le fil et son champ au bas de l'écran)
et le mur Premium. Un graphe en `height: 100%` garde un parent de hauteur
fixe (tableau du Dashboard : `clamp()` en CSS). Garde-fou :
`tests/fullScreenPages.test.ts`.

### La lumière (D-031)

Quatre taches blanches et grises, fixes, derrière les pages
(`.tv-ambient__glow`, `argent.css`) et derrière la vitrine (`landing.css`).
Chaque bloc prend la lumière par le haut (`--lu-veil`), garde une arête claire
et pose une ombre courte. Le vert et le rouge n'éclairent qu'un résultat :
la case d'un jour du calendrier, par le bas. La courbe d'argent (`PnlCurve`)
montre un P&L cumulé ; son montant, à côté, porte la couleur.

### La barre (D-036)

40 px. Dock en **gorge** (ombre interne, arête basse claire) : cinq entrées
nommées (`DOCK_SECTIONS` : Accueil, Préparation, Journal, Analyse, Jarvis),
l'espace ouvert sur une pastille d'argent en relief. Une entrée ouvre la
première page de son espace ; infobulle au survol : son raccourci (G puis une
lettre, `PAGE_KEYS`). Réglages, Profil, Apparence et Abonnement sont dans le
menu du compte ; la boîte de réception derrière la cloche. Sous 1280 px, les
entrées gardent leur nom et perdent leur icône.

Sous le titre, les pages de l'espace ouvert sont une rangée de pilules
(`PageHead` → `SectionPages`, matière `.tv-subnav`), sur bureau comme sur
téléphone où elle défile ; un espace d'une seule page n'en a pas. Dans une
page, aucun sommaire : ses parties se suivent. Un choix de source ou de période
reste un sélecteur, à droite du titre.

Téléphone : Accueil · Journal · [+] · Statistiques · **Menu**, qui ouvre la
liste de toutes les pages.

### 3D et particules - un seul langage

Même runtime (`shared/ui/particle/runtime.ts`), mêmes points argentés
additifs, mêmes uniformes. Budget par appareil (`deviceBudget()`,
`shared/ui/deviceBudget.ts`) : cœurs, mémoire, `saveData`, écran étroit ⇒
moins de points (buste de Jarvis × densité, géométrie allégée du globe, de la
courbe et des barres) et DPR plafonné ; boucle
seulement à l'écran ; image fixe sous `prefers-reduced-motion`. Placements :
Jarvis (corps sur sa page, un seul buste : la scène de la conversation ne
le duplique plus), globe (horizon du chiffre héros, News), courbe d'equity
(Mistakes) - trois scènes, pas une de plus. La dictée de Jarvis parle la
même langue en 2D : un monticule de points argentés d'où chaque mot entendu
s'envole vers sa place (`particle/VoiceMound.tsx`, vraie reconnaissance
vocale, aucune phrase simulée).

### Ce qui a été retiré

La nappe conique floutée à 40 px qui tournait en continu sur 160 % de
l'écran, la dérive animée des lumières d'ambiance et les nappes en double
(`body`, `body::before`, `.tv-ambient::before`) : un environnement unique les
remplace.

## 1. Le langage Liquid - verre iOS 27 + matière Revolut

Depuis le 31 octobre 2026 (spec :
[`superpowers/specs/2026-10-31-liquid-design-language-design.md`](superpowers/specs/2026-10-31-liquid-design-language-design.md)),
le produit parle **Liquid** :

- **Le verre flotte, le contenu se pose.** La couche de navigation (rail,
  barre mobile, barre compacte d'en-tête, menus, panneaux de sélection,
  feuilles, palette, toasts) est en verre : translucide, flouté, arête
  spéculaire d'1 px, ombre noire. Les cartes de contenu restent des plaques
  opaques - un chiffre ne se lit jamais à travers un flou.
- **Papier peint d'ambiance** : trois nappes très floues dans la teinte du
  thème, fixes (`body::before`), sous tout le produit. Aucune animation.
- **Matière Revolut** : cartes à grand rayon (22), un chiffre héros par écran,
  actions rondes (`ActionButton`), listes à pastilles.
- **Rayons concentriques** : contrôles 12-14, cartes 22, feuilles 28, coque 32.
  Les boutons d'action sont des **rectangles adoucis pleins, texte blanc** ;
  les pilules restent aux sélecteurs (compte, puces, entrées du rail).
- **Grand titre** (Large Title) sur chaque page, dérivé de la navigation, et
  barre compacte de verre au défilement.

Ce qui suit (grammaire Lucid, deux verts, plaques) reste vrai pour le
**contenu** ; la coque et les surfaces flottantes suivent Liquid.

### Héritage : le langage Lucid - le calendrier comme référence

Référence esthétique assumée : captures de Lucid Trading
([`assets/lucid/`](assets/lucid)). **On copie la grammaire** - noir profond,
un seul vert menthe, cartes plates à grand rayon, libellés en petites capitales
espacées, chiffres énormes et tabulaires, segmented controls, calendrier
teinté, barre mobile flottante - **jamais** le logo, la marque, les textes ni
le produit de Lucid.

La page Calendrier (`features/calendar/CalendarPage.tsx`) est la référence de
composition de **toute l'app connectée** : plaques plates, cases compactes,
liserés discrets, titres de panneau à 14 px, chiffres tabulaires. Les anciens
jetons `--tv-relief-*` restent compatibles mais ne peignent plus de relief.
L'élévation est réservée aux modales et menus ; une carte de graphique ou de
statistique ne change plus de fond au survol.

`PageContainer` porte la marge verticale commune et le cadre unique `PAGE_WIDTH` (classe
`.tv-frame` : un palier de largeur et de marge par famille d'écran, `styles.css`), partagé par la barre du haut, l'en-tête et l'attente de page (`PageLoader`) - plus d'écart entre deux pages d'une même section, y compris pour les pages à hauteur mesurée (ref transmise
directement). Les pages de réglages (Réglages, Profil, Apparence, Abonnement - Brokers est
masquée, `HIDDEN_PAGES`) passent `measure="settings"` : même cadre que l'en-tête,
et dedans `SETTINGS_WIDTH` (pleine largeur, elle aussi) ; la page Abonnement
centre sa carte d'achat (1040 px) - le bord
gauche ne bouge pas d'un onglet à l'autre. **Pages condensées (D-028)** : sur grand écran, une page se
répartit en colonnes au lieu de s'allonger - grilles à `xl` (1280 px) et `2xl` (1536 px), rangée de huit
KPI sur une ligne (`.tv-kpi-grid-4` à huit enfants), panneau secondaire à droite (Objectifs du Plan) ;
sous 1280 px la page reste empilée. Pas de sous-titre qui explique : le titre de section suffit (D-020). La disposition reste propre à l'usage : courbe dominante au Dashboard,
tableau sur ordinateur et cartes à deux rangées sur mobile dans le Journal
(instrument et P&L au-dessus, contexte et actions dessous), colonnes de saisie
dans le Calculateur, conversation
plein cadre dans Jarvis. Les navigations segmentées et barres d'outils partagent
les angles adoucis du calendrier. La checklist utilise le même fond calme,
sans champ de particules ni flash plein écran.

**Noir et blanc, le vert réservé à la donnée (TradeVault, 2026-12-20) :**
1. L'**accent** (`--tv-accent` `#dfe3e7`, argent) = une action : pastille
   active blanche à texte noir, focus blanc. Les CTA sont en **métal noir en
   relief** (modèle : « Réglages » de Préparation) : face graphite bombée,
   brossage presque invisible, liseré chromé clair-sombre-clair, biseau
   intérieur, ombre portée noire courte ; texte blanc. Une seule recette pour
   `btn-primary`, `top-nav-cta`, `tv-entry-button`, `btn-accent`,
   `btn-ghost`, `btn-subtle` (`theme/argent.css`). Aucun vert ni cyan hors de
   la donnée.
2. Les **blocs** n'ont plus de plaque dans `.app-main` : `glass`,
   `dash-panel`, `tv-kpi`, `stat-card*`… perdent fond, liseré et ombre - les
   sections se séparent par l'espace et leurs titres. Les surfaces qui
   flottent (modales, feuilles, menus, sélecteurs) restent opaques : elles
   sont rendues hors de `<main>`.
3. Les **KPI de ratio ou de compte** (taux de réussite, PF, R moyen, jours
   gagnants, discipline) sont à l'encre blanche ; vert et rouge restent aux
   montants de P&L (chiffre héros, P&L du mois, meilleur trade, R total).
4. Le **décor 3D** est vivant et honnête (`shared/ui/particle/`) : Jarvis a
   un corps en particules sur sa page (`ParticleAgent`, le geste suit son
   activité - écoute, réfléchit, parle ; la tête suit le curseur, anneau au
   clic) ; globe en particules (`ParticleGlobe`) sous le chiffre héros, teinté
   par le P&L de la période, et sur News, LIBRE (sans carte ni liseré, bords
   fondus, collée à gauche du fil, elle se tourne à la main avec élan puis
   revient sur la région de la publication visée ; accent argent) ; courbe d'equity en particules (`ParticleEquityCurve`, vraies
   valeurs, creux sous le plus haut en rouge) en bas de Mistakes, avec ses
   cinq métriques et leur `n`.
5. La **coupe Orbita** (modèle orbitajournal.com, 2026-12-20) : barre de
   40 px, dock en gorge de 32 px (entrées de 26 px, l'active porte son nom sur
   une pastille qui glisse ; cinq entrées nommées, D-036) ;
   chaque page ouvre sur son titre visible (26 px, 600, -0,03 em), le même mot
   que dans la barre et sans phrase dessous (D-030), actions à droite - le tableau de
   bord garde son chiffre héros pour titre ; sections titrées en 15 px avec une
   phrase de 13 px (`tv-section-*`) ; libellés en casse de phrase ; CTA et
   boutons fantômes en pilule qui se soulèvent d'un pixel au survol. La
   matière reste TradeVault (noir, argent, métal).
6. La **donnée** (`--tv-chart-green` `#61f8ab` / `--tv-chart-red`) = un résultat : texte
   coloré ou surface à ~10 % d'opacité, jamais un aplat. Le P&L **ne suit aucun
   thème**.
7. Un titre n'est jamais peint en vert (le contre-temps d'une accroche est gris).

**Ce qui ne change jamais** : rien ne rayonne (ni ombre colorée, ni halo, ni
`animate-ping`, ni dégradé sur un texte, un bouton ou une carte ; les seules
lumières permises sont le papier peint fixe, l'arête spéculaire blanche d'1 px
du verre et - décision du propriétaire du 2026-11-15 - une lueur d'ambiance
très légère DERRIÈRE les blocs : deux nappes radiales en arrière-plan de
chaque page (`.tv-page::before`) et de quelques blocs de la vitrine
(`.tv-glow`), intensité `--tv-glow-alpha` plafonnée à 0.08, et une lumière
douce sous les cartes de contenu par le seul jeton `--tv-card-glow` (alpha ≤
0.3, flou large, jamais un anneau)) - la profondeur vient de la valeur des surfaces, d'un liseré quasi
invisible et, pour ce qui flotte, d'une ombre noire ; le verre n'est jamais
posé sur une carte de contenu (`tests/liquidGlass.test.ts`) ; chiffres tabulaires partout ;
plancher de lisibilité 10 px (12 px pour du texte à lire) ;
`prefers-reduced-motion` respecté ; la zone Trustpilot (`#00b67a`) est gelée.

## 2. Thèmes et tokens

- Thème par défaut : **`lucid`** (`DEFAULT_THEME_ID`, `src/app/utils/themes.ts`).
  Autres thèmes intégrés : `vault`, `graphite`, `steel`, `amber`, `indigo`,
  `jarvis`, plus le studio de thèmes (Réglages → Apparence).
- Le thème actif réécrit la teinte/chroma oklch (`--tv-primary-h/-c`) ; les
  rampes en dérivent. Une couleur **codée en dur** ignore le thème : c'est le
  bug de couleur le plus fréquent (`tests/themeCoverage.test.ts` le traque).
- Le `:root` de `src/styles.css` est le **repli SSR / sans JS** : il doit rester
  identique au thème par défaut. Changer le défaut = changer les deux.
- Stockage par appareil : `tv-themes-v2` (thèmes) et `tv-theme-vars-v2`
  (variables résolues), purgés à la déconnexion.
- Palette `lucid` (TradeVault) : fond `#010102` · carte `--tv-plate-1` `#08080a` ·
  tuile `--tv-plate-2` `#0e0e10` · creux `--tv-plate-0` `#050506` · accent
  argent `#dfe3e7` (clair `#ffffff`) · CTA noir `#0a0a0b` · P&L
  `--tv-chart-green` `#61f8ab` / `--tv-chart-red` `#f87171`. La vitrine suit
  la même palette (`.landing-root`) · liseré `rgb(255 255 255 / .08)`. Couche
  de surcharge : `src/app/theme/argent.css`.

**Grammaire de surface** : `.glass`, `.panel`, `.stat-card*` rendent la
**même** plaque opaque de contenu (le nom historique `.glass` ne veut plus dire
« verre »). Le verre, lui :

| Classe | Matériau | Usage |
| --- | --- | --- |
| `.tv-glass` / `.tv-glass-solid` | `--tv-glass-fill` (52 %) / `-solid` (90 %), flou sur `::before` | Coque : capsules, barres |
| `.rail`, `.bottom-nav-shell`, `.page-compact-bar` | idem, réglés pièce par pièce | Rail, barre mobile, barre compacte |
| `.glass-strong`, `.tv-dialog`, `.tv-pop`, `.section-menu` | `--tv-glass-fill-strong` (94 %) | Modales, feuilles, menus, sélecteurs |

Le flou d'une pièce qui contient des éléments `fixed` se pose sur `::before`
(un `backdrop-filter` ferait de son porteur leur bloc conteneur). Tout flou a
son repli opaque : `@supports not (backdrop-filter…)` et
`prefers-reduced-transparency`.

## 3. Typographie

**Une seule police : Geist** (D-023, 2026-12-20, modèle Orbita) - texte,
interface et chiffres, sur l'app comme sur la vitrine ; Inter n'est plus que
le repli immédiat de chaque jeton. **Tous les chiffres sont tabulaires**
(2026-12-21) : `font-variant-numeric: tabular-nums` + `tnum` sont posés sur
`body` (et `.landing-root`), donc un chiffre mêlé au texte - date, compteur,
mention - a le même dessin que le chiffre héros du Dashboard, sans changer sa
graisse ni sa taille. Historique ci-dessous.

**Texte et interface : Inter** (historique, remplacé par Geist), sur l'app connectée comme sur la vitrine
(décision du propriétaire, 2026-12-12 - la référence est le terminal de
backtest Alltra, qui écrit en Inter). `--font-lucid` (nom historique) porte
Inter ; `body.tv-app-type` (posé par `shell/App.tsx`) l'applique, modales
comprises, avec le dessin standard d'Inter (`font-feature-settings: normal`,
approche 0). La vitrine garde ses alternates `cv02`/`cv03`/`cv04`/`cv11`.
Les polices ne viennent plus de Google : Geist est servie par le site (`public/fonts/`, D-032).

**Chiffres** (historique, remplacé par Geist tabulaire) : Lexend tabulaire (`--font-figure`, repli Inter), chargée depuis
Google Fonts (400-800) - décision du 2026-12-16 : un dessin légèrement plus
épais et naturel, dans l'esprit des tableaux de bord de prop firms
(MyFundedFutures). Trois graisses pour trois rôles - le chiffre héros à 700
dans sa classe (`.dash-hero-figure`, `.rp-hero-figure`…), la valeur balisée
`.tv-figure` à 600 (`--tv-numeric-weight`), le chiffre secondaire (`tv-num`,
`tabular-nums`, champs, calendrier) à la graisse du texte qui l'entoure ; axes
de graphique à 500, `tv-figure-secondary` à 500. Les libellés `.tv-label`
restent en Inter (`--font-lucid`) : ce n'est pas un chiffre. L'ancien
sous-ensemble ExtraBold forcé (`TradeVault Numerals`) est retiré. Ne jamais
augmenter une taille pour renforcer un chiffre ; conserver sa couleur
sémantique et `tabular-nums` pour les colonnes, montants et axes.
`numericText` reste utile pour les nombres inclus dans le Markdown et les
notifications ; la couverture des chiffres ne dépend plus de ce balisage.
Échelle à rôles `--tv-t-*` : `display` (44, chiffre héros), `h1` (30, grand
titre `.tv-large-title`), `h2` (20), `h3` (15), `body`, `body-sm`, `caption`,
`micro` (11, plancher). Chiffres : `.tv-figure`
(tabulaires). Libellés : `.tv-label` (petites capitales espacées). Détail :
skill `typography`.

**Densité de l'app** (`html.tv-app`, fin de `styles.css`) : l'app connectée
a une base FLUIDE - `clamp(13.5px, 10px + 0.3vw, 15px)` au bureau,
`clamp(13px, 3.6vw, 14px)` sur téléphone - pour qu'un écran plus grand montre
la même composition, pas des blocs plus gros ; toute mesure Tailwind en rem
suit. Échelle resserrée : `display` 36 (32 mobile), `h1` 24 (22), `h2` 17
(16), `h3` 14, `body` 13,5 (13) ; rayons d'un cran plus petits ; héros,
disques d'action (40 px), champs (36 px), tuiles de chiffres et rangées de
réglages ont leur mesure au même endroit. Les pas `density` sont `p-3 md:p-4`
(carte), `p-2.5 md:p-3` (serré), `p-4 md:p-5` (héros). Une taille de texte
arbitraire ≥ 14 px s'écrit en rem pour suivre. Tableau de bord du bureau :
rangée de la courbe plafonnée à 300 px, ses quatre chiffres en bandes fines.
La vitrine ne change pas. Les champs de l'app sont à 13,5 px :
le zoom de saisie d'iOS est coupé par `maximum-scale=1`, posé sur la balise
viewport par `shell/App.tsx` pour l'app seule.

## 4. Motion

**Ressort Liquid** : `--tv-spring` (courbe `linear()` à peine amortie, repli
sur `--tv-ease`) et `--tv-dur-spring` (340 ms) portent les états qui glissent -
pilule active du rail, montée d'une feuille sur téléphone. Pression :
`--tv-press` (`scale(.97)`). Plafond : 300 ms, 360 ms pour un ressort ou une
feuille.

La loi (skill `motion`) autorise huit keyframes - `styles.css` en contient
encore davantage (dette à résorber, sans en ajouter) -, **300 ms maximum dans l'app**, uniquement
`transform` et `opacity`, jamais `transition-property: all`. Pas de Framer
Motion. Reveal au scroll réservé à la landing (GSAP, contenu visible par
défaut). Recharts reste hors du chunk initial (chargé paresseusement).
Les graphiques utilisent `useChartAnimation` : 260 ms, arrêt immédiat des
animations en préférence réduite (y compris lors d’un changement du réglage système).
Effet compteur de Lucid : `RollingFigure` (`shared/ui`) fait rouler un chiffre
qui change - tuiles `Metric`/`Kpi`, P&L du tableau de bord - avec les
keyframes du prix animé (`prix-entre`/`prix-sort`), aucune nouvelle keyframe.
Le rail se plie en 220 ms : seule sa largeur s'anime, les icônes ne bougent
pas, les libellés disparaissent. Détail : skill `motion`.

**Exception : le cœur neuronal de Jarvis** (`shared/ui/JarvisNeural.tsx`,
moteur `shared/ui/neural/`). Comme `JarvisOrb`, il est décoratif par
décision produit : on doit VOIR l'agent respirer, écouter, comprendre,
analyser, réfléchir, réviser, rédiger, parler - huit formes de particules et
des morphings de ~850 ms entre elles. Il ne vit que sur les surfaces de
Jarvis (accueil de la conversation, présence compacte de 40 px posée sur le
champ de saisie, scène vocale « live »), un seul à la fois. Le petit cœur de
la présence ne gèle pas au repos (`keepAlive`) : figé, il se lirait comme un
Jarvis éteint, et à 40 px il ne coûte presque rien. Son halo vient du mélange additif de
points sur un canevas : aucune ombre, aucun `filter`, aucun bloom. Garde-fous
non négociables : WebGL sans dépendance, calcul sur la carte graphique, rien
par particule côté JavaScript, arrêt hors écran / onglet caché / repos
prolongé, 30 images/s pour respirer, densité adaptée à l'appareil et réduite
en direct si les images arrivent en retard, image fixe sous
`prefers-reduced-motion`, repli sur `JarvisOrb` sans WebGL.

**Changement de page** : un seul mouvement, mais un geste par espace
(2026-12-21). `PageTransition` pose `data-enter` et `data-enter-scope` sur
l'enveloppe : `rise` (Dashboard, Jarvis), `slide` (Journal, Calendrier,
Bibliothèque, Setups manqués), `zoom` (Analytics, Erreurs, Rapports,
Monte-Carlo, Saisonnalité), `drop` (Checklist, Plan, Objectifs, News,
Calculateur), `fade` (Réglages, compte). Tous durent 300 ms, en `transform` +
`opacité` uniquement. Sur les pages sans blocs animés, c'est l'enveloppe
(`.page-in`, `tv-enter-*` dans `theme/argent.css`) qui porte le geste ; sur
celles dont les blocs portent `.dash-arrive`, l'enveloppe ne fait que fondre
(180 ms) et le geste est porté par les blocs (`--enter-kf`). Jamais deux
voyages superposés, réduits en `prefers-reduced-motion`. Jarvis et
le mur Premium mesurent leur hauteur AVANT la peinture (`useAvailableHeight` :
effet de mise en page, `offsetTop` insensible aux `transform`,
`ResizeObserver` synchrone) et la barre de tête se remplit avant la peinture
(`usePageActions`/`usePageLead`) : la première image est la bonne.

**Exception : l'onboarding** (`features/onboarding/`). C'est la seule surface
connectée autorisée à être cinématique - on y passe une fois, et c'est là que
le trader décide si TradeVault est fait pour lui. Elle peut dépasser 300 ms
(entrées jusqu'à ~600 ms, allumage ~1,2 s) et porte ses propres keyframes
`onb-*`, mais garde le reste de la loi : `transform`/`opacity` (plus le tracé
`stroke-dashoffset`), aucune boucle décorative, rien ne rayonne, tout se
réduit à un fondu sous `prefers-reduced-motion`. Elle a aussi le seul **son**
du produit, synthétisé en Web Audio (`onboardingSound.ts`) : jamais avant un
geste, coupable et mémorisé, silencieux en cas d'échec. Le thème choisi à
l'écran « apparence » s'applique à chaud à la séquence elle-même.
Sa sortie est une **métamorphose**, pas une coupure : la carte finale se vide
(`.onb-morphing`), puis le shell s'ouvre depuis son rectangle jusqu'au plein
écran (`.tv-morph-in`, `clip-path`, 760 ms en entrée-sortie, coupée sous mouvement réduit).
**Exception : le Mode Terminal de la checklist** (`features/checklist/TerminalMode.tsx`,
2026-11-22). La checklist d'origine (juillet 2026 : HUD « Pre-Trade OS », voix,
sons) rendue en vue plein écran du MÊME moteur de séance. Ce qu'elle a de plus
que l'app : une surface plein écran OPAQUE (aucun verre, aucune ombre) au papier
peint fixe - la grille du terminal à 3,5 % de l'accent sur `--tv-sky` ; des
étiquettes en capitales dans la pile mono du système (aucune police
téléchargée) ; le cœur `JarvisNeural` qui suit l'état de séance (Jarvis y
parle) ; le son Web Audio de l'onboarding, avec deux sons de la checklist
d'origine (`chime`, `alarm`) et le même interrupteur. Ce qu'elle garde de la
loi : aucune keyframe ajoutée, rien ne rayonne, couleurs du thème actif, tout
lisible sans son (sous-titres), au clavier, et sous mouvement réduit.

Son cadre est **épuré** depuis le 2026-11-15 (« trop slop AI ») : une colonne
centrée, la question en grand, une progression continue, et en bas le
**portrait** du trader qui se compose en pastilles - plus de codes de module,
de rail « calibration » ni de fiche « TRADER FILE ». Deux de ses effets
reviennent dans tout le produit, en **clin d'œil** : le liseré qui se trace
autour d'un choix (`TraceRing`, 280 ms dans l'app) et son ciel de points
fixes (`--tv-sky`, papier peint statique de l'app et de la vitrine).

## 5. Primitives (`src/shared/ui`)

Import unique : `import { … } from "@/shared/ui"`. `shared/ui` n'importe jamais
`app/`.

| Catégorie | Exports |
| --- | --- |
| Typographie | `Display`, `Heading`, `Text`, `Label` |
| Actions | `Button`, `ActionButton` (disque 52 px + libellé, rangée d'actions façon Revolut), `Chip`, `RemovableChip` |
| Saisie | `Input`, `Textarea`, `RichTextarea` / `RichTextView`, `Select`, `Field`, `DateField`, `TimeField`, `SelectPicker`, `MultiPicker`, `RangePicker`, `ColorPicker`, `ChoiceGroup`, `Disclosure`, `FormSection` / `FormLabel` (sections numérotées qui se cochent, pastille obligatoire ou de catégorie) |
| Pages de paramètres | Listes groupées d'iOS : `SettingsHero` (carte héros commune - disque, surtitre, titre 20 px, phrase, chiffres `SettingsFact` ou action à droite), `SettingsGroup` (titre micro aligné sur le texte, plaque rayon 22, rangées de 60 px, filet rentré), `SettingsRow` (nom + aide à gauche, commande à droite), `SettingsAction` (rangée cliquable, icône en tuile de 32 px), `.tv-set-item` (rangée d'information), `Toggle` (46 × 28, ressort) - jamais de carte dans une carte |
| Surfaces | `Card` (+ `CardHeader/Title/Body`), `Modal`, `Sheet`, `PageContainer` |
| Structure de page | `PageHeader`, `SectionHeader`, `SubNav`, `PageToolbar` |
| Données | `Kpi`, `KpiGrid`, `Metric`, `Badge`, `EmptyState` |
| Marque | `BrandWord`, `JarvisMark`, `JarvisOrb` |
| Utilitaires | `cn` (clsx + tailwind-merge), `usePopPlacement` ; jetons dans `tokens.ts` |

Réutiliser avant de restyler. Graphes : `app/trading/chartTheme.ts` +
`EquityChart` ; couleurs P&L via `--tv-chart-green/red`.

## 6. UX

- **Navigation** : source unique `PAGES` / `SECTIONS` (`src/app/types.ts`) →
  `shell/navigation.ts` → Sidebar, barre mobile, palette ⌘K. Six sections dans
  l'ordre d'une séance : Dashboard · Préparation · Journal · Analyse · Coach ·
  Stratégie (+ Réglages). Le rail est un panneau de verre pleine hauteur,
  pliable (232 px / 72 px), structuré comme un index : sections numérotées
  (01-06), pages de la section active déployées en arborescence sous son
  entrée, Inbox et Réglages en pied d'index, compte et profil en pied de rail.
  L'état actif est unique : fond teinté discret, icône et libellé éclaircis,
  trait d'accent de 2 px à gauche ; aucun rebond ni reflet. Chaque page porte
  un **grand titre**
  (`PageHead`, dérivé de `SECTION_META` / `PAGE_META`) au-dessus de la rangée
  d'origine onglets/actions ; une barre compacte de verre le reprend au
  défilement. Barre mobile **solide** : onglet actif sur tuile, « + » central
  plein. Sur téléphone, une modale monte du bas (feuille).
- **Pages à hauteur mesurée** : Jarvis et le mur Premium seulement
  (`hooks/useAvailableHeight`) ; toutes les autres pages coulent (D-025).
- **États** : chargement **en un temps**, sans squelette (2026-11-15) - place réservée, données lues tout de suite quand elles sont locales (conversations Jarvis) ou préchargées (boîte de réception), et au-delà de 320 ms un seul anneau (`PageLoader`) ; état vide qui
  guide vers l'action ; erreur honnête (un `PageErrorBoundary` par page et par zone du
  cadre - barre du haut, barre mobile, chaque modale : seule la zone en panne s'efface,
  une modale en panne se ferme).
- **Formulaires** : écriture optimiste, brouillons autosauvegardés
  (`useDraftAutosave`), aucune perte silencieuse.
- **Mobile** : barre flottante (onglets de 44 px), densité de l'app (§3), zéro
  débordement horizontal (vérifié de 360 à 1920 px). Aucune bulle flottante
  au-dessus de la barre : le compte actif et Jarvis vivent dans l'en-tête
  (`MobileActions`), la bulle de Jarvis ne paraît que pour refermer son
  panneau.
- **Gabarits proscrits dans l'app** (passe du 2026-12-12) : liseré coloré sur
  le bord d'une ligne ou d'une case (l'état se dit par le texte, une pastille
  ou une teinte de fond) ; sourcil en capitales au-dessus d'un titre ;
  pastille teintée autour de chaque icône d'une liste ; icône centrée
  au-dessus du libellé d'une case de chiffre ; glyphes texte (✕, ★) à la
  place d'une icône. La couleur d'un montant suit son **signe**, jamais son
  rang : un « pire mois » gagnant reste vert.

Le laboratoire Monte Carlo privilégie un graphe, quatre chiffres et un éditeur
compact (modal sur mobile). Les vues Capital / Drawdown / Objectif partagent
la même simulation. Médiane linéaire, bandes centrales 50 % / 90 %, nuage de
densité des 10 000 trajectoires et lecture clavier/tactile ; aucune courbe
lissée qui inventerait des valeurs. Une comparaison garde le même axe.
La provenance et le nombre de trades restent visibles ; explications détaillées
et méthode sont repliées. Les bandes sont des quantiles par instant, pas un
intervalle de confiance sur l'edge. Les trajectoires extrêmes hors cadre ne
sont pas retirées des calculs ; la méthode l'explicite.

## 7. Landing et marketing

Même langage **Liquid** que l'app (lot L9, novembre 2026), accent encore plus
rare : barre de navigation en capsule de verre, tout le contenu en plaques
opaques rayon 28 (`.lq-card`), papier peint de l'app, aucune lueur derrière les
captures, aucun bouton à ombre colorée, rien qui boucle. Structure : Héros
centré (comme l'accueil de l'app, capture du tableau de bord + téléphone) →
Confiance → Problème (+ capture Erreurs) → la boucle en quatre gestes (disques
façon `ActionButton`) → Produit en bento (`Tour.tsx` : Journal, Calendrier,
Analyses, Checklist) → Jarvis → Engagements → Tarifs (coût d'un reset face au
mensuel et à la licence, montants du catalogue) → FAQ → CTA. Classes `lq-*` en
fin de `landing.css`. Les captures viennent du banc `/dev/ui` (trades
d'exemple, mention « compte de démonstration » sous chaque groupe).

- **Les captures produit sont le protagoniste** de chaque section
  (« lead every section with a product screenshot »)
  (`src/assets/product/`, règles de nommage dans son README, vérifiées par
  `tests/productShots.test.ts`).
- Pas de dégradé d'ambiance, de halo, de mode clair ; accent jamais en aplat de
  section ni en fond de carte.
- Copy anglaise honnête, courte, concrète ; jamais de promesse de gain, de faux
  témoignage, de logo ou de compteur inventé. Détail : skill `landing-copy` et
  [`PRODUCT.md`](PRODUCT.md).
- **Logos de services tiers** (broker, plateforme) : uniquement le fichier
  officiel, dans `src/assets/brands/`, affiché tel quel - ni redessiné, ni
  retinté, ni posé sur un aplat d'accent. C'est sa couleur qui le fait
  reconnaître (Tradovate : onboarding et page Brokers). Sans fichier officiel,
  le nom en texte.

## 8. Vérification visuelle

`/dev/ui` (développement uniquement) monte les vrais composants de toutes les
pages, avec les fournisseurs de l'app et sa typographie. `?screen=calendar`,
`?screen=journal`, `?screen=dashboard`, etc. choisissent une page ; `&empty=1`
retire les trades de démonstration pour vérifier les états vides, `&leak=1`
leur donne une fuite mesurable (accueil, checklist, Jarvis). `screen=trade`,
`screen=controls` et `screen=icons` exposent les bancs dédiés au formulaire,
aux sélecteurs et au catalogue d’icônes. `screen=missedform` couvre la saisie d’un setup manqué. Les actions de page y sont montées comme dans le shell. La route ne
rend rien dans un build de production. Les pages qui chargent leurs propres
données demandent une session locale de test ou des réponses simulées.

## 9. Champs, filtres et icônes : contrat unique

Point d'entrée des règles : `src/shared/ui/selection.ts`. La géométrie est
implémentée dans `src/shared/ui/selection.css`, importé par `src/styles.css` ;
`SelectionPanel.tsx` est le seul moteur de panneau flottant. `Picker.tsx`
compose ce moteur, sans le recopier. Les dates, heures et couleurs passent
par le même moteur, y compris dans une modale ou un filtre de période.

| Besoin | Primitive à utiliser |
| --- | --- |
| Texte, nombre, note | `Field` + `Input` / `Textarea` ; `SignedNumberInput` pour un nombre signé (bouton +/− tactile, virgule décimale acceptée) |
| Note mise en forme (gras, italique, souligné) | `RichTextarea` (même peau que `Textarea`, mini-barre sur la sélection, ⌘/Ctrl+B/I/U) + `RichTextView` à l’affichage ; stockage en texte à marques (`shared/richText.ts`) |
| Un choix, plusieurs choix, période | `SelectPicker` (option `icon` : vignette à la place de la puce ; `custom` : la recherche devient une valeur hors liste), `MultiPicker`, `RangePicker` |
| Date civile, heure civile | `DateField`, `TimeField` |
| Choix courts visibles | `ChoiceGroup` (radio, clavier, état neutre) |
| Options avancées | `Disclosure` (titre, commande 44 px, corps espacé) |
| Filtres d’une page | `FilterControls` + `FilterSection`, choix inline, résumé actif et pied fixe |
| Commandes secondaires | `PageControls` (menu d’actions partagé) |
| Nouveau type de filtre | `SelectionPanel` + contrôle tiré de `selection.ts` |

**Géométrie :** champ de 44 px ; dans `tv-compact-form` (trades et setups manqués), 36 px sur pointeur fin et 44 px sur écran tactile, rayon `lg`. Texte `body-sm` (13 px), libellé
`tv-label`, séparation 12 px. Les nombres suivent `tv-figure`. Les sélections
restent neutres ; l'accent désigne l'action principale et le focus. Le P&L
et les erreurs gardent leurs couleurs sémantiques. Une page n'impose pas sa
propre hauteur, couleur de champ, animation ou logique de positionnement.

**Comportement commun :** portail hors des zones qui rognent ; placement
contre le déclencheur sur bureau, panneau centré sur mobile ; adaptation à la
fenêtre et au clavier virtuel ; recherche des longues listes ; clavier et
retour du focus. Une pile de panneaux fait fermer seulement le dernier par
Échap ou un clic extérieur : fermer une date dans une période ne ferme pas
le formulaire de trade situé dessous. Aucune temporisation ne retarde un choix.

`TimeField` accepte la saisie `HH:MM` ou quatre chiffres, et propose deux
listes à défilement **natif**. Faire défiler parcourt les options ; cliquer ou
utiliser les flèches sélectionne immédiatement. Le défilement ne réécrit pas
la valeur. Les minutes importées hors du pas restent disponibles. Pas de
`preventDefault` sur la molette, de `scroll-snap` obligatoire, ni de boucle
`scroll → setTimeout → état → smooth scroll`.

**Ajouter ou modifier un filtre :**
1. Choisir la primitive dans la table ; fournir la donnée, les libellés
   traduits, la valeur et `onChange` depuis la feature.
2. Ajuster une règle commune dans `selection.ts`, `SelectionPanel.tsx` ou le
   fichier `selection.css`, puis contrôler au moins une autre feature.
3. Vérifier ouverture en bas de fenêtre, mobile 360 px, clavier, Échap
   imbriqué, focus et absence de débordement. Un champ `TimeField` doit
   accepter `09:47` sans arrondi ni attente.

**Filtres de page :** `FilterControls.tsx` est le point d’assemblage commun au
Journal, à Analytics, à la saisonnalité et à l’Inbox. Exception voulue : le
calendrier économique n'a que **trois** filtres (importance, devises, date),
posés directement en pastilles `MultiPicker` / `SelectPicker` sur une seule
barre au-dessus du fil (2026-12-20) ; au-delà de trois, on revient à
`FilterControls`. Le déclencheur affiche le résumé actif (nom complet accessible, texte
tronqué si nécessaire) et son nombre. Toutes les `FilterSection` s’ouvrent
avec le panneau (plus d’accordéon) : un filtre est à **deux gestes** au plus,
et tout se règle d’un coup ; chaque section affiche sa valeur active à droite
de son libellé. Les options sont **inline**, jamais un second popover pour un
jour, un résultat, une devise ou un setup. Les listes montrent douze choix et
les sélections ; au-delà, « plus » et la recherche. Chaque page **mémorise**
ses filtres (`usePersistedValue` + `writeJSON`, clé `nsKey`).
Le pied reste fixe : réinitialiser, mention « mise à jour immédiate », terminer.
Les changements s’appliquent immédiatement ; seule une période personnalisée
attend « appliquer la période » après choix de ses deux bornes. La date reste
le seul panneau imbriqué, géré par la pile commune. Le défilement de secours
existe sur un petit écran ou avec clavier ouvert, mais les critères usuels
restent visibles sans scroll. Aucune requête réseau par choix de filtre.

**En-têtes légers :** `app/shell/PageHead.tsx` porte une seule barre principale
dans le flux. Les filtres remontent dans `usePageActions` ; le Journal garde
sa recherche et son accès aux filtres sur une seule ligne. Les vues, mois de
rapport, périodes d’equity et autres sélecteurs courts utilisent les mêmes
primitives `Picker` / `SelectionPanel`. Ne pas ajouter de rangées de pastilles
ni de bloc permanent de personnalisation au-dessus du contenu. `SubNav`
et `PageToolbar` gardent un cadre fin et une plaque neutre : un seul
contour par groupe, sans double cadre ni retour des onglets à la ligne.

**Jarvis :** cœur central persistant, hors du fil défilant, et bulles de phases
indicatives pendant l’attente (aucune coche ni progression inventée). Le noyau
clair et les particules sont rendus dans le même canevas, sans post-traitement.
Conversation bornée à 760 px pour la lecture, questions sur plaque 3,
réponses sur plaque 1, données dans les primitives KPI et tableaux denses qui
se replient. Les actions de réponse vivent dans `ResponseActions` ; la copie
utilise `responseTextOf` et n’emploie jamais le résumé tronqué envoyé à l’IA.
Le scroll ne suit une génération que si le lecteur est déjà en bas ; « dernier
message » y ramène explicitement. Le rendu progressif est court et peut être
terminé au clavier, depuis une commande fixe près du compositeur ; `prefers-reduced-motion` affiche immédiatement la réponse.
Les anciens blocs et leur Markdown sont mémoïsés pour ne pas être reparcourus
à chaque frappe. Les anciens tours bénéficient de `content-visibility`, sans retirer de message
du DOM ou de l’historique. Identité, focus et indicateurs utilisent l’accent du
thème ; aucun fond animé ni halo d’ambiance. Les moteurs, mémoire, quotas,
propositions et requêtes en cours restent indépendants de cette présentation.

**Notifications :** une seule anatomie de ligne, groupée par période ; les
avertissements/erreurs non lus passent dans « à traiter ». Le point et le poids
du titre indiquent le non lu, le liseré indique l’urgence. Sujet et date vivent
sur une ligne secondaire ; corps limité à deux lignes, détail et plan conservés
dans le détail existant. Ouverture, lecture et navigation sont des boutons
séparés. Catégories multiples et non-lues se combinent dans `FilterControls`.
Le chargement reprend la géométrie des lignes ; échec et réessai sont explicites.
Aucune notification de démonstration n’est ajoutée dans le produit.

**Saisie d’un trade :** panneau de 576 px maximum, hauteur ajustée au contenu (plafond 680 px / 86dvh). La première vue présente instrument, date, direction et risque/R ; le résultat calculé porte l’accent visuel dans le pied, avec une seule action d’enregistrement. Entrée soumet le formulaire valide. Les horaires restent résumés sur une ligne dépliable. Stratégie, notes et analyse restent facultatives, à la demande, sans onglets. Le détail broker et les métriques avancées restent accessibles sans concurrencer la saisie essentielle. Les nombres importants gagnent un cran typographique, Long/Short/BE gardent leurs signes et états sémantiques. Le bouton de saisie utilise `Button variant="entry"` (cadre court, angles `lg`, hauteur 36 px / 44 px tactile). Les setups manqués gardent le même langage de champs et une palette neutre.

**Dashboard (maquette Liquid v1, référence de la DA) :** en-tête titre + date du jour à gauche, Rechercher (⌘K, événement `tv:open-palette`), cloche et « + Trade » à droite ; héros centré - pilule du compte (`AccountSwitcher variant="pill"`), P&L de la période en chiffre héros, « P&L net · période · n trades », périodes CALENDAIRES Jour · Semaine · Mois · Année · Tout, puis quatre `ActionButton` (Trade, Importer, Checklist, Jarvis). Dessous : courbe d'equity (deux tiers) et quatre widgets `Metric` à jauge `track` qui affichent leur échantillon (taux de réussite, profit factor, R moyen, discipline) ; derniers trades en liste à pastilles et objectif du mois (progression, drawdown du mois, jours ouvrés restants - jamais de « drawdown restant » sans règle de compte). La page coule (D-025) : le tableau (courbe + chiffres, mois + derniers trades) a une hauteur fixe en CSS (`clamp(480px, 64vh, 640px)` sur ordinateur) et les derniers trades montrent autant de lignes entières que la place en contient. Le copilote Jarvis et la série de checklist ont quitté le Dashboard (Jarvis à un appui, série sur la page Checklist). Pages à vue unique : titre + sous-titre à gauche, actions à droite, même ligne. Les réglages Comptes présentent une liste unique, principal en premier ; nom, type et capital restent visibles. La sélection se fait par la ligne, les actions ponctuelles vivent dans son menu, l’ajout et le transfert existent une seule fois. Les modales, droits et calculs existants sont réutilisés.

**Calendrier économique (façon Forex Factory) :** un TABLEAU, une ligne par publication - heure (écrite une fois pour les publications simultanées), devise, impact en barres (3 rouge, 2 orange, 1 jaune), événement, réel, prévu, précédent - groupé par jour, trié par heure. La provenance est dans l'en-tête (« Vérifié · Forex Factory » + fraîcheur, ou « Horaires indicatifs » en repli). Les filtres (impact, devises, période) vivent dans les préférences du compte (`news.filters.v1`, `userPrefs`) : ils survivent à la fermeture du site et suivent le trader d'un appareil à l'autre.

**Pages contenues :** cadre unique `PAGE_WIDTH` (pleine largeur), graphiques moins hauts ;
Analytics organise tous ses blocs en Synthèse, Exécution et Timing, un groupe
à la fois. Le calendrier partage le même cadre que les autres pages.

**Setups manqués :** une colonne de synthèse - chiffre héros « R laissé sur la table », barres des six derniers mois calendaires (mois courant à l'accent, `n` au survol), puis deux `Kpi` (setups notés, R moyen) - et un flux groupé par mois façon relevé Revolut : disque d'instrument, symbole, date et raison en clair, R à droite dans une colonne fixe, captures dans la suivante. Les actions apparaissent au survol sur ordinateur, dans la fiche dépliée sur téléphone.

**Jarvis (à la Claude) :** conversation vide = un bloc centré dans la hauteur - sphère réduite, salutation au prénom selon l'heure locale, une phrase d'invitation, le champ (plaque rayon 24, s'éclaircit au focus, aucun anneau coloré), la ligne de confiance « Jarvis ne fait que lire ton journal » (bouclier à l'accent) et les questions mesurées en puces sous le champ. Dès le premier message, le fil prend la hauteur et le champ redescend. Réponses à plat sous la marque ronde, actions sans filet, relances dans la même puce que l'accueil.

**Rapport mensuel :** pleine largeur ; les mois clos à rapporter sont une bande de puces (un appui = un rapport). La feuille ouvre sur le verdict - P&L en chiffre héros, écart SIGNÉ au mois précédent - puis « L'essentiel » (constats tirés des chiffres), les quatre cases, la courbe et les semaines en cellules à barre (plus de graphe en barres doublé d'une table), les paires de sections côte à côte à l'écran, le débrief de Jarvis replié (toujours déplié sur le papier). La note « chiffres provisoires » n'existe que sur le PDF ; à l'écran la pastille « en cours » la porte.

**Monte-Carlo :** une seule barre d'outils - provenance, échantillon et filtre de stratégie à gauche, source et tirage à droite ; la lecture du graphe est une infobulle au bout de la légende ; l'avantage et les tests de résistance partagent une ligne. Le graphe et ses actions tiennent dans l'écran.

**La page coule (D-025, remplace « une app, pas des pages qui défilent ») :** plus de cadre logé dans la fenêtre ni de `PageContainer fit` ; `<main>` défile et le fond suit. Les blocs d'une page se suivent, sans sous-vues (D-030). `SubNav` ne sert plus qu'aux commandes d'un graphique et à la fenêtre de Jarvis. Jarvis et le mur Premium gardent une hauteur mesurée. Vérifié par `tests/fullScreenPages.test.ts`.

**Icônes :** `src/shared/ui/icons.tsx` reste le point d’entrée commun et garde les noms historiques (`Trash2`, `ChevronDown`…) : changer un dessin ne touche aucun point d’appel. Depuis le 2026-12-12 (décision du propriétaire : Lucide faisait « gabarit »), les icônes génériques viennent de **Phosphor** (graisse « regular », trait 1,5 sur 24) et les écrans métier ont leur dessin, `src/shared/ui/tradeGlyphs.tsx` : bougies (Analyses, Journal), alerte à bougie (Erreurs), mire à impact décalé (Setups manqués), ligne d’entrée + stop pointillé (Calculateur), éventail de trajectoires (Monte-Carlo), chemin si/alors (Plan), vague annuelle (Saisonnalité). Même grille que Phosphor (24, trait 1,5, bouts ronds, `currentColor` seul). Garder le nom de page à côté dans la navigation. Une classe `fill-*` bascule sur la variante pleine. La vitrine importe encore Lucide directement (hors périmètre de la refonte).
