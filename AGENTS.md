# AGENTS.md

Instructions pour tout agent IA (et tout contributeur) sur TradeVault — journal
de trading et espace de performance, avec Jarvis comme coach IA. React 19 +
TanStack Start/Router (SSR via Nitro, Vercel), Tailwind v4, Supabase
(REST + RLS), Recharts, Bun.

**Commencer par [`docs/README.md`](docs/README.md)** (carte de la doc et « où
modifier quoi »), puis [`docs/FEATURES.md`](docs/FEATURES.md) pour localiser une
feature. Architecture et règles de placement : [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Où intervenir

- Écran de l'app connectée → `src/app/features/<feature>/`
- Cadre, navigation, ⌘K → `src/app/shell/` ; liste des écrans : `PAGES` /
  `SECTIONS` dans `src/app/types.ts`
- Landing et pages publiques → `src/app/public/`
- Code trading partagé côté client → `src/app/trading/`
- Calcul pur (partagé avec le serveur) → `src/domain/`
- Moteurs (discipline, motifs, Monte Carlo, notifications, IA…) → `src/modules/`
- Serveur, crons, paiement → `src/backend/` + `src/server.ts`
- Schéma → `supabase/migrations/` (additif)

Nouveau fichier : le placer selon `docs/ARCHITECTURE.md` §7. Supprimer un
fichier : uniquement avec la preuve qu'il n'est ni importé (statique,
dynamique, `lazyPage`, `import.meta.glob`) ni lu en chaîne par un test, un
script ou la config.

## Commandes et portes

`bun install` · `bun run dev` (:8080) · `bun run preview` (:4173) ·
`bun run typecheck` · `bun run lint` · `bun run build` · `bun test`.
**Avant tout push : typecheck → lint → build → test**, tous verts. La CI relance
les tests sous `TZ=America/New_York` et `TZ=Pacific/Auckland` : pour une date
métier, `todayLocalDate()` / `localDateOf()` (`src/shared/calendar-date.ts`),
jamais `toISOString().slice(0, 10)`. Détail : [`docs/DEVELOPMENT.md`](docs/DEVELOPMENT.md).

Plusieurs tests **lisent les sources** (chemins et contenus) : lancer toute la
suite ; ne jamais affaiblir une assertion pour passer.

## Règles non négociables

- **Chiffres** : calculés par les moteurs déterministes (`domain/`, `modules/`) ;
  Jarvis ne fait que les formuler. Toute statistique affiche son `n` ; aucune
  formulation causale ; aucun chiffre sous l'échantillon minimum.
- **Le résultat, jamais le processus** (règle universelle, 2026-11-25) :
  l'écran montre ce que le trader doit savoir ou faire, jamais comment le
  produit l'a obtenu. Jamais affichés : modèle ou fournisseur IA, appel IA,
  cache, étapes de raisonnement, traces d'outils, méthode ou formule de calcul
  (« jugé sur… », « P&L ÷ risque », « 10 000 trajectoires »), niveau de
  confiance, origine d'une valeur (détectée / calculée / estimée). Permis : la
  valeur, son unité, son `n`, une attente neutre (indicateur, sans décrire le
  travail) et une seule marque d'action « à vérifier » sur une valeur
  incertaine. Les diagnostics restent dans `/dev/*`. Garde-fou :
  `tests/outputNotProcess.test.ts`. Voir [`docs/PRODUCT.md`](docs/PRODUCT.md).
- **Jarvis n'écrit rien directement** : outils en lecture seule ; seule voie
  d'écriture = une proposition acceptée par le trader. Voir [`docs/AI.md`](docs/AI.md).
- **Données** : RLS owner-only, secrets uniquement côté serveur, migrations
  additives. L'app de dev parle à la base Supabase **réelle** : jamais de SQL
  destructif ; comptes de test `tv*@test.dev` supprimés après usage.
- **i18n** : trois systèmes à ne pas mélanger (app `useT()`, landing
  `useLandingT()`, `SSR_LANG`). Anglais par défaut, changement de langue
  uniquement par choix explicite. Toute clé ajoutée dans `translations.ts` et
  `fr`. Aucune chaîne visible codée en dur.
- **Design** : langage **Liquid** — verre d'iOS 27 pour la COUCHE DE
  NAVIGATION (rail, barre mobile, en-tête collant, menus, feuilles) ; le
  contenu n'a PLUS de plaque dans `.app-main` : un VOILE à peine visible
  (`--lu-veil`, sans flou ni liseré), chiffre héros, actions rondes ; le flou
  ne vit que sur le verre FLOTTANT (`--lu-float-*`, avec repli opaque) ; un
  seul environnement de fond, au choix parmi cinq (Apparence, `data-scene`) ;
  D-024, 2026-12-20. Thème par
  défaut **`lucid`**, identité LUNEA noir et blanc (fond `#010102`, accent
  argent `#dfe3e7`, CTA noir métallique en relief à texte blanc, KPI de ratio
  en blanc, aucun vert hors des MONTANTS de P&L `#61f8ab`, 2026-12-20) ;
  **coupe Orbita** (modèle orbitajournal.com, 2026-12-20) : barre de 40 px à
  dock en gorge personnalisable (pages épinglées, menu « Plus », raccourcis
  G + lettre, D-025), titre de page visible 26 px + une phrase, pleine
  largeur jusqu'à 1920 px avec pages condensées en colonnes à `xl`/`2xl`
  (D-028), sections titrées en 15 px, CTA en pilule ; décor 3D vivant
  (`shared/ui/particle/`) : Jarvis a un corps en particules sur sa page,
  globe en particules sous le chiffre héros et sur News, courbe d'equity en
  particules en bas de Mistakes ; la page COULE (plus de page logée dans la
  fenêtre, le fond suit le défilement, étoiles filantes discrètes, D-025).
  Le `:root` de `src/styles.css` reste
  identique au thème par défaut. Une seule police, **Geist** (D-023), pour le
  texte, l'interface et les chiffres tabulaires (repli Inter), à la graisse
  de leur rôle (héros 700, valeur 600, secondaire = texte). Verre = jetons `--tv-glass-*`, flou porté par
  `::before`, replis opaques obligatoires ; **jamais** sur une carte de
  contenu. Papier peint d'ambiance fixe permis, et une lueur d'ambiance
  TRÈS légère derrière les blocs (`.tv-page::before`, `.tv-glow`, plafond
  `--tv-glow-alpha` ≤ 0.08, et sous les cartes le seul jeton `--tv-card-glow`,
  alpha ≤ 0.3 — décision du 2026-11-15) ; à part elle, rien ne
  rayonne (ni ombre colorée, ni halo, ni `animate-ping`, ni dégradé sur un
  texte, un bouton ou une carte) — seules les surfaces qui flottent portent
  une ombre, noire.
  Boutons d'action : rectangles adoucis en métal noir brossé (face graphite,
  liseré chromé, biseau ; recette unique dans `theme/argent.css`), texte
  blanc — seule exception voulue à « pas de dégradé sur un bouton ». Le P&L garde ses
  couleurs fixes. Primitives `src/shared/ui`. Charger les skills de
  `.claude/skills/` avant tout travail d'interface. Voir [`docs/DESIGN_SYSTEM.md`](docs/DESIGN_SYSTEM.md).
