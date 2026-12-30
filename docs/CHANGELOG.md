# Changelog

Journal des changements **structurels** (pas des features ni des correctifs,
qui vivent dans l'historique git et les PR).

## 2026-11-29 — Synchro des backtests (fondations), extension Chrome

- **Un trade par ordre d'entrée** (`modules/platforms/executions.ts`, D-010) :
  l'extension ne fusionne plus les entrées d'un instrument ; relevés
  `model: entry_order`, provenance par champ, écarts entre sources.
- **Adaptateurs** (`extension/src/adapters/`) : lecture des tableaux par
  colonnes nommées ; Alltra et TradingView non vérifiés sur les vrais sites.
- **Revue dans la page** (Shadow DOM) à la place de la fenêtre popup (D-011) ;
  file de revues hors ligne ; plus d'abandon après N échecs ;
  `POST /api/platforms/delete`.

- **Backtest, provenance à part** : `source = backtest`, `platform`,
  `risk_source = platform_stop`, stop / objectif initial et courant sur
  `trades` ; type de compte `backtest`, exclu des transferts et des agrégats
  tous comptes (rapport mensuel, Jarvis sans compte actif, motifs).
- **Positions ouvertes hors du journal** : `platform_positions` ; la ligne de
  journal naît à la clôture, une seule fois (`platform_ingest_position`).
- **Extension MV3** `extension/` + ingestion `/api/platforms/*` + Réglages →
  Plateformes connectées. **Détecteur générique** : tout site de backtest
  activé par le trader (texte des notifications et lignes d'ordres, horloge du
  rejeu) ; plateforme = nom d'hôte (`backtest_any_site`) —
  [`BACKTEST_SYNC.md`](BACKTEST_SYNC.md).
- **Fenêtre de validation** ouverte seule à chaque trade clos, panneau
  latéral (Review / Journal / Settings), lien `/journal?trade=` vers le
  `TradeModal` ; `/api/platforms/trades` et `/api/platforms/review`. Captures
  forcées : `<all_urls>` à l'activation d'un site (D-006). Panneau en mini
  TradeVault : compte au choix (D-007), journal, calendrier, confirmation
  visuelle ; `/api/platforms/accounts`, `/api/platforms/account`, `?month=`.

## 2026-11-25 — Moteur de capture, respect du plan, liens entre pages

- **Moteur de capture** : un seul chemin pour screenshots, notes et dictée.
  Fournisseurs IA : images jointes (`AIMessage.images`, `supportsVision` —
  Gemini, Anthropic, OpenAI). `backend/capture.functions.analyzeCapture` (relit
  les captures avec le client du trader, empreinte sha256 = cache, plafond
  horaire, coupe-circuit `AI_CAPTURE=off`) ; `domain/capture` (provenance par
  champ, « vérifié » interdit à l'IA, citation exigée pour une note),
  `domain/captureEnrich` (contrat, risque, R, heure de New York, bougies
  théoriques), `domain/captureMatch` (doublons, rattachement). Table
  `capture_items`, migration `20261124120000_capture_items`.
- **Respect du plan** : `modules/discipline/compliance`, règle par règle, sans
  P&L, verdict qui ne s'invente pas.
- **Navigation contextuelle** : `utils/navigate` (`navigateTo` avec `focus`
  `?trade=` / `?missed=`, `openTrades(filtre)`) sur le canal `tv:navigate`.
- **Production** : migrations du 2026-11-22 et `lifetime_license` appliquées ;
  types Supabase régénérés.

## 2026-11-22 — Plan contre exécution, Mode Terminal, setups manqués honnêtes

- **Prévu figé** : `trade_intent` porte les niveaux du plan de séance
  (`planned_*`) et le stop/cible posés (`initial_*`) ; le prévu ne s'écrit
  plus qu'à la création (corrige un `planned_risk` réécrit à chaque
  enregistrement). Migration `20261122120000_plan_vs_execution`.
- **Qualité d'exécution** : `modules/discipline/execution` juge chaque trade
  et chaque séance sur le plan, jamais sur le P&L ; correction manuelle
  stockée, calcul jamais. Détail d'un trade, bilan, Analytics (exécution ×
  résultat).
- **États de séance** : `checklist/sessionState` (PRÉPARATION → VERROUILLÉE),
  limites « bloque / avertit », perte max du jour, dérogation à motif
  journalisée, pause proposée. Le verrou ne bloque jamais l'enregistrement
  d'un trade réel.
