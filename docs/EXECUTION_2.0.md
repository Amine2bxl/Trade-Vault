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

## Phase 4 — Outil public « Combien tes erreurs de trading t'ont-elles coûté ? »

`/mistake-cost` et `/fr/cout-erreurs`, hors de l'application.

| Fonctionnalité | Statut | Preuve ou reste à faire |
|---|---|---|
| Import CSV sans compte, format et colonnes reconnus | validée | fichier français (`;`, `€`, heure à part) lu à l'écran ; `tests/mistakeCost` |
| Ordre jour / mois prouvé par la colonne, sinon demandé | validée | `features/journal/csvDates` |
| Prévisualisation, colonnes et devise modifiables | validée | 375 et 1440 px |
| Analyse dans le navigateur, rien d'envoyé | validée | aucun appel réseau pendant l'analyse ; gardé par `tests/mistakeCostPage` |
| Cinq comportements factuels, définis, avec leur nombre de cas | testée | `domain/mistakeCost` ; aucune émotion nommée |
| Limites : 20 trades au moins, 5 cas par comportement, hasard signalé | testée | |
| Image à enregistrer, montants masquables | validée | PNG 1200 × 630 |
| Partage natif du téléphone | implémentée | à essayer sur un vrai téléphone |
| Invitation à créer un compte | implémentée | ouvre la fenêtre d'inscription existante |

## Phase 5 — Refondre l'existant

Écrans vus sur le banc `/dev/ui` avec des trades de démonstration, pas avec un vrai compte.

| Fonctionnalité | Statut | Preuve ou reste à faire |
|---|---|---|
| Accueil : une fuite mesurée du moment, avec son nombre de cas | validée | 1440 et 375 px ; `insights/tests/dailyFocus` ; muette sans échantillon suffisant |
| Jarvis : trois questions au plus, tirées des chiffres du trader | validée | un appui remplit le champ, n'envoie rien ; D-039 |
| Journal : précédent / suivant aussi depuis un lien direct | validée | 61/140 puis 62/140, au bouton et à la flèche |
| Journal, téléphone : symbole lisible en entier | validée | 375 px |
| Statistiques : facteur de profit en toutes lettres, seuil de rentabilité, accès aux sections | validée | 1440 et 375 px |
| Statistiques : mention « peu de trades » sous 20 trades | validée | filtre 7 jours, 10 trades |
| Statistiques : nombre de trades dans l'infobulle du graphique mensuel | implémentée | pas vue à l'écran |
| Checklist : la même fuite rappelée, lien vers la taille de position | validée | 1440 px |
| Calculateur : « Reprendre le plan » (risque et stop) | testée | `planSizing` ; bouton pas vu à l'écran, il demande un capital de compte |
| Inbox : alertes répétées groupées, anciennes occurrences dépliables | validée | `tests/notificationPolicy` ; pas vue avec les alertes d'un vrai compte |

## Phase 6 — Livraison et contrôle qualité

| Contrôle | Statut | Preuve ou reste à faire |
|---|---|---|
| Typecheck, lint, build | validée | sans erreur |
| Tests, trois fuseaux (local, New York, Auckland) | validée | 2 478 tests, aucun échec |
| Tests SQL des migrations | en cours | joués par la CI (job `sql`) ; pas de Postgres en local |
| Responsive | validée | 1440 et 375 px, aucun débordement horizontal sur les écrans touchés |
| Traductions français et anglais | testée | parité des clés, `tests/i18nKeys` ; écrans touchés vus dans les deux langues, sauf la checklist (français) |
| Parcours complet avec un vrai compte | non commencée | à faire sur la préversion, après les migrations |
| Application des 5 migrations | non commencée | décision du propriétaire ; `20261228120000` avant la mise en production |
| Mise en production | non commencée | décision du propriétaire |
