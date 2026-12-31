# Règles de délégation

## Déléguer ou non

Déléguer seulement si la tâche est indépendante, tient dans quelques fichiers et
se vérifie par une commande. Sinon, un coordinateur la fait lui-même.

| Travail | Qui |
| --- | --- |
| Migrations, RLS, authentification, paiement, `src/domain/`, `src/modules/` | Claude Mac ou Claude Windows, relu par l'autre |
| Design et navigation | Claude Mac |
| Intégration | Claude Mac |
| Refactorisation bornée, sans changement de comportement | OpenCode |
| Tri, inventaire, relecture de documents | Hermes |
| Vérification sous Windows | Claude Windows |

## Ce que contient une consigne

Identifiant de la tâche, but, fichiers autorisés, fichiers interdits, critères
d'acceptation, commandes à lancer, format du compte rendu.

## Limites de tout agent délégué

- Travaille dans son worktree, sur sa branche ; ne pousse pas, son coordinateur le fait.
- Ne lit aucun `.env`, n'ouvre ni Supabase, ni Vercel, ni Stripe.
- N'ajoute aucune dépendance.
- Pas de mode qui désactive les demandes d'autorisation.

## Choisir un modèle

Dans cet ordre, en s'arrêtant au premier qui suffit :

1. Une commande : `grep`, tests, typecheck, documentation du dépôt.
2. [`AI_RESEARCH_CACHE.md`](AI_RESEARCH_CACHE.md) : la réponse y est peut-être déjà.
3. Modèle local (Ollama), pour un texte court et sans enjeu.
4. Modèle gratuit ou déjà compris dans un abonnement, listé « utilisable » dans
   [`AI_PROVIDER_REGISTRY.md`](AI_PROVIDER_REGISTRY.md).
5. Modèle payé à l'usage ou de facturation inconnue : seulement avec un plafond
   fixé dans [`AI_USAGE_BUDGET.md`](AI_USAGE_BUDGET.md).

Le bon modèle est le moins cher qui réussit la tâche de façon fiable. Chaque
appel externe s'ajoute au journal du budget.

La même question n'est posée à plusieurs modèles que pour une décision difficile
à défaire. Aucune donnée d'utilisateur, aucun secret et aucune faille non
corrigée ne part chez un fournisseur externe.