- **Mode Terminal** : la checklist d'origine (juillet 2026) rendue en vue
  plein écran du même moteur — voix FR/EN réglable (`clipFirst` pour les
  clips pré-rendus), sons d'origine, sous-titres. Exception de design
  documentée (§4).
- **Setups manqués** : raisons fermées, classes, R hypothétique ; seuls les
  setups valides à issue connue comptent. Migration
  `20261122130000_missed_setup_model`.
- **Défauts par compte** du formulaire de trade (`user_preferences`).

## 2026-11-15 — Chaque bouton d'offre mène à son paiement

- Page de paiement Stripe aux couleurs de TradeVault, réglée par session
  (`checkoutBranding`, `backend/billing.server.ts`) : fond `#050607`, bouton
  menthe `#31d68a`, angles adoucis, Inter, nouveau logo menthe
  (`/icon-512.png` servi par la production). Si Stripe refuse un paramètre
  d'apparence, la session repart sans habillage : jamais un achat perdu.

- `features/billing/checkoutIntent.ts` : l'offre cliquée sur la vitrine (tuiles
  mensuel / licence) ou `/pricing` est retenue avant l'inscription ; `App` la
  consomme dès qu'une session existe et part vers le paiement Stripe de cette
  offre (avant l'onboarding, qui reprend au retour). Dans l'app, tous les
  verrous passaient déjà par la même fenêtre d'achat.

## 2026-11-15 — Pages en un temps, pleine largeur, onboarding épuré

- **Chargement en un temps** : plus de squelettes de page (`PageLoader` :
  rien pendant 320 ms, puis un anneau) ; conversations Jarvis lues de façon
  synchrone (`peekConversations`/`peekMessages`), espace conversation
  importé directement ; boîte de réception préchargée (`inboxCache`).
- **Pleine largeur** : `PAGE_WIDTH` et `SETTINGS_WIDTH` passent à
  `max-w-none`.
- **Brokers masquée** (`HIDDEN_PAGES`) : hors navigation et ⌘K, route
  gardée pour le retour OAuth.
- **Jarvis** : plus de questions suggérées ni de relances
  (`insights/suggestions.ts` retiré) ; bas de fenêtre aligné.
- **Mur d'aperçu** : fondu jusqu'à `--tv-bg`, hauteur mesurée (barre au
  même pixel partout), trades du trader dès 10.
- **Paiement** : crypto retirée de l'interface (le serveur garde la route
  pour les anciens accès) ; carte d'achat en deux colonnes, sans défilement.
- **Onboarding** : cadre épuré (plus de codes ni de fiche « TRADER FILE »),
  portrait en pastilles ; ses effets reviennent partout — `TraceRing`
  (liseré tracé) et `--tv-sky` (ciel de points fixes).

## 2026-11-15 — Analytics gratuit, carte d'achat, lumière sous les blocs

- **Analytics ouvert au gratuit** (décision du propriétaire) : retiré de
  `PAGE_TIER` et des capacités ; le gratuit voit CE QU'IL FAIT, le payant
  garde le POURQUOI (erreurs, saisonnalité, Jarvis, projections, rapports).
  Catalogue, `/pricing` (sept outils gratuits), `llms.txt`, `PRODUCT.md`.
- **Carte d'achat** (`SubscriptionSection`) : une promesse, le P&L net des
  trades marqués d'une erreur, deux lignes à choisir (licence par défaut),
  UN bouton au prix qui roule, six résultats. Même carte dans
  `UpgradeModal`. Au gratuit, un bandeau compact remplace la grande carte
  « Gratuit · 0 € ».
- **Lueur visible** : `.tv-page::before` recentrée sous l'en-tête (elle
  tombait derrière la barre d'onglets et la première carte) et lumière douce
  sous les cartes de contenu (`--tv-card-glow`, alpha ≤ 0.3, testé).

## 2026-11-15 — Page de paiement épurée, lueur d'ambiance

- Page Abonnement réduite à trois blocs : l'état avec SES chiffres (compteur
  du mois, P&L net de ses trades marqués d'une erreur avec leur nombre, sans
  formulation causale), les deux offres + six résultats concrets
  (`FULL_ACCESS_POINTS`), trois questions. Comparatif, neuf cartes et faits
  en cases retirés ; code promo replié.
- Grille `PricingPlans` : deux cartes, six résultats sans cadre, le gratuit
  sur une ligne (`/pricing`).
