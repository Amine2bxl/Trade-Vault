# TradeVault 2.0 — avancement

Statuts : **non commencée**, **en cours**, **implémentée** (code écrit), **testée** (tests automatiques verts),
**validée** (vue à l'écran ou confirmée en base). Une ligne ne passe à « validée » que sur une vérification réelle.

## Phase 1 — Stabiliser la PR 269

| Fonctionnalité | Statut | Preuve ou reste à faire |
|---|---|---|
| Une seule limite de trades par jour | testée | `domain/planRules` ; tests `planRules`, `profileRow`, `onboardingPlan` |
| Setups manqués sans raison reclassés à la lecture | testée | `reasonFromText` ; aucune donnée réécrite |
| Promesses Tradovate retirées | testée | `domain/plans`, `legal-content` |
| Ordre et prérequis des 4 migrations | validée | relus contre la base de production, en lecture seule |
| Application des 4 migrations | non commencée | décision du propriétaire |
| `CRON_SECRET`, `RESEND_API_KEY`, `EMAIL_FROM` | non commencée | absents de Vercel, à poser par le propriétaire |
| Fusion de la PR 269 | non commencée | décision du propriétaire |

## Phase 2 — Simplifier

| Fonctionnalité | Statut | Preuve ou reste à faire |
|---|---|---|
| Cinq entrées nommées, pages en pilules sous le titre | validée | `/dev/ui?shell=1` à 1440, 1040 et 375 px ; `tests/sections` |
| Saisonnalité dans Statistiques › Timing | validée | ancienne adresse redirigée, verrou Pro gardé |
| Simulateur non monté retiré | testée | aucun import ; scénarios enregistrés gardés en base |
| Curseurs décoratifs retirés | validée | application, vitrine et Apparence |
| Kelly hors de la vue principale | validée | « Plus de mesures », replié |
| « 100 prochains trades » dans Monte Carlo seulement | validée | |
| KPI calculés une seule fois | testée | `computeStats` : gains et pertes bruts, payoff, facteur de profit |
| Anneau et légende cohérents, week-end compris | validée | taux « hors BE », break-even affichés |
| Français et anglais complets, seuls proposés | testée | `tests/i18nKeys` ; une langue déjà choisie reste active |

## Phase 3 — Offre gratuite

| Fonctionnalité | Statut | Preuve ou reste à faire |
|---|---|---|
| Trades et imports sans plafond, côté application | testée | contrôle, compteur et message de blocage retirés |
| Trades sans plafond, côté base | implémentée | `20261228120000_unlimited_free_trades.sql`, à appliquer avant la mise en production |
| Un compte en gratuit, compté sous verrou | implémentée | même migration ; `tests/sql/unlimited-trades.sql`, `concurrency.sh` |
| Rapports et saisonnalité refusés en gratuit par le serveur | testée | `requireProPlan` ; `tests/serverGuards` |
| Textes de vente alignés (tarifs, FAQ, abonnement, e-mails) | validée | `/pricing`, `/dev/ui?screen=subscription&sub=free` |
| Paiements et abonnements existants | sans changement | aucun prix, plan ou ligne d'abonnement touché |
