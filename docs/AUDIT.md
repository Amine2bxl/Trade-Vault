# Audit TradeVault : mémoire du chantier

Une ligne par point. Statut : `à faire`, `vérifié` (vu fonctionner), `bloqué`.
Le dépôt est public : aucune faille non corrigée, aucun secret, aucune donnée
d'utilisateur ici. À relire au début de chaque phase.

## État « avant » (2026-12-22, après la fusion des PR 266 et 267)

Mesures sur la version de production servie en local contre la doublure
`scripts/l0-ui-check`. Les captures restent hors du dépôt.

| Mesure | Valeur |
| --- | --- |
| JS livré, total | 177 fichiers, 3 950 Ko (1 302 Ko compressés) |
| JS, paquet principal | 454 Ko (138 Ko compressés) |
| CSS livré, total | 11 fichiers, 444 Ko (82 Ko compressés), dont `styles` 324 Ko |
| Fichiers suivis par git | 1 331, dont 787 dans `src/` |
| Lignes | 161 809 en TypeScript et 21 320 en CSS dans `src/` |
| Dépendances | 22, plus 20 de développement |
| Documents | 25 dans `docs/`, 7 056 lignes |
| Tests | 2 437, plus la suite SQL |

| Lighthouse | Performance | Accessibilité | Bonnes pratiques | SEO | LCP | TBT | CLS |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Accueil, mobile | 51 | 100 | 100 | 69 | 14,4 s | 580 ms | 0,073 |
| Accueil, ordinateur | 83 | 100 | 100 | 69 | 2,8 s | 40 ms | 0 |
| Tarifs, mobile | 66 | 98 | 100 | 66 | 12,0 s | 140 ms | 0 |
| Tarifs, ordinateur | 90 | 98 | 100 | 66 | 2,1 s | 0 ms | 0 |

Une seule passe, serveur local sans compression : à comparer dans les mêmes conditions.

## Phase 1 : base saine

| N° | Page ou fichier | Problème | Preuve | Correction | Statut |
| --- | --- | --- | --- | --- | --- |
| 1.1 | 7 fichiers | Conflits entre 264 et 266 | `git merge` | Paliers `.tv-frame` de la 264 ; colonnes, textes retirés et filets d'erreur de la 266 ; Edge Lab, saisonnalité et graphe hebdo restent hors d'Analyses | vérifié |
| 1.2 | `AGENTS.md`, `CLAUDE.md`, `.claude/skills/` | Retirés de `main` par la 267 | PR 267 | Supprimés, renvois nettoyés, règles vraies relevées plus bas | vérifié |
| 1.3 | `scripts/l0-ui-check` | Connexion périmée, captures prises pendant l'intro, langue du compte ignorée | `render.mjs` en échec | `session.mjs` partagé ; `pages.mjs` capture les 19 pages en 1440 et 390 px | vérifié |

## Phase 2 : ce qui était cassé

