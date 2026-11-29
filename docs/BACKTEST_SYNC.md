# Synchro des backtests — extension Chrome « TradeVault Backtest Sync »

Faire arriver dans TradeVault, sans saisie, les trades pris en backtest sur une
plateforme de rejeu (cible : **Alltra Optimizer**), dans un **compte de
backtest** séparé de la performance réelle.

## 0. État — à lire en premier

| Élément | État |
| --- | --- |
| Domaine, base, ingestion serveur, appairage, écran Réglages → Plateformes connectées | **Livré et testé** |
| **Un trade par ordre d'entrée** (moteur pur `executions.ts`) : fills partiels groupés, sorties liées puis FIFO, retournements séparés, doublons et désordre absorbés | **Livré**, tests unitaires des scénarios d'exécution |
| **Adaptateurs** Alltra, TradingView, générique : tableaux d'ordres lus par colonnes nommées, puis texte des notifications ; Strategy Tester ignoré | **Livré, NON vérifié sur les vraies plateformes** (aucun accès connecté ; le panneau le dit) |
| **Revue dans la page** (verre, racine fantôme) : qualité 1–5, plan oui / non, notes ; file ; hors ligne d'abord | **Livré**, E2E Chromium (`bun run ext:e2e`, 62 vérifications sur pages de TEST) |
| Panneau latéral : Overview (compte, synchro, plateformes), Journal, Calendar, réglages | **Livré**, mêmes tests E2E |
| Validation sur une VRAIE plateforme (Alltra, TradingView) | **Non faite** — à faire avec des pages réelles du propriétaire (§10) |

**Décision D-005 (2026-11-29, propriétaire)** : l'extension lit les sites de
backtest sans attendre de permission d'Alltra (remplace D-001). Risque connu et
accepté par le propriétaire : les conditions d'utilisation d'Alltra (§4, « no
automated tools (bots, scrapers, crawlers) without written permission »)
exposent le compte Alltra de l'utilisateur à une suspension. L'adaptateur
« Alltra » ne contient AUCUN sélecteur propre à Alltra : il applique la lecture
générique (colonnes nommées, texte) à son domaine — rien n'a été inspecté sur
le site réel.

## 1. Architecture

```
Page de la plateforme            Extension (MV3)                       TradeVault
─────────────────────            ───────────────                       ──────────
adaptateur (content script) ──▶  service worker                        POST /api/platforms/events
  « observation » d'une           ├ registre IndexedDB (ledger.ts)  ──▶  validateSnapshot
  position                        │   révision, cycle de vie             platform_ingest_position (SQL,
                                  ├ captures (captureVisibleTab)          une transaction par position)
                                  │   → file d'images                    → platform_positions (miroir)
                                  ├ synchro (sync.ts) : file, recul,     → trades (une ligne, à la clôture)
                                  │   arrêt sur 401                      → raw_ingest_events (fait brut)
                                  └ panneau latéral (popup.html)       POST /api/platforms/screenshot
                                      relecture, journal, réglages     GET /api/platforms/trades
                                                                       POST /api/platforms/review
tradevault.be ── pont (content script pairing.ts) ── code d'appairage ▶ POST /api/platforms/pair
```