- Lueur d'ambiance TRÈS légère derrière les blocs (décision du
  propriétaire) : `.tv-page::before` et `.tv-glow`, jeton `--tv-glow-alpha`
  plafonné à 0.08 par `tests/liquidGlass.test.ts`. AGENTS.md,
  DESIGN_SYSTEM.md et la skill `theme` mis à jour.

## 2026-11-15 — Page Abonnement refaite, parcours de paiement vérifiés

- Page Abonnement : carte d'adhésion par état, compteur du mois (gratuit,
  `tradesThisMonth`), offres ou passage mensuel → licence, ce que chaque
  page payante apporte (`PAGE_VALUE`), comparatif tiré de `LIMITS`, FAQ de
  facturation, erreurs de paiement traduites. Logique pure dans
  `subscriptionState.ts` (testée) ; états visibles au banc
  `/dev/ui?screen=subscription&sub=monthly|lifetime|cancelling|pastdue|expired`.
- Webhook : `STRIPE_PRICE_ELITE_MONTHLY` n'est plus une preuve de mensuel
  actuel (en production il désigne l'ancien Elite) ; seules la marque
  `offer` et la clé de catalogue `tradevault_…` comptent.
- `tests/billingFlow.test.ts` : checkout et webhook de bout en bout, Supabase
  et Stripe simulés au niveau HTTP (pas de `mock.module`, qui fuit entre
  fichiers sous Bun).
- Stratégie commerciale (`PRODUCT.md`) et pistes de croissance
  (`ROADMAP.md`, G1–G12).

## 2026-11-15 — Vitrine Liquid et deux offres (9 €/mois, 49 € à vie)

- Offre : le mensuel revient (`elite_monthly`, 9 €/mois, sans engagement) à
  côté de la licence à vie (49 €, une fois) ; les deux ouvrent `elite`.
  Catalogue `domain/plans` (`SALE_PLANS`, `salePlanFor`,
  `lifetimeBreakEvenMonths`, `MONTHLY_COPY`). Aucune migration : le plan
  était déjà autorisé en base.
- Paiement : prix Stripe retrouvés par `lookup_key` dérivée du montant
  (`stripeLookupKey`), repli `STRIPE_PRICE_*` vérifié au montant ; marque
  `metadata.offer` sur les mensuels vendus, et seuls les abonnements d'avant
  la licence sont convertis (`isLegacySubscription`, webhook et action
  admin) ; checkout 409 si l'achat est inutile.
- App : grille partagée gratuit / mensuel / licence (`OfferCard`, remplace
  `LifetimeOffer`), modale d'achat à deux offres, mur d'aperçu au tarif
  vendu, page Abonnement juste pour une licence ; les « 20 € » écrits en dur
  dans les traductions sont retirés.
- Vitrine : refaite au langage Liquid (lot L9) — héros centré, bento,
  boucle en quatre gestes, tarifs à deux offres. Captures refaites au banc
  `/dev/ui` ; `montecarlo`, `missed`, `news` retirées (plus montées).
  ~22 Ko de CSS mort et 283 clés de dictionnaire orphelines supprimés.

## 2026-11-14 — Analyses complètes rétablies et enrichies

- À la demande du propriétaire, la page d'Analyses d'origine revient en
  entier (trois vues, barre Profit factor, sept indicateurs, courbe,
  Gagnés/Perdus, mensuel, tableau par setup, EdgeLab, carte jour × heure,
  jours d'annonce) avec ses fichiers (`EdgeLabCard`, `NewsDaysCard`,
  `ResearchNotes`, `useResearchNotes`, `store/research`).
- Ajouts dans la vue d'ensemble : performance **hebdomadaire** (P&L et taux
  de réussite des 16 dernières semaines), « Ce qui marche » (8 cases,
  `domain/analyticsInsights`), « Tes 100 prochains trades »
  (`NextTradesPanel`).
- Migration `market_history` appliquée en production.

## 2026-11-14 — Analyses simplifiées : une page, des réponses

