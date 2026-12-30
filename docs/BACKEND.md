# Backend — frontière serveur

Il n'y a pas d'API REST séparée : le serveur, ce sont des **server functions**
TanStack (`createServerFn`) appelées comme des fonctions typées, plus quelques
**endpoints HTTP bruts** dans `src/server.ts` (webhooks, crons, facturation,
administration). Schéma de données : [`DATABASE.md`](DATABASE.md). Chaîne IA :
[`AI.md`](AI.md).

**Invariant** : les secrets (clés LLM, Stripe, Coinbase, Resend, ElevenLabs,
VAPID privée, service role Supabase) ne quittent jamais `src/backend/`. Ils se
lisent via `process.env` dans des modules jamais inclus dans le bundle client.

## 1. Conventions

| Fichier | Rôle | Importable par l'UI ? |
| --- | --- | --- |
| `*.functions.ts` | Server functions exposées à l'UI | Oui (exécution serveur) |
| `*.server.ts` | Helpers internes : paiement, e-mails, crons, crypto push, rate-limit | Non |
| `require-pro.ts`, `require-admin.ts`, `admin-access.ts` | Gardes d'accès composées dans les server functions | Non |
| `ai-payload.ts`, `cron-batch.ts`, `ai-tools/` | Briques partagées côté serveur | Non |

Le paquet Next `server-only` est interdit par ESLint : la convention est le
suffixe `*.server.ts`.

## 2. Server functions

| Fonction | Fichier | Rôle |
| --- | --- | --- |
| `askCoach` | `coach.functions.ts` | Jarvis (seul endpoint IA en production) |
| `brokerCapabilities`, `startTradovateOAuth`, `completeTradovateOAuth`, `syncBrokers`, `refreshBrokerAccountList` | `brokers.functions.ts` | Synchro broker (§9) — palier Pro (`requireProPlan`) sauf `brokerCapabilities` |
| `extractMemory` | `memory.functions.ts` | Extraction de souvenirs (coupée sauf `AI_MEMORY_EXTRACTION=1`) |
| `acceptProposal` | `proposals.functions.ts` | Seule voie d'écriture de Jarvis : applique une proposition acceptée |
| `generateMyMonthlyReport` | `reports.functions.ts` | Rapport mensuel à la demande |
| `sendPushToSelf` | `push.functions.ts` | Web-push vers les appareils de l'utilisateur, élague les souscriptions mortes |
| `fetchEconomicCalendar` | `economic-calendar.functions.ts` | Lecture du cache du calendrier économique (+ rafraîchissement opportuniste) |
| `fetchMarketSeasonality` | `market-history.functions.ts` | Saisonnalité de marché par actif (moyenne, part positive, `n` par mois — `domain/marketSeasonality`), calculée côté serveur depuis `market_monthly_closes` ; authentifiée |
| `fetchEconomicHistory`, `requestEconomicBackfill` | `economic-calendar.functions.ts` | Annonces fortes/moyennes des journées de trades passées ; demande d'UNE semaine manquante, lue sur la page hebdomadaire Forex Factory (`forex-factory-history.ts`) — une page à la fois, 20 s d'écart, registre `economic_calendar_backfill` (jamais deux fois une semaine réussie, nouvel essai après 7 j, 3 au plus) |
| `ttsCapabilities`, `ttsSpeak` | `tts.functions.ts` | Voix hébergée optionnelle (ElevenLabs) |
| `aiChat`, `aiGenerate*`, `aiAnalyzeTrade`, `aiDetectPatterns` | `ai.functions.ts` | Catalogue historique, **non appelé** par l'UI |

**Authentification** : `requireSupabaseAuth`
(`integrations/supabase/auth-middleware.ts`, généré — ne pas éditer) exige
`Authorization: Bearer <token>` et fournit un client Supabase **portant le
token de l'appelant** : la RLS reste la dernière ligne de défense.

**Accès et quota IA** : `requireJarvisAccess` / `requireProAccess`
(`require-pro.ts`) combinent l'entitlement (`domain/entitlement.ts`, actif si
`AI_REQUIRE_PRO=true`) et le quota atomique SQL (`consume_ai_quota*`,
`AI_RATE_LIMIT_PER_HOUR`).

## 3. Endpoints HTTP (`src/server.ts`)

