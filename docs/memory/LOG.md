# Journal - TradeVault

Ajout seulement, entrées datées : changements importants, erreurs (cause,
solution), commandes utiles, leçons.

## 2026-11-18 - Outillage de l'environnement et compréhension du dépôt

### Changements
- Environnement cloud `trade-vault` : script de setup remplacé (1 → 95 lignes),
  voir ENV-001. Ancien script, conservé ici comme sauvegarde :
  `if [ -d Trade-Vault ]; then (cd Trade-Vault && bun install); fi`
- Vérifié dans un HOME vide (`env -i`) puis dans la session : plugins ponytail et
  agent-skills `enabled` aux bons `gitCommitSha`, graphify 0.9.112, 4 skills design,
  MCP Playwright `Connected`, idempotent sur 3 passages.
- `graphify-out/` ajouté au `.gitignore` (ENV-002). Mémoire `docs/memory/` créée (ENV-004).

### État mesuré (commit `58164db`)
- `bun run typecheck` : exit 0 (18 s). `bun run lint` : 0 erreur, 83 warnings (22 s).
- `bun run build` : exit 0 (33 s), aucun fichier suivi modifié.
- `bun test` : 2 154 pass, 0 fail, 180 fichiers - identique sous
  `TZ=America/New_York` et `TZ=Pacific/Auckland`.
- graphify : 6 354 nœuds, 19 174 arêtes, 250 communautés ; 1 cycle d'import
  (`missed/MissedOpportunities.tsx` ↔ `MissedSetupDetailModal.tsx`).

### Commandes utiles
- Portes comme la CI (sans toucher la base réelle) :
  `SUPABASE_URL=http://localhost:54321 SUPABASE_ANON_KEY=dummy SUPABASE_PUBLISHABLE_KEY=dummy bun run typecheck`
  puis `lint`, `build`, `bun test`, `TZ=America/New_York bun test`, `TZ=Pacific/Auckland bun test`.
- Graphe : `graphify update .` puis `graphify query "…"`, `graphify explain "X"`,
  `graphify path "A" "B"`, `graphify affected "X"`.
- Points d'entrée sensibles : Stripe `src/backend/billing.server.ts`
  (`openCheckoutSession`, `verifyStripeSignature`, `handleStripeWebhook`,
  `markWebhookProcessed`) ; auth `src/integrations/supabase/` et
  `src/app/contexts/AuthContext.tsx` ; service role `serviceClient()`.

### Leçons
- `graphify install --platform claude` écrit lui-même une section `# graphify` en
  tête de `~/.claude/CLAUDE.md` et ajoute une ligne vide au 2e passage ; stable ensuite.
- Plugins installés en cours de session : non chargés avant une session neuve.
- graphify ne lit pas les `.sql` sans l'extra `graphifyy[sql]` : 72 fichiers SQL,
  dont les 62 migrations, sont absents du graphe.

## 2026-11-22 - Audit et récupération de la checklist d'origine

- Clone superficiel au départ : `git fetch --unshallow origin main` pour relire
  les 1 051 commits (sans lui, l'historique s'arrête au 2026-09-29).
- Checklist d'origine : `git show d6bec91:src/tradevault/pages/Checklist.tsx`
  (port « Pre-Trade OS »), `git show d6bec91:JARVIS/Jarvis.html` (HUD importé),
  dernière version immersive `git show 54cfb0c^:src/app/features/checklist/Checklist.tsx`.
- Voix : chaîne ElevenLabs « Daniel » → clips `public/voices/` (voix clonée,
  anglais) → navigateur ; `voice.ts` n'est lu que par `scripts/voices/generate.ts`.
- Défaut trouvé : `saveTradeIntent` réécrit `planned_risk` à chaque
  enregistrement (`store/tradeIntel.ts:146-153`) - à corriger au lot A.
- Défaut trouvé : `ctx.violations` écrit, jamais lu (`modules/automation/engine.ts:116`).
- Leçon : `six_month_goals` n'a plus de lecteur ; la table vivante est `goal_plans`.

## 2026-11-22/23 - Lots A à G livrés sur la branche

- Lots livrés : A (prévu figé), B (exécution), C (séance), D (Mode Terminal),
  E (défauts par compte), F (setups manqués), G partiel (Analytics).