- Une seule vue (fin des onglets Vue d'ensemble / Exécution / Timing) :
  Résultats, Ce qui marche, La suite. Plus de Sharpe, Sortino, Kelly,
  intervalles ni courbes de dépassement à l'écran.
- `domain/analyticsInsights` (pur, testé) : meilleur et pire setup, marché,
  jour, heure de New York (≥ 5 trades par case, avec n), séries, P&L par
  mois. La page n'agrège plus rien elle-même.
- « Tes 100 prochains trades » : un histogramme et quatre chiffres en clair
  (résultat typique, 9 fois sur 10, risque de perte, risque de drawdown).
- Supprimés (plus importés) : `EdgeLabCard`, `NewsDaysCard`,
  `ResearchNotes`, `useResearchNotes`, `store/research` ; les données de la
  table des notes de recherche restent en base.

## 2026-11-14 — Analyses : l'ancienne et la nouvelle vue réunies

- Vue d'ensemble en trois sections ordonnées, une seule matière
  (`.dash-panel`) : bande de 8 chiffres ; Performance (courbe + drawdown,
  Gagnés/Perdus) ; Mois et ratios (performance mensuelle, ratios avec ⓘ) ;
  Projection (où atterrissent les trades, où finissent les 100 prochains,
  dépassement de drawdown).
- `modules/probability/outlook` : le moteur Monte Carlo appliqué au journal
  (2 000 tirages, graine fixe, risque = médiane des risques saisis), aucun
  chiffre sous 20 trades réels.
- La barre « Profit factor » au-dessus des vues est retirée (le chiffre est
  dans la bande, avec gagné/perdu).

## 2026-11-14 — Réglages et boîte de réception allégés

- `SettingsRow` : l'aide passe derrière un ⓘ à côté du libellé (`InfoTip`) ;
  la zone de danger garde ses avertissements écrits (contexte de ton du
  groupe).
- Boîte de réception : le texte d'une notification tient sur une ligne, le
  détail complet s'ouvre au clic.

## 2026-11-14 — Saisonnalité de marché mesurée

- Nouvelle source : `modules/market-history` (chaîne Yahoo → Stooq → FRED,
  validation, contrôle croisé), cron quotidien `market-history`, tables
  `market_monthly_closes` / `market_history_assets` / `market_history_sync`
  (migration `20261114130000`, additive, lecture publique).
- `domain/marketSeasonality` : moyenne, part positive et `n` par mois ; aucun
  chiffre sous 5 années.
- Saisonnalité : vue « Marchés » (actifs entièrement mesurés, provenance
  affichée) et « Mon journal ». Le jeu de chiffres saisonniers écrit à la
  main (`ASSET_SEASONALITY`) est supprimé.

## 2026-11-14 — Recherche ⌘K et filtres à deux gestes

- Palette ⌘K : une surface centrée (champ, lignes de 40 px avec logos et
  P&L, touches en pied) ; elle se calait en haut à gauche dans un cadre vide.
- `FilterSection` n'est plus un accordéon : toutes les familles s'ouvrent
  avec le panneau, un filtre est à deux gestes ; douze pastilles visibles
  avant « plus ».
- Filtres mémorisés partout : Analyses (période, jours) et Boîte de
  réception (catégories, non lus) rejoignent Journal, Calendrier éco et
  Saisonnalité.

## 2026-11-14 — Barre d'app sans titres, tableau de bord en trois panneaux

- `PageHead` : plus de grand titre (il répétait l'onglet et le sélecteur) ni
  de barre compacte ; nom de page en `sr-only`. Mobile : barre d'app (compte
  à gauche, Jarvis · cloche · réglages à droite), puis vue + actions.
- Phrase « à quoi sert cette page » (`PremiumGate`) et avertissement de la
  Saisonnalité retirés ; la promesse ne reste que sur le mur d'aperçu.
- Tableau de bord : courbe coiffée de ses quatre chiffres (provenance + n),
  panneau du mois, derniers trades en lignes entières ; hauteur posée, la
  page ne défile plus (bureau, tablette, téléphone).
- `useAvailableHeight` suit l'élément (ref à état) : une page qui rendait
  d'abord un chargement sans la ref restait blanche (Objectifs).
- Objectifs : échec de chargement affiché avec « réessayer », renvoi vers le
  compte qui porte le plan.
- Calendrier : plancher des cellules en rem (3,5 rem) — un mois de six
  semaines tient sans défiler. Calendrier éco : tableau à la hauteur de son
  contenu, provenance au survol du badge.

## 2026-11-14 — Densité de l'app, bureau compris

- La couche `html.tv-app` couvre aussi le bureau : base fluide
  (`clamp(13.5px, 10px + 0.3vw, 15px)`), échelle et rayons resserrés, champs
  de 36 px, disques d'action de 40 px, tuiles de chiffres basses.
- `density` resserré (`p-3 md:p-4`, `p-2.5 md:p-3`, `p-4 md:p-5`, écarts
  `gap-2 md:gap-3`) ; 52 rembourrages de carte codés en dur alignés.
- Tableau de bord du bureau : rangée de la courbe plafonnée à 300 px, quatre
  chiffres en bandes fines, seconde rangée limitée à six trades — un grand
  écran montre la même composition.

## 2026-11-14 — Densité mobile

- Couche unique `html.tv-app` (fin de `styles.css`) : base 13–14 px sur
  téléphone, échelle `--tv-t-*` et rayons resserrés, barre du bas de 56 px,
  héros et disques d'action plus petits. Bureau et vitrine inchangés.
- Les bulles flottantes du compte et de Jarvis quittent le bas d'écran pour
  l'en-tête mobile ; la variante `fab` d'`AccountSwitcher` est supprimée.
- Viewport `maximum-scale=1` posé par l'app seule : champs à 13,5 px sans
  zoom de saisie iOS.

## 2026-11-14 — Logos d'instruments, symbole au choix, téléphone allégé

- Chaque instrument porte son logo (`trading/SymbolLogo` ; table unique
  `trading/symbolCatalog.ts`, images et licences dans `src/assets/symbols/`).
  Un symbole inconnu retombe sur ses initiales, jamais sur un logo approchant.
- Le symbole d'un trade se CHOISIT (`SelectPicker` + saisie libre) : symboles
  déjà journalisés en tête, puis le catalogue. `PickerOption.icon` et
  `SelectPicker.custom` sont les deux extensions de la famille.
- Téléphone : une ligne par trade dans le Journal (supprimer vit dans le
  détail), phrase d'intention des pages, sous-titres de cartes et détail de
  la page Brokers réservés au bureau ; aide d'un réglage sur une ligne.

## 2026-11-02 — Retour au langage Liquid d'avant le mouvement

- À la demande du propriétaire, l'interface revient exactement à son état du
  commit `e36f7d8` : sont annulés le mouvement Revolut / iOS (`673e626` :
  moteur d'appui, pilule qui glisse, sortie des feuilles, cascade, haptique)
  et toute la passe Glisse (`da08971`, `66f7ece`, `6717226`, `196b707`,
  `154b2b6` : dépendance `glisse` et son patch, bulles, fenêtres qui naissent
  du bouton, rail en verre de Glisse).
- Le reste est conservé : pages qui tiennent à l'écran, licence à vie à
  20 €, application Windows / macOS.

## 2026-10-31 — Langage « Liquid » (verre iOS 27 + matière Revolut)

- Nouveau langage par défaut : verre (jetons `--tv-glass-*`, flou porté par
  `::before`, replis opaques) réservé à la couche de navigation ; papier peint
  d'ambiance fixe ; plaques Revolut ; rayons concentriques ; grand titre et
  chiffre héros ; ressort CSS `--tv-spring`.
- Coque : rail de verre pliable, fenêtre de contenu supprimée, grand titre
  dérivé de la navigation + barre compacte au défilement, barre mobile solide
  à « + » central, modales en feuille sur téléphone.
- Primitives : boutons d'action rectangles adoucis pleins (texte blanc),
  nouvelle `ActionButton`. Dashboard façon Revolut, courbe d'equity texturée.
- Halos d'accent restants retirés ; `tests/liquidGlass.test.ts` verrouille le
  verre (jamais sur une carte, toujours un repli) et l'absence de halo. Spec :
  `docs/superpowers/specs/2026-10-31-liquid-design-language-design.md`.

## 2026-10-31 — La checklist devient le plan de séance

- `features/checklist/` refondu en trois écrans : **Plan** (valeurs écrites :
  biais, cible, zone, invalidation, risque, trades max, état), **Séance** (plan
  gelé, blocages lus dans les données, porte d'entrée oui/non reprenant les
  chiffres écrits, trois sorties) et **Bilan** (conformité de chaque trade du
  jour au plan, « plan respecté ? », une phrase).
- Moteur pur `sessionPlan.ts` (réducteur, persistance, faits, conformité,
  historique « dans le plan / hors plan » sous `MIN_BUCKET_SAMPLE`). Clé
  `tv-chk-{uid}-{date}` conservée : `locked` et `checked` restent lus par la
  série, l'Edge Score et le tableau de bord.
- La checklist ouvre et clôt `trading_sessions` (photo du plan dans
  `checklist_snapshot`) : `SessionPanel`, jamais monté, est supprimé.
- Retirés : voix et sons de la checklist, motivations, états FOMO, compte à
  rebours, écran « Edge Locked », assistant `ChecklistWizard` (clés
  `chkWiz.*`). `checklist/voice.ts` reste lu par `scripts/voices/generate.ts`.
- Plan enrichi : « pourquoi ce biais » obligatoire, scénario B facultatif
  (condition, sens, cible) activable en un clic en séance, R:R calculé depuis
  les niveaux écrits avec alerte sous `risk.minRR`, mémoire des séances
  (dernière leçon, écart le plus fréquent dès 5 bilans).
- Changer de plan hors scénario B exige un motif (≥ 12 caractères) et
  15 secondes ; le motif est horodaté et relu au bilan.
- Questions d'entrée personnalisables à variables (`{bias}`, `{entry}`,
  `{inv}`…), quatre modèles (Essentiel, ICT/SMC, price action, order flow) ;
  migration `gateV` des listes existantes.
- Carte du plan (`ladderGeometry` pur + `PlanLadder`) : niveaux à leur place,
  zones de gain et de risque, R par niveau, cible B épinglée hors échelle.
- Le temps : fin de fenêtre optionnelle (blocage `windowEnded`), avance du
  verrou sur l'ouverture (`lockLead`), frise Plan / Séance / Bilan horodatée,
  heures saisies dans le fuseau de séance.
- Mémoire : « la prochaine fois » du dernier setup manqué, plan respecté et
  plan verrouillé avant l'open sur les dix dernières séances (tus sous 3).
- Le bilan s'ajoute aux trades déjà au journal (relais `tradeReview` consommé
  par `TradeModal` en édition, champs vides seulement) : pas de doublon.
