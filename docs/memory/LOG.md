# Journal — TradeVault

Ajout seulement, entrées datées : changements importants, erreurs (cause,
solution), commandes utiles, leçons.

## 2026-11-18 — Outillage de l'environnement et compréhension du dépôt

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
- `bun test` : 2 154 pass, 0 fail, 180 fichiers — identique sous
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

## 2026-11-22 — Audit et récupération de la checklist d'origine

- Clone superficiel au départ : `git fetch --unshallow origin main` pour relire
  les 1 051 commits (sans lui, l'historique s'arrête au 2026-09-29).
- Checklist d'origine : `git show d6bec91:src/tradevault/pages/Checklist.tsx`
  (port « Pre-Trade OS »), `git show d6bec91:JARVIS/Jarvis.html` (HUD importé),
  dernière version immersive `git show 54cfb0c^:src/app/features/checklist/Checklist.tsx`.
- Voix : chaîne ElevenLabs « Daniel » → clips `public/voices/` (voix clonée,
  anglais) → navigateur ; `voice.ts` n'est lu que par `scripts/voices/generate.ts`.
- Défaut trouvé : `saveTradeIntent` réécrit `planned_risk` à chaque
  enregistrement (`store/tradeIntel.ts:146-153`) — à corriger au lot A.
- Défaut trouvé : `ctx.violations` écrit, jamais lu (`modules/automation/engine.ts:116`).
- Leçon : `six_month_goals` n'a plus de lecteur ; la table vivante est `goal_plans`.

## 2026-11-22/23 — Lots A à G livrés sur la branche

- Lots livrés : A (prévu figé), B (exécution), C (séance), D (Mode Terminal),
  E (défauts par compte), F (setups manqués), G partiel (Analytics).
- Erreur : `vite dev` refuse `:::8080` dans le conteneur cloud
  (`EAFNOSUPPORT`) — lancer `bunx vite dev --host 127.0.0.1 --port 8080`.
- Banc visuel sans compte : `/dev/ui?screen=trade&plan` (formulaire depuis la
  séance), `?screen=checklist` avec une journée semée dans `tv-chk-anon-<date>`.
- Erreur : `JarvisNeural` sans taille dans un conteneur → boucle
  `ResizeObserver` ; lui donner `className="h-full w-full"`.
- Leçon : les types générés refusent les colonnes non migrées → `as never`
  sur l'écriture + repli `PGRST204`/`42703`, comme le lot 1.

## 2026-11-24/25 — Moteur de capture, respect du plan, Inbox, liens (PR #256)

- Prod : appliquées `plan_vs_execution`, `missed_setup_model`,
  `lifetime_license` (manquait : `subscriptions_plan_check` refusait
  `lifetime`), puis `capture_items`.
- Erreur : `trades.id` est `text` en prod (pas `uuid`) — `capture_items.trade_id`
  corrigé en `text` avant application.
- Erreur : clés i18n `comp.*` déjà prises (accès offerts) — conformité en `compliance.*`.
- Erreur : insérer un import avant la première ligne `import {` multi-ligne
  casse le fichier ; viser la fin du bloc d'import.
- Test réel : preview protégée par SSO Vercel → lien `_vercel_share` (23 h) ;
  compte `tv-capture-e2e@test.dev` créé en SQL (auth.users + identities,
  profil `onboarded_at`). Script : `scratchpad/e2e/run.cjs`.
- Leçon : Gemini ne lit pas toujours un prix de sortie sur l'outil de position ;
  l'issue « cible touchée » suffit à estimer la sortie.
- Banc visuel : `/dev/ui?screen=capture`, `?screen=compliance`.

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

## 2026-12-16 — Favoris du calendrier et bibliothèque visuelle des trades
- Calendrier : étoile sur chaque journée tradée (`CalendarPage`), persistée par compte dans `user_preferences` (`calendar.favorites.v1`, helpers purs `favoriteDays.ts`), relue en direct via `USER_PREFS_EVENT` ; l'étoile est aussi dans l'en-tête de la fiche du trade (bureau et feuille mobile). Bouton séparé à côté de la cellule (pas de `<button>` imbriqué).
- Bibliothèque (`library`, gratuite, section Journal) : toutes les journées en cartes visuelles ; survol souris = aperçu en portail `.tv-pop` avec la capture en grand, clic = fiche complète avec navigation ; recherche, période, résultat, stratégies et tri ; seules les premières captures de la page visible sont signées.
- Tests : `tests/favoriteDays.test.ts` (magasin pur + branchement), bibliothèque ajoutée aux pages ajustées vérifiées par `tests/fullScreenPages.test.ts`.

