# Décisions - TradeVault

Ajout seulement. Une décision remplacée est marquée « Remplacée par … »,
jamais effacée. `ENV-…` : environnement de travail ; `D-…` : produit.

## ENV-001 - Setup de l'environnement cloud aux versions figées

- Date : 2026-11-18
- Statut : acceptée (validée par le propriétaire)
- Contexte : chaque session cloud part d'un conteneur neuf ; l'environnement
  `trade-vault` ne faisait que `bun install`, sans les outils de l'environnement
  Default.
- Décision : le script de setup de l'environnement installe, à des versions
  figées, graphify 0.9.112 (PyPI), les plugins ponytail (`96608e07`) et
  agent-skills (`39b723ce`), le design stack (emil-design-eng et choreograph
  `0f2e23b3`, impeccable `2b86d9c0`, design-taste-frontend `f6b76575`), le MCP
  Playwright `@playwright/mcp@0.0.84` sur `/opt/pw-browsers/chromium`, puis écrit
  le `~/.claude/CLAUDE.md` global. Chaque ajout se termine par `|| true` ; le bloc
  CLAUDE.md est gardé par un `grep` (idempotent) ; la ligne `bun install` d'origine
  reste la dernière et garde son code de sortie.
- Alternatives écartées : hook SessionStart commité dans le dépôt (lie l'outillage
  personnel au dépôt) ; installation manuelle à chaque session (oubliée, non reproductible).
- Conséquences : démarrage d'un conteneur neuf plus long (17,5 s mesurées en
  simulation, 30 s dans la session avec réseau ; 40 Mo de photothèque pour
  design-taste-frontend). Script : 95 lignes sur 100 permises.
  Sauvegarde de l'ancien script dans le LOG du 2026-11-18.

## ENV-002 - `graphify-out/` hors git

- Date : 2026-11-18
- Statut : acceptée (consigne du propriétaire)
- Contexte : le graphe pèse 9,2 Mo et se reconstruit sans LLM en ~15 s.
- Décision : `graphify-out/` dans `.gitignore` ; `graphify update .` en début de
  session quand le graphe sert. Ni hook ni `graphify watch`.
- Alternatives écartées : commiter le graphe (bruit dans chaque diff, vite périmé).
- Conséquences : le graphe doit être reconstruit dans chaque conteneur neuf.

## ENV-003 - Skills design du dépôt prioritaires sur le design stack global

- Date : 2026-11-18
- Statut : acceptée (consigne du propriétaire)
- Contexte : le design stack global (impeccable, emil-design-eng,
  design-taste-frontend) s'applique à tous les projets ; TradeVault a ses propres
  lois (langage Liquid, skills `.claude/skills/` : ship-ui, theme, ui-design…).
- Décision : sur ce dépôt, les skills du dépôt priment ; ligne ajoutée dans `CLAUDE.md`.
- Conséquences : en cas de conflit (durées, couleurs, ombres), la règle du dépôt gagne.

## ENV-004 - Mémoire projet dans `docs/memory/`

- Date : 2026-11-18
- Statut : acceptée (consigne du propriétaire)
- Contexte : la mémoire automatique (`~/.claude/projects/`) est effacée à chaque
  session cloud.
- Décision : `STATE.md` (réécrit), `DECISIONS.md` et `LOG.md` (ajout seulement),
  commités avec le travail ; `CLAUDE.md` importe `@docs/memory/STATE.md`.
- Conséquences : à mettre à jour après chaque décision validée, fonctionnalité
  finie ou bug non trivial ; jamais de secret.

## D-001 - Pas d'adaptateur Alltra sans permission écrite
- Date : 2026-11-29 · Statut : REMPLACÉE par D-005
- Contexte : CGU d'Alltra §4 (17 mars 2026) interdisent outils automatisés sans permission écrite et reverse-engineering ; Alltra est aussi un concurrent (journal).
- Décision : construire tout ce qui ne dépend pas d'Alltra ; manifeste sans accès à alltra.app ; registre d'adaptateurs vide.
- Écartées : adaptateur DOM malgré les CGU ; alternative manuelle (capture + saisie).
- Conséquences : aucun trade Alltra lu tant que la permission manque ; demande à envoyer (`docs/BACKTEST_SYNC.md` §11).

## D-002 - Positions ouvertes hors de `trades`
- Date : 2026-11-29 · Statut : acceptée
- Contexte : un trade ouvert dans `trades` serait compté (BE, P&L) par chaque lecteur oubliant un filtre.
- Décision : table `platform_positions` (miroir), ligne de journal créée à la clôture, une seule fois.
- Écartée : colonne `status` sur `trades` + filtres dans tous les lecteurs.
- Conséquences : Journal/Analytics/Calendrier inchangés ; positions ouvertes visibles dans Réglages → Plateformes connectées.

## D-003 - Captures par `activeTab`
- Date : 2026-11-29 · Statut : remplacée par D-006
- Contexte : Chromium refuse `captureVisibleTab` avec une permission d'hôte ciblée (« Either the '<all_urls>' or 'activeTab' permission is required »), constaté par le test E2E.
- Décision : `activeTab` + raccourci `Alt+Shift+K` ; un geste par onglet de backtest.
- Écartée : `<all_urls>` (accès à tous les sites).
- Conséquences : geste à vérifier à la main (non automatisable).

## D-004 - Ingestion en rôle de service derrière un jeton d'extension
- Date : 2026-11-29 · Statut : acceptée
- Contexte : l'extension n'a pas de session Supabase ; partager le refresh token de l'app casserait sa rotation.
- Décision : code d'appairage 256 bits (10 min, usage unique) → jeton `tvx_…` (empreinte SHA-256, 30 j glissants, révocable) ; écritures par `platform_ingest_position` / `platform_attach_screenshot` (`service_role` seul).
- Écartées : JWT Supabase fabriqué ; refresh token partagé.
- Conséquences : exception documentée à « service-role réservé aux crons et webhooks » (`docs/BACKEND.md`).

## D-005 - Extension générique, sans attendre Alltra
- Date : 2026-11-29 · Statut : acceptée (choix du propriétaire, remplace D-001)
- Contexte : le propriétaire veut une extension TradeVault qui enregistre les trades sur n'importe quel site de backtest, sans demander l'accord d'Alltra.
- Décision : détecteur générique par texte (notifications, lignes d'ordres), activé site par site (permission optionnelle par origine), état des positions dans le service worker, horloge du rejeu désignée par un clic ; plateforme = nom d'hôte.
- Écartées : adaptateurs par plateforme (sélecteurs dédiés, fragiles et non vérifiables sans accès) ; attente de la permission d'Alltra.
- Conséquences : risque CGU Alltra §4 accepté par le propriétaire ; aucune vraie plateforme vérifiée ; détection probabiliste, limites dans `docs/BACKTEST_SYNC.md` §10.

## D-006 - Capture forcée : `<all_urls>` demandé à l'activation d'un site
- Date : 2026-11-29 · Statut : acceptée (demande du propriétaire, remplace D-003)
- Contexte : le propriétaire veut deux captures automatiques par trade, sans geste ; `activeTab` exige un clic par onglet et rien ne garantit qu'ouvrir le panneau latéral l'accorde.
- Décision : « Track trades on this site » demande `<all_urls>` (une fois) ; le détecteur reste enregistré sur les seuls sites activés. Fenêtre de validation ouverte sans focus (la fenêtre du graphique reste au premier plan, condition de la capture suivante).
- Écartées : `activeTab` seul (geste par onglet) ; capture par un outil externe (Claude in Chrome) : hors de l'extension, rien à installer chez le trader.
- Conséquences : avertissement Chrome « lire et modifier toutes vos données » à l'activation ; à justifier pour le Chrome Web Store.

## D-007 - Compte de la connexion : au choix, parmi TOUS les comptes du trader
- Date : 2026-11-29 · Statut : acceptée (choix du propriétaire)
- Contexte : le propriétaire veut choisir dans l'extension le sous-compte où arrivent ses trades.
- Décision : liste et choix de n'importe lequel de ses comptes (`/api/platforms/accounts`, `/api/platforms/account`) ; le jeton lit les trades du compte choisi ; il n'écrit (validation) que les trades `source = backtest`.
- Écartée : comptes de type backtest seulement (recommandée, refusée par le propriétaire).
- Conséquences : des backtests peuvent entrer dans les stats d'un compte réel ou prop ; jeton d'extension plus large en lecture (tous les comptes du trader).

## D-008 - Une seule police : Inter, lettres et chiffres
- Date : 2026-12-12 · Statut : remplacée en partie par D-022 (chiffres en Lexend)
- Contexte : le propriétaire aime la police d'Alltra (Inter, vérifié dans sa feuille de style) et veut la même pour le texte et le P&L. L'app écrivait en pile système avec des chiffres Inter ExtraBold forcés (fichier local `tradevault-numerals-800`).
- Décision : Inter partout (`--font-lucid`, `--font-figure`) ; chiffres tabulaires à la graisse de leur rôle - héros 700, valeur 600 (`--tv-numeric-weight`), secondaire = texte, axes 500.
- Écartées : garder les chiffres ExtraBold forcés ; une police d'affichage à part pour les chiffres.
- Conséquences : fichier de chiffres et sa licence supprimés (`public/fonts/`), préchargement retiré ; `typography` skill, `AGENTS.md` et `DESIGN_SYSTEM.md` §3 réécrits.

## D-009 - Icônes : Phosphor + jeu métier TradeVault, plus de Lucide dans l'app
- Date : 2026-12-12 · Statut : acceptée (choix du propriétaire : « mix sur mesure + Phosphor »)
- Contexte : Lucide donnait à l'app un air de gabarit généré.
- Décision : `src/shared/ui/icons.tsx` garde les noms historiques mais sert Phosphor (regular, `fill-*` → fill) ; écrans métier dessinés dans `src/shared/ui/tradeGlyphs.tsx` (bougies, mire, stop pointillé, éventail Monte-Carlo, etc., grille 24, trait 1,5, `currentColor`).
- Écartées : tout sur mesure (trop de dessins à tenir) ; Phosphor seul (pas de signature métier).
- Conséquences : dépendance `@phosphor-icons/react` ajoutée ; la vitrine importe encore `lucide-react` directement (hors périmètre), la dépendance reste.
## D-010 - Un trade par ORDRE D'ENTRÉE
- Date : 2026-11-29 · Statut : acceptée (mission du propriétaire)
- Contexte : le suivi fusionnait toutes les entrées d'un instrument en une position ; le propriétaire exige un trade indépendant par ordre d'entrée.
- Décision : moteur pur `src/modules/platforms/executions.ts` recalculé depuis le journal des exécutions : fills d'un ordre groupés, sorties liées puis FIFO, retournements séparés, sorties orphelines gardées. Relevé `model: entry_order` (même contrat serveur, aucune migration) ; risque sur l'ordre entier ; provenance et écarts dans le fait brut.
- Écartées : migration d'une table « exécutions » côté serveur (le relevé par trade suffit) ; allocation par moyenne pondérée (non demandée, moins traçable que FIFO).
- Conséquences : un ordre entré par la plateforme sans identifiant ni heure reste regroupé par heuristique (§5 de `BACKTEST_SYNC.md`).

## D-011 - Revue dans la page, adaptateurs déclarés non vérifiés
- Date : 2026-11-29 · Statut : acceptée
- Contexte : la fenêtre popup de validation n'était pas l'expérience demandée ; aucune plateforme réelle n'est accessible depuis l'environnement de développement.
- Décision : revue injectée dans la page (racine fantôme fermée en production, masquée pendant les captures, sans focus) ; trois réponses seulement (qualité 1-5, plan oui/non, notes), aucune saisie de risque. Adaptateurs Alltra / TradingView = lecture générique (colonnes nommées, texte) sur leur domaine, `verified: false` affiché ; Strategy Tester ignoré partout.
- Écartées : pont MAIN world / état interne des applications et OCR (impossible à concevoir sans inspecter les vrais sites) ; présenter les adaptateurs comme finis.
- Conséquences : vérification réelle à faire avec des pages enregistrées par le propriétaire.

## D-012 - Un cerveau, deux peaux pour la checklist

- Date : 2026-11-22
- Statut : proposée (en attente de validation)
- Contexte : la checklist d'origine (« Pre-Trade OS » + HUD J.A.R.V.I.S, juillet
  2026) a été remplacée le 2026-10-31 (`54cfb0c`) par le moteur Plan → Séance →
  Bilan ; voix, sons et mise en scène ont été retirés avec l'ancienne liste à
  cocher.
- Décision : garder `features/checklist/sessionPlan.ts` comme seule logique de
  séance et rendre l'identité d'origine par un Mode Terminal (vue plein écran,
  voix, sons, cœur `JarvisNeural`).