- Encodage sans friction : `utils/handoff.ts` (relais en mémoire, lu une fois)
  pré-remplit `TradeModal` (sens, risque, état, plan, réflexion, erreurs) et
  le formulaire des setups manqués (R estimé par les niveaux, leçon).

## 2026-10-20 — Laboratoire Monte Carlo et projection de stratégie

- Extension pure `modules/probability/strategy.ts` (`strategy_projection_v1`) :
  bootstrap de R nets ou métriques exactes, 10 000 trajectoires reproductibles,
  projection complète distincte du compte arrêté par les règles canoniques.
- Calcul et rasterisation du nuage dans deux Workers annulables ; tableaux
  typés transférés, aucune liste de 10 000 composants SVG.
- La page orchestre les composants de courbe, d'édition et d'explication ;
  import CSV via le parseur partagé. Plans locaux isolés par sous-compte et
  utilisateur, conservation de la distribution empirique pour les variantes.

## 2026-10-19 — Synchro live multi-appareils, palier 1

- Moyeu unique `store/liveSync.ts` : un canal Realtime par compte pour toutes
  les tables du compte, rattrapage après coupure ou retour d'onglet ; les trois
  canaux existants y passent. `hooks/useLiveTable` pour les écrans.
- Profil lu une fois (`store/profileRow.ts`) et remplacé par Realtime ;
  préférences du compte idem (`utils/userPrefs.ts`). Écritures protégées de
  l'écho.