- Erreur : `vite dev` refuse `:::8080` dans le conteneur cloud
  (`EAFNOSUPPORT`) - lancer `bunx vite dev --host 127.0.0.1 --port 8080`.
- Banc visuel sans compte : `/dev/ui?screen=trade&plan` (formulaire depuis la
  séance), `?screen=checklist` avec une journée semée dans `tv-chk-anon-<date>`.
- Erreur : `JarvisNeural` sans taille dans un conteneur → boucle
  `ResizeObserver` ; lui donner `className="h-full w-full"`.
- Leçon : les types générés refusent les colonnes non migrées → `as never`
  sur l'écriture + repli `PGRST204`/`42703`, comme le lot 1.

## 2026-11-24/25 - Moteur de capture, respect du plan, Inbox, liens (PR #256)

- Prod : appliquées `plan_vs_execution`, `missed_setup_model`,
  `lifetime_license` (manquait : `subscriptions_plan_check` refusait
  `lifetime`), puis `capture_items`.
- Erreur : `trades.id` est `text` en prod (pas `uuid`) - `capture_items.trade_id`
  corrigé en `text` avant application.
- Erreur : clés i18n `comp.*` déjà prises (accès offerts) - conformité en `compliance.*`.
- Erreur : insérer un import avant la première ligne `import {` multi-ligne
  casse le fichier ; viser la fin du bloc d'import.
- Test réel : preview protégée par SSO Vercel → lien `_vercel_share` (23 h) ;
  compte `tv-capture-e2e@test.dev` créé en SQL (auth.users + identities,
  profil `onboarded_at`). Script : `scratchpad/e2e/run.cjs`.
- Leçon : Gemini ne lit pas toujours un prix de sortie sur l'outil de position ;
  l'issue « cible touchée » suffit à estimer la sortie.
- Banc visuel : `/dev/ui?screen=capture`, `?screen=compliance`.

## 2026-11-29 - Synchro des backtests, fondations
- Livré : migration `backtest_platforms`, `src/modules/platforms`, `/api/platforms/*`, `extension/`, Réglages → Plateformes connectées, `docs/BACKTEST_SYNC.md`.
- Erreur trouvée par l'E2E : la fenêtre ouverte en onglet était refusée (contrôle `!sender.tab`) → contrôle par origine de l'extension.
- Erreur trouvée par l'E2E : `captureVisibleTab` refusé avec permission d'hôte ciblée → `activeTab` (D-003).
- Commandes utiles : `bun run ext:build|ext:zip|ext:typecheck|ext:e2e`, `bash scripts/test-sql.sh`.
- Dev local : `npx vite dev --host 127.0.0.1` (IPv6 indisponible dans le conteneur) ; banc `/dev/ui?screen=platforms&state=connected`.
- Leçon : les tests de mutation sur le SQL (stop initial, risque ressaisi) ont confirmé que les assertions mordent.

## 2026-11-29 - Détecteur générique (tout site de backtest)
- Livré : `extension/src/detector/{parse,tracker,clock}.ts`, `content/detector.ts`, activation par site, horloge du rejeu, migration `backtest_any_site`.
- Erreur (E2E) : deux notifications dans la même image → état du suivi écrasé (stop initial perdu) → file d'événements par service worker.
- Erreur (E2E) : `textContent` colle les cellules d'un tableau → texte lu nœud par nœud avec espaces.
- Erreur (E2E, intermittente) : la synchro réécrivait sa copie périmée d'une position → mise à jour IndexedDB atomique (`positions.update`).
- Leçon : `\b` JavaScript est ASCII seulement - « exécuté », « à » demandent des bornes Unicode (`\p{L}`).

## 2026-11-29 - Mise en production
- Migrations appliquées en production via l'outil Supabase (accord du propriétaire) : `backtest_platforms`, `backtest_any_site`. Contrôle préalable en lecture seule des dépendances (colonnes de provenance, noms de contraintes, aucune valeur hors liste).
- PR #257 fusionnée (commit de fusion « Merge #257 : … », convention du dépôt).
- Leçon : sans migration appliquée ni code en ligne, l'extension n'a rien à joindre - l'aperçu Vercel est protégé par SSO et l'extension n'accepte que tradevault.be.