- Alternatives écartées : restaurer `54cfb0c^` (réintroduit le cochage réflexe
  et les états FOMO auto-déclarés) ; recréer une checklist générique.
- Conséquences : exception de design à documenter dans `DESIGN_SYSTEM.md` ;
  catalogue `voice.ts` réutilisé.

## D-013 - Le calculé ne se stocke pas

- Date : 2026-11-22
- Statut : proposée
- Contexte : le brief demande une origine par valeur (MANUAL, IMPORTED,
  CALCULATED, AI_SUGGESTED, EXTERNAL) sans double source de vérité.
- Décision : R prévu, écarts, qualité d'exécution, état de séance sont dérivés
  à la lecture par des fonctions pures ; on ne stocke que les saisies, les
  corrections (origine `manual`) et les suggestions IA (avec statut).
- Alternatives écartées : colonnes calculées persistées (dérive au recalcul).
- Conséquences : migrations limitées aux champs saisis (`trade_intent`,
  `trades.stop_price/target_price`, `trade_reflection`, `missed_opportunities`,
  `trades.field_provenance`).

## D-014 - Le journal n'est jamais bloqué

- Date : 2026-11-22
- Statut : proposée
- Contexte : interruptions de séance demandées (perte du jour, trades max…).
- Décision : VERROUILLÉE ferme la porte d'entrée de la checklist, s'affiche
  partout et journalise toute dérogation motivée ; enregistrer un trade
  réellement pris reste possible ; aucun ordre broker, jamais.
- Alternatives écartées : bloquer le formulaire de trade (le journal mentirait).
- Conséquences : chaque règle reçoit `enforcement: "block" | "warn"`.

## D-015 - La voix du Mode Terminal, sans nouvel achat

- Date : 2026-11-22
- Statut : appliquée (le propriétaire a demandé de coder sans trancher les questions)
- Contexte : 71 clips anglais pré-rendus (voix clonée) ne servaient plus ;
  la voix hébergée (« Daniel ») existe déjà, payée à l'usage ; aucun clip
  français.
- Décision : répliques fixes anglaises jouées depuis leur clip d'abord
  (`clipFirst`), puis voix hébergée existante, puis voix du navigateur ;
  français via voix hébergée multilingue ou voix française de l'appareil.
  Langue, vitesse, volume et coupure réglables.
- Alternatives écartées : pré-rendre des clips FR avec ElevenLabs (achat non
  autorisé) ; voix du navigateur seule (identité perdue).
- Conséquences : régénérer les clips quand le catalogue change.

## D-016 - Seuls les setups manqués valides à issue connue coûtent

- Date : 2026-11-22
- Statut : appliquée
- Contexte : « R laissé sur la table » sommait tout R saisi, et la séance
  pré-remplissait le R promis par les niveaux comme s'il était acquis.
- Décision : classe (valide, hésité, écarté, invalide) + issue (cible, stop,
  inconnue) ; seuls valide/hésité à issue connue comptent ; stop = −1R.
  Anciennes lignes : R déclaré conservé.
- Alternatives écartées : recalculer l'historique (réécriture silencieuse).
- Conséquences : `estimated_r` stocke désormais le R qui compte.

## D-017 - Un seul moteur de capture, une seule table

- Date : 2026-11-24
- Statut : appliquée
- Contexte : captures, notes, dictée, Inbox, setups manqués demandaient chacun
  une analyse ; le brief interdit un second moteur, un second système de
  captures ou des appels IA répétés.
- Décision : une fonction serveur (`analyzeCapture`), un agent, un crible
  (`domain/capture`), une table `capture_items` qui est à la fois cache
  (empreinte unique), file « À traiter » et historique. Les fichiers restent
  dans `trade-screenshots` ; le trade devient propriétaire de ses chemins.