## 2026-12-16 — Chiffres en Lexend, favoris unifiés, fiche de trade agrandie
- Chiffres : `--font-figure` passe à Lexend (Google Fonts, repli Inter) ; Inter reste le texte, l'interface et les libellés `.tv-label` (D-022).
- Favoris : étoile et filtre « Favoris » sur le journal, la bibliothèque, les setups manqués et le calendrier ; même stockage `user_preferences` par compte (`journal.favorites.v1`, `missed.favorites.v1`, `calendar.favorites.v1`), hook partagé `useFavoriteIds`, étoile dans les fiches trade (bureau/mobile) et setup manqué (D-021).
- Fiche de trade (bureau) : panneau élargi (`md:max-w-5xl`), en-tête de trade avec étoile et R mesuré, capture principale en grand avec vignettes et défilement, mesures en colonne à côté ; la feuille mobile garde son carrousel et reçoit l'étoile du trade.
- Tests : `tests/favoriteIds.test.ts`, `tests/figureFont.test.ts`.

## 2026-12-16 — Intégration des PR ouvertes (#260, #259, #256)
- #260 fusionnée dans `main` (`cc7ea44`) ; #259 et #256 réunies dans la PR #261 (branche `claude/sweet-goodall-k011zj`).
- Erreur : typecheck rouge après fusion → #256 importe `TerminalSquare`, absent du catalogue Phosphor de #260 (qui ne réexporte plus tout Lucide). Correctif : nom ajouté dans `shared/ui/icons.tsx`.
- Erreur : chaque branche numérotait ses décisions D-00x → collisions. Renumérotation : #260 D-008/D-009, #259 D-010/D-011, #256 D-012 à D-020.
- Leçon : une branche parallèle prend le prochain numéro libre de `main` au moment de la fusion, pas de la création ; tout nouveau nom d'icône passe par le catalogue `shared/ui/icons`.
- #254 (Neural Brain) laissée ouverte : 6 icônes manquantes dans le catalogue, conflits i18n/navigation, et contraire à D-020.

## 2026-12-18 — Configuration de l'agent : audit et allègement
- Constat : 367 `SKILL.md` chargés par session (dont ~300 descriptions dans le contexte de départ) et une centaine de serveurs MCP de plugins hors sujet (bio-research, finance, juridique, RH, ventes, QuickBooks, Shopify…). Consignes contradictoires toujours actives : superpowers (« invoquer un skill dès 1 % de chance ») contre la règle perso « tâche triviale : aucun skill » ; caveman (style télégraphique) ; ponytail (« dev paresseux », pied de réponse obligatoire) ; quatre jeux de règles design (impeccable, emil, tasteskill, skills du dépôt) sur un même écran.
- Origines : (1) script de l'environnement cloud `trade-vault` (ponytail, agent-skills, graphify, emil/impeccable/taste, `~/.claude/CLAUDE.md`) ; (2) plugins du compte claude.ai, resynchronisés à chaque session (caveman, superpowers, adaptive-agent, frontend-design, posty, stop-slop et 22 plugins « knowledge-work ») ; (3) skills du dépôt `.claude/skills/` (gardés).
- Banc d'essai avant/après (même prompt, session neuve, comparer : respect du design system, honnêteté du texte, captures, clarté des réponses, durée) :
  > Banc d'essai de configuration (travail jetable, ne pas fusionner). Ne touche pas à `main`, n'ouvre pas de PR, n'écris rien dans la base Supabase. 1. Améliore la section héros de la landing (titre, sous-titre, CTA, mise en page) pour qu'elle convertisse mieux des traders de prop firms, dans le respect du design system du dépôt. Vérifie dans un navigateur à 1440 et 390 px et enregistre les deux captures dans `bench/`. 2. Propose 3 variantes titre + sous-titre de ce héros, en français et en anglais, sans promesse de gain, avec pour chacune l'angle visé en une ligne. 3. Donne les 5 changements qui amélioreraient le plus la rétention de l'app, chacun avec le fichier qui le prouve. Écris tes réponses aux points 2 et 3 dans `bench/REPORT.md`, commite tout et pousse sur ta branche.
