# Synchro des backtests — extension Chrome « TradeVault Backtest Sync »

Faire arriver dans TradeVault, sans saisie, les trades pris en backtest sur une
plateforme de rejeu (cible : **Alltra Optimizer**), dans un **compte de
backtest** séparé de la performance réelle.

## 0. État — à lire en premier

| Élément | État |
| --- | --- |
| Domaine, base, ingestion serveur, appairage, extension MV3 (registre, synchro, captures, fenêtre), écran Réglages → Plateformes connectées | **Livré et testé** |
| **Détecteur générique** : tout site de backtest que le trader active (notifications et lignes d'ordres lues en texte, horloge du rejeu désignable) | **Livré**, testé sur des pages de test dans Chromium (`bun run ext:e2e`) |
| **Fenêtre de validation** ouverte seule à chaque trade clos (2 captures, risque, entrée, sortie, R ; plan, qualité /5, note), panneau latéral (Review / Journal / Settings), lien vers le trade dans l'app (§4 ter) | **Livré**, mêmes tests E2E (44 vérifications) |
| Validation sur une VRAIE plateforme (Alltra, TradingView, FX Replay…) | **Non faite** — pas d'accès connecté depuis l'environnement de développement |

**Décision D-005 (2026-11-29, propriétaire)** : l'extension lit les sites de
backtest sans attendre de permission d'Alltra (remplace D-001). Risque connu et
accepté par le propriétaire : les conditions d'utilisation d'Alltra (§4, « no
automated tools (bots, scrapers, crawlers) without written permission »)
exposent le compte Alltra de l'utilisateur à une suspension. Le détecteur ne
contient aucun code propre à Alltra ni à une autre plateforme.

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
| Contrat pur, partagé extension ↔ serveur | `src/modules/platforms/` (`types`, `snapshot` : validation et grandeurs déduites des exécutions, `lifecycle` : événements et captures, `toTrade` : position close → ligne de journal) |
| Serveur | `src/backend/platform-ingest.server.ts`, routes dans `src/server.ts` |
| Base | `supabase/migrations/20261129120000_backtest_platforms.sql`, tests `tests/sql/platforms.sql` |
| Interface | `src/app/features/settings/ConnectedPlatforms.tsx`, `src/app/store/platforms.ts` |
| Extension | `extension/` (`src/background`, `src/content` — `detector.ts` générique et `pairing.ts`, `src/detector` — `parse.ts`, `tracker.ts`, `clock.ts`, purs, `src/storage`, `src/synchronization`, `src/screenshots`, `src/popup`, `scripts/`, `tests/`) |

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

## 4 bis. Détecteur générique (tout site de backtest)

1. Dans l'onglet du site, le panneau de l'extension → Settings → « Track trades
   on this site » : Chrome demande l'accès (`<all_urls>`, une fois, pour les captures — §4) ;
   le content script `detector.js` est enregistré pour ce site et démarre.
2. Il observe les nœuds AJOUTÉS à la page (`MutationObserver`, regroupé par
   image, 60 candidats et 300 caractères au plus) : notifications et nouvelles
   lignes d'ordres. Ce qui était déjà affiché au chargement n'est jamais rejoué.
3. `detector/parse.ts` lit le texte : statut (placé, en attente, exécuté,
   partiellement exécuté, refusé, annulé, clôturé), sens, quantité,
   instrument (contrats connus, forex), prix, type (stop / objectif / limite),
   P&L annoncé ; anglais, français, espagnol, allemand ; nombres à l'anglaise
   et à la française. Un texte sans statut ET sens ou instrument n'est pas un
   ordre.
4. Le service worker tient l'état par site (`detector/tracker.ts`, durable) :
   exécutions → position plate → plate ; même sens = ajout, sens inverse =
   sortie, sortie plus grande = clôture + retournement ; un stop / objectif en
   attente côté sortie devient le niveau de la position (le premier = INITIAL) ;
   un bracket lu avant l'exécution s'y rattache (10 s) ; un P&L annoncé après la
   clôture la complète. Les événements d'un site sont traités l'un après l'autre.
5. **Horloge du rejeu** : « Pick replay clock », puis un clic sur la date
   affichée par le site. `detector/clock.ts` la lit dans le fuseau du site
   (réglable). Sans elle, un trade est daté du jour réel.
6. Chaque ordre (y compris refusé, annulé, en attente) apparaît dans l'activité
   du panneau ; seules les exécutions construisent des trades.

Plateforme d'un trade = nom d'hôte du site (`platform = app.example.com`) ;
connexion de l'extension = `web` (migration `20261129150000_backtest_any_site`).
TradingView : même chemin (activer `tradingview.com`), rien de spécifique — non
vérifié sur le vrai site (§0).

## 4 ter. Panneau latéral, confirmation, contrôle du plan

- **Fenêtre de validation** : dès que le trade clos est au journal ET ses
  captures envoyées, le service worker ouvre une petite fenêtre
  (`popup.html?trade=<id>`) à droite du navigateur, SANS prendre le focus (la
  fenêtre du graphique reste au premier plan : la capture du trade suivant
  n'est pas perdue). Elle montre « Logged in your journal », le sens, le P&L,
  le R, le risque, l'heure d'entrée et de sortie, les captures avant / après ;
  le trader répond « Plan respected? » (yes / partly / no + raison : mêmes
  valeurs que la réflexion de l'app, dans `trade_reflection`), qualité /5
  (`setup_quality`), note facultative, puis **Validate**. Stop non lu sur la
  page : un champ « Risk ($) » apparaît, le R suit (`risk_source = user`).
  Après validation : le trade suivant à valider, sinon la fenêtre se ferme.
  Un trade qui se clôt pendant que le trader écrit dans la fenêtre ne la
  remplace pas ; sinon elle laisse place au dernier trade clos.
- **Panneau = mini TradeVault** (`side_panel` → même page, ouvert par
  l'icône) :
  - **Account** : le compte où arrivent les trades, n'importe lequel des
    comptes du trader (D-007) ; le changer bascule la connexion
    (`POST /api/platforms/account`) et recharge journal et calendrier. Les
    trades déjà enregistrés ne bougent pas.
  - **Journal** : les 50 derniers trades ENREGISTRÉS du compte (tous, pas
    seulement ceux de l'extension), net, heures, statut du plan ; « To
    validate » sur ceux de l'extension pas encore validés. Un clic ouvre le
    trade : captures, risque, entrée, sortie, R ; formulaire de validation
    pour un trade de l'extension, « Open in TradeVault » pour tous.
  - **Calendar** : le mois du dernier trade, mêmes sommes que le calendrier
    de l'app (grille `monthGrid`, `isBreakEven`, P&L additionné par date de
    marché) : net et nombre de trades par case, total du mois, jours verts.
    Un clic sur une case filtre le journal sur ce jour.
  - **Confirmation visuelle** : un trade qui arrive pendant que le panneau
    est ouvert marque sa ligne ET sa case (liseré menthe 4 s, entrée en
    fondu une seule fois) ; le calendrier saute sur son mois.
  - **Réglages** (roue) : site suivi, captures ; « Advanced » replié :
    fuseau du graphique, horloge du rejeu, synchro, déconnexion.
- **Open in TradeVault** : `/journal?account=<compte>&trade=<id>` ouvre CE
  trade dans le `TradeModal` de l'app (compte basculé, un des siens
  seulement — `readTradeLink`, `App.tsx`), pour le setup, les erreurs, le reste.
- **Serveur** : `GET /api/platforms/trades` (trades du compte de la
  connexion : 50 derniers par ordre d'enregistrement, un seul par `?id=`, ou
  un mois par `?month=YYYY-MM` sans signature d'images ; URL signées 1 h,
  réflexion jointe), `GET /api/platforms/accounts` (comptes du trader),
  `POST /api/platforms/account` (un des SIENS seulement, UUID vérifié) et
  `POST /api/platforms/review` (validation stricte, risque saisi ≤ 10 M$, R
  calculé sur le P&L ENREGISTRÉ ; écriture limitée au trader, au compte de la
  connexion et à `source = backtest`). Même jeton `tvx_`.
- Dans l'app, un backtest qui arrive avec `review_pending` bascule sur son
  compte et ouvre le `TradeModal` (8 s après l'insertion, pour laisser la
  capture de sortie arriver).
- Le `TradeModal` complet n'est pas intégré à la fenêtre : l'app refuse
  d'être affichée dans un cadre (protection anti-clickjacking, gardée).

## 5. Cycle de vie d'une position

Pur et rejouable (`modules/platforms/lifecycle.ts`). Révision posée par
l'extension à chaque changement observé ; le serveur refuse toute révision
inférieure ou égale à la sienne.

| Événement | Quand |
| --- | --- |
| `detected` + `opened` | première vue, position ouverte |
| `detected` + `closed` | première vue, déjà close (reprise après coupure) — pas de capture |
| `scaled_in` / `partially_closed` | ajout / sortie partielle, MÊME position |
| `stops_updated` | stop ou objectif COURANT déplacé (l'initial ne bouge plus) |
| `closed` | retour à plat → la ligne de journal est écrite |
| `edited` | trade clos corrigé sur la plateforme → seule l'exécution est réécrite |
| `deleted` | absent de la liste complète de sa séance → miroir marqué, journal intact |
| `reversed` | clôture et ouverture inverse au même instant, même séance |

Phases affichées dans la fenêtre : position `DETECTED · OPEN · PARTIALLY_CLOSED
· UPDATED · CLOSED`, synchro `SYNC_PENDING · SYNCED · ERROR`.

Identité : `(séance, identifiant de trade)` côté plateforme ; au journal
`external_id = alltra_optimizer:<séance>:<trade>` (unique par utilisateur). Une
position qui repasse à zéro est terminée : l'adaptateur découpe un retournement
en deux positions (la validation refuse sinon).

## 6. Correspondance des champs (formulaire `TradeModal`)

| Champ TradeVault | Source | Règle |
| --- | --- | --- |
| Symbole, sens | instrument, sens de la position | — |
| Date, heure d'entrée / sortie | 1re exécution / dernière | date de MARCHÉ dans le fuseau de la plateforme ; instants UTC dans `entry_at`/`exit_at` |
| Prix d'entrée / sortie | exécutions | moyennes pondérées |
| Quantité | exécutions | taille maximale atteinte |
| P&L | P&L net affiché | sinon brut − frais ; sinon brut des exécutions × valeur du point ; frais inconnus → `fees` NULL |
| Frais | frais simulés | — |
| Risque | stop INITIAL | `|1re entrée − stop initial| × contrats de la 1re entrée × valeur du point` ; stop du mauvais côté ou absent → inconnu |
| R | P&L / risque | mesuré seulement une fois le trade relu (`domain/trade.measuredR`) |
| Stop / objectif initial et courant | niveaux | colonnes `initial_*` / `current_*` ; l'initial connu n'est jamais écrasé |
| MAE / MFE | valeurs de la plateforme | en $ |
| Slippage | — | inconnu (un backtest simulé n'en donne pas) |
| Stratégie, confluences, erreurs, qualité, confiance, émotion, raisonnement, plan, réflexion, notes | **non disponibles** | jamais inventés : valeurs de compatibilité + `review_pending` → le formulaire s'ouvre pour que le trader les renseigne |
| Captures | extension | entrée et sortie (≤ 3 au formulaire) |

Provenance : `source = backtest`, `platform = <nom d'hôte du site>`,
`risk_source = platform_stop`, `broker` vide. Contrainte en base : une
plateforme implique `source = backtest`.

## 7. Captures

Déclenchées dans le service worker à l'événement, AVANT toute écriture :
seulement si l'onglet est actif dans une fenêtre au premier plan et si l'horloge
du rejeu est à moins d'une minute rejouée de l'exécution
(`CAPTURE_MAX_REPLAY_DRIFT_MS`). Sinon : aucune capture, l'événement le dit
(« onglet masqué », « permission »). JPEG ≤ 1920 px, ≤ 1,5 Mo, envoyé après
l'accusé de la position, chemin déterministe
`<uid>/platforms/<empreinte>-entry|exit.jpg` dans le bucket
`trade-screenshots` (URL signées existantes). Une capture ratée ne bloque jamais
le trade.

## 8. Reprise sur erreur

- File durable (IndexedDB) : survit au redémarrage du service worker, du
  navigateur, au rechargement de la page.
- Recul 30 s → 30 min, `retry-after` respecté (le serveur limite à 30
  requêtes/min/IP), abandon après 8 essais (« Réessayer » relance).
- 401 : arrêt complet, « Reconnecter » ; le réappairage relance la file.
- Limite mensuelle de l'offre (`PLAN_LIMIT_TRADES`) : le miroir reste à jour,
  le trade attend (statut `plan_limit`).
- Trade supprimé du journal par le trader : jamais ressuscité (`finalized_at`).

## 9. Dépannage

| Symptôme | Cause / geste |
| --- | --- |
| « Extension non détectée » | extension absente ou désactivée ; recharger la page après l'installation |
| « Le code a expiré » | plus de 10 min ou déjà utilisé : relancer « Connecter » |
| Captures « permission » | Settings → « Allow automatic screenshots » |
| Capture « onglet masqué » | l'onglet du graphique n'était pas au premier plan au moment de l'exécution |
| Pas de fenêtre de validation | l'ouverture de fenêtres est bloquée, ou le trade n'est pas encore au journal (voir l'activité) ; le panneau → Review le montre aussi |
| Rien n'arrive | site non activé ; ou la plateforme n'affiche pas ses exécutions en texte — vérifier l'activité (panneau → Settings) |
| Trade daté d'aujourd'hui | horloge du rejeu non désignée (« Pick replay clock ») |
| Écran « non disponible » | migration `backtest_platforms` pas encore appliquée |

## 10. Limites connues

- Détection par le TEXTE affiché : une plateforme qui ne montre ni
  notification d'exécution ni ligne d'ordre lisible n'enregistre rien ; un
  libellé exotique peut échapper au parseur. Aucune vraie plateforme n'a encore
  été vérifiée (§0).
- Deux exécutions au texte identique à moins de 20 s (même sens, même
  quantité, même prix, sans heure ni identifiant) se confondent.
- Sans valeur du point connue (forex, CFD, contrat absent de
  `domain/futuresContracts`) ET sans P&L affiché, le trade reste au miroir,
  pas au journal (`pnl_unknown`).
- Sans horloge du rejeu désignée, le trade est daté du jour réel.
- Compte choisi = n'importe lequel (D-007) : des trades de backtest envoyés
  dans un compte réel ou prop entrent dans ses statistiques.
- Le compte de backtest compte dans la limite de comptes de l'offre gratuite
  (1 compte) et les trades dans sa limite mensuelle.
- Panneau et fenêtre de l'extension en anglais seulement.
- « Plan respected » reste oui / en partie / non (comme l'app) ; la note /5 est
  la qualité. Une note de plan sur 5 demanderait une colonne en base.
- CGU d'Alltra : voir §0 (D-005).

### Écrire l'adaptateur (après permission écrite)

1. Ajouter l'origine (`https://alltra.app/*`) au manifeste (hôte + content
   script `alltra.js`) et à `ADAPTERS` (`extension/src/shared/config.ts`).
2. Le content script observe la page de façon ciblée (pas de sondage du DOM
   entier) et envoie `{ type: "observation", observation }` au service worker
   pour chaque position (contrat `PositionSnapshot` sans `revision`), plus
   `{ type: "session_listing" }` quand la liste complète d'une séance est
   visible.
3. Capturer de vraies pages (positions ouvertes, partielles, closes, éditées,
   supprimées) en fixtures et les tester ; valider à la main sur Alltra.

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