## 2026-11-29 - Ouverture auto + panneau latéral de l'extension
- Livré : dans l'app, un backtest `review_pending` inséré ouvre le `TradeModal` (8 s, compte basculé) ; extension v0.3.0 en panneau latéral (Review / Journal / Settings), bandeau « Logged in TradeVault » dans la page, plan respecté → `trade_reflection` via `POST /api/platforms/review`.
- Choix : pas de `TradeModal` en iframe dans le panneau - l'app interdit l'affichage en cadre (anti-clickjacking), protection gardée ; le panneau reprend les champs de relecture.
- Erreur (E2E) : profil Chromium rangé dans `E2E_OUT` → une 2e exécution héritait de l'appairage (28/37) → profil neuf `mkdtemp` à chaque exécution.
- Erreur : `strategy` limitée à 50 caractères en base (`trades_strategy_len`) → même borne côté serveur.

## 2026-11-29 - Fenêtre de validation, capture forcée (extension v0.4.0)
- Livré : à chaque trade clos, fenêtre `popup.html?trade=<id>` ouverte seule, sans focus (2 captures, risque, entrée, sortie, R ; plan, qualité /5, note, Validate) ; risque saisi si le stop n'a pas été lu ; `<all_urls>` à l'activation (D-006) ; lien `/journal?account=&trade=` → `TradeModal`. Bandeau dans la page supprimé (remplacé par la fenêtre).
- Erreur (E2E) : `windows.create` refusé quand la position sort de l'écran → repli sans position.
- Erreur (E2E) : après une 1re validation, la fenêtre ne se fermait plus (indicateur « fenêtre » remis à zéro avec le trade affiché) → `isWindow` constant.
- Leçon : liste du panneau triée par date d'enregistrement, pas de marché - un rejeu de 2023 enregistré aujourd'hui doit être en tête.

