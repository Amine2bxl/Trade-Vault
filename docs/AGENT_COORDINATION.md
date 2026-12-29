# Coordination des agents

GitHub fait foi, pour le code comme pour ces documents. Une décision qui n'est
pas poussée n'existe pas pour l'autre machine.

## Rôles

| Rôle | Agent | Fait |
| --- | --- | --- |
| Propriétaire | humain | Fusion dans `main`, production, migrations, dépenses, arbitrage final |
| Directeur technique | Claude Mac | Feuille de route, architecture, accords sur les fichiers partagés, intégration |
| Coordinateur adjoint | Claude Windows | Coordination des agents Windows ; relais temporaire de Claude Mac ([`AGENT_RECOVERY_LOG.md`](AGENT_RECOVERY_LOG.md)) |
| Agent | tout autre agent | Une tâche à la fois, dans ses fichiers réservés |

## Branches

- **Branche globale** : `feat/tradevault-global`, tenue par Claude Mac. Elle
  part de `da29312e`, la tête de la PR 273. Tout le travail des agents y arrive.
- **[PR 273](https://github.com/Amine2bxl/Trade-Vault/pull/273)** : la seule
  PR vers `main`. Elle reçoit la branche globale, poussée par Claude Mac seul,
  une fois un lot relu et ses portes vertes (choix du propriétaire du
  2026-12-29). Après TV-028, on n'y ajoute plus que des correctifs bloquants.
  Une fois fusionnée, la branche globale ouvre l'unique PR suivante.
- **Branche de tâche** : `claude/<id>-<sujet>` (ex. `claude/tv-012-motifs`),
  créée depuis la branche globale à jour, dans son propre worktree :

```bash
git fetch origin
git worktree add --no-track -b claude/tv-012-motifs .claude/worktrees/tv-012 origin/feat/tradevault-global
```

## Prendre une tâche

Les deux coordinateurs (Claude Mac, Claude Windows) réservent pour les agents
de leur machine. Un agent ne se réserve rien lui-même.

1. `git fetch origin`, puis relire `TASK_BOARD.md` et `FILE_OWNERSHIP.md` sur la branche globale.
2. Vérifier les branches actives : aucun travail en double.
3. Dans un seul commit, passer la tâche « en cours » avec son agent et sa branche,
   et réserver ses fichiers.
4. Pousser ce commit sur la branche globale, **avant** de toucher au code. Il ne
   contient que ces deux documents.
5. Push refusé : récupérer, relire. Si l'autre machine a pris la tâche ou les
   mêmes fichiers, elle garde la main.

## Chevauchement

Un fichier déjà réservé, ou de la liste à accord obligatoire, demande l'accord
de Claude Mac (de Claude Windows en son absence). Les coordinateurs se parlent
par message direct entre leurs sessions ; un accord n'est valable qu'une fois
écrit dans `FILE_OWNERSHIP.md`. Sans accord, la tâche passe « bloquée ».

## Intégrer

1. Fusionner la branche globale dans la branche de tâche, puis passer les
   portes de [`DEVELOPMENT.md`](DEVELOPMENT.md) §3.
2. Le coordinateur de la machine relit le diff et rejoue les portes : le compte
   rendu d'un agent n'est pas une preuve.
3. Claude Windows transmet à Claude Mac ce qu'il a validé.
4. Claude Mac relit, fusionne dans la branche globale et ajoute une ligne à
   [`INTEGRATION_LOG.md`](INTEGRATION_LOG.md).
5. La tâche passe « terminée », ses fichiers sont libérés.

## Compte rendu

Rendu au coordinateur de la machine :

```
Tâche :
Agent :
Fichiers modifiés :
Changements :
Tests lancés :
Résultats :
Commit :
Reste à faire :
Pour l'intégration :
```

Un test non lancé s'écrit « non lancé », avec la raison.

## Recherche externe

Avant de reprendre un composant ou d'ajouter une dépendance, noter : source
d'origine, documentation officielle, dépôt, licence, maintenance, compatibilité,
dépendances, sécurité, performance, proposition d'intégration. Aucune copie sans
cette fiche, consignée dans [`AI_RESEARCH_CACHE.md`](AI_RESEARCH_CACHE.md).

## Où écrire quoi

| Information | Endroit |
| --- | --- |
| Avancement d'une tâche, blocage | `TASK_BOARD.md` |
| Fichiers réservés | `FILE_OWNERSHIP.md` |
| Décision durable | `memory/DECISIONS.md`, résumée dans `memory/STATE.md` |
| Changement de structure | `ARCHITECTURE.md` et `CHANGELOG.md` |
| Disponibilité d'un agent, panne | `AGENT_STATUS.md`, `AGENT_RECOVERY_LOG.md` |
| Résultat des portes, contribution intégrée | `QA_REPORT.md`, `INTEGRATION_LOG.md` |
| Faille non corrigée | jamais ici : message direct au coordinateur ou au propriétaire |
