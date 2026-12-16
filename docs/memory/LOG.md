# Journal (ajout seulement)

## 2026-11-29 — Synchro des backtests, fondations
- Livré : migration `backtest_platforms`, `src/modules/platforms`, `/api/platforms/*`, `extension/`, Réglages → Plateformes connectées, `docs/BACKTEST_SYNC.md`.
- Erreur trouvée par l'E2E : la fenêtre ouverte en onglet était refusée (contrôle `!sender.tab`) → contrôle par origine de l'extension.
- Erreur trouvée par l'E2E : `captureVisibleTab` refusé avec permission d'hôte ciblée → `activeTab` (D-003).
- Commandes utiles : `bun run ext:build|ext:zip|ext:typecheck|ext:e2e`, `bash scripts/test-sql.sh`.
- Dev local : `npx vite dev --host 127.0.0.1` (IPv6 indisponible dans le conteneur) ; banc `/dev/ui?screen=platforms&state=connected`.
- Leçon : les tests de mutation sur le SQL (stop initial, risque ressaisi) ont confirmé que les assertions mordent.

## 2026-11-29 — Détecteur générique (tout site de backtest)
- Livré : `extension/src/detector/{parse,tracker,clock}.ts`, `content/detector.ts`, activation par site, horloge du rejeu, migration `backtest_any_site`.
- Erreur (E2E) : deux notifications dans la même image → état du suivi écrasé (stop initial perdu) → file d'événements par service worker.
- Erreur (E2E) : `textContent` colle les cellules d'un tableau → texte lu nœud par nœud avec espaces.
- Erreur (E2E, intermittente) : la synchro réécrivait sa copie périmée d'une position → mise à jour IndexedDB atomique (`positions.update`).
- Leçon : `\b` JavaScript est ASCII seulement — « exécuté », « à » demandent des bornes Unicode (`\p{L}`).

## 2026-11-29 — Mise en production
- Migrations appliquées en production via l'outil Supabase (accord du propriétaire) : `backtest_platforms`, `backtest_any_site`. Contrôle préalable en lecture seule des dépendances (colonnes de provenance, noms de contraintes, aucune valeur hors liste).
- PR #257 fusionnée (commit de fusion « Merge #257 : … », convention du dépôt).
- Leçon : sans migration appliquée ni code en ligne, l'extension n'a rien à joindre — l'aperçu Vercel est protégé par SSO et l'extension n'accepte que tradevault.be.

## 2026-11-29 — Ouverture auto + panneau latéral de l'extension
- Livré : dans l'app, un backtest `review_pending` inséré ouvre le `TradeModal` (8 s, compte basculé) ; extension v0.3.0 en panneau latéral (Review / Journal / Settings), bandeau « Logged in TradeVault » dans la page, plan respecté → `trade_reflection` via `POST /api/platforms/review`.
- Choix : pas de `TradeModal` en iframe dans le panneau — l'app interdit l'affichage en cadre (anti-clickjacking), protection gardée ; le panneau reprend les champs de relecture.
- Erreur (E2E) : profil Chromium rangé dans `E2E_OUT` → une 2e exécution héritait de l'appairage (28/37) → profil neuf `mkdtemp` à chaque exécution.
- Erreur : `strategy` limitée à 50 caractères en base (`trades_strategy_len`) → même borne côté serveur.

## 2026-11-29 — Fenêtre de validation, capture forcée (extension v0.4.0)
- Livré : à chaque trade clos, fenêtre `popup.html?trade=<id>` ouverte seule, sans focus (2 captures, risque, entrée, sortie, R ; plan, qualité /5, note, Validate) ; risque saisi si le stop n'a pas été lu ; `<all_urls>` à l'activation (D-006) ; lien `/journal?account=&trade=` → `TradeModal`. Bandeau dans la page supprimé (remplacé par la fenêtre).
- Erreur (E2E) : `windows.create` refusé quand la position sort de l'écran → repli sans position.
- Erreur (E2E) : après une 1re validation, la fenêtre ne se fermait plus (indicateur « fenêtre » remis à zéro avec le trade affiché) → `isWindow` constant.
- Leçon : liste du panneau triée par date d'enregistrement, pas de marché — un rejeu de 2023 enregistré aujourd'hui doit être en tête.