| Couche | Fichiers |
| --- | --- |
| Contrat pur, partagé extension ↔ serveur | `src/modules/platforms/` (`types` ; `executions` : un trade par ordre d'entrée ; `snapshot` : validation ; `lifecycle` : événements et captures ; `toTrade` : trade clos → ligne de journal) |
| Serveur | `src/backend/platform-ingest.server.ts`, routes dans `src/server.ts` |
| Base | `supabase/migrations/20261129120000_backtest_platforms.sql`, `20261129150000_backtest_any_site.sql`, tests `tests/sql/platforms.sql` |
| Interface app | `src/app/features/settings/ConnectedPlatforms.tsx`, `src/app/store/platforms.ts`, lien `/journal?trade=` (`journal/deepLink.ts`) |
| Extension | `extension/src/` : `adapters/` (contrat, registre, `shared/columns.ts`), `content/` (`detector.ts`, `overlay.ts` : revue dans la page, `pairing.ts`), `detector/` (`parse`, `tracker`, `clock`, purs), `review/card.ts`, `storage/`, `synchronization/`, `screenshots/`, `popup/` (panneau) ; `tests/` (unitaires, `e2e/` avec pages de TEST `site.html`, `tv.html`) |

**Une position ouverte n'entre jamais dans `trades`.** Elle vit dans
`platform_positions` ; la ligne de journal naît à la clôture, une seule fois.
Aucun moteur, aucun cron, aucune statistique ne peut donc compter un trade
ouvert comme un break-even — par construction, sans filtre à ajouter partout.

## 2. Installation (développeur / bêta)

```bash
bun run ext:build        # extension/dist — « Charger l'extension non empaquetée »
bun run ext:zip          # extension/release/tradevault-backtest-sync-<version>.zip
bun run ext:build --dev  # build de dev : accepte aussi localhost:8080 / :4173
```

Chrome → `chrome://extensions` → Mode développeur → « Charger l'extension non
empaquetée » → `extension/dist`. L'extension n'est pas publiée sur le Chrome
Web Store.

## 3. Authentification

1. TradeVault (connecté) → Réglages → Plateformes connectées → choisir ou créer
   un compte de **backtest** → « Connecter l'extension ».
2. L'interface crée `platform_connections` sous RLS avec l'**empreinte**
   d'un code aléatoire de 256 bits (droit d'insertion limité aux colonnes
   `platform`, `account_id`, `pairing_code_hash` : le client ne choisit ni la
   date ni le jeton) et passe le code à l'extension par `window.postMessage`
   (pont `content/pairing.ts`, même fenêtre, même origine).
3. L'extension l'échange contre un jeton `tvx_…` (`POST /api/platforms/pair`) :
   10 minutes, usage unique, échange atomique.
4. Le jeton (empreinte SHA-256 seule en base) désigne UN utilisateur, UN compte,
   UNE plateforme. Valable 30 jours sans usage, prolongé à chaque synchro.
   Révocable : « Déconnecter » (Réglages ou fenêtre) supprime la ligne.

Le serveur d'ingestion utilise le rôle de service, comme un webhook : l'appelant
est une machine sans session Supabase. Toute écriture passe par les fonctions
SQL `platform_ingest_position` / `platform_attach_screenshot` (exécutables par
`service_role` seulement), qui revérifient la propriété du compte et du dossier
de captures. Aucune clé de service ne quitte le serveur.

## 4. Permissions de l'extension

À l'installation : `storage`, `alarms`, `activeTab`, `scripting`, `sidePanel` ; hôtes
`https://tradevault.be/*` et `https://www.tradevault.be/*`. Optionnel
(`optional_host_permissions: <all_urls>`) : demandé UNE fois, quand le trader
active son premier site (« Track trades on this site ») — c'est ce qui rend les
captures automatiques (D-006). Le détecteur ne tourne QUE sur les sites
activés. Vérifié au build (`scripts/manifest.ts`) et par
`extension/tests/manifest.test.ts`.

**Captures** — constat dans Chromium : une permission d'hôte ciblée ne suffit
PAS à `captureVisibleTab` (« Either the '<all_urls>' or 'activeTab' permission
is required »). D'où `<all_urls>` à l'activation : aucun clic par onglet.
Une installation qui ne l'a pas (site activé avec une version antérieure) le
voit dans Settings → « Allow automatic screenshots ».

## 4 bis. Adaptateurs et lecture de la page

1. Panneau → roue → « Track trades on this site » : Chrome demande l'accès
   (`<all_urls>`, une fois, pour les captures — §4) ; `detector.js` est
   enregistré pour ce site et démarre. Adaptateur choisi par le domaine
   (`adapters/registry.ts`) : `alltra.app` → Alltra, `tradingview.com` →
   TradingView, sinon générique. **Aucun n'est vérifié** (`verified: false`,
   affiché dans Overview).