Modules chargés par **import dynamique** : le code de paiement ou d'e-mail
n'est jamais évalué sur une requête de page. Rate-limit par IP
(`rate-limit.server.ts`) sur `/api/*` hors crons.

| Chemin | Méthode | Rôle |
| --- | --- | --- |
| `/api/health` | tout | Sonde de santé |
| `/api/cron/monthly-reports` · `lifecycle-emails` · `pattern-scan` · `economic-calendar` · `market-history` | POST | Crons (voir §4) |
| `/api/cron/broker-sync` | GET, POST | Rattrapage quotidien de la synchro broker (§9) |
| `/api/emails/welcome` | POST | E-mail de bienvenue |
| `/api/billing/checkout` · `/api/billing/portal` | POST | Stripe Checkout / portail client |
| `/api/stripe/webhook` | POST | Webhook Stripe (signature vérifiée, idempotent) |
| `/api/crypto/checkout` · `/api/crypto/webhook` | POST | Coinbase Commerce |
| `/api/admin/*` (`me`, `grants`, `promos`…) | GET/POST | Accès offerts et codes promo, réservé à `ADMIN_EMAILS` |
| `/api/platforms/pair` · `events` · `screenshot` · `disconnect` | POST | Extension de synchro des backtests : code d'appairage à usage unique, puis jeton d'extension `tvx_…` (empreinte en base, `platformFromRequest`) — [`BACKTEST_SYNC.md`](BACKTEST_SYNC.md) |
| `/api/platforms/status` | GET | État de l'appairage pour le panneau de l'extension |
| `/api/platforms/trades` · `/api/platforms/review` · `/api/platforms/delete` | GET · POST · POST | Panneau et revue de l'extension : trades du compte de la connexion (50 derniers, un seul `?id=`, un mois `?month=`), URL signées, réflexion jointe ; revue d'un backtest par identité de POSITION ou de trade (seuls les champs fournis écrits, 409 `conflict` / `trade_not_ready`, plan → `trade_reflection`) ; suppression d'un backtest et de ses captures |
| `/api/platforms/accounts` · `/api/platforms/account` | GET · POST | Comptes du trader ; choix du compte de la connexion (un des siens seulement) |
| `/robots.txt`, `/sitemap.xml` | GET | Générés depuis `PUBLIC_ROUTES` — voir [`SEO.md`](SEO.md) |

`src/server.ts` normalise aussi les erreurs SSR catastrophiques en page HTML
(au lieu du 500 JSON opaque de h3).

## 4. Crons (`vercel.json`)

| Planning (UTC) | Chemin | Effet |
| --- | --- | --- |
| `0 6 1 * *` | `monthly-reports` | Rapport du mois écoulé par utilisateur actif ; synthèse IA et notification (`?report=YYYY-MM`) si autorisées |
| `0 8 * * *` | `lifecycle-emails` | Échéances d'accès, bienvenues manquées (3 jours), e-mails de fin d'essai et de relance. Enchaîne deux autres tâches : `goal-reminders` (le lundi) et `maintenance` (purges à 90 j, propositions échues) |
| `0 5 * * *` | `economic-calendar` | Synchro Forex Factory → `economic_events` (semaine en cours ; `actual` non fourni par la source). Historique conservé 3 ans pour impact fort/moyen (actualités par trade), 90 j pour le reste. Remonte aussi UNE semaine passée manquante par passage |
| `30 5 * * *` | `market-history` | Clôtures mensuelles de 17 actifs (indices, forex, matières premières, crypto) → `market_monthly_closes`. Chaîne Yahoo → Stooq → FRED (`modules/market-history/chain`) : première série valide (≥ 36 mois, sans trou, sans mouvement aberrant ; plus longue période récente continue), la source suivante sert de témoin (concordance médiane ≤ 3 % sur 24 mois = « vérifié »). Toutes en panne : rien n'est écrit, la dernière série reste servie. État : `market_history_sync` |
| `0 3 * * *` | `pattern-scan` | Détection de motifs → propositions ([`AI.md`](AI.md) §4) |
| `0 20 * * 1-5` et `0 21 * * 1-5` | `broker-sync` | Connexions broker actives non synchronisées depuis 1 h, AVANT la clôture CME de 17:00 ET (`/fill/list` ne rend que la séance en cours) — deux créneaux (`?slot=edt|est`), seul celui de la saison en cours à New York travaille (`cronSlotActive`) (§9) |