- Notifications : `dedup_key` unique en base, push et popup depuis le seul
  appareil qui crée la ligne, badge en direct (fin du sondage de 30 s), popup
  fermé partout (`data.dismissedAt`).
- Compte actif propre à chaque appareil (`pickActiveAccount`).
- Migration `20261019120000_live_sync_all_tables`. Spec et plan :
  `docs/superpowers/`.

## 2026-10-18 — Pop-up unique, annonces par trade, primitives de saisie et de réglages

- Notifications : un seul pop-up (`policy.shouldInterrupt` — annonce à fort
  impact, une heure avant, devises du trader via `domain/instrumentCurrency`),
  plus de toast automatique ; catégories du compte appliquées par l'adaptateur
  `allow` du moteur (`modules/notifications/preferences.ts`).
- Calendrier économique : historique des semaines passées
  (`modules/economic-calendar/forex-factory-history.ts`, registre
  `economic_calendar_backfill`), rapprochement trade ↔ annonces dans
  `domain/tradeNews`. Crons acceptés en `GET`.
- Primitives `shared/ui` : `FormSection` / `FormLabel` (TradeModal, Missed
  Setups) et `SettingsGroup` / `SettingsRow` / `SettingsAction` / `Toggle`
  (toutes les pages de paramètres).

## 2026-10-17 — Application montée une fois, onboarding qui configure