| N° | Page ou fichier | Problème | Preuve | Correction | Statut |
| --- | --- | --- | --- | --- | --- |
| 2.1 | Saisonnalité, Jarvis, rapports | Jours décalés d'un cran | Test en échec, mardi affiché « mercredi » | Une seule fonction, `src/shared/weekday.ts` | vérifié |
| 2.2 | Tableau de bord, objectifs | 5 % du solde valait $136,100 | Test en échec | `src/domain/monthlyObjective.ts`, affiche $1,361 | vérifié |
| 2.3 | Offres, tarifs, assistant public | Prix contradictoires | `grep` des montants | Seule source : `src/domain/plans.ts` | vérifié |
| 2.4 | Toutes les courbes | Tracé au-delà des vrais points | Test en échec | Courbe `monotone` partout | vérifié |
| 2.5 | Courbe d'équité | Titre « équité » sur un cumul de P&L | Capture | « P&L cumulé » / « Cumulative P&L » | vérifié |
| 2.6 | Rapports | Mois sans trade affiché 0 % | Test en échec | « - » | vérifié |
| 2.7 | Tâches planifiées | Aucune ne passe en production ; un premier passage aurait tout envoyé | Lecture des 8 tâches | `CRON_TASKS` (à blanc par défaut) et `CRON_ALLOW` (aucun envoi par défaut) | vérifié en local, à blanc |
| 2.8 | E-mails | Une seule langue, données personnelles dans les journaux | Lecture | Modèles français et anglais, langue du compte ; journaux nettoyés | textes vérifiés, envoi réel bloqué (clé absente) |
| 2.9 | `/dev/crons` | Aucune trace des passages | Table absente | Table `cron_runs`, page réservée aux administrateurs | page vérifiée, trace testée en SQL, migration à appliquer |
| 2.10 | Réglages, Abonnement | Débord à droite sur téléphone | Mesure à 390 px | Grille bornée, halo sans débord latéral ; 19 pages à 0 px | vérifié |
| 2.11 | En-tête mobile | Deux barres, deux cloches | Capture | Une barre : compte, Jarvis, recherche, thème, cloche, avatar ; tient à 320 px | vérifié |
| 2.12 | Tableau de bord | Libellés illisibles sur le globe | Capture | Pastille sombre | vérifié |
| 2.13 | Vitrine et app | `nav.menu` et `nav.groupNavigate` bruts ; 5 textes en anglais dans l'app française | `tests/i18nKeys.test.ts` | Clés ajoutées ; le test relit chaque clé et ses variables | vérifié |
| 2.14 | Checklist | Questions trouées « -? » | Capture, plan vide | Phrase complète sans la valeur | vérifié |
| 2.15 | Titre de l'onglet | Le même partout | Lecture | « Journal · TradeVault » ; suit la navigation et le retour | vérifié |
| 2.16 | Abonnement | Accès offert affiché « 90 € / an » | Jeu de données | « Offert » et date de fin, ni tarif ni échéance | vérifié |
| 2.17 | Toute l'app | « 1 occurrences », « trade(s) » | `tests/plurals.test.ts` | Accord par `src/shared/plural.ts`, en français et en anglais | vérifié |

Tests remplacés parce que le comportement change exprès : questions de la checklist
(« Stop - »), pagination et nombre de lots d'e-mails (`tests/checkoutInvariants.test.ts`).

## Repéré en passant