**Interrupteurs** (`cron-tasks.ts`, tous fermés par défaut) :

- `CRON_TASKS` : `on`, `dry` ou `off` par tâche. Absente de la liste, une tâche
  tourne **à blanc** : elle compte ce qu'elle ferait et n'écrit que sa trace.
- `CRON_ALLOW` : ce qui atteint un utilisateur ou coûte de l'argent
  (`welcome-email`, `trial-email`, `winback-email`, `report-push`, `goal-push`,
  `ai`). `welcome-email` commande aussi `/api/emails/welcome`.

**Trace** : `runCronTask` écrit une ligne dans `cron_runs` par passage (heure,
durée, mode, compteurs, erreur). Jamais de donnée personnelle : `safeError`
retire adresses et identifiants. Lecture : `/dev/crons`, réservée à
`ADMIN_EMAILS`. Sans la table, la trace va au journal du serveur.

Garde-fous : `Authorization: Bearer $CRON_SECRET` obligatoire (refus sans
secret configuré) ; client **service-role** limité à ces handlers ;
idempotence e-mail via `email_log` ; balayages découpés (`cron-batch.ts`) pour
survivre au timeout. Le plan Vercel Hobby n'autorise qu'un passage par jour :
la fraîcheur du calendrier économique vient d'un rafraîchissement opportuniste
(`syncIfStale`, 10 min, compare-and-swap sur `last_attempt_at`).

Les crons acceptent `GET` (Vercel Cron) et `POST` (appel manuel) —
`isCronMethod` dans `src/server.ts`.

## 5. Paiement

- **Stripe** (`billing.server.ts`, REST sans SDK) : Checkout, portail, webhook
  à signature vérifiée (comparaison à temps constant, fenêtre anti-rejeu).
  Plans et prix : `domain/plans.ts` (Gratuit + mensuel `elite_monthly` à 9 € sans engagement + licence à vie `lifetime` à 49 €,
  paiement unique ; les deux ouvrent `elite` ; anciens Pro / Elite reconnus). Prix Stripe retrouvés par `lookup_key`
  `tradevault_<plan>_eur_<centimes>` dérivée du catalogue (`stripeLookupKey`) ; `STRIPE_PRICE_*` en repli vérifié au
  montant. Un mensuel vendu porte `metadata.offer` : seuls les abonnements d'avant la licence sont convertis
  (`isLegacySubscription`). Checkout refusé (409) si licence possédée ou mensuel déjà actif. Pas d'essai gratuit.
- **Coinbase Commerce** (`crypto-pay.server.ts`) : même contrat.
- **Idempotence** : `processed_webhook_events` rend tout rejeu inoffensif ;
  les transitions passent par la fonction SQL `apply_subscription_event`.
- **Codes promo et accès offerts** : `promo.server.ts`, `admin.server.ts`,
  décision pure dans `domain/promo.ts`.