2. Sources, de la plus sûre à la moins sûre :
   - **tableaux** d'ordres / d'exécutions lus par COLONNES NOMMÉES
     (`shared/columns.ts` : Symbol, Side, Type, Qty, Filled Qty, Avg Fill
     Price, Status, Time, Order ID, Fill ID, Parent ID, P&L, Commission —
     synonymes FR/EN) : identité d'ordre et de fill, cumul exécuté et prix
     moyen là où la plateforme les met ;
   - **texte** des notifications (`detector/parse.ts`) : statut, sens,
     quantité, instrument, prix, P&L, identifiants « Order #… » / « fill id … »,
     « to close » ; EN / FR / ES / DE.
   - Tableaux de **résultats de stratégie** (Trade #, Signal, Drawdown…) :
     jamais lus — des simulations, pas des fills (toutes les plateformes).
   - Pas d'état interne des applications (MAIN world) ni d'OCR : non
     disponibles sans inspection des vraies plateformes.
3. Ce qui était affiché au chargement est de l'histoire, jamais rejoué.
   `MutationObserver` regroupé par image, aucun sondage. Lu PARTOUT où la
   plateforme peut afficher ses ordres : la page, ses iframes du même site
   (about:blank, blob, srcdoc compris — `allFrames`, `matchOriginAsFallback`)
   et les Shadow DOM OUVERTS. Restent invisibles : une iframe d'un AUTRE
   domaine, un Shadow DOM fermé, un texte dessiné dans un canvas.
   Vocabulaire des plateformes de rejeu : « Position opened » / « Entered
   long » = entrée exécutée ; « Position closed @ prix » = sortie de toute la
   position.
4. **Horloge du rejeu** : « Pick replay clock » puis un clic sur la date du
   site (`detector/clock.ts`, fuseau réglable). Sinon l'heure du tableau, sinon
   l'heure réelle (provenance `unknown`).
5. Santé remontée au panneau, cadre par cadre : tableaux reconnus /
   ignorés, événements lus, horloge lisible, sorties orphelines, et « What
   the page shows » — les derniers textes VUS mais non reconnus, à copier :
   c'est ce qu'il faut pour régler la lecture d'une plateforme réelle.

Plateforme d'un trade = nom d'hôte du site ; connexion = `web`.

## 4 ter. Revue dans la page, panneau latéral

- **Revue dans la page** (`content/overlay.ts`) : un panneau de verre compact
  en bas à droite, dans une racine fantôme (`closed` en production ; le style
  de la plateforme ne l'atteint pas, la page ne lit pas ce qu'on y écrit). Il
  apparaît quand un trade est ENTIÈREMENT clos, après la capture de sortie ;
  ne prend jamais le focus (les raccourcis de trading restent à la
  plateforme) ; se masque le temps de chaque capture. Il montre instrument,
  sens, quantité, entrée / sortie (prix, heures), P&L net, risque et R (ou
  « Risk unknown »), un écart entre sources s'il y en a, les deux captures
  (agrandissables, dessinées dans un canvas : aucune CSP `img-src`). Le trader
  donne **trois réponses** : qualité 1–5, plan respecté oui / non, notes
  (facultatives) → « Validate trade ». Plusieurs trades clos : une file
  (« 1 of 3 »), la carte en cours et son brouillon ne sont jamais écrasés
  (tant que la page n'est pas rechargée). Fermer (×) : le trade reste « à
  valider » dans le panneau. Réduire : une pastille.
- **Hors ligne d'abord** : la revue est gardée dans IndexedDB
  (`reviews`), envoyée par identité de POSITION (elle peut précéder
  l'écriture du trade : 409 `trade_not_ready`, nouvel essai). Relue entre-temps
  dans TradeVault : 409 `conflict`, la version de TradeVault fait foi.
- **Panneau** (icône) : *Overview* (compte au choix — D-007 —, synchro :
  en attente / en échec / à valider, dernière synchro ; plateformes suivies,
  adaptateur, vérifié ou non, santé), *Journal* (trades ouverts locaux, clos
  pas encore synchronisés, puis TradeVault ; état de revue de chacun ; un clic
  ouvre le trade : preuves, chiffres, revue modifiable, « Open in
  TradeVault », suppression d'un backtest), *Calendar* (mêmes sommes que
  l'app, trades hors ligne compris), roue : site suivi, fuseau, horloge,
  captures, synchro, « Retry », diagnostics.
- **Open in TradeVault** : `/journal?account=<compte>&trade=<id>` ouvre CE
  trade dans le `TradeModal` de l'app.
- **Serveur** : `GET /api/platforms/trades` (`?id=`, `?month=`),
  `GET /api/platforms/accounts`, `POST /api/platforms/account`,
  `POST /api/platforms/review` (position OU trade ; seuls les champs fournis
  sont écrits : la fenêtre n'envoie jamais setup ni erreurs),
  `POST /api/platforms/delete` (ligne et captures ; la position reste close au
  miroir, jamais ressuscitée). Même jeton `tvx_`.
- Le `TradeModal` complet n'est pas intégré au panneau : l'app refuse
  d'être affichée dans un cadre (protection anti-clickjacking, gardée).

## 5. Un trade par ordre d'entrée

Moteur pur et déterministe (`modules/platforms/executions.ts`), recalculé
depuis le journal complet des exécutions du site (trié par instant puis ordre
d'observation) :

| Règle | Effet |
| --- | --- |
| Fills d'un même ordre (même identité d'ordre) | UN trade ; quantité et prix moyen de l'ordre |
| Nouvel ordre d'entrée, même instrument, même sens | un AUTRE trade, indépendant |
| Sortie | d'abord le trade que la plateforme désigne (`closesOrderId`), sinon FIFO ; peut fermer plusieurs trades ; plusieurs sorties par trade ; aucune quantité allouée deux fois |
| Surplus d'une sortie | retournement : nouveau trade inverse, jamais mêlé |
| Sortie sans trade ouvert que la plateforme dit « de clôture » | gardée, comptée (`unmatched`), jamais jetée |
| Même fill reçu deux fois / dans le désordre | compté une fois / même résultat |
| Ordre identifié affichant un cumul (« Filled 3 », prix moyen) | le nouveau fill est la différence ; prix exact déduit du prix moyen |
| Fills partiels sans identifiant (texte) | regroupés par instrument + sens sur 60 s ; « filled N » après des partiels = total de l'ordre (heuristique dite) |
| Stop / objectif | lié par la plateforme → ce trade ; posé dans les 10 s d'une entrée → ce trade (bracket) ; sinon → tous les trades ouverts de l'instrument ; le premier = INITIAL |
| P&L annoncé | appliqué seulement au SEUL trade clos par la sortie concernée ; sinon calculé des fills ; un désaccord est gardé (`discrepancies`) |

Chaque trade est un relevé `model: entry_order` (identité = ordre d'entrée,
séance figée à sa première entrée), avec la provenance de chaque champ
(`native`, `dom`, `ocr`, `calculated`, `unknown`) gardée dans le fait brut.
Événements de cycle de vie : `modules/platforms/lifecycle.ts` (révision posée
par l'extension ; le serveur refuse toute révision inférieure ou égale).
Identité au journal : `external_id = <site>:<séance>:<trade>`.

## 6. Correspondance des champs (formulaire `TradeModal`)

| Champ TradeVault | Source | Règle |
| --- | --- | --- |
| Symbole, sens | instrument, sens de la position | — |
| Date, heure d'entrée / sortie | 1re exécution / dernière | date de MARCHÉ dans le fuseau de la plateforme ; instants UTC dans `entry_at`/`exit_at` |
| Prix d'entrée / sortie | exécutions | moyennes pondérées |
| Quantité | exécutions | taille maximale atteinte |
| P&L | P&L net affiché | sinon brut − frais ; sinon brut des exécutions × valeur du point ; frais inconnus → `fees` NULL |
| Frais | frais simulés | — |
| Risque | stop INITIAL | `|entrée moyenne de l'ORDRE − stop initial| × contrats de l'ordre × valeur du point` (`model: entry_order`) ; stop du mauvais côté ou absent → inconnu, jamais demandé au trader |
| R | P&L / risque | mesuré seulement une fois le trade relu (`domain/trade.measuredR`) |
| Stop / objectif initial et courant | niveaux | colonnes `initial_*` / `current_*` ; l'initial connu n'est jamais écrasé |
| MAE / MFE | valeurs de la plateforme | en $ |
| Slippage | — | inconnu (un backtest simulé n'en donne pas) |
| Qualité du setup, plan respecté, notes | **le trader**, dans la revue | les trois seules réponses demandées ; plan → `trade_reflection` |
| Stratégie, confluences, erreurs, confiance, émotion | non disponibles | jamais inventés : valeurs de compatibilité ; l'app les gère (« Open in TradeVault ») |
| Captures | extension | entrée et sortie (≤ 3 au formulaire) |

Provenance : `source = backtest`, `platform = <nom d'hôte du site>`,
`risk_source = platform_stop`, `broker` vide. Contrainte en base : une
plateforme implique `source = backtest`.

## 7. Captures

- Prises dans le service worker à l'événement, AVANT toute écriture : la
  première entrée d'un trade, puis sa clôture complète — avant d'afficher la
  revue. La revue de la page se masque le temps de la capture.
- `captureVisibleTab` photographie la PAGE (sans l'interface du navigateur) de
  l'onglet actif d'une fenêtre : exigé — l'onglet de l'événement est l'onglet
  actif de SA fenêtre, fenêtre non réduite (le focus n'est plus exigé).
  Image uniforme (fenêtre masquée, rendu suspendu) refusée. Jamais l'image
  d'un autre onglet : sinon AUCUNE image, et la raison est gardée et affichée
  (« Not captured: the platform tab was not visible »).
- Une capture par événement et par onglet : une sortie qui ferme deux trades
  attache la MÊME image aux deux.
- JPEG ≤ 1920 px, ≤ 1,5 Mo, horodatée à l'événement, envoyée après l'accusé
  de la position, chemin `<uid>/platforms/<empreinte>-entry|exit.jpg` (bucket
  `trade-screenshots`). Gardée localement jusqu'à l'accusé, puis encore
  (40 dernières, 3 jours) pour la revue ; refusée (413 / 415) : gardée, en
  attente de « Retry ».

## 8. Reprise sur erreur

- File durable (IndexedDB) : trades, captures, revues — survit au
  redémarrage du service worker, du navigateur, au rechargement de la page.
- **Aucun abandon** : recul 30 s → 30 min plafonné, `retry-after` respecté ;
  réessais au démarrage, à chaque événement, à l'alarme. Seul un refus net
  (relevé invalide, image refusée, revue 400) attend « Retry ».
- 401 : arrêt complet, « Reconnecter » ; le réappairage relance la file.
- Limite mensuelle de l'offre (`PLAN_LIMIT_TRADES`) : le miroir reste à jour,
  le trade attend (statut `plan_limit`).
- Trade supprimé (app ou extension) : jamais ressuscité (`finalized_at`).

## 9. Dépannage

| Symptôme | Cause / geste |
| --- | --- |
| « Extension non détectée » | extension absente ou désactivée ; recharger la page après l'installation |
| « Le code a expiré » | plus de 10 min ou déjà utilisé : relancer « Connecter » |
| Captures « permission » | Settings → « Allow automatic screenshots » |
| Capture « onglet masqué » | l'onglet du graphique n'était pas au premier plan au moment de l'exécution |
| Pas de revue dans la page | le trade n'est pas entièrement clos, ou la revue a été fermée (×) : le panneau → Journal la montre « To validate » |
| Pas de bouton « Track trades on this site » | versions ≤ 0.6.1 : sans accès accordé, Chrome masque l'adresse de l'onglet à l'extension, qui ne reconnaissait pas le site. Corrigé en 0.6.2 : le bouton s'affiche sur tout onglet web, l'accès est demandé d'abord, le site identifié ensuite |
| Rien n'arrive | Overview → la plateforme : « Not reading yet » = recharger l'onglet une fois ; « Reading… 0 event » = la page affiche ses ordres autrement → ouvrir « What the page shows », copier, envoyer ; rien du tout = iframe d'un autre domaine ou texte dessiné (canvas) |
| Trade daté d'aujourd'hui | horloge du rejeu non désignée (« Pick replay clock ») |
| Écran « non disponible » | migration `backtest_platforms` pas encore appliquée |

## 10. Limites connues

- **Aucune vraie plateforme vérifiée.** Les adaptateurs Alltra et
  TradingView appliquent la lecture par colonnes et par texte à leur domaine ;
  rien n'a été inspecté sur les sites réels (comptes connectés indisponibles
  depuis l'environnement de développement). Pour les rendre fiables : des
  pages réelles enregistrées par le propriétaire (Ctrl+S sur l'historique des
  ordres, une notification d'exécution, l'horloge du rejeu) → fixtures → tests.
- TradingView : seules des EXÉCUTIONS (Paper Trading, Bar Replay) font des
  trades ; le Strategy Tester est ignoré. L'unité de temps du graphique n'est
  pas lue (inconnue).
- Sans identifiant d'ordre ni de fill (texte libre) : deux exécutions au texte
  identique à moins de 20 s se confondent ; les fills partiels sont regroupés
  par heuristique (§5).
- Sans valeur du point connue (forex, CFD, contrat absent de
  `domain/futuresContracts`) ET sans P&L affiché, le trade reste au miroir,
  pas au journal (`pnl_unknown`).
- Capture : l'onglet du graphique doit être l'onglet actif de sa fenêtre à
  l'exécution ; sinon pas d'image (dit). Pas d'OCR.
- Brouillon de revue : perdu si la page est rechargée avant validation.
- Compte choisi = n'importe lequel (D-007) : des trades de backtest envoyés
  dans un compte réel ou prop entrent dans ses statistiques. Le jeton
  d'extension lit les trades du compte choisi ; il n'écrit (revue,
  suppression) que des trades `source = backtest`.
- Panneau et revue en anglais seulement.
- CGU d'Alltra : voir §0 (D-005).

## 11. Demande d'autorisation à Alltra (modèle — facultative depuis D-005)

> Subject: Written permission request — read-only browser extension for Alltra Optimizer users
>
> Hello Alltra team,
>
> TradeVault (tradevault.be) is a trading journal. Some of our users backtest
> with Alltra Optimizer and would like their backtest trades to appear in their
> TradeVault journal without retyping them.
>
> Section 4 of your Terms of Service requires written permission for automated
> tools, so we are asking before building anything. What we propose:
> - a browser extension the user installs and enables themselves, active only on
>   their own Optimizer tab while they are logged in;
> - read-only: it would read the user's own trades as displayed (instrument,
>   side, executions, stop/target, P&L, MAE/MFE) and never place, modify or
>   delete anything, nor call your APIs on its own;
> - no scraping of market data, no crawling, no load beyond what the user's page
>   already does;
> - clearly labelled as a TradeVault product, not affiliated with Alltra.
>
> If you would rather offer an export or an official API, we would happily use
> that instead. Could you tell us whether this is acceptable, and on what terms?
>
> Thank you,
> [name], TradeVault