| N° | Page ou fichier | Problème | Preuve | Correction | Statut |
| --- | --- | --- | --- | --- | --- |
| R.1 | `shots4/` | 14 captures de l'ancienne interface, lues par aucun code | `grep` | Fait : supprimées (TV-006) | vérifié |
| R.2 | Vitrine | Le texte dit encore « TradeVault » | Capture de l'accueil | Fait : TradeVault partout (D-029) | vérifié |
| R.3 | `.claude/launch.json` | Lance des projets qui ne sont pas dans ce dépôt | Lecture | Fait : `dev` et `preview` seulement | vérifié |
| R.4 | App, pages légales, contact | « TradeVault » encore visible hors titres (environ 36 textes par langue) | `grep` | Fait ; reste voulu : « anciennement TradeVault » dans les Conditions, user-agents, clips anglais du Mode Terminal | vérifié |
| R.5 | 10 langues partielles | Pluriels non accordés, repli en anglais | Lecture | Compléter ou retirer ces langues | à faire |
| R.6 | Tableau de bord mobile | Libellés coupés : « Taux de réu… », « R mo… », « Dis… » | Capture 390 px | Fait : libellés courts sur téléphone | vérifié |
| R.7 | App en français | Pourcentages « 65.0% » avec un point | Capture | Ponctuation en-US voulue pour tous les chiffres (une seule écriture dans l\'app et le PDF) | vérifié |
| R.8 | Import | Avertissements en français seulement | Lecture | Fait : messages et notes suivent la langue | vérifié |
| R.9 | Historique des marchés | Une source refuse les requêtes (403) ; or, argent, pétrole, gaz sans données depuis un serveur local | Passage à blanc | Vérifier depuis Vercel, sinon changer de source | à faire |

## Phase 3 : passe complète (2026-12-23, PR 269)

| N° | Domaine | Problème | Correction | Statut |
| --- | --- | --- | --- | --- |
| 3.1 | Base | Droits trop larges sur des fonctions et propriété des comptes | Migration `20261223090000_access_hardening.sql`, tests SQL | testé en SQL, migration à appliquer |
| 3.2 | Base | Le quota gratuit comptait les trades d'exemple, et comptait sans verrou | `20261223150000_example_trades_quota.sql` ; douze sessions simultanées, dix trades | testé en SQL, migration à appliquer |
| 3.3 | Performance | Un visiteur téléchargeait l'application ; polices chez un tiers | App chargée pour un compte connecté seulement ; Geist servie par le site | Lighthouse local, ci-dessous |
| 3.4 | Compte neuf | Écran vide après l'inscription ; neuf comptes sur dix ne notent aucun trade | Écran de départ, exemples signalés, trois premiers pas | vérifié |
| 3.5 | Saisie | P&L impossible sans risque ni R | P&L ou R, l'autre se déduit (`src/domain/tradeResult.ts`) | vérifié |
| 3.6 | Journal | Après un changement de compte, le trade ajouté n'apparaissait pas | Cache optimiste lié au compte courant | vérifié |
| 3.7 | Import CSV | Trois colonnes nommées « Notes », bouton illisible, textes français pour tous, refus d'offre présenté comme une panne, un mois plein bloquait les autres | Table de libellés exhaustive, textes bilingues, message d'offre, refus compté par mois | vérifié |
| 3.8 | Statistiques | `MNQZ5`, `MNQH6` et `CME_MINI:MNQ1!` comptés comme trois marchés | `marketOf` regroupe à la lecture | vérifié |
| 3.9 | Rapports | P&L du mois toujours blanc, ratios en ambre | Couleur aux montants, ratios neutres | vérifié |
| 3.10 | Dates | « 05/10/26 » ambigu entre Paris et New York | « Oct 5 » / « 5 oct. », année si elle n'est pas en cours | vérifié |
| 3.11 | Accessibilité | Boutons sans nom sur téléphone, dépôts de fichiers et groupes de choix hors clavier, zoom bloqué sur Android | Noms lus, focus visible, flèches (`radioKeys.ts`), blocage limité à iOS | axe-core sur 19 pages, 1440 et 390 px |
| 3.12 | SEO | Titres et descriptions français sur les pages anglaises, `lastmod` figé | Textes anglais, date du build | vérifié |
| 3.13 | Mesure | Aucune vue de l'activation | `/dev/growth`, nombres seulement, sans traceur | vue vérifiée, migration à appliquer |
| 3.14 | Hors ligne | « Error 500 » sans réseau | Écran hors ligne, retour automatique | vérifié |
| 3.15 | Relance | Rien après une inscription sans trade | Un seul e-mail (`first-trade-email`), éteint par défaut | testé, envoi réel bloqué (clé absente) |

| Lighthouse, accueil | Performance | Accessibilité | Bonnes pratiques | SEO | LCP | TBT | CLS |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Mobile | 95 | 100 | 100 | 69 | 1,5 s | 230 ms | 0 |
| Ordinateur | 100 | 100 | 100 | 69 | 0,4 s | - | 0 |

Version de production servie en local AVEC compression : l'écart avec l'état « avant » en
tient compte pour une part. Le SEO reste à 69 parce que seul le domaine officiel est indexable.

## Règles encore vraies (relevées avant suppression, pour la phase 11)

**Où intervenir.** Écran connecté : `src/app/features/<feature>/`. Cadre et
navigation : `src/app/shell/`, liste des écrans dans `src/app/types.ts`. Vitrine :
`src/app/public/`. Calcul pur : `src/domain/`. Moteurs : `src/modules/`. Serveur,
tâches planifiées, paiement : `src/backend/` et `src/server.ts`. Schéma :
`supabase/migrations/`, additif seulement.

- **Portes** : `typecheck`, `lint`, `build`, `test`, `test:sql`. La CI relance les tests en
  `America/New_York` et `Pacific/Auckland` : pour une date métier, `todayLocalDate()` ou
  `localDateOf()`, jamais `toISOString().slice(0, 10)`.
- **Tests qui lisent les sources** : lancer toute la suite, ne jamais affaiblir une assertion.
- **Suppression d'un fichier** : preuve qu'il n'est importé nulle part (statique, dynamique,
  `lazyPage`, `import.meta.glob`) ni lu par un test, un script ou la configuration.
- **Chiffres** : moteurs déterministes seulement ; toute statistique montre son `n` ; rien sous
  l'échantillon minimum ; aucune formulation causale.