- Parcours d'achat réel et tâches du propriétaire (Stripe Tax, webhooks,
  produits) : [`ROADMAP.md`](ROADMAP.md#avant-le-lancement).

## 6. E-mails, push, voix

- **E-mails** : Resend (`RESEND_API_KEY`, `EMAIL_FROM`), gabarits HTML inline
  (`email-templates.server.ts`) en français et en anglais selon
  `profiles.language`, URL publique `PUBLIC_SITE_URL`. Un envoi raté rend sa
  réservation dans `email_log` ; le passage quotidien réessaie.
- **Web-push** : implémentation maison RFC 8291 (`push-crypto.server.ts`),
  VAPID ; service worker `public/sw-push.js`. La clé publique VAPID est
  publique par nature ; `VAPID_PRIVATE_KEY` est obligatoire.
- **Voix hébergée** : `tts.functions.ts`, désactivée sans `ELEVENLABS_API_KEY`
  ou si `TTS_PROVIDER=local` ; la voix locale prend le relais.
- **Realtime** (synchro live multi-appareils, `src/app/store/liveSync.ts`) :
  un canal par appareil connecté. Le projet est sur le **plan gratuit**
  Supabase, dont le Realtime est plafonné (connexions simultanées, messages
  par mois — voir la grille Supabase en vigueur). Suffisant aujourd'hui ;
  le passage au plan Pro est le seuil de croissance à surveiller.

## 7. Variables d'environnement

Le contrat est [`.env.example`](../.env.example) : toute variable serveur lue
par le code doit y être documentée (`tests/envExample.test.ts`). Seules les
variables `VITE_*` atteignent le client. `SUPABASE_SERVICE_ROLE_KEY` est
réservée aux crons et webhooks, jamais à une server function utilisateur.
Même statut pour l'ingestion des plateformes de backtest
(`platform-ingest.server.ts`) : un appelant machine, authentifié par un jeton
d'extension dont seule l'empreinte est en base, dont chaque écriture passe par
une fonction SQL qui revérifie la propriété.

Spotify (client seulement, `src/shared/spotify.ts`) : `VITE_SPOTIFY_CLIENT_ID`
est le Client ID public d'une app Spotify Developer. La connexion utilise OAuth
Authorization Code + PKCE, sans secret côté serveur. Aucun Client ID = bouton
inactif. Déclarer l'adresse de retour exacte dans le dashboard Spotify :
`<origine>/settings` (production, alias de PR Vercel, `http://127.0.0.1:8080/settings`
en dev). La section vit dans Réglages → Compte (`SpotifySection.tsx`).

## 8. Authentification Google

Google ne redirige jamais vers l'app, mais vers Supabase :
`signInWithOAuth` → `…supabase.co/auth/v1/authorize` → Google →
`GOOGLE_CALLBACK_URL` (`src/shared/site.ts`, inchangé quel que soit le domaine)
→ `SITE_URL` (liste blanche Supabase → Authentication → URL Configuration).
Seuls les scopes non sensibles (`openid`, e-mail, profil) sont demandés : ne
jamais en ajouter sans mesurer le coût de vérification Google. L'adresse de
support déclarée à Google doit rester `SUPPORT_EMAIL` (`src/app/types.ts`).

## 9. Synchronisation broker (Tradovate)

Le trader connecte un login Tradovate (prop firms comprises) ; chaque
aller-retour clôturé arrive dans son journal, déjà rempli de tout le
structurel, et ouvre son formulaire pour qu'il complète le jugement.

- **Connexion — chez Tradovate, jamais chez nous** — un seul parcours, OAuth
  (`brokers.functions.ts`) : le trader est redirigé vers la page de connexion
  de Tradovate (`TRADOVATE_CLIENT_ID` / `TRADOVATE_CLIENT_SECRET`), s'y
  identifie, revient sur `/brokers` avec `code` + `state` (`state` stocké en
  empreinte SHA-256, 30 min de validité). Le `state` vient de l'URL et d'elle
  seule : le substituer depuis le navigateur laisserait greffer sur la session
  du trader un code obtenu par un tiers sur son propre compte Tradovate. Seule
  la tentative (login à reconnecter, options) est gardée en `sessionStorage`,
  pour que « Réessayer » rejoue la même. L'**adresse de retour** suit l'origine de
  l'appel (`broker-oauth.server.ts` : domaine, URL Vercel du déploiement,
  `localhost`, `TRADOVATE_REDIRECT_ORIGINS`), est mémorisée dans
  `oauth_redirect_uri` et renvoyée à l'identique à l'échange — Tradovate
  l'exige au caractère près ; `TRADOVATE_REDIRECT_URI` force une adresse
  unique. L'environnement retenu est celui qui porte des comptes
  (`detectEnvironment` : un login prop firm vit souvent en démo). Identifiant, mot de passe et e-mail
  restent dans la base de Tradovate : aucune fonction ne les reçoit, aucune
  colonne ne les stocke. Une connexion expirée se **reconnecte** par le même
  parcours (`startTradovateOAuth({ connectionId })`) : comptes rattachés et
  curseur conservés. Au retour, `SyncCelebration` montre ce que la première
  synchro a réellement trouvé (comptes, trades) — ou dit qu'elle n'a pas
  abouti, avec « Réessayer ». Sans identifiants OAuth, sans tables (migration
  absente) ou sans chiffrement, la page le dit à tous, propose l'import CSV,
  et ne vend aucun bouton qui échouerait ; l'administrateur (`ADMIN_EMAILS`)
  voit la check-list : variables manquantes (noms seulement), adresse de
  retour exacte à déclarer, permissions « Read Only ». Les erreurs sont des
  codes stables (`schema_missing`, `exchange_failed`, `permission_denied`…),
  jamais une exception brute.