## 2026-11-29 - Panneau mini TradeVault (extension v0.5.0)
- Livré : compte au choix (D-007), onglets Journal + Calendar (sommes de l'app : `monthGrid`, `isBreakEven`), clic sur une case → journal du jour, ligne et case marquées à l'arrivée d'un trade, réglages derrière la roue (mécanique repliée dans Advanced). Serveur : `/api/platforms/accounts`, `/api/platforms/account`, `?month=`.
- Constat : « Connected » mais rien à contrôler = routes Journal/Review absentes de la production (PR non fusionnée). Fusion autorisée par le propriétaire quand tout est vert.
- Erreur (E2E) : case marquée invisible sur la capture → page du panneau à l'arrière-plan (Chromium y suspend les animations) ; le fondu ne joue qu'une fois (`entered`).

## 2026-11-29 - PR #258 fusionnée et déployée
- Fusion `e2f8629` (accord du propriétaire « fusionne quand c'est vert », CI verte). Déploiement Vercel constaté : `/api/platforms/{accounts,trades,status,account,review,events}` → 401 sans jeton (404 avant).

## 2026-11-29 - Extension v0.6.0 : un trade par ordre d'entrée, revue dans la page
- Livré : moteur `executions.ts` (D-010), suivi réécrit, adaptateurs + lecture par colonnes, revue dans la page (D-011), file de revues hors ligne, plus d'abandon de synchro, panneau Overview/Journal/Calendar, `POST /api/platforms/delete`, revue par identité de position.
- Erreur (E2E) : `font: … inherit` est invalide en raccourci → boutons de la revue en police du navigateur ; corrigé par `var(--font)`.
- Erreur (E2E) : « Retry » ne relançait pas les revues en attente de recul.
- Erreur : contrat continu « NQ1! » lu comme contrat daté « NQ1 » → contrat = racine + lettre de mois + chiffres.
- Leçon : une page à l'arrière-plan suspend ses animations CSS (Chromium) - mettre la page au premier plan avant de vérifier un rendu animé.
- Interruption : session relancée (limite d'usage) ; travail non commité retrouvé intact, sauvegarde poussée (`e2ffc23`) avant la suite.

## 2026-11-29 - « Rien n'est détecté sur Alltra » (v0.6.1)
- Pas d'accès à Alltra (aucun compte, aucune doc publique trouvée) : correctifs des points aveugles génériques, prouvés par E2E (64/64) : détecteur dans les iframes du site (`allFrames`, `matchOriginAsFallback`, enregistrement refait à la mise à jour), Shadow DOM ouverts observés, « Position opened / closed @ prix » compris, horloge lue depuis la page principale, revue masquée aussi pour une capture venue d'une iframe.
- Diagnostic : « What the page shows » (textes vus mais non reconnus) dans Overview, à copier - la voie pour régler Alltra sur ses textes réels.

## 2026-11-29 - « I can't enable website » (v0.6.2)
- Cause (vérifiée dans Chromium, build sans `<all_urls>`) : sans permission d'hôte, `tabs.query` rend l'onglet SANS `url` → le panneau ne reconnaissait pas le site, pas de bouton d'activation. L'E2E ne le voyait pas : la version de test a `<all_urls>` d'office.
- Correctif : bouton sur tout onglet web ; accès demandé d'abord, puis `tabs.get` donne l'adresse ; le panneau suit l'onglet actif (`tabs.onActivated` / `onUpdated`).
- Leçon : tester aussi un build SANS les permissions de test (le chemin réel du premier usage).

## 2026-12-06 - Plafonds du TradeModal : 8 captures, note de 5 000 caractères
- Livré : `MAX_SCREENSHOTS = 8` (au lieu de 3) et `MAX_NOTE_LENGTH = 5_000` dans `TradeModal` ; libellé « (max {max}) » dans les 12 langues ; `RichTextarea` accepte `maxLength` (frappe refusée au plafond via `beforeinput`, collage/dépôt coupés), compteur affiché au-delà de 80 %.
- Constat : avant ce changement la note n'avait AUCUNE limite (ni UI ni base). Base : seuls les chemins des captures sont en ligne (fichiers JPEG compressés dans Storage). Pas de contrainte SQL ajoutée (aurait demandé une migration en production) ; l'extension reste à 3 captures par position.
- Jarvis ne lit toujours que les 1 500 premiers caractères d'une note (`AI_LIMITS.tradeNote`), la note complète reste en base.

## 2026-12-12 - Inter partout, icônes TradeVault, passe anti-gabarit de l'app
- Livré : D-008 (Inter, chiffres 700/600/texte) ; D-009 (Phosphor + `tradeGlyphs`, test `tests/icons.test.tsx`) ; passe impeccable sur l'app connectée seulement : liserés latéraux des actualités retirés, point de biais au lieu d'une bordure haute (Saisonnalité), sourcils « Full TradeVault » / « Backtest sync » retirés, pastilles teintées des avantages retirées (la page Tarifs publique garde les siennes), cases du détail d'un trade sans icône centrée, étoiles et croix en icônes.
- Bug corrigé : Saisonnalité colorait le « pire mois » en rouge même gagnant (+677 $ en rouge) - la couleur suit maintenant le signe.
- Gardé exprès : ressort `--tv-spring` (dépassement 2,5 %, documenté) ; grille de l'écran d'erreur (jumelle de la vitrine, hors périmètre).
- Commande utile : `bunx vite dev --host 127.0.0.1 --port 8080` (`bun run dev` échoue ici : `EAFNOSUPPORT ::8080`). Banc d'écrans : `/dev/ui`, `?shell=1` pour le rail.
- Erreur : feuille d'icônes rendue hors du projet → « Invalid hook call » (deux React) ; importer React par le chemin absolu du projet.

## 2026-12-16 - Favoris du calendrier et bibliothèque visuelle des trades
- Calendrier : étoile sur chaque journée tradée (`CalendarPage`), persistée par compte dans `user_preferences` (`calendar.favorites.v1`, helpers purs `favoriteDays.ts`), relue en direct via `USER_PREFS_EVENT` ; l'étoile est aussi dans l'en-tête de la fiche du trade (bureau et feuille mobile). Bouton séparé à côté de la cellule (pas de `<button>` imbriqué).
- Bibliothèque (`library`, gratuite, section Journal) : toutes les journées en cartes visuelles ; survol souris = aperçu en portail `.tv-pop` avec la capture en grand, clic = fiche complète avec navigation ; recherche, période, résultat, stratégies et tri ; seules les premières captures de la page visible sont signées.
- Tests : `tests/favoriteDays.test.ts` (magasin pur + branchement), bibliothèque ajoutée aux pages ajustées vérifiées par `tests/fullScreenPages.test.ts`.

## 2026-12-16 - Chiffres en Lexend, favoris unifiés, fiche de trade agrandie
- Chiffres : `--font-figure` passe à Lexend (Google Fonts, repli Inter) ; Inter reste le texte, l'interface et les libellés `.tv-label` (D-022).
- Favoris : étoile et filtre « Favoris » sur le journal, la bibliothèque, les setups manqués et le calendrier ; même stockage `user_preferences` par compte (`journal.favorites.v1`, `missed.favorites.v1`, `calendar.favorites.v1`), hook partagé `useFavoriteIds`, étoile dans les fiches trade (bureau/mobile) et setup manqué (D-021).
- Fiche de trade (bureau) : panneau élargi (`md:max-w-5xl`), en-tête de trade avec étoile et R mesuré, capture principale en grand avec vignettes et défilement, mesures en colonne à côté ; la feuille mobile garde son carrousel et reçoit l'étoile du trade.
- Tests : `tests/favoriteIds.test.ts`, `tests/figureFont.test.ts`.

## 2026-12-16 - Intégration des PR ouvertes (#260, #259, #256)
- #260 fusionnée dans `main` (`cc7ea44`) ; #259 et #256 réunies dans la PR #261 (branche `claude/sweet-goodall-k011zj`).
- Erreur : typecheck rouge après fusion → #256 importe `TerminalSquare`, absent du catalogue Phosphor de #260 (qui ne réexporte plus tout Lucide). Correctif : nom ajouté dans `shared/ui/icons.tsx`.
- Erreur : chaque branche numérotait ses décisions D-00x → collisions. Renumérotation : #260 D-008/D-009, #259 D-010/D-011, #256 D-012 à D-020.
- Leçon : une branche parallèle prend le prochain numéro libre de `main` au moment de la fusion, pas de la création ; tout nouveau nom d'icône passe par le catalogue `shared/ui/icons`.
- #254 (Neural Brain) laissée ouverte : 6 icônes manquantes dans le catalogue, conflits i18n/navigation, et contraire à D-020.

## 2026-12-20 - « Error 500 » sur la préversion de la PR #264 : filets d'erreur et code périmé
- Symptôme (console du propriétaire) : `Failed to fetch dynamically imported module: …/assets/App-C2xo6w36.js`. Le fichier répond 200 côté serveur (48 modules vérifiés, 4 chargements dans un navigateur neuf, service worker compris) : échec propre au navigateur du propriétaire (cache, extension, cookie de protection Vercel, réseau). Cause exacte non établie.
- Pourquoi l'écran restait bloqué : `React.lazy` garde l'import rejeté dans le document ; le bouton « Try again » de l'écran 500 (`router.invalidate()` + `reset()`) rejouait la même erreur. Correctif : `isChunkError` exporté de `lazy-page.ts`, « Try again » recharge la page pour ce cas ; le préchargement de l'app (`loadApp()`) n'est plus un rejet non rattrapé.
- Filets : chaque zone du cadre (`App.tsx` : barre du haut, en-tête de page, barre mobile, statut, curseur, chaque modale…) et l'intro TradeVault ont leur `PageErrorBoundary` ; une modale en panne se ferme (`onError`), sa clé suit l'ouverture. `PageErrorBoundary` ne relance plus qu'UNE fois (avant : toutes les 2 s sans fin). Test `tests/pageErrorBoundary.test.ts`.
- Analyses : `journalOutlook` levait `INVALID_PROJECTION` pour un capital hors [100 ; 1 000 000] (compte grillé, données aberrantes) et la page tombait ; il rend maintenant `null`, et le panneau se retire au lieu d'afficher « pas assez de trades ».
- Sept `lazy()` bruts (décor en particules, transfert de trades) passés à `lazyPage` ; garde-fou `tests/lazyPageOnly.test.ts` (les routes `/dev/*` restent libres).
- Vérifié : pannes injectées dans le navigateur (barre du haut, statut, formulaire de trade, fichier `App.tsx` refusé) à 1440 et 390 px : plus d'écran 500 pour une zone ; pour le fichier refusé, « Try again » recharge.
- Non corrigé (accord demandé) : `public/sw-push.js` rend `undefined` à `respondWith` quand le réseau échoue sans copie en cache, et garde les fichiers de chaque déploiement sans limite.

## 2026-12-20 - Refonte des échelles (D-028) : largeur, condensation, poids
- Largeur : `PAGE_WIDTH` 1920 px + `PAGE_GUTTER` partagé par `TopNav`, `PageHead` et `PageContainer`.
- Condensation à `xl`/`2xl` sur Statistiques, Erreurs, Bibliothèque, Apparence, Rapports, Plan ; textes d'explication retirés (D-020) sur une vingtaine d'écrans.
- Mesures (hauteur de page en écrans, 1920 px) : Statistiques 4,0 → 2,7 ; Bibliothèque 3,1 → 1,7 ; Apparence 2,2 → 1,1 ; Erreurs 3,1 → 2,8.
- Poids : cause racine des 422 Ko d'icônes = chaque fichier `@phosphor-icons/react/dist/defs/*.es.js` contient une `Map` des six graisses ; seule `regular`/`fill` sert. Plugin Vite `tv-phosphor-weights` (`src/shared/ui/phosphorWeights.ts`) : paquet principal 737 → 454 Ko.
- Erreur : `tests/reachability.test.ts` refuse un fichier de `src` importé seulement par `vite.config.ts` → `icons.tsx` importe le type `PhosphorWeightKept`.
- Erreur : `Bun.Transpiler` dans un test casse le typecheck (`types/bun-test.d.ts` ne déclare pas `Bun`) → vérification par `new Function(body)` sans l'appeler.
- Piège : la règle globale `button:focus-visible` (hors couche) bat les utilitaires Tailwind → `focus-visible:-outline-offset-4!` pour un anneau intérieur.
- Environnement : `bun run dev` échoue (EAFNOSUPPORT) dans le conteneur → `bunx vite dev --host 127.0.0.1 --port 8080` avec un `.env.local` factice, supprimé avant commit.

## 2026-12-23 - Une seule PR, puis passe complète (PR #269)
- Tableau des corrections : `docs/AUDIT.md`, phase 3.
- Bug : après un changement de compte, un trade ajouté n'apparaissait pas. Cause : `setTrades` gardait l'ancien compte dans sa fermeture et écrivait dans l'autre cache. Correctif : dépendances, et `exhaustive-deps` en erreur pour `App.tsx`.
- Bug : `/journal` hors ligne montrait « Error 500 » ; un import dynamique en échec sans réseau est une panne de connexion, pas une erreur du produit.
- Bug : `.rp-hero-figure` déclarait sa couleur après `.rp-pos/.rp-neg` : le P&L du mois restait blanc. Leçon : une classe de forme ne pose pas de couleur.
- Bug : `importTrades` signalait la limite d'offre, la fenêtre l'ignorait ; et elle arrêtait le fichier au premier mois plein.
- Bug : le quota comptait sans verrou ; douze insertions simultanées passaient. Verrou consultatif PAR UTILISATEUR (un par mois créerait des interblocages entre lots).
- Leçon : une cascade de conditions avec un cas par défaut cache les oublis (trois colonnes « Notes ») ; préférer `Record<Champ, string>`.
- Leçon : lancer `scripts/l0-ui-check/pages.mjs` une fois à la fois ; en parallèle il capture l'intro.
- Audit d'accessibilité : axe-core sur les 19 pages ; restent les libellés plus riches que le texte affiché (volontaire) et le défilement clavier, que Chrome gère seul.
- Deux tests de source ont suivi un changement voulu : quatre lots d'e-mails, libellé « Win rate ».

## 2026-12-29 - #269, #271 et #272 réunies en une seule PR
- Les trois étaient empilées (#272 contenait #271, qui contenait #269) et `main` n'avait aucun commit d'avance : la tête de #272 est reprise telle quelle, sans conflit ni réécriture d'historique.
- Vérifié : typecheck, lint, build, 2 567 tests dans trois fuseaux, `scripts/test-sql.sh`, pages publiques à 1440 et 390 px sans erreur console.
- Leçon : `scripts/preview.mjs` reconstruit avant de servir ; attendre que le port réponde avant de lancer le navigateur.