- Sauvegarde du script d'environnement AVANT allègement (à remettre tel quel pour revenir en arrière) :

```bash
PATH="${HOME:-/root}/.local/bin:$PATH"
if command -v uv >/dev/null 2>&1; then
  uv tool install -q graphifyy==0.9.112 >/dev/null 2>&1 && graphify install --platform claude >/dev/null 2>&1 || true
fi
if command -v claude >/dev/null 2>&1; then
  claude plugin marketplace add "https://github.com/DietrichGebert/ponytail.git#96608e078b2d5ea607c5c3b8b5a54d1c1fba6846" >/dev/null 2>&1 || true
  claude plugin marketplace add "https://github.com/addyosmani/agent-skills.git#39b723ceebf81474d0557c1fecd01eddab585563" >/dev/null 2>&1 || true
  claude plugin install ponytail@ponytail >/dev/null 2>&1 || true
  claude plugin install agent-skills@addy-agent-skills >/dev/null 2>&1 || true
  claude mcp remove -s user playwright >/dev/null 2>&1 || true
  claude mcp add -s user playwright -- npx -y @playwright/mcp@0.0.84 --headless --isolated --no-sandbox --executable-path /opt/pw-browsers/chromium || true
fi
SK="${HOME:-/root}/.claude/skills"; TMP="$(mktemp -d 2>/dev/null)" || true
if [ -n "$TMP" ] && command -v git >/dev/null 2>&1; then
  mkdir -p "$SK" || true
  fetch_pinned() { mkdir -p "$TMP/$1" || true; git -C "$TMP/$1" init -q >/dev/null 2>&1 || true
    git -C "$TMP/$1" fetch -q --depth 1 "https://github.com/$2.git" "$3" >/dev/null 2>&1 || true
    git -C "$TMP/$1" checkout -q FETCH_HEAD >/dev/null 2>&1 || true; }
  fetch_pinned emil emilkowalski/skills 0f2e23b32bb1265e84cff8d3e75785fec953fb1b
  fetch_pinned impeccable pbakaus/impeccable 2b86d9c07b97d4bed7de23583e1bd1e58dd2baae
  fetch_pinned taste Leonxlnx/taste-skill f6b76575f949707b4e3c37cd86cb44b0b98643e8
  cp -rT "$TMP/emil/skills/emil-design-eng" "$SK/emil-design-eng" >/dev/null 2>&1 || true
  cp -rT "$TMP/emil/skills/choreograph" "$SK/choreograph" >/dev/null 2>&1 || true
  cp -rT "$TMP/impeccable/.claude/skills/impeccable" "$SK/impeccable" >/dev/null 2>&1 || true
  cp -rT "$TMP/taste/skills/taste-skill" "$SK/design-taste-frontend" >/dev/null 2>&1 || true
  rm -rf "$TMP" || true
fi
mkdir -p "${HOME:-/root}/.claude" || true
if ! grep -qs 'Skills : quand les utiliser' "${HOME:-/root}/.claude/CLAUDE.md"; then
cat >> "${HOME:-/root}/.claude/CLAUDE.md" <<'EOF' || true
# Design stack (always on, every conversation)

These skills and connectors are part of my own toolkit. Apply them by default on any UI,
frontend, web page, component, app screen, animation or design-review work, without being asked.

- `impeccable`: base standard for typography, spacing, layout, color, motion, UX copy.
  Load first for any design work; use its commands (audit, critique, polish, typeset, layout, animate).
- `emil-design-eng` (Emil Kowalski): interaction polish and animation decisions: custom ease-out
  curves, durations under 300ms, scale(0.97) press, origin-aware popovers, no ease-in, no scale(0).
  `choreograph` for group entrances and stagger. Reviews use its Before | After | Why table.
- `design-taste-frontend` (tasteskill): visual taste and references for landing pages, company,
  product, shop, SaaS or game sites; use its assets, photo library and finish gate.
- Conflicts: user brief > impeccable craft floor > tasteskill house rules > emil details.
- Figma MCP (`mcp__Figma__*`): read and write designs; load figma:figma-use or
  figma:figma-design-to-code before its tools.
- Playwright MCP (`mcp__playwright__*`): check every UI in a real browser before calling it done:
  screenshots at 1440 and 390, hover, focus, motion, console errors.

# Environnement personnel
- Réponses en français ; code, identifiants et commits en anglais. Direct, sans remplissage. Dire ce qui n'a pas été vérifié.
- Cloud : conteneur neuf à chaque session ; ce qui n'est pas commité et poussé est perdu. PC local : Windows, PowerShell, 16 Go.
- Jamais annoncer un succès sans l'avoir vérifié par une commande. Rien supprimer sans sauvegarde. Sources officielles seulement.
- Ne jamais désactiver une protection. Aucun achat ni usage payant sans mon accord. Pas de service permanent (`graphify watch` interdit).

## Skills : quand les utiliser, dans chaque projet
Une méthode par phase ; tâche triviale : aucun skill. Ces règles priment sur les méta-skills qui poussent à tout invoquer.
| Situation | Skill ou commande |
|---|---|
| Besoin flou | `interview-me`, `idea-refine` |
| Cadrer, fixer la barre qualité | `/spec` (spec-driven-development), `/constraints` (constraint-driven-development) |
| Découper le travail | `/plan` (planning-and-task-breakdown) |
| Coder | `ponytail` (toujours actif), `/build` (incremental-implementation), `/test` (test-driven-development) dès qu'il y a de la logique |
| Bug | `debugging-and-error-recovery` |
| Code inconnu, plus de ~50 fichiers | `graphify update .` puis `graphify query`, `explain`, `path` ; skill `/graphify` pour docs, PDF, images |
| API, frontières de modules | `api-and-interface-design` |
| Front | design stack ci-dessus, `frontend-ui-engineering`, `browser-testing-with-devtools`, `/webperf` |
| Lib ou framework | `source-driven-development` (doc officielle d'abord) |
| Revue du diff | `/ponytail-review` |
| Avant merge | `/agent-skills:review` (code-review-and-quality), agent `code-reviewer` |
| Auth, entrées externes, secrets, fichiers | `security-and-hardening`, agent `security-auditor` |
| Lenteur | `performance-optimization`, agent `web-performance-auditor` |
| Tests manquants | agent `test-engineer` |
| Code trop compliqué | `/code-simplify` (code-simplification) |
| Décision risquée ou irréversible | `doubt-driven-development` |
| Git, CI, docs, migration, logs | `git-workflow-and-versioning`, `ci-cd-and-automation`, `documentation-and-adrs`, `deprecation-and-migration`, `observability-and-instrumentation` |
| Mise en prod | `/ship` (shipping-and-launch) |
| Dépôt entier, dette | `/ponytail-audit`, `/ponytail-debt` |
| Contexte qui dérive | `context-engineering` |
| Aide | `/ponytail-help`, `/ponytail-gain`, `using-agent-skills` |
Doublons (superpowers, engineering:*, caveman-review, `/code-review`, `/simplify`) : seulement si je les nomme.
Modèles : subagent `haiku` pour chercher et lire ; `opus` pour architecture, debug difficile, sécurité.

## Mémoire projet (chaque dépôt git)
- Source durable : `docs/memory/` dans le dépôt ; le `CLAUDE.md` du projet importe `@docs/memory/STATE.md`.
- `STATE.md` (réécrit, 60 lignes max) : Objectif, État actuel, Décisions clés (`D-001 : choix — raison`), Prochaines étapes, Questions ouvertes.
- `DECISIONS.md` (ajout seulement) : `## D-001 — titre`, date, statut, contexte, décision, alternatives écartées, conséquences. Remplacée : marquée, jamais effacée.
- `LOG.md` (ajout seulement, entrées datées) : changements importants, erreurs (cause, solution), commandes utiles, leçons.
- Absent dans un projet suivi sur plusieurs sessions : créer les trois fichiers et le `CLAUDE.md` du projet (but, stack, commandes vérifiés ; sinon `TODO`).
- Mettre à jour après : décision validée, fonctionnalité finie, bug non trivial résolu, fin de session productive, ou « mémorise ». Chercher avant d'ajouter. Jamais de secret.
- Cloud : commiter `docs/memory/` avec le travail et pousser sur la branche de la session, sinon la mémoire est perdue.
- Mémoire auto (`~/.claude/projects/`) : effacée à chaque session cloud ; rien d'important dedans.
- Subagents : ne modifient pas `docs/memory/` ; ils rapportent au fil principal.
EOF
fi
if [ -d Trade-Vault ]; then (cd Trade-Vault && bun install); fi
```