- **Lecture seule, par construction** — `tradovate.server.ts` n'appelle que
  les chemins de `READ_ONLY_ENDPOINTS` (listes et fiches : comptes, fills,
  ordres, versions d'ordre, positions, frais, contrats), tous en `GET` ;
  `assertReadOnly` refuse tout autre chemin avant le réseau (passer, modifier
  ou annuler un ordre, lire `/auth/me` ou `/user/*`). Les seuls `POST` sont
  l'échange du code OAuth et le `refresh_token` (identifiants d'APPLICATION et
  jeton, rien du trader). L'application partenaire se déclare aussi en
  permissions « Read Only » chez Tradovate. Testé : `tests/brokerSync.test.ts`.
- **Hôtes dédiés** (NinjaTrader, octobre 2026) — une prop firm peut avoir son
  hôte d'API, renvoyé dans `apiHosts` ou par une redirection 307. `fetch`
  retirerait l'en-tête `Authorization` en changeant d'origine : les
  redirections sont suivies à la main, seulement en HTTPS vers
  `tradovateapi.com`, `tradovate.com`, `ninjatrader.com` ou `ninjatrader.dev`,
  et l'hôte appris est enregistré (`broker_connections.api_hosts`).
- **Secrets** — seuls le jeton d'accès et le `refresh_token` sont stockés,
  chiffrés AES-256-GCM (`broker-crypto.server.ts`) avant toute écriture ;
  jamais renvoyés au navigateur (le store client ne lit que les colonnes
  publiques). Clé : `BROKER_CREDENTIALS_KEY` (préfixe `v1:`), ou à défaut une
  clé dérivée par HKDF de `SUPABASE_SERVICE_ROLE_KEY` (préfixe `d1:`) — les
  deux restent lisibles si la clé dédiée est posée plus tard.
- **Jeton** — ~90 min, renouvelé par `GET /auth/renewaccesstoken` 10 min avant
  expiration ; expiré, le `refresh_token` OAuth en redonne un sans renvoyer le
  trader chez Tradovate. Une panne passagère (5xx, 429, réponse illisible)
  n'est pas un refus : la connexion reste active et sera retentée. Sans jeton
  valide ni `refresh_token`, ou sur refus explicite, la connexion passe en
  `error` (`reauth_required`) ; l'app le signale une fois par épisode (toast,
  y compris au démarrage si la bascule a eu lieu pendant l'absence) : le
  trader se reconnecte en un clic.
- **Pro** — connecter, reconnecter et synchroniser passent par
  `requireProPlan` (`require-pro.ts`, palier via `domain/entitlement`, échoue
  fermé, préfixe `PLAN_LIMIT_PRO`) ; le cron filtre les propriétaires par
  palier en une requête (`brokerSyncAllowed`). Lire et SUPPRIMER ses
  connexions restent ouverts à tous (RLS).
- **Synchro** (`broker-sync.server.ts`, même code pour l'app et le cron) :
  comptes (`/account/list` → `broker_accounts`, rattachés au compte TradeVault
  par défaut de la connexion) → `/fill/list`, `/order/list`, `/position/list`
  → contrats (`contract` → `contractMaturity` → `product.valuePerPoint`, mis en
  cache dans `sync_cursor`) → frais (`fillFee`, au mieux) →
  `modules/brokers` (plat → plat, déterministe ; position antérieure à la
  fenêtre absorbée, jamais inventée) → stop initial (`orderVersion`) pour le
  risque et le R → `upsert … on conflict (user_id, external_id) do nothing`.
  `sync_cursor.syncedThrough` (dernière sortie traitée) empêche un trade
  supprimé de revenir ; il n'avance que sur une suite continue de trades
  réellement écrits (`advanceCursor`) — un trade refusé (limite d'offre,
  écriture en échec) est repris au passage suivant.
- **Cadence** — `useBrokerSync` (app ouverte, onglet visible) appelle
  `syncBrokers` toutes les 60 s ; le serveur ignore une connexion
  synchronisée depuis moins de 30 s. Le cron quotidien rattrape le reste.
- **Côté client** — les trades importés entrent dans le cache React Query du
  compte affiché ; ceux de cette session ouvrent le `TradeModal` un par un
  (P&L broker prérempli et modifiable, R déduit du risque — saisir un R
  réécrit le P&L ; contrats, prix et frais modifiables) ; les autres attendent
  dans le Journal (« N à relire »).