- **Le résultat, jamais le processus** : ni modèle, ni fournisseur, ni méthode, ni confiance à
  l'écran. Les diagnostics restent dans `/dev/*`. Garde-fou : `tests/outputNotProcess.test.ts`.
- **Jarvis** : outils en lecture seule ; il propose, le trader accepte.
- **Données** : RLS propriétaire, secrets côté serveur ; l'app de développement parle à la vraie
  base, donc jamais de SQL destructif.
- **Textes** : trois systèmes à ne pas mélanger (`useT()`, `useLandingT()`, `SSR_LANG`). Anglais par
  défaut, langue changée par choix explicite, toute clé en français et en anglais.
- **Design** : thème `lucid`, noir et blanc, accent argent ; couleur réservée aux montants de P&L ;
  verre et flou sur ce qui flotte seulement, avec repli opaque ; une police, Geist ; primitives
  `src/shared/ui` ; le `:root` de `src/styles.css` reste égal au thème par défaut.
- **Mouvement** : `transform` et `opacity`, 300 ms au plus dans l'app, `prefers-reduced-motion` respecté.
- **Champs et filtres** : contrat unique `src/shared/ui/selection.ts` et `SelectionPanel.tsx`.
- **Honnêteté** : pas de promesse de gain, pas de faux avis, pas de chiffre ni de logo inventé.
- **Surface publique** : route indexable dans `PUBLIC_ROUTES` (`src/server.ts`) ; jamais de
  `public/robots.txt` ni de `public/sitemap.xml`.
- **Générés** : `src/routeTree.gen.ts` et `src/integrations/supabase/types.ts` ne s'éditent pas.
- **Écriture** : commentaires et commits en français ; le document du sujet suit le changement.

## À décider

Rien de cette liste n'est fait sans l'accord du propriétaire.

1. **Allumer les tâches planifiées**, dans cet ordre :
   1. appliquer, dans l'ordre, `20261222120000_cron_runs.sql`, `20261223090000_access_hardening.sql`,
      `20261223150000_example_trades_quota.sql`, `20261223180000_activation_cohorts.sql` et, avant de
      publier TradeVault 2.0, `20261228120000_unlimited_free_trades.sql`
      (additives, chacune dit comment revenir en arrière) ;
   2. fusionner et mettre en production la PR 269 ;
   3. ajouter `CRON_SECRET` (chaîne aléatoire d'au moins 32 caractères) dans Vercel, puis redéployer :
      tout passe à blanc, rien n'est écrit chez un utilisateur, rien n'est envoyé ;
   4. attendre un jour et lire `/dev/crons` (compte présent dans `ADMIN_EMAILS`) ;
   5. allumer tâche par tâche avec `CRON_TASKS`, dans l'ordre
      `economic-calendar:on, maintenance:on, market-history:on, pattern-scan:on, lifecycle-emails:on, monthly-reports:on` ;
      `goal-reminders` et `broker-sync` en dernier.
2. **Allumer les e-mails**, une fois l'étape 1 stable : vérifier le domaine d'envoi chez Resend, ajouter
   `RESEND_API_KEY` et `EMAIL_FROM`, puis `CRON_ALLOW=welcome-email`. Les autres envois s'ajoutent un
   par un : `first-trade-email` (le plus utile), `trial-email`, `winback-email`, `report-push`, `goal-push`, `ai`.
3. **E-mails de fin d'essai et de relance** : les garder ou les retirer, puisque l'essai n'est plus proposé.
4. **Code `VAULT20` (−20 %)** cité dans la relance : le garder ou le retirer.
5. **Quota gratuit et import** : tranché le 2026-12-28 (D-037), trades et imports sans plafond. La migration
   `20261228120000` doit passer AVANT la mise en production : sans elle la base refuse encore le onzième trade.
6. **Compte X** : le lien menait à une page absente, il est retiré. Donner la bonne adresse pour le remettre
   (`src/shared/socials.ts`).
7. **Mots de passe divulgués** : activer la vérification dans Supabase, Authentication, Passwords.
8. **Textes légaux** : relus pour correspondre au produit réel ; à valider par le propriétaire.
9. **Provenance des inscriptions** : rien ne dit d'où viennent les comptes. Garder le site d'origine à
   l'inscription (sans traceur) demande une ligne dans la politique de confidentialité.
