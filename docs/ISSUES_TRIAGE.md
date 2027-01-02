# Tri des issues ouvertes

Premier tri fait par Hermes le 2026-12-29 (TV-013). Claude Mac a contrôlé 7 preuves
sur 33 (16, 20, 21, 23, 28, 29, 33) : elles existent. Relire la preuve avant de fermer
une issue ; aucune n'a été fermée ni commentée.

| Issue | État | Preuve | Raison |
|---:|---|---|---|
| 49 | faite | docs/ARCHITECTURE.md:14-15 | Les features sont déjà organisées sous `src/app/features/`. |
| 48 | faite | docs/ARCHITECTURE.md:30-35 | La frontière serveur est déjà regroupée dans `src/backend/`, séparée de l'entrée `src/server.ts`. |
| 47 | valable | docs/TASK_BOARD.md:21 | La régénération des types Supabase est encore bloquée et à faire. |
| 46 | valable | docs/ROADMAP.md:90-91 | La dette de types et de dépendances/build reste explicitement relevée. |
| 44 | valable | src/modules/ai/tools/types.ts:11-16,52-54 | Le contrat accepte MCP, mais le registre est vide au chargement; le bridge reste à implémenter. |
| 43 | valable | docs/ROADMAP.md:35 | RAG et tables IA sont présentes sans consommateur branché. |
| 42 | valable | docs/ROADMAP.md:39-44 | Les agents ultérieurs restent des pistes produit non engagées. |
| 41 | valable | docs/ROADMAP.md:90 | `no-unused-vars` et `no-explicit-any` sont encore en avertissement. |
| 40 | valable | docs/ROADMAP.md:22 | La protection contre les mots de passe divulgués reste à activer dans Supabase. |
| 39 | valable | docs/ROADMAP.md:87-92 | Des optimisations et dettes de build/performance restent documentées. |
| 38 | périmée | docs/ROADMAP.md:3-10 | L'ancien plan de sprints a été remplacé par une architecture et une navigation déjà réorganisées. |
| 37 | valable | src/backend/require-pro.ts:29-34 | L'accès anticipé gratuit est encore le mode prévu; son statut doit être communiqué honnêtement. |
| 36 | valable | src/app/public/LandingDemo.tsx:14-20 | La démo publique est un tour de mockups statiques, pas une app réelle avec compte démo et IA. |
| 35 | faite | src/app/features/jarvis/AiAssistant.tsx:20-34 | Jarvis est déjà un assistant global alimenté par la page courante et partage sa plateforme de conversation. |
| 34 | faite | src/app/features/dashboard/FirstRun.tsx:9-13,24-43 | L'état vide guide vers saisie, import ou trades d'exemple. |
| 33 | faite | src/modules/automation/engine.ts:125-143; src/modules/notifications/engine.ts:220-248 | L'enregistrement déclenche une observation coach puis une notification selon sa gravité. |
| 32 | valable | docs/ROADMAP.md:62 | La carte partageable reste une piste; le rapport mensuel existant ne couvre pas cette carte. |
| 31 | valable | src/app/features/dashboard/Dashboard.tsx:325-345 | L'objectif est exposé sur le dashboard; l'affichage et les célébrations transverses restent à faire. |
| 30 | valable | docs/ROADMAP.md:36 | Les statistiques restent calculées côté client; SQL/RPC est encore prévu avant le passage à l'échelle. |
| 29 | faite | src/backend/require-pro.ts:77-85,122-146 | Les quotas IA gratuits par jour sont implémentés (3 par jour en Free lorsque la monétisation est activée). |
| 28 | valable | docs/ROADMAP.md:58-60 | Les règles prop firm sont encore recommandées comme intégration produit, pas déjà livrées. |
| 27 | valable | src/app/features/onboarding/Onboarding.tsx:681-715; docs/ROADMAP.md:34 | L'onboarding écrit un plan personnalisé, mais le brief IA automatique reste sans émetteur. |
| 26 | faite | docs/ROADMAP.md:8; src/app/shell/navigation.ts:135-146 | La navigation a déjà été ramenée à six sections et cinq entrées de dock. |
| 25 | valable | docs/ROADMAP.md:25 | La synchro Tradovate attend encore les accès/configurations partenaire et sa validation réelle. |
| 24 | valable | docs/ROADMAP.md:43-44 | La série existe, mais les rappels pré-market et déclencheurs de rétention restent des pistes. |
| 23 | valable | src/app/features/dashboard/Dashboard.tsx:323-331; docs/ROADMAP.md:43-44 | Le dashboard a un focus du jour, pas encore le brief complet et les actions demandés. |
| 22 | valable | src/backend/ai.functions.ts:81-99 | Jarvis répond à une question explicite; les verdicts IA automatiques par métrique ne sont pas établis. |
| 21 | valable | src/app/features/mistakes/Mistakes.tsx:106-135 | La page classe les erreurs par P&L total, sans synthèse mensuelle reliée aux leçons/règles. |
| 20 | périmée | src/app/public/landing/Landing.tsx:194-198,232-243 | La preuve Trustpilot fictive a été retirée; il ne reste qu'un logo et un lien vers la fiche réelle. |
| 19 | valable | src/app/features/dashboard/FirstRun.tsx:24-43 | Les trades démo sont une option manuelle, pas un fallback systématique après échec d'import. |
| 18 | valable | src/modules/notifications/rules.ts:348-373; docs/ROADMAP.md:43-44 | Une revue hebdomadaire existe, mais les déclencheurs push pré-market/streak restent à compléter. |
| 17 | valable | docs/ROADMAP.md:34; src/backend/ai.functions.ts:101-133 | Les générateurs existent à la demande, mais le Daily Brief automatique est explicitement non livré. |
| 16 | faite | src/backend/pattern-scan.server.ts:178-179; src/app/features/jarvis/components/ProposalsPanel.tsx:56-62 | Le scan planifié produit des propositions proactives visibles et actualisées dans Jarvis. |
