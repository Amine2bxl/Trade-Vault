# Audit LUNEA : mémoire du chantier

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

## Repéré en passant

| N° | Page ou fichier | Problème | Preuve | Correction | Statut |
| --- | --- | --- | --- | --- | --- |
| R.1 | `shots4/` | 14 captures de l'ancienne interface, lues par aucun code | `grep` | À supprimer avec le ménage | à faire |
| R.2 | Vitrine | Le texte dit encore « TradeVault » | Capture de l'accueil | Nom affiché LUNEA partout | à faire |
| R.3 | `.claude/launch.json` | Lance des projets qui ne sont pas dans ce dépôt | Lecture | Garder `dev` et `preview` | à faire |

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