- Alternatives écartées : cache local au navigateur (perdu d'un appareil à
  l'autre) ; une table par usage (trades, setups manqués).
- Conséquences : migration `20261124120000_capture_items` (appliquée en prod).

## D-018 - L'IA lit, le domaine calcule et tranche

- Date : 2026-11-24
- Statut : appliquée
- Décision : le modèle ne rend que ce qui est visible ou écrit, avec sa
  confiance et sa preuve ; `normalizeExtraction` refuse les formats faux, les
  dates futures, les champs de note sans citation exacte, et rétrograde les
  niveaux incohérents. « Vérifié » n'est jamais accordé à l'IA. Contrat,
  risque, R, heure de New York, bougies : `domain/captureEnrich`.
- Conséquences : les bougies OHLC réelles restent inconnues sans données intraday.

## D-019 - La capture n'écrit jamais dans le journal

- Date : 2026-11-24
- Statut : appliquée
- Décision : la capture remplit seulement les champs vides du formulaire ; un
  champ déjà saisi devient un conflit à trancher ; « à revoir » ne s'applique
  que d'un geste. Les corrections du trader sont gardées à part et n'ajustent
  que les propositions suivantes (estimées), jamais les données passées.

## D-020 - Le résultat, jamais le processus

- Date : 2026-11-25
- Statut : appliquée (consigne du propriétaire, valable sur tout le site)
- Décision : l'interface montre la valeur, son unité, son `n` et l'action à
  faire ; jamais l'IA, son modèle, une méthode ou formule de calcul, une
  confiance ni l'origine d'une valeur. Une valeur incertaine porte une seule
  marque : « à vérifier ». Les diagnostics restent dans `/dev/*`.
- Remplace en partie : l'affichage détecté / calculé / estimé du panneau de
  capture et les étiquettes observé / déclaré / à confirmer (D-013 et le plan
  du 2026-11-22 les montraient) ; la provenance reste stockée, plus affichée.
- Conséquences : garde-fou `tests/outputNotProcess.test.ts` (textes en et fr,
  imports IA dans `src/app`, champs de provenance dans `features/capture`).

## D-021 - Favoris unifiés : jours, trades et setups manqués
- Date : 2026-12-16 · Statut : appliquée (demande du propriétaire)
- Contexte : le calendrier savait déjà étoiler une journée, mais le journal, la bibliothèque et les setups manqués ne permettaient pas de marquer un élément ni de retrouver ses favoris.
- Décision : même magasin `user_preferences` par compte (`journal.favorites.v1`, `missed.favorites.v1`, `calendar.favorites.v1`), module pur `features/favorites/favoriteIds.ts`, hook `useFavoriteIds` relu en direct (`USER_PREFS_EVENT` + événement local), bouton unique `FavoriteButton` (étoile ambre, `aria-pressed`, `stopPropagation`) et filtre « Favoris » sur le journal, la bibliothèque, les setups manqués et le calendrier (les autres jours s'effacent sans quitter la grille).
- Écartées : dupliquer la logique des jours favorites par écran ; stocker les favoris en `localStorage` (perdus d'un appareil à l'autre).
- Conséquences : l'étoile d'un trade est aussi dans sa fiche (bureau et feuille mobile) et celle d'un setup manqué dans sa fiche ; tests `tests/favoriteIds.test.ts` et `tests/favoriteDays.test.ts`.

## D-022 - Chiffres en Lexend, texte en Inter
- Date : 2026-12-16 · Statut : REMPLACÉE par D-023 (choix du propriétaire, référence MyFundedFutures/Lucid)
- Contexte : le propriétaire veut des chiffres plus épais et raffinés, façon tableau de bord de prop firm, sans changer la police de lecture.
- Décision : `--font-figure` passe à Lexend (Google Fonts 400-800, repli Inter) ; `--font-lucid`/`--font-display` restent Inter ; `.tv-label` reste en Inter ; poids inchangés (héros 700, valeur 600, secondaire = texte, axes 500).
- Écartées : changer toute l'app en Lexend (lecture des phrases moins sobre) ; police monospace pour les chiffres (trop technique).
- Conséquences : `GOOGLE_FONTS_URL` charge Lexend ; `AGENTS.md`, `DESIGN_SYSTEM.md` §3 et D-008 mis à jour ; test `tests/figureFont.test.ts`.

## D-023 - Une seule police, Geist (modèle Orbita) - remplace D-022
- Date : 2026-12-20 · Statut : appliquée (choix du propriétaire, référence orbitajournal.com)
- Contexte : le propriétaire prend Orbita comme modèle (animations, taille, police, barre, CTA) et demande sa police.
- Décision : `--font-sans`, `--font-lucid`, `--font-display` et `--font-figure` passent à Geist (Google Fonts 400-800), repli Inter ; chiffres tabulaires inchangés ; Lexend et Space Grotesk ne sont plus chargés.
- Écartées : garder Lexend pour les chiffres (deux dessins sur un même écran, Orbita n'en a qu'un).
- Conséquences : `GOOGLE_FONTS_URL` charge Geist + Inter (repli) + Roboto Mono ; `AGENTS.md`, `DESIGN_SYSTEM.md` mis à jour ; test `tests/figureFont.test.ts`.

## D-024 - TradeVault : trois plans, cinq environnements, un mouvement
- Date : 2026-12-20 · Statut : appliquée (brief du propriétaire « design system refinement & performance »)
- Contexte : huit couches d'ambiance empilées (dont une nappe conique floutée à 40 px qui tournait en continu), blocs noirs ou plaques selon les pages, effets de curseur et 3D sans budget d'appareil. Références étudiées : LiquidJournal (studio de thèmes, fonds « Liquid ») et Orbita (studio d'apparence, arrière-plans monochromes, traînée d'encre).
- Décision : trois plans - sol (environnement unique, fixe), contenu en VOILE (`--lu-veil`, aucun flou, aucun liseré), flottant en verre (`--lu-float-*`, flou 20 px uniquement sur `.tv-dialog`, `.tv-selection-panel`, `.glass-strong` hors de `.app-main`, repli opaque). Cinq environnements choisis dans Apparence avec aperçu au survol (Cosmos, Obsidienne, Horizon, Mercure, Éclipse ; `data-scene` posé avant la peinture). Mouvement : apparition au défilement (`useReveal`), traînée de mercure (`CursorTrail`), parallaxe de scène ≤ 14 px. 3D : `deviceBudget()` sur les cinq modules, un seul buste Jarvis par écran.
- Écartées : image 4K par environnement (poids, réseau) - les scènes sont des dégradés et des SVG en ligne ; flou sur les cartes de contenu ; traînée sur écran tactile.
- Conséquences : `tests/liquidGlass.test.ts` garde le flou au seul verre flottant avec son repli ; `DESIGN_SYSTEM.md` §0 ; `AGENTS.md` (Design) ; tableau de bord empilé sous 1024 px (la page défile au lieu d'écraser la courbe).

## D-025 - La page coule, le fond suit ; la barre se personnalise
- Date : 2026-12-20 · Statut : appliquée (retour du propriétaire : « on doit sentir que la page descend », « + de sections et personnalisations de la navbar », « petites étoiles filantes tranquilles »)
- Contexte : le « mode ajusté » (`useAvailableHeight` + `PageContainer fit`) logeait 17 pages dans la fenêtre et faisait défiler des régions internes : la page paraissait bloquée. La barre n'offrait que cinq espaces, sans choix.
- Décision : retrait du mode ajusté ; `<main>` défile et la page coule (`tests/fullScreenPages.test.ts` garde la règle). Exceptions voulues : Jarvis (fil + champ au bas de l'écran) et le mur Premium. Le tableau du Dashboard reçoit une hauteur fixe en CSS pour sa courbe. Le fond suit le défilement : tuile d'étoiles à mi-vitesse (`.tv-ambient__sky`), poussière selon sa profondeur, pièce de scène ≤ 48 px ; une étoile filante discrète toutes les 9 à 13 s dans les scènes étoilées (jamais en mouvement réduit ni sur appareil modeste). Barre de 40 px : dock en gorge à pastille qui glisse, une icône par page épinglée (`navPins.ts`, appareil, 10 au plus, ordre de la séance), menu « Plus » (phrase de la page, raccourci G + lettre, `useGoShortcuts`) et « Personnaliser ton menu ». Dictée de Jarvis en grains (`VoiceMound`) sur la vraie reconnaissance vocale.
- Écartées : ordre libre des épingles (la barre doit se lire de la préparation à l'analyse) ; épingles synchronisées en base (préférence d'affichage, comme le fond) ; parallaxe sur `window` (seul `<main>` défile).
- Conséquences : `PageContainer` n'a plus de `fit`/`height` ; `ScrollArea` est un bloc ordinaire ; `PAGE_DESC` vit dans `navigation.ts` ; `AGENTS.md`, `DESIGN_SYSTEM.md` §0 et §9, skill `ux-navigation`.

## D-026 - News : la Terre libre et le fil ; Jarvis écrit en se décodant
- Date : 2026-12-20 · Statut : appliquée (retour du propriétaire : « débloque l'earth 3D de son cadre, laisse-la libre », « le globe + le news feed à droite très propre simple », « filtres par Importance, Currencies et date, c'est tout », « j'aime beaucoup l'effet d'impression d'écriture codage »)
- Contexte : News empilait un poste macro (globe dans une plaque, sessions, régions, flux horaire) au-dessus d'un tableau façon Forex Factory, avec semaine, recherche et période dans un panneau de filtres.
- Décision : deux colonnes. À gauche la Terre sans plaque ni liseré (bords fondus par un masque), collante pendant que le fil défile, qui se tourne à la main (`ParticleGlobe draggable` : la surface suit le geste, élan borné, retour au focus après 3,2 s) et vise la ligne survolée, choisie, en direct ou prochaine ; légende sous la Terre, jamais dessus ; accent argent. À droite trois pastilles (importance, devises, date : aujourd'hui, demain, cette semaine, semaine suivante) puis le fil groupé par jour. Jarvis : les derniers mots de la réponse se décodent (lettres et chiffres brouillés un instant, ponctuation et Markdown intacts) sous un curseur qui bat, 0,5 à 2,6 s au total.
- Écartées : recherche texte et navigation libre de semaine en semaine (hors des trois filtres demandés) ; écriture caractère par caractère (casse le Markdown à mi-balise).
- Conséquences : `MacroTerminal.tsx` et les styles `.ff-*` / `.macro-*` supprimés ; styles `.nw-*` dans `liquid-glass-pages.css` ; `DESIGN_SYSTEM.md` (décor 3D, filtres de page), `FEATURES.md`.

## D-028 - Toute la largeur, pages courtes, moins de texte, app plus légère
- Date : 2026-12-20 · Statut : appliquée (demande du propriétaire : « utilise l'espace du site », « pages courtes et condensées », « supprime les gros textes inutiles », « ultra léger sans altérer le visuel »)
- Contexte : la colonne de 1280 px (coupe Orbita, D-023) laissait de grandes marges vides sur un écran de 1440 à 1920 px ; les pages longues empilaient leurs cartes sur une colonne ; beaucoup de sous-titres expliquaient la méthode (contraire à D-020) ; le paquet principal pesait 737 Ko, dont 422 Ko d'icônes Phosphor (six graisses embarquées par icône, deux utilisées).
- Décision : `PAGE_WIDTH` passe à 1920 px avec une gouttière `PAGE_GUTTER` (barre du haut, en-tête, page) ; condensation en colonnes à `xl` (1280) et `2xl` (1536) : Statistiques (vue d'ensemble sur 12 colonnes, exécution et timing en 2 à 4 colonnes, rangée de 8 KPI), Erreurs (deux colonnes), Bibliothèque (6 vignettes), Apparence (scène et curseur à côté du fond d'écran), Rapports (enseignements à côté des KPI), Plan (Objectifs à droite à partir de 1536 px). Sous-titres et paragraphes d'explication retirés sur 20 écrans ; l'aperçu vide du fond d'écran devient un bouton. L'intro TradeVault ne joue qu'une fois par onglet (`sessionStorage`). Un plugin Vite (`tv-phosphor-weights`) ne garde que les graisses `regular` et `fill` dans les définitions Phosphor, avec repli intact si le format change.
- Écartées : agrandir le texte pour remplir (moins dense, plus long) ; remplacer Phosphor (changerait les icônes) ; garder Objectifs replié sur grand écran.
- Conséquences : paquet principal 454 Ko (gzip 138 Ko) ; pages jusqu'à 50 % plus courtes à 1920 px (Statistiques −32 %, Bibliothèque −45 %, Apparence −50 %, Erreurs −10 %) ; tests `tests/phosphorWeights.test.ts` et `tests/tradevaultIntroLeave.test.ts` ; `AGENTS.md` et `DESIGN_SYSTEM.md` mis à jour (largeur 1920 px).

## D-029 - TradeVault partout, de l'application à la vitrine
- Date : 2026-12-22 · Statut : appliquée (demande du propriétaire : « finir la nouvelle DA de A à Z »)
- Contexte : l'application était déjà en noir, blanc et argent, mais l'ancien nom restait dans les textes, les courriels et l'extension, et la vitrine montrait les captures et la vidéo de l'ancienne interface verte.
- Décision : le nom TradeVault remplace TradeVault partout où un utilisateur le lit. Restent tels quels : le domaine et l'adresse de contact, les identifiants techniques (Stripe, stockage local, user-agent), l'application de bureau, et la phrase anglaise du Mode Terminal liée à des clips enregistrés. Captures refaites par `scripts/capture-product.mjs`, vidéo refaite depuis `video/` (Geist, accent blanc).
- Corrigé au passage : l'objectif mensuel, enregistré en pourcents, était multiplié sans être divisé par 100 ; la page Tarifs affichait l'ancien 15 € au lieu de 9 € ; les jours de la Saisonnalité étaient décalés d'un jour ; la case « Discipline », toujours vide faute de preuves collectées, devient « Trades propres » (part des trades sans erreur cochée).

## D-030 - Une seule barre, un seul titre
- Date : 2026-12-22 · Statut : appliquée (demande du propriétaire : « toutes les pages accessibles dans la navbar, plus de sous-titre ni de sous-navbar »)
- Décision : le dock montre toutes les pages ; les épingles, le menu « Plus » et les onglets d'espace (`SpaceTabs`) sont retirés. Sur téléphone, « Menu » liste toutes les pages. Chaque page porte le même nom dans la barre et en titre, sans phrase dessous.
- Dans les pages : Plan de trading, Réglages, Saisonnalité, Rapports et Statistiques posent leurs parties l'une sous l'autre au lieu de les ranger derrière des onglets. Une explication utile passe dans l'infobulle « i ».
- Remplace : la barre personnalisable et les vols de tuiles de D-025, les phrases d'en-tête de D-023.

## D-031 - Journal en fil de séances, calendrier en relief, taches de lumière
- Date : 2026-12-22 · Statut : appliquée (demande du propriétaire : « refais complètement le journal et le calendrier, ajoute des taches de glow blanc et gris »)
- Journal : le résultat de la sélection et sa courbe d'argent en haut ; dessous, une ligne du temps, un repère par jour (date, total) et ses trades sur une plaque. Le R se lit en barre de part et d'autre d'un axe. Trié autrement que par date, la liste redevient une seule plaque.
- Calendrier : colonne du mois (chiffre, courbe, mesures, année en douze barres cliquables) et grille à droite. Une case est sombre, éclairée par le bas à la couleur de sa journée ; aujourd'hui est cerclé de blanc. La légende est retirée.
- Lumière : quatre lueurs blanches et grises fixes derrière les pages (`.tv-ambient__glow`) et derrière la vitrine ; les blocs prennent la lumière par le haut (`--lu-veil`) et portent une ombre courte. Ni flou, ni boucle.

## D-032 - Polices servies par le site, app réservée aux comptes connectés
- Date : 2026-12-23 · Statut : appliquée
- Contexte : l'accueil mobile affichait son contenu en 14 s dans un test local ; un visiteur téléchargeait l'application et deux polices chez Google.
- Décision : Geist et Roboto Mono dans `public/fonts/` ; le code de l'app ne part que pour une session existante ; icônes publiques par `iconsPublic`, séparées du catalogue de l'app.
- Écartées : garder Google Fonts (requête à un tiers, texte retardé) ; retirer les visuels de l'accueil.
- Conséquences : un fichier de police porte sa version dans son nom (cache d'un an) ; une page publique n'importe jamais `shared/ui/icons`.

## D-033 - Un compte neuf est guidé, et noter un trade demande le minimum
- Date : 2026-12-23 · Statut : appliquée
- Contexte : la plupart des inscrits ne notent aucun trade.
- Décision : écran de départ (importer, noter, essayer avec des exemples), exemples signalés et retirables, trois premiers pas ; le formulaire accepte le P&L OU le R (`src/domain/tradeResult.ts`) ; trois exemples au plus sont hors quota, en base et dans l'app.
- Écartées : exemples ajoutés d'office (chiffres pris pour vrais) ; visite guidée en bulles.
- Conséquences : `FREE_EXAMPLE_TRADES` et la migration du quota portent le même nombre.

## D-034 - L'activation se mesure sans traceur
- Date : 2026-12-23 · Statut : appliquée, migration à passer
- Décision : `activation_cohorts` compte par semaine d'inscription sur les tables existantes ; lecture `/dev/growth` par un administrateur ; jamais une ligne par personne. Un seul e-mail de rappel, 2 à 7 jours après l'accueil si aucun trade, envoyé une fois, éteint sans `CRON_ALLOW=first-trade-email`.
- Écartées : outil d'analyse tiers (consentement, données chez un tiers) ; série de relances.

## D-035 - Un marché se regroupe à la lecture
- Date : 2026-12-23 · Statut : appliquée
- Contexte : un import par contrat (`MNQZ5`, `MNQH6`) comptait autant de marchés que d'échéances.
- Décision : `marketOf` (`src/domain/futuresContracts.ts`) pour les statistiques par marché.
- Écartées : normaliser le symbole à l'import (les clés de doublon en dépendent : réimporter un ancien fichier recréerait tout).

## D-036 - Cinq entrées nommées, moins de doublons
- Date : 2026-12-28 · Statut : appliquée (demande du propriétaire : « réorganise la navigation autour de cinq entrées »)
- Décision : le dock porte Accueil, Préparation, Journal, Analyse, Jarvis, avec leur nom ; les pages d'un espace sont une rangée de pilules sous le titre, sur bureau comme sur téléphone. Chaque page garde son raccourci et son adresse.
- Fusions et retraits : la saisonnalité devient un bloc de Statistiques › Timing (mois seulement) ; « 100 prochains trades » quitte Statistiques, Monte Carlo garde la projection ; Kelly, payoff, régularité et récupération se replient sous « Plus de mesures » ; simulateur non monté et curseurs décoratifs supprimés.
- Chiffres : facteur de profit, gains et pertes bruts, payoff viennent de `computeStats` seul.
- Langues : anglais et français proposés ; une langue déjà choisie n'est jamais changée. Les scénarios enregistrés restent en base et lisibles par Jarvis.
- Remplace : le dock d'icônes de D-030, la traînée de curseur de D-024.

## D-037 - Le journal gratuit n'a plus de plafond
- Date : 2026-12-28 · Statut : code prêt, migration `20261228120000` à appliquer avant la mise en production
- Décision (propriétaire) : trades et imports illimités en gratuit, un seul compte de trading, fonctions avancées payantes.
- Serveur : rapports et saisonnalité des marchés exigent désormais l'accès complet (`requireProPlan`) ; la limite de comptes se compte sous verrou.
- Abonnements et prix inchangés : aucun plan, aucun montant, aucune ligne `subscriptions` touchés.

## D-038 - Un outil public avant le compte
- Date : 2026-12-28 · Statut : en place
- Décision (propriétaire) : `/mistake-cost` et `/fr/cout-erreurs` calculent, dans le navigateur, ce que des comportements repérés dans un CSV ont coûté. Aucune donnée de trade n'est envoyée ni gardée.
- Règles : des faits, jamais une émotion ; gagnants compris ; un trade compté une fois ; aucun montant sous 20 trades ou 5 cas ; un écart que le hasard explique est annoncé.
- Exception à « le résultat, jamais le processus » : ici, chaque définition est affichée, parce que le visiteur ne nous connaît pas encore.

## D-039 - Jarvis propose de nouveau des questions
- Date : 2026-12-28 · Statut : en place
- Décision (propriétaire) : la page vide de Jarvis montre trois questions au plus, tirées des chiffres du trader (`insights/dailyFocus`). Un appui remplit le champ ; le trader relit et envoie lui-même.
- Règles : rien sous l'échantillon minimum, aucune question générique, aucune relance pendant la conversation.
- Remplace : le retrait des questions suggérées du 2026-11-15, qui étaient écrites d'avance.

## D-040 - Passer à zod 4
- Date : 2026-12-29 · Statut : proposée (TV-008), code à écrire dans une tâche à part
- Contexte : l'alerte GHSA-mrhx-c7xc-m3w5 vise zod avant 4.6.6 ; aucun correctif n'est annoncé pour la version 3 dans l'alerte. 12 fichiers importent zod.
- Essai : zod 4.6.7 dans un worktree jetable, sous Windows. Typecheck, lint et build verts ; `bun test` identique à la branche globale. Pas d'essai en navigateur ni contre un vrai serveur.
- Décision : migrer. Deux lignes changent, toutes deux dans `src/backend/ai-payload.ts` : `withGlobalByteCeiling` rend `T` (`ZodEffects` n'existe plus) et `ZodIssueCode.custom` devient `"custom"`. Les 11 autres fichiers restent tels quels.
- Comportements qui changent :
  - `.uuid()` refuse un identifiant hors RFC 9562. Production : 135 comptes, aucun refusé ; aucune connexion courtier ni proposition enregistrée. Un UUID écrit à la main dans un test doit être valide.
  - `z.number()` refuse `Infinity`, et `.int()` les entiers au-delà de 2^53 − 1. JSON ne transporte pas `Infinity`.
  - Les messages d'erreur changent de texte. Aucun code ne les compare ; `proposalSchemas` et `coach.functions` les recopient dans une raison ou un journal.
- Reste après la migration : les outils de build de TanStack gardent leur propre zod 4.6.5, donc l'alerte reste affichée pour eux jusqu'à leur mise à jour dans `bun.lock`.
- Écartée : importer `zod/v4` depuis la version 3 installée ; l'alerte resterait.

## D-041 - Rester sur Recharts 2 pour l'instant
- Date : 2026-12-29 · Statut : acceptée (TV-022)
- Contexte : la version 3 est sortie ; 7 écrans dessinent avec Recharts. Aucune alerte de sécurité ne vise la 2.15.4 (`bun audit`).
- Essai : 3.11.3 dans un worktree jetable, sous Windows ; page Statistiques comparée à 1440 px avec des trades d'exemple.
- Ruptures constatées :
  - Grille : sur les trois graphiques à deux axes nommés (`left` / `right`) de `Analytics.tsx`, les lignes intérieures disparaissent sans erreur (5, 5 et 4 lignes deviennent 2). La grille doit nommer son axe.
  - Types : 5 erreurs dans 4 fichiers (`TradingRadar`, `Mistakes`, `StrategyDetails` ×2, `EquityChart`).
  - Tests : 2 échecs, courbe et camembert vides en rendu serveur ; ces deux vérifications seraient à réécrire dans un navigateur.
  - Poids : 24 Ko de JavaScript compressé en plus sur tout le site (1 312 à 1 336 Ko).
- Non vérifié : Erreurs et Monte Carlo (aucun graphique affiché dans le banc), survol, mobile, vitesse.
- Décision : ne pas migrer. Plus lourd, une régression visuelle silencieuse, aucun gain visible pour le trader.
- À rouvrir si : une alerte de sécurité vise la version 2, une version de React ne la prend plus en charge, ou une fonction de la version 3 devient nécessaire.

## D-042 - L'instrument : refonte visuelle rouverte
- Date : 2026-12-29 · Statut : acceptée (demande du propriétaire du 2026-12-29), tâches TV-026 et TV-027
- Contexte : chaque page se ressemblait. Étoiles et poussière jusque derrière les chiffres, cartes presque invisibles, textes gris, boutons tous en métal noir, quatre tuiles à anneau, longues piles de blocs.
- Avis demandés : ChatGPT et Gemini, le même jour, sur la direction puis sur les formes de graphiques ([`AI_RESEARCH_CACHE.md`](../AI_RESEARCH_CACHE.md)). Les deux gardent la direction et demandent de la retenue sur le chrome.
- Décision :
  - Trois matières : obsidienne (la page), graphite mat opaque (les feuilles), argent poli (le trait de la courbe, l'action principale, l'entrée ouverte de la barre).
  - Une seule action polie, blanche, par écran ; les autres sont mates.
  - Des feuilles divisées par des filets au lieu de cartes séparées. `KpiGrid` devient une réglette.
  - Une règle graduée avec son seuil (`Graduation`) au lieu des anneaux.
  - Gain et perte toujours doublés d'un signe, d'un côté ou d'une hachure (`RBar`, creux de la courbe).
  - Fond par défaut : Obsidienne, sans étoiles. Cosmos reste au choix dans Apparence ; un choix enregistré est gardé.
- Remplace : le globe du tableau de bord et ses quatre anneaux, les boutons de métal noir (D-024), la ligne du temps lumineuse du journal (D-031), la courbe toujours verte.
- Garde : Geist (D-023), la page qui coule (D-025), la largeur (D-028), la barre à cinq entrées et ses pages (D-036), le flou réservé au flottant.

## D-043 - Calendrier et Statistiques gardent leur dessin d'avant la refonte
- Date : 2026-12-29 · Statut : acceptée (demande du propriétaire du 2026-12-29), tâche TV-031
- Contexte : le propriétaire préfère ces deux pages telles qu'elles étaient sur la PR 273 le matin, avant TV-026 et TV-027.
- Décision : les deux dossiers reviennent à `a629a670`. Statistiques a sa propre courbe verte (`StatsEquityChart`) ; `tv-kpi-loose` y garde les chiffres sans filets.
- Garde : le thème commun de D-042 (fond, feuilles, boutons, barre) et les autres pages.
- Remplace : la page de TV-027 et la partie calendrier de TV-026 ; leur code reste dans l'historique (`5d0c0d66`).
- Conséquence : ne pas refondre ces deux pages sans une nouvelle demande du propriétaire.

## D-044 - Le tableau de bord garde son dessin d'avant la refonte
- Date : 2026-12-29 · Statut : acceptée (demande du propriétaire du 2026-12-29), tâche TV-032
- Contexte : le propriétaire redemande le tableau de bord tel qu'il était sur la PR 273 le matin, avant TV-026 : la Terre en particules en fond du chiffre héros, la courbe d'equity verte et les quatre tuiles de ratio.
- Décision : `Dashboard.tsx` revient à `a629a670` ; sa composition vit dans `features/dashboard/dashboard.css`, reprise de `styles.css` et `theme/argent.css` d'avant la refonte. La courbe revient dans `trading/EquityChartLegacy.tsx` (repère du zéro en tirets rouges, montants de l'axe en gras), sans toucher à `EquityChart.tsx` ni à `chartTheme`. Les quatre captures `dashboard*.webp` de la vitrine reviennent à `a629a670`. Dans `instrument.css`, les règles `.dash-period`, `.dash-period-btn` et `.dash-focus` sont limitées à `.ins-stage` pour ne pas habiller le tableau de bord.
- Garde : le thème commun de D-042 (fond, feuilles, boutons, barre) et les autres pages.
- Remplace : le tableau de bord de TV-026 ; son code reste dans l'historique (`160b67bc`).
- Conséquence : ne pas refondre le tableau de bord sans une nouvelle demande du propriétaire.

## D-045 - Le fond étoilé revient par défaut
- Date : 2026-12-29 · Statut : acceptée (demande du propriétaire du 2026-12-29), tâche TV-033
- Contexte : D-042 avait posé Obsidienne, sans étoiles, comme scène par défaut ; le propriétaire redemande le fond étoilé.
- Décision : `DEFAULT_SCENE` redevient `cosmos` (`app/utils/wallpaper.ts`). Le script de pré-peinture de `__root.tsx` pose `data-scene="cosmos"` avant le premier rendu, et `AmbientField` prend Cosmos comme repli. Un choix enregistré dans Apparence est gardé.
- Garde : les cinq scènes et le sélecteur d'Apparence ; le thème de D-042 ne change pas.

## D-046 - L'ancien logo TradeVault revient, en chrome et particules
- Date : 2026-12-29 · Statut : acceptée (demande du propriétaire du 2026-12-29), tâche TV-034
- Contexte : le propriétaire redemande l'ancien logo TradeVault (le T, le V, les trois barres) et le nom TradeVault, y compris sur l'écran de chargement. L'ancien logo était en vert néon ; il ne doit plus l'être.
- Décision : le logo revit en SVG, en chrome blanc et argent, semé de particules comme la marque de Jarvis, avec une lueur d'hologramme. `TradeVaultSymbol` dessine cette marque (le nom du composant reste pour les appelants) ; `BrandWord` et la barre du haut disent « TradeVault ». `public/branding/tradevault-mark.svg` est la référence pour les images. L'intro de chargement montre ce logo et ce mot, sans moteur 3D (`tradevault-logo-3d.ts` retiré). Favicons, icônes PWA, apple-touch, icône de la carte sociale et `og-image.png` sont régénérés en chrome ; cache du service worker en v6.
- Garde : les icônes des instruments et les logos de services tiers (Tradovate, Google) ne changent pas. Les textes de marque TradeVault des pages gardent leur contenu hors logo.
- Remplace : le symbole TradeVault à anneaux et l'intro 3D de D-042 / D-024 ; le code reste dans l'historique.

## D-047 - L'orbe de réflexion de Jarvis, une scène à gauche plus posée
- Date : 2026-12-29 · Statut : acceptée (demande du propriétaire du 2026-12-29), tâche TV-035
- Contexte : le propriétaire demande l'effet d'orbe `thinking-orbs` dans la case de réflexion de Jarvis, moins d'étalement des particules du buste à l'écran, et une scène Jarvis à gauche plus propre et plus premium.
- Décision : `thinking-orbs` (0.3.2) entre dans les dépendances. Pendant la réflexion, `JarvisPresence` montre l'orbe de ce paquet (taille 32 en ligne sur le champ, 64 en scène vocale) dans un anneau de chrome, à la place du cœur neuronal ; sa phase suit le temps écoulé (`listening`, `searching`, `working`, `solving`). Le composant `ThinkingOrb` du paquet ne peint pas sous React 19 (sa `ref` est écrasée par `...rest`) : `src/shared/ui/ThinkingOrbCanvas.tsx` peint ses cadres avec le moteur exporté du paquet (`thinking-orbs/engine`).
- Scène : le buste est centré dans une colonne limitée à 540 px, avec une lueur derrière lui, une fine ligne de chrome entre la scène et la conversation, et une pastille de verre « Jarvis » en bas.
- Particules : l'étalement du mode « débit » et l'écart au pointeur du shader du buste sont réduits (`shader.ts`).
- Garde : les autres écrans et les autres modules en particules (globe, courbe) ne changent pas.

## D-048 - L'entrée de TradeVault est liquide, le fond se défloute en grandissant
- Date : 2026-12-29 · Statut : acceptée (demande du propriétaire du 2026-12-29), tâche TV-036
- Contexte : le propriétaire veut une entrée très fluide et amorphe pour TradeVault, un fond flou qui se défloute quand le nom grandit, et un mot TradeVault plus propre et plus premium en haut.
- Décision : dans l'intro (`tradevault-intro.css`), la marque et le mot entrent par un fondu liquide (`tradevault-liquid-in`, `tradevault-word-liquid`) : flou 30 px → net, léger dépassement d'échelle, puis pause ; le mot passe en Geist, 640, serré (−0,025 em). Le ciel et les étoiles sont flous (26 px) pendant le chargement ; en sortie, le fond se défloute (`tradevault-sky-open`) pendant que la scène grandit jusqu'à ×3,1 avec un léger flou de sortie.
- Typo : le mot de la barre du haut (`.top-nav-wordmark`) et `BrandWord` passent en Geist demi-gras, serré, en dégradé de chrome discret.
- Garde : la barre de chargement, le voile pré-hydratation et la sortie en zoom restent ; le mouvement réduit coupe les animations.

## D-049 - La loupe de la barre du haut se déploie en champ (Expanding search, uiarc.dev)
- Date : 2026-12-29 · Statut : acceptée (demande du propriétaire du 2026-12-29), tâche TV-037
- Contexte : le propriétaire veut que la loupe en haut à droite devienne un champ avec les résultats dessous quand on l'utilise, avec l'animation du composant « Expanding search » de uiarc.dev ; toutes les loupes de recherche, présentes et futures, doivent suivre cette règle, en blanc argenté et non en bleu.
- Décision : `src/shared/ui/ExpandingSearch.tsx` (+ `expanding-search.css`) reprend l'API documentée (label, items, suggestions, placeholder, onSelect, onExpandedChange, expandedWidth, maxResults, anchor, emptyHint, className) et le comportement clavier (Entrée/Espace ouvre, ↑/↓ parcourt, Entrée choisit, Échap replie). La matière est TradeVault : noir, blanc, argent, aucun bleu. Le mouvement réduit remplace les déplacements par un fondu.
- Usage : la barre du haut (`TopNav`) remplace son bouton loupe par `ExpandingSearch`, alimenté par les pages de `PAGES` (hors `HIDDEN_PAGES`), groupées par section ; choisir une page navigue. La palette ⌘K reste.
- Règle : toute nouvelle loupe qui ouvre une recherche passe par `ExpandingSearch`, jamais un bouton ou une animation maison. Les champs de filtre qui restent visibles dans une liste (Journal, Bibliothèque, Réglages, Opportunités manquées) gardent leur champ ; leur icône passe en argent (`text-white/55`).

## D-050 - Logo net, ciel flou qui se défloute avec lui ; loupe seule et propre
- Date : 2026-12-29 · Statut : acceptée (demande du propriétaire du 2026-12-29), tâches TV-036 et TV-037 (suite)
- Contexte : le propriétaire veut un logo net et plus fluide, avec le fond du site flou qui se défloute en même temps que le logo grandit ; la loupe ouverte cachait la navigation et abîmait le visuel.
- Décision intro : le logo entre par un fondu et une légère échelle, sans aucun flou (`tradevault-logo-in`, 1100 ms) ; le mot garde son entrée liquide, plus courte. En sortie, le ciel se défloute avec la même durée (920 ms) et la même courbe que l'agrandissement du logo (`tradevault-enter`), et le logo reste net jusqu'à 62 % avant de s'effacer.
- Décision loupe : quand le champ s'ouvre, le dock de la barre du haut s'éteint (opacité, léger flou, 320 ms) pour que le champ soit seul et lisible ; champ de 380 px, pilule à dégradé noir/argent, panneau de résultats plus sobre (rayons 12/8, padding 5).

## D-051 - Saisie d'un trade : images et fichiers à gauche, texte et champs à droite
- Date : 2026-12-29 · Statut : acceptée (demande du propriétaire du 2026-12-29), tâche TV-038
- Contexte : le propriétaire veut une meilleure ouverture du formulaire de trade, les images à gauche et le texte à droite, un meilleur rangement des autres informations, un endroit pour joindre des fichiers et des PDF, et personnaliser le texte des notes.
- Ouverture : la feuille du formulaire arrive plus ample (translateY 22 px, échelle 0,955, flou 8 px → net, 380 ms, courbe douce) ; mouvement réduit : fondu seul.
- Mise en page : fenêtre élargie (1060 px max). Sur bureau (≥ 900 px), deux colonnes : à gauche un panneau collant « Images et fichiers » (captures en grille carrée 2 colonnes, glisser-déposer et flèches conservés, puis la liste des fichiers joints) ; à droite les champs. Sous 900 px, une seule colonne.
- Rangement : les mesures avancées (MAE, MFE, slippage) quittent la note et rejoignent « Risque et résultat ». La section 6 devient « Notes » avec une barre de style fixe (Gras, Italique, Souligné) au-dessus de l'éditeur, qui appelle les mêmes commandes que la mini-barre.
- Fichiers joints : `trades.attachments` (jsonb, liste `{ path, name, size, type }`), fichiers dans le bucket privé `trade-screenshots` sous `<user>/files/`. 6 fichiers max, 20 Mo chacun : PDF, CSV, TXT, MD, Word, Excel ou image. La migration `20261229120000_trade_attachments.sql` ajoute la colonne et ouvre le bucket à ces types. Si la colonne manque encore, l'écriture du trade réessaie sans elle (même règle que la provenance) ; les fichiers du brouillon sont repris et nettoyés comme les captures.

## D-052 - Tableau de bord allégé, marque plus grande, loupe plus propre
- Date : 2026-12-29 · Statut : acceptée (demande du propriétaire du 2026-12-29), tâche TV-039
- Tableau de bord : la Terre 3D en particules (`ParticleGlobe`, ville et arcs) est retirée du héros ; la section « À corriger aujourd'hui » (`useDailyFocus`) est retirée. Les données et les autres blocs ne changent pas.
- Marque : dans la barre du haut, le symbole passe de 26 à 30 px et le mot TradeVault de 16 à 19 px, graisse 650, espacement des lettres −0,055 em. Les icônes (favicon.ico, favicon-32, apple-touch, 192/512, maskable) sont régénérées avec le symbole agrandi (×1,45) dans le cadre.
- Loupe : le champ s'ouvre sur 400 px et montre six pages dès l'ouverture (suggestions à plat) ; les lignes actives s'éclairent et se décallent un peu, le bouton a un fond au survol, la pilule a un reflet argent en haut.

## D-053 - Checklist et calcul de taille côte à côte, page épurée
- Date : 2026-12-29 · Statut : acceptée (demande du propriétaire du 2026-12-29), tâche TV-040
- Contexte : le propriétaire veut la checklist et le calcul de taille de position côte à côte, dans une page très épurée, sans sensation de lourdeur, fluide et souple.
- Page : la checklist (plan, séance, bilan) est à gauche ; le calcul de taille est à droite, toujours visible, collé sous la barre du haut sur grand écran (≥ 1100 px). Sous 1100 px, les deux s'empilent sans déborder. Le repli `Disclosure` « Position size » est supprimé ; le lien « Position size » de la séance fait défiler jusqu'au calcul.
- Calcul : interface refaite (`chk-calc-*` dans `checklist.css`) : segments Forex/Futures, capital lu sur le compte, résultat en direct (grand chiffre, lignes fines), risque en quatre pastilles avec jauge de 3 px, paires ou valeurs de point en pilules, stop, puis budget et actions. Filets fins, aucun cadre lourd, transitions douces (courbe 0,22/1/0,36/1), animation d'entrée légère, mouvement réduit respecté, chiffres tabulaires.

## D-054 - Saisie d'un trade : formulaire visuel allégé, confluences restructurées
- Date : 2026-12-29 · Statut : acceptée (demande du propriétaire du 2026-12-29), tâche TV-041
- Contexte : le propriétaire précise qu'il parlait du visuel du formulaire de trade : il veut y retirer le calcul de taille, les prix et le plan, les mesures avancées, l'avant-trade, l'après-trade, et restructurer les confluences.
- Décision : dans `TradeModal`, les blocs repliés « Position size calculator », « Prices and plan », « Advanced: MAE / MFE / slippage », « Before the trade » et « After the trade » sont retirés du formulaire. Il reste six sections courtes : le trade, risque et résultat, horaires et setup, qualité d'exécution, confluences et erreurs, notes.
- Confluences et erreurs : deux surfaces légères (`tv-trade-chipblock`) avec un titre et un compteur, les puces respirant dedans, puis le champ d'ajout de confluence. Plus aucun repli dans le formulaire.
- Données : les champs d'intention, de réflexion, de plan et de mesures avancées restent dans l'état et dans l'enregistrement quand ils existent déjà (modifier un trade ne les efface pas) ; seul le calcul de taille local du formulaire disparaît.

## D-055 - Aperçu d'un trade : grande fenêtre, images et fichiers à gauche, notes modifiables à droite
- Date : 2026-12-29 · Statut : acceptée (demande du propriétaire du 2026-12-29), tâche TV-042
- Contexte : le propriétaire veut l'aperçu d'un trade (la modale de visualisation) plus grand et plus lisible pour l'analyse.
- Décision : la modale bureau passe à 1240 px de large et 94 % de la hauteur de l'écran (`TradeDetailModal`).
- Structure : une bande de repères en haut (entrée, sortie, durée, qualité), puis deux colonnes. À gauche : les captures et les fichiers joints (nom, téléchargement). À droite : les notes, modifiables directement dans l'aperçu (écriture riche, enregistrement au départ du champ, mention « enregistré »), puis l'analyse en sections plates : risque et confiance, confluences et erreurs, exécution et flux avant/après.
- Enregistrement des notes : `upsertTrade` écrit le trade complet avec la nouvelle note ; l'aperçu garde la valeur écrite sans attendre le rechargement de la liste.

## D-056 - Plan de trading : un document à plat, sans cartes ni pastilles
- Date : 2026-12-29 · Statut : acceptée (demande du propriétaire du 2026-12-29), tâche TV-043
- Contexte : le propriétaire veut la page du plan de trading beaucoup plus propre et intuitive, sans rectangles ni cartes arrondies.
- Décision : la page devient un document. En tête, une ligne de repères (risque max, perte max/jour, R:R min, trades max/jour, setups) séparés par des filets, et l'action « Appliquer le plan recommandé » en texte souligné. À gauche, un sommaire collé de sept chapitres numérotés ; à droite, le document en une colonne étroite.
- Chapitres : chaque partie (mission, risque, setups, limites, routine, règles, objectifs) est un chapitre numéroté, séparé du précédent par un simple filet. Aucune carte, aucun fond de verre, aucun rayon.
- Champs : une ligne seulement (fond transparent, trait bas, accent au focus). Les chiffres sont grands et tabulaires avec leur unité. Les marchés sont des mots séparés par des virgules, pas des bulles. Les limites sont des cases carrées suivies du texte, pas des interrupteurs.
- Règles : lignes de texte avec case carrée, nature de la règle en petit, croix pour effacer ; le formulaire d'ajout est à plat (liste déroulante pour le type, champs en ligne, action texte).
- Setups : blocs numérotés à même le document, nom en champ souligné au focus, conditions et invalidation sur deux colonnes. Actions en texte (« Ajouter un setup »), jamais en bouton pastille.
- CSS : `tradingplan.css` réécrit entier en classes `tvplan-*` plates (thème, filets, typographie), responsive sans débordement à 390 px.

## D-057 - Bouton de téléchargement animé (reprise du « Download Button » beUI)
- Date : 2026-12-29 · Statut : acceptée (demande du propriétaire du 2026-12-29), tâche TV-044
- Contexte : le propriétaire veut l'animation du Download Button de beUI (le bouton entier devient la barre de progression) dans les téléchargements de l'app.
- Composant : `src/shared/ui/DownloadButton.tsx` + `download-button.css`, avec `motion/react` (déjà présent). Reproduction fidèle décrite par la fiche beUI : remplissage qui balaie la pilule avec bord avant lumineux et rayures qui défilent ; libellé dessiné deux fois, la copie supérieure blanche découpée à la progression (`clip-path`), donc l'encre passe au blanc exactement où le remplissage passe ; pourcentage dans une case fixe ; flèche qui plonge dans le bac en boucle ; à la fin la pilule se replie en pastille ronde avec coche qui éclot, puis se rouvre pendant que la couleur se vide ; un rejet remet le bouton sur « Télécharger ».
- Accessibilité : vrai bouton, `aria-busy` pendant le travail, barre de progression nommée pour lecteurs d'écran, copie blanche masquée, nom « Téléchargé » à la fin et région vivante polie. En mouvement réduit : pas de rayures ni de flèche animée, pas de ressort, repli sans ressort.
- Intégration : export CSV du journal (bouton visible dans l'en-tête, plus dans le menu « More » qui se fermait au clic), et téléchargement des fichiers joints dans l'aperçu d'un trade (lecture en flux avec vraie progression, `src/app/utils/download.ts`). Clés `common.download*` ajoutées en anglais et en français.
- Le son (option `sound` de beUI) n'est pas repris : l'app n'a pas de fournisseur de sons.

## D-058 - Surlignage des notes avec Blur Highlight (adaptation locale de React Bits Pro)
- Date : 2026-12-29 · Statut : acceptée (demande du propriétaire du 2026-12-29), tâche TV-045
- Contexte : le propriétaire veut pouvoir surligner un passage de note, comme le gras, l'italique et le souligné, et que le rendu fasse l'effet « Blur Highlight » (le paragraphe sort du flou, puis les phrases clés se surlignent).
- Installation du registre : le projet n'a pas de `components.json` ni de variable `REACTBITS_LICENSE_KEY` dans son `.env`. Les étapes `shadcn add @reactbits-starter/blur-highlight-tw` ne pouvaient donc pas tourner. Le composant a été réécrit localement en suivant la description publique, avec les dépendances déjà présentes (`motion`, `clsx`, `tailwind-merge`).
- Modèle de note : quatrième marque `==texte==` dans `shared/richText.ts` (à côté de `**`, `__`, `++`), avec échappement et combinaison avec les autres styles. Les notes restent du texte simple ; l'export, la recherche et l'ancien contenu ne changent pas.
- Éditeur : bouton « Surligner » dans la mini-barre (`RichTextarea`, `RichTextLabels.highlight`) et dans la barre de style des notes du formulaire de trade (`TradeModal`) ; raccourci ⌘/Ctrl + Maj + H. Le texte sélectionné est enveloppé dans un `<mark>` (puis retiré au second clic), sans casser l'annulation native ; la barre s'élargit pour quatre boutons.
- Rendu : `src/shared/ui/BlurHighlight.tsx` + `blur-highlight.css`. Le paragraphe entre du flou vers le net (`tv-blurhl-para`), puis chaque passage surligné peint son fond de gauche à droite (`tv-blurhl`, `background-size` animé, décalage de 0,12 s par phrase, déclenché une seule fois à l'entrée dans l'écran). En mouvement réduit : net et surligné immédiatement. Dans l'éditeur, le surlignage est visible tout de suite (`mark`).
- Notes de style : les couleurs viennent des variables du thème (`--tv-accent-rgb`), aucun cyan en dur.

## D-059 - Captures en 4K dans la bibliothèque des trades
- Date : 2026-12-30 · Statut : acceptée (demande du propriétaire du 2026-12-30), tâche TV-046
- Contexte : le propriétaire veut que les images de la bibliothèque des trades restent en 4K, en haute définition.
- Décision : `src/app/utils/image.ts` garde le grand côté jusqu'à 3840 px (4K UHD) au lieu de 1920 px, qualité JPEG 0,92. Les captures déjà envoyées ne sont pas réencodées ; les nouvelles gardent leur résolution 4K.
- Limite de taille : le bucket `trade-screenshots` plafonne encore à 5 Mo tant que la migration des pièces jointes n'est pas appliquée. Si le JPEG 4K dépasse 4,5 Mo, il est réencodé par paliers (0,82 → 0,72 → 0,62) pour que l'envoi n'échoue pas.
- Vérification visuelle de TV-045 : l'animation Blur Highlight se déclenche bien dans la feuille mobile (paragraphe flou à 80 ms, net à 380 ms, surlignage peint de 0 à 100 % entre 380 et 640 ms), à la première ouverture comme à la réouverture.

## D-060 - Captures en plein écran : zoom net à tous les niveaux
- Date : 2026-12-30 · Statut : acceptée (demande du propriétaire du 2026-12-30), tâche TV-047
- Contexte : le propriétaire veut des captures super propres dans TradeVault, au clic comme une fois zoomées ou dézoomées.
- Plein écran (`Lightbox`) : l'image est dimensionnée explicitement à partir de sa résolution réelle (`naturalWidth × naturalHeight`), donc le navigateur rééchantillonne la source pleine résolution à chaque cran au lieu d'agrandir une image déjà réduite. Le zoom va de l'ajustement à ~100 % des pixels réels (3× l'ajustement au minimum). Molette centrée sur le pointeur, pincement à deux doigts, double-clic / double-tap (ajusté ↔ 2×), boutons − / % / + et « Ajuster », glisser pour déplacer quand l'image dépasse l'écran. Clavier : + − 0, flèches, Échap. Changer de capture remet le zoom à l'ajustement.
- Qualité : `ScreenshotImage` pose `.tv-shot-img` (`image-rendering: high-quality` / `-webkit-optimize-contrast`, pas de glisser natif) ; l'encodage des captures passe à une qualité JPEG 0,95, avec repli par paliers (0,88 → 0,6) si le fichier dépasse 4,5 Mo.
- Clés i18n `common.zoomIn`, `common.zoomOut`, `common.zoomFit`, `common.zoomLevel`, `common.zoomControls` (en/fr). Nouveau test : zoom à 109 % sur une capture 3840 × 2160 simulée (largeur affichée 4189 px pour 3840 px de source), molette et glisser vérifiés au navigateur.


## D-061 - Intro : logo parfaitement fixe et vraie barre de chargement
- Date : 2026-12-30 · Statut : acceptée (demande du propriétaire du 2026-12-30), tâche TV-048
- Contexte : l'intro devait « vraiment avoir l'air d'un chargement » avec une barre très propre sous le logo et un logo sans saccade.
- Logo : plus aucune animation continue. La dérive du groupe (`tradevault-stage-drift`, rotation ±1,5°) et la respiration du symbole (`tradevault-mark-breathe`, échelle 0,985 ↔ 1,01) sont supprimées : elles déplaçaient le SVG sur des sous-pixels et forçaient un rééchantillonnage à chaque image. L'ombre portée (`drop-shadow`) sur le logo animé est remplacée par un halo en dégradé derrière lui. Entrée unique en fondu + échelle 0,94 → 1 (900 ms), sans flou ; sortie en échelle 1 → 2,8 et opacité, sans flou.
- Fond et étoiles : plus de filtre flou plein écran ; les étoiles ne scintillent que par l'opacité (calque composé), et la sortie n'anime que `transform` / `opacity`.
- Barre : piste de 3 px, 220-300 px de large, remplissage blanc pur (échelle 0,02 → 0,94 sur 8 s, courbe asymptotique), reflet qui la parcourt, et pourcentage tabulaire centré dessous. `TradeVaultIntro` lit l'échelle réelle de la barre à chaque image pour tenir le pourcentage à jour, puis l'amène à 100 % en 380 ms quand l'application est prête.
- Pourcentage : laissé vide au rendu serveur ; React écrit la valeur réelle dès l'hydratation (pas de faux « 0 % » à côté d'une barre déjà avancée).
- Vérifié au navigateur (`/dev/ui?screen=intro`) : logo et mot immobiles après l'entrée (rectangles identiques à 2,6 s et 4,4 s), pourcentage 43 % → 78 % → 89 %, barre lisible, sortie propre (`tradevault-enter` / `tradevault-sky-open`), aucune erreur console.
- Vérifié au démarrage réel (onglet neuf, session existante, doublure) : l'intro reste ~2,9 s puis laisse place au tableau de bord ; pourcentage suivi image par image de 51 % à 100 % sans jamais redescendre, barre strictement croissante (saut max 0), sortie puis application sans erreur de page.


## D-062 - Aperçu d'un trade : fiche ouverte, symétrique et sans redirections
- Date : 2026-12-30 · Statut : acceptée (demande du propriétaire du 2026-12-30), tâche TV-049
- Contexte : le propriétaire veut un trade modal plus libre et moins « prisonnier », sans blocs imbriqués, avec des notes lisibles et modifiables sur place, sans redirections ni répétitions, et des sections risque / confluences / exécution beaucoup plus propres.
- Mise en page bureau : deux colonnes **égales** (`md:grid-cols-2`) séparées par un seul filet, sans panneau encadré à l'intérieur. À gauche, la capture en haut (sans bordure, sans badge « Voir » ni titre de section), les fichiers en lignes simples, puis les repères discrets (entrée, sortie, durée, qualité). À droite, les notes en premier, puis l'analyse à plat. Les filets entre sections et le `scrollbar-gutter` asymétrique sont supprimés ; seul reste le bord des colonnes et un filet sous l'en-tête.
- En-tête : date et actions sur une ligne, P&L de la journée en petit texte seulement s'il y a plusieurs trades, identité du trade (symbole, sens, session, stratégie en texte simple) et résultat une seule fois. Les pastilles de navigation entre trades passent en forme arrondie.
- Notes : `TradeNotesEditor` (partagé modale + feuille mobile) écrit directement sur la fiche, sans cadre, avec une barre fixe gras / italique / souligné / surligner (la mini-barre de sélection reste active). Enregistrement au départ du champ et au démontage (fermer la fiche juste après avoir tapé sauvegarde). Le surlignage produit bien `==texte==` et la note est enregistrée dans la doublure.
- Redirections : la stratégie, les confluences et les erreurs ne sont plus des liens (`openTrades` retiré) - de simples textes ou pastilles. Seul le lien vers les setups manqués de la journée est conservé.
- Répétitions : plus de résultat dans `TradeIntentFlow` (déjà dans l'en-tête), plus de R:R dans les repères du bureau ni dans les détails de la feuille mobile, une seule phrase « pas assez de données » pour l'exécution et la conformité.
- Risque / confiance / exécution : liste libellé-valeur alignée à droite, filet de confiance de 3 px, pastilles sans bordure ; verdict d'exécution en texte et point de couleur (plus de pastille encadrée), actions Good/Bad discrètes, conformité sans doublon de phrase.
- Vérifié au navigateur (1440 × 900 et 390 × 844, doublure) : fiche à deux colonnes égales, note 548 × 190 sans cadre, surlignage d'un mot via la barre fixe puis sauvegarde `==volume==`, frappe puis fermeture par Échap sauvegardée, état vide sans doublon, aucune erreur de page.

## D-063 - Setups manqués, saisie de trade et captures : même fiche ouverte et à plat
- Date : 2026-12-30 · Statut : acceptée (demande du propriétaire du 2026-12-30), tâche TV-050
- Contexte : le propriétaire demande d'appliquer aux setups manqués, au formulaire de trade (« le vrai trade modal ») et à la visualisation des captures la même grammaire que l'aperçu d'un trade (D-062).
- Fiche d'un setup manqué (`MissedSetupDetailModal`) : réécrite en fiche ouverte type D-062 - modale `tv-tdetail-dialog`, deux colonnes égales `md:grid-cols-2` séparées par un seul filet, en-tête avec symbole, badges arrondis, date, favori, R manqué et fermeture ronde ; à gauche la capture sans cadre puis les niveaux (entrée, stop, cible) à plat, la raison en pastille et « Pourquoi je ne l'ai pas pris » ; à droite « Ce qui s'est passé », « Leçon apprise » (texte accentué léger) et « Plan A+ ». Plus aucun panneau encadré (`Panel` retiré), plus d'icônes décoratives, plus de liens de redirection (`navigateTo`, `openTrades` retirés).
- Ligne dépliée (`MissedOpportunities`, `Field`) : `.tv-missed-field` sans bordure, sans fond, sans padding ni rayon ; seul un point de couleur marque la catégorie, le texte reste à plat. Les captures utilisent la même visualisation ouverte.
- Éditeur de setup manqué (`MissedEditor`) : liseré `tv-trade-stripe` retiré, en-tête et pied à plat (plus de fond ni de bordure de pied, fermeture ronde), sections espacées par `space-y-6` ; la visualisation des captures perd sa bordure et son fond de carte, l'overlay « Voir » devient une pastille discrète ; sur mobile les vignettes passent en deux colonnes.
- Formulaire de trade (`TradeModal`) : liseré retiré, colonne média ouverte (`.tv-trade-media-panel` sans bordure, fond ni padding), tuiles de capture sans bordure, zone de dépôt et « Ajouter un fichier » en pointillés discrets, fichiers en lignes simples (icône sans boîte), groupes de confluences/erreurs à plat (`.tv-trade-chipblock` sans cadre), bloc importé à plat, sections sans filet ni padding haut (`FormSection`/`.tv-trade-section`), pastilles d'étape plus discrètes, notes en surface ouverte (`.tv-trade-noteedit`) gardant la barre de style, pied sans fond ni bordure ; l'animation d'ouverture ne floute plus l'arrière-plan (transform + opacité seulement).
- Vérifié au navigateur (doublure, 1440 × 900 et 390 × 844) : fiche setup manqué 1200 px / colonnes 599-599 / capture pleine largeur, ligne dépliée avec champs sans bordure ni fond, éditeur et formulaire de trade sans filet de section ni panneau encadré, aucune erreur de page.

## D-064 - Dock morphant en haut à droite de la barre (module unique)
- Date : 2026-12-30 · Statut : acceptée (demande du propriétaire du 2026-12-30), tâche TV-051
- Contexte : le propriétaire veut regrouper dans un seul module en haut à droite de la navbar, reproduit du « Morphing Dock » React Bits Pro (mêmes ressorts, même voyage d'icône, même morphing de largeur/hauteur), la recherche, les notifications, le compte, l'apparence, la musique et les réglages rapides. La clé `REACTBITS_LICENSE_KEY` étant absente, le composant a été reconstruit à partir de la démo publique (animation, calculs et structure identiques), adapté aux jetons TradeVault.
- `MorphingDock` (`src/shared/ui/MorphingDock.tsx`) : rangée d'icônes, coque animée par ressort (`stiffness 380`, `damping 34`, masse 0.9), l'icône active voyage dans l'en-tête du panneau (remplacée par un chevron), panneaux montés en permanence qui entrent/sortent en opacité + translation + flou (`0.28 s` / `0.15 s`, `[0.22, 1, 0.36, 1]`), pastille de badge, infobulles au survol, clavier (flèches, Home/End, Échap), clic extérieur. Différences voulues : barre en haut, coque ancrée à droite, panneaux qui s'ouvrent vers le BAS, 28 px par bouton pour tenir dans la barre de 40 px.
- Contenus (`TopNavDockTools`) : Recherche (champ + résultats de pages, Entrée navigue) ; Notifications (liste compacte, non lues, tout marquer comme lu, clic → popup de détail existant `tv:open-notification`, action directe) ; Comptes (compte actif, sous-comptes, bascule, soldes, liens Gérer/Profil) ; Apparence (œil masquer les montants, 5 fonds, thèmes, lien complet) ; Musique (lecteur local fonctionnel : play/pause, ±10 s, piste précédente/suivante, répétition, volume, progression, playlist de deux boucles WAV dans `public/audio/`) ; Réglages rapides (volume, Ne pas déranger, Répéter la piste, Sons ; préférences en localStorage).
- La page Boîte de réception quitte `PAGES`, la navigation, ⌘K et le routeur ; elle devient uniquement le panneau de notifications. Les notifications pointant vers `/inbox` retombent sur le tableau de bord. `Inbox.tsx` reste sur disque pour le banc `/dev/ui`.
- Vérifié au navigateur (doublure, 1440 × 900 et 390 × 844) : 6 boutons dans la barre, coque 204 × 36 centrée à droite (y = 2), panneaux 344-404 px ouverts vers le bas sans dépasser l'écran mobile, recherche « jour » → `/journal`, lecture audio réelle (`currentTime` avance, volume 0,8), notification → popup de détail ouvert et dock refermé, œil → `data-hide-figures=true`, fond → `horizon`, thème → `graphite`, répétition → `tv:repeat-track=1`, aucune nouvelle erreur d'hydratation.

## D-065 - Setups manqués : synthèse en bandeau ouvert, cartes qui coulent
- Date : 2026-12-30 · Statut : acceptée (demande du propriétaire du 2026-12-30), tâche TV-052
- Contexte : le propriétaire n'aime ni le vide laissé par la colonne de gauche, ni la liste qui défilait dans une plaque à hauteur fixe, ni les filets posés entre les lignes, et veut une page robuste, structurée, lisible sans être surchargée.
- Mise en page : la colonne de gauche et sa plaque disparaissent. La synthèse devient une bande ouverte en tête de page : total laissé sur la table, graphique des six derniers mois (barres plus discrètes, mois vides sans fond), fuite principale et deux repères `Kpi` (comptés, moyenne). Sous 1024 px les barres passent en deuxième ligne ; sur téléphone tout s'empile.
- Flux : plus de `.tv-missed-board` à hauteur fixe ni de `.tv-missed-scroll` qui défile - la page défile d'un bloc. La barre de filtres est à plat (sans plaque), le compteur reste au-dessus des groupes. Chaque setup est une carte discrète (bordure 1 px, rayon 16, `--tv-plate-1`), séparée par 8 px d'espace ; aucun filet entre les lignes (règle `::before` supprimée). Un mois = un titre discret et son total, puis ses cartes.
- Densité : la ligne repliée ne montre plus l'aperçu de la leçon - seulement le disque, le symbole, la date · raison, le R manqué et la pastille de captures. Le détail déplié garde ses quatre champs à plat et ses captures.
- Vérifié au navigateur (doublure, 5 setups sur 3 mois, 1440 × 900 et 390 × 844) : aucun cadre `.tv-missed-board`, zone `.tv-missed-scroll` sans défilement interne (475/475), page qui défile, cartes séparées par l'espace, aucune erreur de page ; tests d'alignement des pastilles et des cartes statiques passés.

## D-066 - Bascule % / $ et œil : les chiffres se réécrivent, la page reste en place
- Date : 2026-12-30 · Statut : acceptée (demande du propriétaire du 2026-12-30), tâche TV-053
- Contexte : masquer/afficher les montants ou passer de % à $ remontait toute la page (clé React dynamique `devise:unité:masque` sur la frontière de page). Un simple clic perdait donc l'état local : filtres, ligne dépliée, formulaire en cours, défilement, et relançait les requêtes de la page. Le propriétaire exige qu'AUCUN comportement ne change hors les chiffres, même en cliquant vite plusieurs fois.
- Changement : la clé de remontage disparaît d'`App.tsx`. Un seul abonnement (`useMoneyDisplay()`) y réécrit l'arbre sur place ; toutes les pages lisent `formatMoney` au rendu. Les `useMemo` qui figent des chaînes formatées (Dashboard KPI et sous-titre du jour, Analytics distribution et tuiles, Reports constats, MonthDays, useDailyFocus, AppleSpotlight) reçoivent `useMoneyDisplay()` en dépendance ; les graphes mémoïsés (`EquityChart`, `EquityChartLegacy`, `StatsEquityChart`) s'y abonnent pour l'axe et les infobulles.
- Clics rapides : les bascules œil lisent l'état COURANT du module (`getFiguresHidden()`) et non la valeur capturée au rendu ; `flashMoneySwap()` partage un seul minuteur pour la classe `tv-swap` (pas de transition rejouée, pas d'ancien minuteur qui retire la classe trop tôt). La bascule d'unité garde sa cible explicite et ne fait que réécrire.
- Vérifié au navigateur (doublure, 1440 × 900) : sur Tableau de bord, % puis 25 clics %/$ alternés puis 11 clics œil laissent le marqueur de fenêtre intact, les montants passent bien en pourcentage puis en « ••••• » ; sur Setups manqués, 20 clics d'unité puis 9 clics œil gardent la ligne dépliée, le filtre « ES » et le même nombre de lignes, sans rechargement (une seule entrée de navigation) ni erreur de page. Test statique `tests/moneyDisplayNoRemount.test.ts` ajouté.

## D-067 - Dock morphant : matière des CTA, cinq entrées, musique réelle et îlot dynamique
- Date : 2026-12-30 · Statut : acceptée (demande du propriétaire du 2026-12-30), tâche TV-054
- Contexte : le propriétaire veut le dock refait dans la DA des CTA (« Add trade » juste à côté), plus petit et affiné, sans fond noir pur, avec l'ordre Recherche, Boîte de réception, Apparence, Compte, Musique ; les réglages rapides déplacés dans Musique ; de vrais titres avec couvertures et historique, sans compte à créer ; et un comportement d'îlot dynamique. Il demande de reprendre l'exemple de base et de le reproduire.
- Base étudiée : documentation et démo publiques React Bits Pro « Morphing Dock » (`pro.reactbits.dev/docs/components/morphing-dock`, 33 images 640 × 360 de la démo passées en revue, propriétés stiffness 380 / damping 34 / blur 7 / swapIcon / tooltips / closeOnOutsideClick). La géométrie de base est reprise : coque en pilule, panneau ENCASTRÉ dans la coque avec en-tête (icône qui voyage + titre + fermeture ronde), chevron à la place de l'icône active, pastille de bouton actif en relief, ressort de largeur/hauteur et de voyage d'icône. Seule différence voulue, héritée de D-064 : le dock vit dans la barre du haut, donc les panneaux s'ouvrent vers le bas et restent sous la barre.
- Matière et taille : la coque n'est plus un fond noir : elle reprend exactement la tuile graphite du CTA (`#24262b → #15161a`, voile diagonal, filet 8 %, arête haute 13 %, ombre courte), hauteur 30 px comme « Add trade » (fermé : 140 × 30 px, y = 5, rayon 15). Le panneau encastré est dans la même famille graphite (`#202329 → #17191d`), filet 6 %, rayon 13, en-tête 46 px, contenus en cartes graphite plus claires ; largeurs 332-392 px, hauteur max 420 px (fenêtre 454 px avec la barre). Le conteneur `.top-nav-tools` perd sa propre pilule noire (Jarvis garde une pastille graphite sur téléphone).
- Entrées et contenus : cinq boutons dans l'ordre Recherche, Boîte de réception, Apparence, Compte, Musique. L'onglet Réglages rapides disparaît ; Ne pas déranger et Sons rejoignent l'onglet Musique (rangée de tuiles interrupteurs), la répétition reste dans les contrôles du lecteur. Chaque panneau est retravaillé dans la même grammaire : barre de recherche avec effacement, notifications avec CTA miniature graphite « Tout marquer comme lu », apparence (œil, fonds, thèmes), comptes ; la fermeture, Échap et le clic extérieur restent.
- Musique réelle (`dockMusic.ts`) : source = API publique iTunes Search (CORS ouvert, sans clé ni compte), couvertures 600 × 600, extraits AAC ~30 s ; quatre ambiances = six vrais titres chacune, rafraîchis depuis le catalogue à la demande (cache de session 10 min) ; recherche libre avec délai de frappe, dédoublonnage des homonymes ; lecteur complet (lecture/pause, ±10 s, précédent/suivant, répétition, volume, progression, enchaînement automatique, Media Session) ; historique et dernière piste en `localStorage` (`tv:music-history`, 24 entrées, `tv:music-current`), onglet Historique avec « Effacer l'historique ». Limite acceptée et affichée : l'API publique ne donne qu'un extrait de 30 s (le morceau entier demanderait un compte Apple Music/Spotify). Spotify/SoundCloud ne sont pas branchés : ils exigent un compte développeur/OAuth, contraire à « sans compte ». Les deux WAV locaux sont supprimés.
- Îlot dynamique : la coque se replie en pilule de 140 × 30 px et garde la lecture en cours (classe `is-playing` sur le bouton Musique, point vert vivant, icône animée, lecteur toujours monté audio inclus) ; métadonnées envoyées à `navigator.mediaSession` (titre, artiste, couverture) quand l'API existe ; panneaux qui se morphient par ressort et contenus en fondu + léger flou.
- Vérifié au navigateur (doublure, 1440 × 900 et 390 × 844) : cinq boutons dans l'ordre demandé ; coque fermée 140 × 30 à y = 5 comme le CTA ; panneaux 332-392 px, musique 360 × 454 ; icône active centrée dans l'en-tête (x = 939 pour un cadre à 914) ; lecture réelle d'un titre (« Time » : `paused=false`, `currentTime` avance, extrait 30 s, couverture 600 px chargée) ; historique et piste restaurés après rechargement ; recherche « Daft Punk » → One More Time, Get Lucky, Around the World… ; ambiance Focus → Weightless, Time, Experience, Clair De Lune, An Ending (Ascent), Sunset Lover ; réglage Ne pas déranger persisté (`tv:dnd=1`) ; fermeture par bouton actif, Échap et clic extérieur, audio toujours en lecture après fermeture ; mobile panneau 358 × 454 dans 390 px, aucune erreur de page. Test `tests/dockMusicCatalog.test.ts` ajouté.

## D-068 — Panneau Musique sous la navbar sur mobile et largeurs intermédiaires, réglages rapides remontés, Spotify OAuth PKCE
- Date : 2026-12-30 · Statut : acceptée (demande du propriétaire), tâche TV-055
- Contexte : le panneau Musique ouvert recouvrait la navbar sur mobile et en largeur intermédiaire ; les réglages rapides (Ne pas déranger, Sons) étaient tout en bas du panneau et demandaient de défiler ; le propriétaire demande un parcours d'écoute complet et de connecter réellement Spotify.
- Navbar préservée : `MorphingDock` reçoit `avoidNavbarBelowWidth` (1280 par défaut). Quand le dock est OUVERT et que la largeur est inférieure à ce seuil, la coque entière (barre d'icônes + panneau) descend sous la barre du haut : translation `y = bas de .top-nav − haut du dock + 4`, mesurée au redimensionnement. La navbar reste visible et cliquable ; la hauteur max du panneau est réduite d'autant (`viewportH − 104` en compact). Au-dessus de 1280 px, rien ne change (dock à y = 5). Vérifié : coque ouverte à y = 45 pour une navbar finissant à 41 (1100, 820 et 390 px), CTA « Add trade » cliquable (test de collision), 1440 px inchangé à y = 5.
- Réglages rapides remontés : la rangée compacte « Ne pas déranger / Sons » est placée juste sous le lecteur, AVANT le Spotify, la recherche, les ambiances et la liste ; les tuiles font 28 px de haut et le libellé visible est remplacé par un texte lecteur d'écran (`role="group"` + `aria-label`) pour que « Do not disturb » ne soit plus tronqué. L'ancien bloc en bas du panneau est supprimé. Vérifié aux quatre tailles (1440, 1100, 820, 390) : rangée visible sans défilement (`scrollTop = 0`) ; la liste des titres continue de défiler dans le panneau.
- Spotify réel (`src/app/shell/spotify.ts`) : OAuth 2.0 PKCE (S256) côté navigateur, sans secret serveur. `VITE_SPOTIFY_CLIENT_ID` (obligatoire) et `VITE_SPOTIFY_REDIRECT_URI` (facultatif, même origine uniquement) ; le retour utilise toujours `${origine}/settings` pour rester sur l'origine qui a lancé la connexion (le vérificateur PKCE vit dans son `sessionStorage`), et chaque adresse utilisée doit être déclarée dans l'application Spotify Developer. La CSP de `vercel.json` autorise les appels et le lecteur Spotify (`accounts.spotify.com`, `api.spotify.com`, `open.spotify.com`) ainsi que le catalogue iTunes. Scopes : `user-read-private`, `user-read-email`, `user-library-read`, `user-top-read`, `user-read-recently-played`, `playlist-read-private`. Jeton + refresh en `localStorage` (`tv:spotify-auth`), vérificateur et état en `sessionStorage` ; le code de retour est échangé sur `accounts.spotify.com/api/token`, l'URL est nettoyée, le jeton est rafraîchi automatiquement. Le profil vient de `/v1/me` ; le chip « Spotify » charge « Pour vous » (top titres, puis écoutés récemment, puis titres enregistrés) ; la recherche libre interroge Spotify ET iTunes puis fusionne (Spotify d'abord, dédoublonnage titre + artiste principal). La lecture Spotify utilise le lecteur officiel intégré (Embed IFrame API, iframe 80 px, `provider: "spotify"` + `spotifyUri`) avec le compte Spotify de l'utilisateur ; les contrôles iTunes sont masqués pour ces pistes ; l'historique local (`tv:music-history`, `tv:music-current`) enregistre aussi les pistes Spotify (`sp:…`). Boutons : Connecter Spotify / nom du compte + Déconnecter ; message clair si le Client ID manque.
- Limite importante : aucun Client ID Spotify réel n'est présent sur la machine. La connexion réelle n'a donc PAS été testée de bout en bout ; le circuit complet (redirection PKCE, échange du code, profil, top titres, recherche fusionnée, lecteur intégré, pause/reprise, historique, déconnexion) a été vérifié au navigateur avec un Client ID de test et des réponses Spotify simulées. Il suffit de renseigner un vrai Client ID (et l'URL de redirection) pour activer la connexion réelle.
- Parcours d'écoute vérifié au navigateur (doublure, 1440 × 900) : lecture réelle d'un extrait (« Weightless » : `paused=false`, `currentTime` avance, durée 30 s) ; pause puis reprise ; titre suivant (« Time ») et précédent ; Ne pas déranger persisté (`tv:dnd=1`) ; fermeture du panneau, audio toujours en lecture ; onglet Historique (2 entrées) ; recherche « Daft Punk » (12 résultats, « One More Time » en tête) ; après rechargement, piste « One More Time » et historique (3 entrées) restaurés ; 0 erreur de page. Spotify non configuré : le bouton affiche le message prévu. Portes : typecheck OK, lint 0 erreur (76 avertissements), 2632 tests passés (234 fichiers), build OK.

## D-069 - Dock : entrée Réglages, coque à la forme du CTA, Spotify configurable et SoundCloud intégré
- Date : 2026-12-30 · Statut : acceptée (demande du propriétaire du 2026-12-30), tâche TV-056
- Contexte : le propriétaire veut une entrée Réglages dans le dock, une coque fermée de la même forme que le bouton « Add trade » (rectangle à rayon 9, pas une pilule), des panneaux à plat sans blocs imbriqués, une vraie connexion Spotify et une vraie navigation/lecture SoundCloud.
- Dock : sixième entrée « Réglages » (liste plate Préférences, Comptes, Notifications, Données) ; chaque ligne navigue vers `/settings?pane=…` ou fait défiler la page si on y est déjà. `MorphingDock` reçoit `restRadius` : la coque fermée prend le rayon 9 du CTA (vérifié : 166 × 30, rayon 9 px comme « Add trade » 98 × 30, rayon 9 px), l'ouvert garde 13 px.
- Spotify : le Client ID se configure désormais à l'exécution dans le panneau Musique (`tv:spotify-client-id` en localStorage, prioritaire sur `VITE_SPOTIFY_CLIENT_ID`) avec l'URL de redirection à déclarer et un lien vers le tableau de bord développeur ; l'OAuth PKCE et l'échange de jeton utilisent ce Client ID. Seule une application Spotify réelle créée par le propriétaire peut ensuite connecter son compte.
- SoundCloud : sans clé développeur, le panneau lit tout lien public collé via le lecteur officiel intégré (`w.soundcloud.com/player` + API Widget pour lecture, pause, progression, durée et historique local) et le lien « Parcourir SoundCloud » ouvre la vraie recherche SoundCloud (`soundcloud.com/search?q=…`) ou la découverte ; aucun résultat de recherche n'est inventé côté application.
- Vérifié au navigateur (doublure, 1440 × 900 et 390 × 844, Spotify et widget SoundCloud simulés par routes mock) : 6 boutons, coque fermée rayon 9 comme le CTA, panneau Réglages sans bloc imbriqué, clic Comptes → `/settings?pane=account`, Client ID runtime stocké et transmis à l'autorisation + à l'échange de jeton (profil « Test Listener » connecté), lien SoundCloud invalide refusé, lien valide lu dans l'iframe officielle avec titre, état lecture et historique, aucune erreur de page, aucun débordement horizontal mobile.

## D-070 - Jarvis : sélecteur de modèles gratuits (OpenRouter, Gemini, Groq)
- Date : 2026-12-30 · Statut : acceptée (demande du propriétaire du 2026-12-30), tâche TV-057
- Contexte : le propriétaire veut connecter Jarvis à de vrais modèles plus forts que Gemini seul, avec un choix visible (ChatGPT, Gemini, Qwen, etc.), tout gratuit et utilisable par tous les comptes. Claude Opus et GPT Astra sont des modèles payants chez leurs éditeurs : aucun accès gratuit légitime n'existe, ils ne sont donc pas ajoutés au catalogue gratuit (l'ajouter ferait payer l'application ou mentir sur la gratuité).
- Catalogue : `src/modules/ai/free-models.ts` (module feuille, partagé client/serveur) liste 18 modèles gratuits vérifiés : 13 via OpenRouter (`openrouter/free` + 12 modèles `:free` dont Nemotron 3 Ultra, GLM 5.3, INTELLECT-4, Gemma 4, Nemotron 3.5, Flint, Particle-1, ScaleDown Toolcall, LFM3), 2 Gemini (2.5 Pro / 2.5 Flash), 3 Groq (ChatGPT GPT-OSS 120B, Qwen3 32B, Llama 3.3 70B). Seuls ceux dont le fournisseur a une clé côté serveur sont proposés ; `getJarvisModels` (garde `requireJarvisSideAccess`) les renvoie sans aucun secret. OpenRouter configuré → choix par défaut `openrouter/free` ; sinon `Jarvis Auto`.
- Chaîne : `askCoach` accepte un champ `model` validé (`fournisseur:modèle`), l'orchestrateur l'épingle en tête via `chosenModelChain` sur l'emplacement de difficulté (mêmes plafonds/délais/outils) et garde les autres fournisseurs en secours ; un choix inconnu ou non configuré retombe sur la chaîne auto. Le PromptBar transmet le modèle sélectionné, le garde dans `tv:jarvis:model`, et son menu s'ouvre vers le bas quand le PromptBar est près du haut de l'écran (liste de 19 entrées défilable, largeur 300 px).
- OpenRouter : modèle par défaut `openrouter/free` (l'ancien slug `deepseek/deepseek-chat-v3-0324:free` n'est plus dans l'offre gratuite) ; la découverte reconnaît aussi les modèles à prix nul annoncés par l'API.
- Vérifié au navigateur (doublure, clés fournisseurs de test, réseau réel non appelé) : 19 entrées dans le sélecteur avec tags « gratuit », défaut « OpenRouter Free », sélection Qwen3 32B persistée après rechargement, payload `askCoach` contenant `groq:qwen/qwen3-32b`, aucune erreur de page, menu entièrement visible. Tests unitaires : catalogue sans modèle payant, filtrage par clés configurées, chaîne de secours et orchestration bout en bout sur le modèle choisi.
- Limite : les offres gratuites ont des quotas (OpenRouter gratuit limité par minute/jour, Groq et Gemini par minute/jour) ; configurer plusieurs clés gratuites active le repli automatique. Une clé côté serveur suffit pour tous les utilisateurs, aucune connexion individuelle n'est demandée.


## D-071 — Panneau Musique : connexion Spotify visible, sources et confirmation
- Date : 2026-12-31 · Statut : acceptée (demande du propriétaire)
- Connexion visible : la carte Spotify en tête du panneau Musique explique ce que la connexion apporte et affiche un bouton vert « Connecter Spotify » (ou le formulaire Client ID). Une fois relié, la carte passe en vert avec l'avatar, le nom du compte, la pastille « Connecté » (coche) et un bouton « Déconnecter » ; un point vert s'affiche aussi sur l'icône Musique du dock et un message de réussite s'affiche au retour de Spotify.
- Choix de musique : onglets Spotify « Titres aimés » (défaut à la connexion), « Pour toi », « Top titres », « Écoutés récemment » et « Playlists » (liste des playlists puis retour vers les titres de la playlist choisie) ; les ambiances iTunes restent disponibles sous « Ambiances » pour l'écoute sans compte. La recherche fusionne toujours Spotify et iTunes.
- Données : `src/app/shell/spotify.ts` ajoute `fetchSpotifySavedTracks`, `fetchSpotifyTopTracks`, `fetchSpotifyRecentlyPlayed`, `fetchSpotifyPlaylists` et `fetchSpotifyPlaylistTracks` (endpoint `/items` avec repli `/tracks`), tous via l'API Web Spotify du compte relié.
- Vérifié : typecheck OK, lint 0 erreur (78 avertissements), 2640 tests OK, i18n clés EN/FR à parité. Interface non visualisée au navigateur dans cette session.

## D-072 — Odometer sur les quatre KPI du dashboard
- Date : 2026-12-31 · Statut : acceptée (demande du propriétaire)
- Composant : `src/shared/ui/Odometer.tsx` (+ `Odometer.css`, `odometerValue.ts`), reconstruit pour React/TypeScript depuis la démo `designbookmark.com/motion/odometer` (`odometer.js` / `odometer.css` / `motion.js`), sans dépendance. Chaque colonne de chiffre est un ressort indépendant ; la retenue se propage de colonne en colonne avec un report de 70 ms ; les chiffres roulent sur un tambour (`sin`/`cos`, opacité `cos³`), avec flou de mouvement vertical par filtre SVG selon la vitesse et colonnes de tête qui s'ouvrent/se replient sur un ressort de largeur. `prefers-reduced-motion` amortit critiquement les ressorts et coupe le flou. Les ressorts gardent exactement les valeurs de `tokens.css` : roulis `280 22` (`--spring-settle`), largeur `380 22` (`--count-width`), report `70 ms`, flou `1` (constantes dans `odometerValue.ts`, testées).
- Emplacement : les quatre tuiles KPI du tableau de bord (`src/app/features/dashboard/Dashboard.tsx`, grille `.dash-kpis`) — Taux de réussite, Profit factor, R moyen, Trades propres — remplacent leur texte statique par `<Odometer>` en conservant `tv-figure dash-kpi-value`. Les valeurs réelles du produit sont lues telles quelles par `parseOdometerValue` (signe `+`/`−` en préfixe, `%` ou ` R` en suffixe, décimales animées, séparateurs de milliers ; `-` reste statique quand aucune donnée n'existe). Les colonnes entières minimales (`digits` 3 / 2 / 2 / 3) gardent une largeur stable ; un changement de période ou de trade fait rouler les colonnes, et une entrée unique fait faire au plus un tour à chaque colonne visible. Le composant hérite des couleurs, polices et chiffres tabulaires du projet (`--tv-text-primary`, `--tv-text-muted` pour le signe, `--font-figure` via `.tv-figure`) et ne change pas le rayon des tuiles (16 px, déjà en place).
- Vérifié au navigateur (banc d'essai `/dev/ui` → dashboard, 500 px) : les quatre tuiles affichent les valeurs réelles (`36.6%`, `1.77`, `+0.41 R`, `81.8%`) avec les bons signes, décimales et unités ; au clic sur « Week », elles passent à `50.0%`, `1.66`, `+0.48 R`, `66.7%` avec flou vertical et étirement pendant le roulement, puis reviennent à l'état de repos (flou coupé). Le rendu desktop n'a pas été revu (navigateur d'aperçu en 500 px). Portes : typecheck OK, lint 0 erreur (78 avertissements), build OK avec `NODE_OPTIONS=--max-old-space-size=4096` (34 s), 2648 tests OK dont `tests/odometer.test.ts` ajouté pour la lecture des valeurs et les ressorts.

## D-073 — Odometer : vérification bureau 1440 px et P&L héros
- Date : 2026-12-31 · Statut : acceptée (demande du propriétaire)
- Vérification 1440 × 900 au navigateur (banc d'essai `/dev/ui` → dashboard) : les quatre tuiles KPI font 207,5 px de large et 84,4 px de haut chacune ; les valeurs (`36.6%`, `1.77`, `+0.41 R`, `81.8%`) occupent 61 à 86 px, sans débordement horizontal ni vertical, avec libellés, sous-titres et anneaux alignés. Aucune correction d'alignement ou de largeur n'a été nécessaire côté KPI.
- P&L héros : le grand Net P&L remplace `RollingFigure` par l'Odometer (`digits={7}`, virgule des milliers, préfixe `+$` / `-$` à la couleur verte ou rouge du P&L, suffixe `%` en mode pourcentage). Le séparateur de milliers par défaut du composant passe à la virgule pour suivre la ponctuation en-US de tous les chiffres (R7) ; `.tv-odo-pre` garde ses espaces (`white-space: pre`).
- Hauteur bureau : le tambour du héros passe à 1,2em et l'écart du héros à 4 px en ≥ 1024 px ; le tableau retrouve sa hauteur d'origine et la page tient exactement dans 1440 × 900 sans défilement (avant correction : 910 px de haut, barre de défilement verticale). Vérifié : `+$215.00` (Week) → `+$2,457.50` (Month) avec roulement, flou et virgule visibles, valeur centrée ; les KPI passent à `36.6%`, `1.77`, `+0.41 R`, `81.8%`. Contrôle 390 px : aucun débordement horizontal des tuiles.
- Portes : typecheck OK, lint 0 erreur, build OK (`NODE_OPTIONS=--max-old-space-size=4096`), tests complets OK (dont le nouveau cas P&L dans `tests/odometer.test.ts`).
