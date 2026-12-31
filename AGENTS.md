# AGENTS.md

Point d'entrée de tout agent IA sur ce dépôt. Le produit s'affiche **TradeVault** ;
le dépôt et le projet gardent le nom TradeVault. Le dépôt est **public** : aucun
secret, aucune donnée d'utilisateur, aucune faille non corrigée dans un fichier,
un commit ou une PR.

## À lire avant de travailler

1. [`docs/AGENT_COORDINATION.md`](docs/AGENT_COORDINATION.md) : rôles, branches, prise de tâche, intégration.
2. [`docs/TASK_BOARD.md`](docs/TASK_BOARD.md) : tâches et responsables.
3. [`docs/FILE_OWNERSHIP.md`](docs/FILE_OWNERSHIP.md) : fichiers réservés, fichiers à accord obligatoire.
4. [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) : dossiers, dépendances, placement des fichiers.
5. [`docs/memory/STATE.md`](docs/memory/STATE.md) : état du projet et décisions.
6. [`docs/AUDIT.md`](docs/AUDIT.md), section « Règles encore vraies » : règles du produit et du code. Elles s'appliquent toutes.

Selon la tâche : [`docs/AGENT_DELEGATION_RULES.md`](docs/AGENT_DELEGATION_RULES.md) (qui fait quoi, quel
modèle), [`docs/SECURITY.md`](docs/SECURITY.md), [`docs/PRODUCT_ROADMAP.md`](docs/PRODUCT_ROADMAP.md) (priorités).
Tout le reste : [`docs/README.md`](docs/README.md).

## Interdits

- Pousser sur `main` ou y fusionner : `main` déploie en production.
- Déployer, appliquer une migration en production ou y lancer du SQL destructif
  sans l'accord du propriétaire. L'application de développement parle à la
  **vraie** base Supabase.
- Contourner la RLS, affaiblir l'authentification, lire les données d'un autre utilisateur.
- Modifier un fichier réservé par un autre agent sans son accord.
- `git push --force`, `git reset --hard` ou suppression sur le travail d'un autre agent.
- Annoncer une tâche terminée sans la preuve (commande lancée et résultat).

## Portes avant tout push de code

`bun run typecheck` → `bun run lint` → `bun run build` → `bun test`, tous verts,
plus `bun run test:sql` pour une migration. Détail : [`docs/DEVELOPMENT.md`](docs/DEVELOPMENT.md).

## Langues

Les 12 langues de `src/app/i18n/langs.ts` restent en place. Toute nouvelle clé
va au moins dans `translations.ts` (anglais) et `locales/fr.ts`.

## Design

La référence est [`docs/DESIGN_SYSTEM.md`](docs/DESIGN_SYSTEM.md) : thème
`lucid`, fond noir, accent argent, métal. La direction « blanc / argent /
chrome » s'applique dans ce cadre ; passer à un fond clair serait une refonte,
à décider par le propriétaire.