- `App` est hébergée une seule fois par la racine (`AppHost`, `routes/__root.tsx`) ;
  `/` et `/$page` ne rendent plus que leur contenu serveur. Avant, chaque
  passage par le tableau de bord démontait toute l'application.
- Stockage refusé : repli mémoire de `localStorage`/`sessionStorage` installé
  avant tout module (`__root.tsx`). Voile avant peinture pour un trader déjà
  connecté.
- Erreurs d'authentification classées en codes (`utils/authErrors.ts`) et
  traduites par chaque surface. Alias `/login`, `/signup`, `/register`… vers
  `/?auth=…` (`utils/pageUrl.ts`).
- Onboarding refondu : séquence cinématique avec son, et chaque réponse écrit
  un réglage réel — compte principal (nom, type, capital, devise), règles de
  trading, profil (une seule faiblesse, vocabulaire de la checklist), thème,
  langue (`features/onboarding/onboardingPlan.ts`).

## 2026-10-16 — Chiffres de référence et entrée d'onboarding

- Toutes les valeurs chiffrées et leurs libellés utilisent désormais Inter
  ExtraBold/tabulaire via `--font-figure`, y compris les champs numériques.
- Le vert sémantique des profits est fixé à `#61f8ab`, relevé pixel par pixel
  sur la référence fournie ; il reste indépendant du thème actif.
- L'onboarding adopte une seule entrée verticale séquencée, une progression
  animée par transformation et un accueil final personnalisé avant le
  dashboard, avec mouvement réduit respecté.
- Direction « terminal financier » issue du prototype Lovable Onboarding
  Prime : rail de calibration sur desktop, progression segmentée sur mobile,
  fond de données statique, pulse de marché, verrouillage tracé des choix et
  mini-dashboard dans la séquence finale.

## 2026-10-08 — Synchro broker, sous-comptes, langage Lucid

- Nouveau moteur `src/modules/brokers/` (pur) et frontière serveur
  `backend/brokers.functions.ts`, `broker-sync.server.ts`,
  `tradovate.server.ts`, `broker-crypto.server.ts` ; feature
  `app/features/brokers/` (page `brokers`, section Réglages).
- Migration `20261008120000_broker_sync.sql` : `broker_connections`,
  `broker_accounts`, colonnes d'exécution et d'import sur `trades`, index
  unique `(user_id, external_id)`, recalibrage étendu aux frais.
- Transfert de trades entre comptes : `trading/tradeTransfer.ts` (pur),
  `store/tradeTransfer.ts`, `shell/TransferTradesModal.tsx` ; compte principal
  (`accounts.is_default`) exposé par `AccountContext`.
- Typographie : l'app connectée passe à la pile système de Lucid
  (`--font-lucid`, `body.tv-app-type`) ; accent et vert P&L `#31d68a`.
- `store/trades.ts` lit `*` (colonnes ajoutées tolérées avant migration).
- Synchro broker en **OAuth seul, lecture seule** : plus de connexion par clé
  API ni de colonne `secret_ciphertext` / `auth_mode` ; liste blanche
  `READ_ONLY_ENDPOINTS` + `assertReadOnly` dans `tradovate.server.ts`.
- Offre Pro : capacités `brokerSync`, `accountTransfer`, `recalibration`
  (`domain/plans.ts`) ; garde serveur `requireProPlan` (`require-pro.ts`) ;
  `recalibrate_account` refuse hors Pro (`PLAN_LIMIT_PRO`), retour à l'origine
  excepté ; `PlanLimitError("pro")` côté client.
