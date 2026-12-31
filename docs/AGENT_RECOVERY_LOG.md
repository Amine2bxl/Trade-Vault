# Continuité et reprise

Ordre à respecter : **préserver** le travail, **rétablir** le service, **vérifier**
l'état, puis reprendre.

## Ce qui déclenche une reprise

Seulement un fait observé : erreur d'un outil, message de limite d'usage,
exécution échouée, session arrêtée, ou annonce du propriétaire. Un silence n'est
pas une preuve : un agent lent n'est pas un agent en panne. Un quota non affiché
par le fournisseur s'écrit « inconnu ».

Rien ne surveille les agents en continu : une panne se découvre quand un
coordinateur travaille, regarde ou reçoit un message.

## Procédure

1. Marquer l'agent « indisponible » dans `AGENT_STATUS.md`, avec le message exact.
2. Trouver sa tâche, sa branche et son worktree ; lire `git status`, `git diff`, `git log`.
3. Préserver : commiter le travail non commité sur la branche de tâche, avec
   « EN COURS » dans le message. Ne rien effacer, ne rien réinitialiser. Un fichier
   suspect (secret, données) reste hors du commit et se signale au propriétaire.
4. Remplir le point de reprise : fait, reste, dépendances, blocage.
5. Mettre à jour `TASK_BOARD.md` et `FILE_OWNERSHIP.md`, puis le journal ci-dessous.
6. Décider : attendre, relancer une fois si la cause est connue et levée, ou
   réaffecter. Jamais de relance à l'aveugle ni en boucle.

Sur l'autre machine, un travail non poussé est **invisible** : l'étape 3 ne peut
se faire que sur la machine de l'agent. D'où la règle suivante.

## Points de reprise

Le coordinateur commite et pousse la branche d'une tâche en cours avant toute
pause, et avant une opération longue ou risquée. Une branche de tâche n'est pas
une livraison : elle peut contenir un travail inachevé, jamais un secret ni une
faille non corrigée.

Un bloc par tâche en cours, retiré quand elle est intégrée :

```
### TV-000
Agent, machine :
Branche, worktree :
Dernier commit :
Fichiers modifiés :
Non commité :
Fait :
Reste :
Tests lancés, résultats :
Blocage :
Prochaine action :
```

**En cours :** TV-022 et TV-024, Claude Windows ; rien à reprendre hors des branches
`claude/tv-022-recharts3` et `claude/tv-024-zod4`.

## Remplaçants

Selon la disponibilité réelle dans `AGENT_STATUS.md` et les limites de
[`AGENT_DELEGATION_RULES.md`](AGENT_DELEGATION_RULES.md).

| Indisponible | Remplaçant |
| --- | --- |
| OpenCode | OpenCode de l'autre machine, ou un coordinateur |
| Hermes | un coordinateur, ou OpenCode pour une tâche d'automatisation |
| Freebuff | un coordinateur, avec des sources de sécurité vérifiées |
| Muse | OpenCode ou un coordinateur |
| Service d'IA externe | outil local, puis un autre service déjà autorisé |
| Claude Windows | Claude Mac |
| Claude Mac | Claude Windows, à titre temporaire |

Le remplaçant relit le point de reprise, vérifie la branche et rejoue les tests
avant d'écrire une ligne. Il garde la même branche.

## Quand Claude Mac est indisponible

Claude Windows prend le relais sur l'annonce du propriétaire ou un message
d'arrêt ou de limite. Il peut attribuer des tâches, accorder des fichiers et
intégrer dans la branche globale. Les accords du propriétaire ne changent pas :
`main`, production, migrations, dépenses. Il note chaque décision globale dans le
journal ; Claude Mac les relit à son retour, avant toute nouvelle intégration.

## Limite d'usage atteinte

1. Arrêter les appels à ce fournisseur : aucune boucle de nouvelles tentatives.
2. Préserver la tâche.
3. Continuer avec un outil local ou un modèle autorisé moins cher, sinon réaffecter.
4. Noter l'incident et la date de retour **annoncée** par le fournisseur.

Ne jamais contourner une limite : ni autre compte, ni autre clé.

## Journal

| Date | Agent ou service | Fait observé | Tâche touchée | Décision |
| --- | --- | --- | --- | --- |
| 2026-12-29 | Codex (ChatGPT, Mac) | Limite d'usage au premier essai ; retour annoncé le 2027-01-25 | aucune | Écarté, pas de nouvel essai avant cette date |