## 2026-11-29 — Panneau mini TradeVault (extension v0.5.0)
- Livré : compte au choix (D-007), onglets Journal + Calendar (sommes de l'app : `monthGrid`, `isBreakEven`), clic sur une case → journal du jour, ligne et case marquées à l'arrivée d'un trade, réglages derrière la roue (mécanique repliée dans Advanced). Serveur : `/api/platforms/accounts`, `/api/platforms/account`, `?month=`.
- Constat : « Connected » mais rien à contrôler = routes Journal/Review absentes de la production (PR non fusionnée). Fusion autorisée par le propriétaire quand tout est vert.
- Erreur (E2E) : case marquée invisible sur la capture → page du panneau à l'arrière-plan (Chromium y suspend les animations) ; le fondu ne joue qu'une fois (`entered`).

## 2026-11-29 — PR #258 fusionnée et déployée
- Fusion `e2f8629` (accord du propriétaire « fusionne quand c'est vert », CI verte). Déploiement Vercel constaté : `/api/platforms/{accounts,trades,status,account,review,events}` → 401 sans jeton (404 avant).

## 2026-11-29 — Extension v0.6.0 : un trade par ordre d'entrée, revue dans la page
- Livré : moteur `executions.ts` (D-010), suivi réécrit, adaptateurs + lecture par colonnes, revue dans la page (D-011), file de revues hors ligne, plus d'abandon de synchro, panneau Overview/Journal/Calendar, `POST /api/platforms/delete`, revue par identité de position.
- Erreur (E2E) : `font: … inherit` est invalide en raccourci → boutons de la revue en police du navigateur ; corrigé par `var(--font)`.
- Erreur (E2E) : « Retry » ne relançait pas les revues en attente de recul.
- Erreur : contrat continu « NQ1! » lu comme contrat daté « NQ1 » → contrat = racine + lettre de mois + chiffres.
- Leçon : une page à l'arrière-plan suspend ses animations CSS (Chromium) — mettre la page au premier plan avant de vérifier un rendu animé.
- Interruption : session relancée (limite d'usage) ; travail non commité retrouvé intact, sauvegarde poussée (`e2ffc23`) avant la suite.

## 2026-11-29 — « Rien n'est détecté sur Alltra » (v0.6.1)
- Pas d'accès à Alltra (aucun compte, aucune doc publique trouvée) : correctifs des points aveugles génériques, prouvés par E2E (64/64) : détecteur dans les iframes du site (`allFrames`, `matchOriginAsFallback`, enregistrement refait à la mise à jour), Shadow DOM ouverts observés, « Position opened / closed @ prix » compris, horloge lue depuis la page principale, revue masquée aussi pour une capture venue d'une iframe.
- Diagnostic : « What the page shows » (textes vus mais non reconnus) dans Overview, à copier — la voie pour régler Alltra sur ses textes réels.

## 2026-11-29 — « I can't enable website » (v0.6.2)
- Cause (vérifiée dans Chromium, build sans `<all_urls>`) : sans permission d'hôte, `tabs.query` rend l'onglet SANS `url` → le panneau ne reconnaissait pas le site, pas de bouton d'activation. L'E2E ne le voyait pas : la version de test a `<all_urls>` d'office.
- Correctif : bouton sur tout onglet web ; accès demandé d'abord, puis `tabs.get` donne l'adresse ; le panneau suit l'onglet actif (`tabs.onActivated` / `onUpdated`).
- Leçon : tester aussi un build SANS les permissions de test (le chemin réel du premier usage).

## 2026-12-06 — Plafonds du TradeModal : 8 captures, note de 5 000 caractères
- Livré : `MAX_SCREENSHOTS = 8` (au lieu de 3) et `MAX_NOTE_LENGTH = 5_000` dans `TradeModal` ; libellé « (max {max}) » dans les 12 langues ; `RichTextarea` accepte `maxLength` (frappe refusée au plafond via `beforeinput`, collage/dépôt coupés), compteur affiché au-delà de 80 %.
- Constat : avant ce changement la note n'avait AUCUNE limite (ni UI ni base). Base : seuls les chemins des captures sont en ligne (fichiers JPEG compressés dans Storage). Pas de contrainte SQL ajoutée (aurait demandé une migration en production) ; l'extension reste à 3 captures par position.
- Jarvis ne lit toujours que les 1 500 premiers caractères d'une note (`AI_LIMITS.tradeNote`), la note complète reste en base.

## 2026-12-12 — Inter partout, icônes TradeVault, passe anti-gabarit de l'app
- Livré : D-008 (Inter, chiffres 700/600/texte) ; D-009 (Phosphor + `tradeGlyphs`, test `tests/icons.test.tsx`) ; passe impeccable sur l'app connectée seulement : liserés latéraux des actualités retirés, point de biais au lieu d'une bordure haute (Saisonnalité), sourcils « Full TradeVault » / « Backtest sync » retirés, pastilles teintées des avantages retirées (la page Tarifs publique garde les siennes), cases du détail d'un trade sans icône centrée, étoiles et croix en icônes.
- Bug corrigé : Saisonnalité colorait le « pire mois » en rouge même gagnant (+677 $ en rouge) — la couleur suit maintenant le signe.
- Gardé exprès : ressort `--tv-spring` (dépassement 2,5 %, documenté) ; grille de l'écran d'erreur (jumelle de la vitrine, hors périmètre).
- Commande utile : `bunx vite dev --host 127.0.0.1 --port 8080` (`bun run dev` échoue ici : `EAFNOSUPPORT ::8080`). Banc d'écrans : `/dev/ui`, `?shell=1` pour le rail.
- Erreur : feuille d'icônes rendue hors du projet → « Invalid hook call » (deux React) ; importer React par le chemin absolu du projet.