- **Champs et filtres** : contrat unique `src/shared/ui/selection.ts`, moteur
  `SelectionPanel.tsx`, composants `Input`, `DateField`, `TimeField`,
  `SelectPicker` / `MultiPicker` / `RangePicker`, `PageControls` pour les commandes secondaires. Une seule barre légère, pas de rangées de filtres permanentes. Ne pas recréer de panneau,
  de timer de sélection ou de géométrie locale. Icônes via `shared/ui/icons`.
  Règles et recette d’ajout : `docs/DESIGN_SYSTEM.md` §9.
- **Honnêteté** : jamais de promesse de gain, de faux avis, de chiffre ou de
  logo inventé. Voir [`docs/PRODUCT.md`](docs/PRODUCT.md).
- **Surface publique** : toute route indexable dans `PUBLIC_ROUTES`
  (`src/server.ts`) ; jamais de `public/robots.txt` ni `public/sitemap.xml`.
  Voir [`docs/SEO.md`](docs/SEO.md).
- **Généré** : `src/routeTree.gen.ts` (committer après `bun run build`) et
  `src/integrations/supabase/types.ts` ne s'éditent pas à la main.

## Manière de travailler

- Une feature ne se construit que si elle sert au moins un de : conversion,
  rétention, valeur perçue, différenciation, réduction du churn, productivité
  du trader.
- Avant d'implémenter : raisonner (produit + architecture), choisir, dire les
  risques. Après : résumer, vérifier que rien n'est cassé, ni performance
  (pas de N+1, UI optimiste), ni sécurité (RLS, validation, secrets).
- Étendre par plug-in (événement, listener, step, outil, provider) plutôt que
  modifier un moteur existant. Une seule source de vérité par information :
  réutiliser avant de recréer.
- Commentaires en **français** ; commits descriptifs en français ; travail sur
  branche, PR, CI verte.
- Mettre à jour le document propriétaire du sujet dans `docs/` quand un
  changement le rend faux. Ne pas créer de nouveau document sans nécessité.
- Réponses concises : aller au fait, recommander plutôt qu'énumérer.
