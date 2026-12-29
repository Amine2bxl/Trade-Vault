# Documentation TradeVault

TradeVault est un journal de trading et un espace de performance : le trader
enregistre (ou importe) ses trades, des moteurs déterministes calculent ses
statistiques et ses schémas de comportement, et **Jarvis**, l'IA unique du
produit, les interprète en diagnostic et en plan d'action. Philosophie : **la
discipline avant le profit** — le produit ne promet jamais de gagner plus.

Stack : React 19 · TanStack Start/Router (SSR, Nitro → Vercel) · Tailwind v4 ·
Supabase (Postgres + RLS + Auth + Storage + Realtime) · Recharts · Bun.

## Où trouver quoi

Un document par sujet ; une information vit à un seul endroit.

| Document | Sujet |
| --- | --- |
| [`ARCHITECTURE.md`](ARCHITECTURE.md) | Dossiers, couches, règles de dépendance, frontend, flux de données, règles de placement des fichiers |
| [`EXECUTION_2.0.md`](EXECUTION_2.0.md) | **Avancement de TradeVault 2.0**, statut réel par fonctionnalité |
| [`FEATURES.md`](FEATURES.md) | **Index des features** : dossier, point d'entrée, dépendances, où modifier — et les métriques |
| [`AI.md`](AI.md) | Jarvis et la plateforme IA : providers, contexte, outils, mémoire, boucle de motifs |
| [`BACKEND.md`](BACKEND.md) | Frontière serveur : server functions, endpoints HTTP, crons, paiement, e-mails, push, OAuth |
| [`DATABASE.md`](DATABASE.md) | Supabase : tables, RLS, fonctions SQL, Storage, migrations |
| [`DESIGN_SYSTEM.md`](DESIGN_SYSTEM.md) | Thèmes, tokens, surfaces, primitives `shared/ui`, UX, landing |
| [`DEVELOPMENT.md`](DEVELOPMENT.md) | Installation, commandes, CI, tests, i18n, conventions, livraison |
| [`PRODUCT.md`](PRODUCT.md) | Positionnement, cible, offres, règles d'honnêteté, persona de Jarvis |
| [`SEO.md`](SEO.md) | Surface publique indexable, données structurées, interdits |
| [`BACKTEST_SYNC.md`](BACKTEST_SYNC.md) | Extension Chrome de synchro des backtests (Alltra Optimizer) : état, architecture, appairage, cycle de vie, correspondance des champs, captures, limites, demande d'autorisation à Alltra |
| [`ROADMAP.md`](ROADMAP.md) | Ce qui reste à faire, vérifié contre le code |
| [`CLAUDE_HANDOFF_TRADEVAULT_LOTS_0_6.md`](CLAUDE_HANDOFF_TRADEVAULT_LOTS_0_6.md) | **Document maître de passation à Claude** : audit, état GitHub vérifié, programme séquentiel lots 0–6, tests, blocages et consignes d’exécution |
| [`DATA_INTEGRITY_LOT1_DESIGN.md`](DATA_INTEGRITY_LOT1_DESIGN.md) | Contrat préparatoire du lot 1 : provenance, fills, cashflows, idempotence, RLS et soldes historiques ; lot 1 non démarré |
| [`QUANT_AUDIT_COVERAGE.md`](QUANT_AUDIT_COVERAGE.md) | **Traçabilité complète de l'audit du 26 octobre** : tâches, dépendances, état, tests et critères de sortie pour les lots 0–6 |
| [`QUANT_CORRECTNESS_PROGRESS.md`](QUANT_CORRECTNESS_PROGRESS.md) | Registre opérationnel versionné du lot en cours : changements validés, tâches ouvertes et CI |
| [`AGENT_COORDINATION.md`](AGENT_COORDINATION.md) | **Travail à plusieurs agents** : rôles, branches, prise de tâche, intégration. Entrée : [`AGENTS.md`](../AGENTS.md) |
| [`TASK_BOARD.md`](TASK_BOARD.md) · [`ISSUES_TRIAGE.md`](ISSUES_TRIAGE.md) · [`FILE_OWNERSHIP.md`](FILE_OWNERSHIP.md) · [`PRODUCT_ROADMAP.md`](PRODUCT_ROADMAP.md) | Tâches, fichiers réservés, ordre d'exécution |
| [`AGENT_STATUS.md`](AGENT_STATUS.md) · [`AGENT_CAPABILITIES.md`](AGENT_CAPABILITIES.md) · [`AGENT_DELEGATION_RULES.md`](AGENT_DELEGATION_RULES.md) · [`AGENT_RECOVERY_LOG.md`](AGENT_RECOVERY_LOG.md) | Agents disponibles, capacités, délégation, incidents |
| [`AI_PROVIDER_REGISTRY.md`](AI_PROVIDER_REGISTRY.md) · [`AI_USAGE_BUDGET.md`](AI_USAGE_BUDGET.md) · [`AI_RESEARCH_CACHE.md`](AI_RESEARCH_CACHE.md) | IA de développement : services, plafonds, recherches déjà faites |
| [`SECURITY.md`](SECURITY.md) · [`QA_REPORT.md`](QA_REPORT.md) · [`TV-029_RELECTURE.md`](TV-029_RELECTURE.md) · [`INTEGRATION_LOG.md`](INTEGRATION_LOG.md) | Règles de sécurité, dernier passage des portes, relecture de la refonte, contributions intégrées |
| [`CHANGELOG.md`](CHANGELOG.md) | Journal des changements structurels |

## Où modifier une grande feature

| Je veux modifier… | J'ouvre |
| --- | --- |
| une page de l'app connectée | `src/app/features/<feature>/` — voir [`FEATURES.md`](FEATURES.md) |
| la navigation, le cadre, la palette ⌘K | `src/app/shell/` (+ `PAGES`/`SECTIONS` dans `src/app/types.ts`) |
| un calcul de statistique | `src/domain/` (pur, partagé client/serveur) |
| un moteur (discipline, motifs, Monte Carlo, notifications…) | `src/modules/<moteur>/` |
| Jarvis (prompt, outils, mémoire) | `src/modules/ai/` + `src/backend/coach.functions.ts` + `src/app/features/jarvis/` |
| la landing, les pages légales, contact, tarifs publics | `src/app/public/` |
| une server function, un cron, le paiement | `src/backend/` + `src/server.ts` |
| le schéma de données | `supabase/migrations/` (additif uniquement) |
| un style, un token, un thème | `src/styles.css` + `src/app/utils/themes.ts` |

## Règles principales

1. **Zéro changement de comportement non voulu** : les portes CI
   (typecheck → lint → build → tests) passent avant tout push.
2. **Une source de vérité par information** — code comme documentation.
3. **Les chiffres viennent des moteurs déterministes ; l'IA ne fait que les
   formuler.** Aucune statistique sans son échantillon `n`.
4. **RLS owner-only**, secrets côté serveur, migrations additives.
5. **Honnêteté** : jamais de promesse de gain, de faux avis ni de chiffre inventé.
