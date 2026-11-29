# Synchro des backtests — extension Chrome « TradeVault Backtest Sync »

Faire arriver dans TradeVault, sans saisie, les trades pris en backtest sur une
plateforme de rejeu (cible : **Alltra Optimizer**), dans un **compte de
backtest** séparé de la performance réelle.

## 0. État — à lire en premier

| Élément | État |
| --- | --- |
| Domaine, base, ingestion serveur, appairage, extension MV3 (registre, synchro, captures, fenêtre), écran Réglages → Plateformes connectées | **Livré et testé** |
| **Adaptateur Alltra Optimizer** (le code qui lit la page Optimizer) | **Non livré, volontairement** |
| Test de bout en bout sur Alltra réel | **Non fait** (pas d'adaptateur, pas d'accès à l'Optimizer connecté) |

**Pourquoi pas d'adaptateur.** Les conditions d'utilisation d'Alltra
(§4 « Permitted Use », mise à jour du 17 mars 2026) interdisent :
« Copy, distribute, or reverse-engineer any part of the Services » et « Use
automated tools (bots, scrapers, crawlers) without written permission ». Lire
les trades dans la page Optimizer (DOM ou appels réseau internes) tombe dans ces
deux clauses ; Alltra édite aussi son propre journal (concurrent). Décision du
propriétaire du produit (2026-11-29) : construire tout ce qui ne dépend pas
d'Alltra, et n'écrire l'adaptateur qu'avec une **permission écrite** d'Alltra
(modèle de demande au §11). Aucun accès à `alltra.app` n'est demandé par le
manifeste ; le registre `ADAPTERS` est vide.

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
                                  └ fenêtre (popup)                    POST /api/platforms/screenshot
tradevault.be ── pont (content script pairing.ts) ── code d'appairage ▶ POST /api/platforms/pair
```

| Couche | Fichiers |
| --- | --- |
| Contrat pur, partagé extension ↔ serveur | `src/modules/platforms/` (`types`, `snapshot` : validation et grandeurs déduites des exécutions, `lifecycle` : événements et captures, `toTrade` : position close → ligne de journal) |
| Serveur | `src/backend/platform-ingest.server.ts`, routes dans `src/server.ts` |
| Base | `supabase/migrations/20261129120000_backtest_platforms.sql`, tests `tests/sql/platforms.sql` |
| Interface | `src/app/features/settings/ConnectedPlatforms.tsx`, `src/app/store/platforms.ts` |
| Extension | `extension/` (`src/background`, `src/content`, `src/storage`, `src/synchronization`, `src/screenshots`, `src/popup`, `scripts/`, `tests/`) |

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

`storage`, `alarms`, `activeTab` ; hôtes `https://tradevault.be/*` et
`https://www.tradevault.be/*`. Rien d'autre (vérifié au build par
`scripts/manifest.ts`, et par `extension/tests/manifest.test.ts`).

**Captures et `activeTab`** — constat dans Chromium (test de pipeline) : une
permission d'hôte ciblée ne suffit PAS à `captureVisibleTab`
(« Either the '<all_urls>' or 'activeTab' permission is required »). Plutôt que
`<all_urls>` (accès à tous les sites), l'extension demande `activeTab` : un
clic sur son icône — ou `Alt+Shift+K` — dans l'onglet de backtest autorise les
captures automatiques de cet onglet jusqu'à ce qu'il change de page. Ce geste
n'a pas pu être automatisé dans le test (Chrome ne le permet pas) : **à vérifier
à la main** quand l'adaptateur existera.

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

Provenance : `source = backtest`, `platform = alltra_optimizer`,
`risk_source = platform_stop`, `broker` vide. Contrainte en base : une
plateforme implique `source = backtest`.

## 7. Captures

Déclenchées dans le service worker à l'événement, AVANT toute écriture :
seulement si l'onglet est actif dans une fenêtre au premier plan et si l'horloge
du rejeu est à moins d'une minute rejouée de l'exécution
(`CAPTURE_MAX_REPLAY_DRIFT_MS`). Sinon : aucune capture, l'événement le dit
(« onglet masqué », « permission »). JPEG ≤ 1920 px, ≤ 1,5 Mo, envoyé après
l'accusé de la position, chemin déterministe
`<uid>/platforms/alltra_optimizer/<empreinte>-entry|exit.jpg` dans le bucket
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
| Captures « permission » | cliquer l'icône (ou `Alt+Shift+K`) dans l'onglet de backtest |
| Rien n'arrive | adaptateur Alltra non livré (§0) |
| Écran « non disponible » | migration `backtest_platforms` pas encore appliquée |

## 10. Limites connues

- Pas d'adaptateur Alltra (§0) : en l'état, aucun trade Alltra n'est lu.
- Le compte de backtest compte dans la limite de comptes de l'offre gratuite
  (1 compte) et les trades dans sa limite mensuelle : un utilisateur gratuit
  doit passer à l'offre payante pour synchroniser des backtests.
- Fenêtre de l'extension en anglais seulement.
- `activeTab` exige un geste par onglet (§4).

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

## 11. Demande d'autorisation à Alltra (modèle)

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