- Comptes : `features/settings/AccountsManager.tsx` (rubrique « Comptes »),
  `trading/AccountScaleBridge.tsx` partagé par le transfert et le recalibrage,
  `shell/accountVisuals.ts` (icônes et libellés de compte sortis
  d'`AccountSwitcher`).
- Tests SQL : `tests/sql/broker.sql`, branché dans `scripts/test-sql.sh`.
- Connexion Tradovate : `backend/broker-oauth.server.ts` (adresse de retour
  par origine, check-list administrateur) ; colonnes `refresh_token_ciphertext`,
  `api_hosts`, `oauth_redirect_uri` sur `broker_connections` ; copie de trade
  (`copied_from`) réservée au Pro par le trigger `trades_enforce_copy_pro` ;
  cron `broker-sync` déplacé avant la clôture CME (deux créneaux) ; événement
  `tv:open-import` (ouvrir l'import CSV depuis une page).

## 2026-10-02 — Jarvis : chaîne d'intelligence (LOT 2)

- Une seule chaîne pour une question posée à Jarvis :
  `modules/ai/agents/coach.orchestrator.ts` (route → plan de contexte →
  lectures parallèles → modèle du niveau → validation des chiffres → trace).
- Nouveaux modules : `modules/ai/router/route.ts` (routeur unifié, source de
  `app/features/jarvis/intent.ts` et de l'intention mémoire),
  `modules/ai/context-engine.ts`, `modules/ai/validation.ts`,
  `modules/ai/runtime/tiers.ts`, `modules/ai/runtime/pricing.ts`,
  `backend/ai-tools/profile-data.ts`.
- Appels d'outils natifs dans les adaptateurs Gemini, Anthropic et
  OpenAI-compatibles (champs optionnels `toolCalls` / `providerTurn` /
  `toolResults` sur `AIMessage`).
- Migration additive `20261002090000_ai_agent_runs_observability` (colonnes de
  télémétrie ; l'écriture retombe sur les colonnes historiques tant qu'elle
  n'est pas appliquée).

## 2026-09-30 — Restructuration complète du dépôt

Zéro changement fonctionnel : déplacements, imports, chemins lus par les tests,
suppressions prouvées. Base : `79ae1ff`.

**Code**
- `src/app/pages/` et la majorité de `components/`, `hooks/`, `utils/`
  réorganisés en **features** : `src/app/features/<feature>/` (page +
  composants + logique propres).
- `src/app/shell/` : cadre de l'app connectée (App, navigation, Sidebar…).
- `src/app/public/` : landing, pages légales, contact, tarifs, démo.
- `src/app/trading/` : code trading partagé entre features côté client.
- `src/domain/` devient le noyau pur partagé client/serveur : le type `Trade`
  y est unifié (la copie divergente est supprimée, `app/types.ts` ré-exporte)
  et `tradeCalcs`, `quantStats`, `edgeScore`, `behavioral`, `monthlyReport`,
  `ruleCheck` y sont déplacés. `backend/` et `modules/discipline` n'importent
  plus `app/`.
- `utils/monteCarlo.ts` → `features/monte-carlo/monteCarloEngine.ts` (un nom
  ne différant de `MonteCarlo.tsx` que par la casse bloquait `bun test`).
- Supprimés (aucun importeur, aucune référence) : `app/utils/cn.ts`
  (ré-export ; 59 imports pointent sur `@/shared/ui/cn`), le barrel
  `modules/ai/index.ts` et ce qu'il était seul à charger
  (`agents/catalog.ts`, `agents/registry.ts`, `jobs/types.ts`,
  `mcp/types.ts`), `jarvis/insights/copy/{en,fr}.ts`,
  `jarvis/insights/weekly/types.ts`.

**Documentation**
- Remplacée par un jeu court dans `docs/` (un document par sujet) ; `AGENTS.md`
  devient l'unique source d'instructions pour les agents (`CLAUDE.md` y renvoie).
- Supprimés après migration de leur contenu encore valide : `AUDITS/` (13
  audits PDF de juillet 2026, synthèse, master plan, roadmap d'exécution),
  `docs/planning/`, `docs/architecture/`, `docs/development/`,
  `docs/product/`, `docs/seo/`, `docs/CLAUDE.md`, `docs/PRODUCT-BIBLE.md`,
  `docs/AUDIT-*.md`, `docs/GO-LIVE.md`, `docs/POSITIONNEMENT.md`,
  `docs/PHASE_0_INTELLIGENCE_FOUNDATION.md`, `docs/design/LUCID.md`, et à la
  racine `DESIGN.md`, `ECOSYSTEM_WIRING.md`, `MOTION_AND_PERF.md`,
  `NAVIGATION_REFACTOR.md`, `STRIPE_INTEGRATION.md`,
  `TRADEVAULT_PRODUCT_MASTER_PLAN.md`, ainsi que les README locaux de
  `src/routes`, `src/backend`, `src/modules/ai`, `src/shared/ui`.
- Déplacés : `docs/design/lucid/*` → `docs/assets/lucid/`,
  `docs/CONTENT_HOOKS.md` → `content/hooks.md`.
- Pour relire un ancien document : `git show 79ae1ff:<chemin>` (par exemple
  `git show 79ae1ff:ECOSYSTEM_WIRING.md`). Des commentaires de migrations SQL
  déjà appliquées citent encore ces anciens noms ; ils ne sont pas réécrits.
