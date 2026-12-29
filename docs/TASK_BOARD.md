# Tableau des tâches

Règles : [`AGENT_COORDINATION.md`](AGENT_COORDINATION.md). Une ligne par tâche ;
ne modifier que la sienne, pour éviter les conflits. Un identifiant ne se
réutilise pas. Ordre et raisons : [`PRODUCT_ROADMAP.md`](PRODUCT_ROADMAP.md).

Statuts : **à prendre**, **en cours**, **bloquée**, **à intégrer**, **terminée**.
« Prévu » n'est pas une réservation : la tâche commence quand son statut passe
« en cours ».

## Tâches des agents

| ID | Prio | Tâche | Statut | Agent | Dépend de |
| --- | --- | --- | --- | --- | --- |
| TV-001 | P0 | Documents de coordination | terminée | Claude Mac | |
| TV-009 | P0 | Relire migrations, RLS, authentification, points d'entrée de la PR 273 | terminée | Claude Windows | |
| TV-007 | P0 | Mettre à jour les dépendances dans leur version majeure | terminée | Claude Mac | |
| TV-003 | P0 | Parcours complet avec un vrai compte, sur la préversion | bloquée | prévu : Claude Mac | OWN-1 |
| TV-014 | P1 | Corriger les 15 avertissements `exhaustive-deps` | à prendre | prévu : Claude Mac | |
| TV-008 | P1 | Évaluer le passage à zod 4 | à prendre | prévu : Claude Windows | TV-007, TV-009 |
| TV-002 | P1 | Régénérer `src/integrations/supabase/types.ts` | bloquée | prévu : Claude Mac | OWN-1 |
| TV-004 | P1 | Essayer l'extension sur Alltra et TradingView, en tirer des fixtures | bloquée | | comptes du propriétaire |
| TV-005 | P2 | Historique des marchés : source qui répond 403, à vérifier depuis Vercel | à prendre | | |
| TV-012 | P2 | Sortir `mistakeClusters` de `app/` | à prendre | prévu : OpenCode (Mac), essai | |
| TV-013 | P2 | Trier les issues ouvertes : faites, périmées, valables | à prendre | prévu : Hermes (Mac), essai | |
| TV-015 | P2 | Rendre 5 tests indépendants du séparateur de chemin Windows | en cours | OpenCode (Windows), essai, `claude/tv-015-chemins` | |
| TV-016 | P1 | Fiabiliser les webhooks de paiement : reprise après coupure, rotation du secret Stripe, coupon recréé | en cours | Claude Windows, `claude/tv-016-webhooks` | |
| TV-006 | P3 | Supprimer `shots4/` | terminée | session du Mac, à identifier | |

## Critères d'acceptation

Pour toutes : portes vertes, aucun test affaibli, compte rendu complet.

- **TV-009** : chaque point avec fichier, ligne, scénario et preuve ; failles transmises en privé.
- **TV-007** : `package.json` et `bun.lock` seulement ; aucune version majeure changée ;
  `bun audit --prod` relu, alertes restantes expliquées ; application lancée en local.
- **TV-003** : inscription, premier trade, import CSV, statistiques, déconnexion ; 1440 et 390 px ;
  compte de test supprimé ensuite.
- **TV-014** : 0 avertissement `exhaustive-deps` ; aucun désactivé sans raison écrite ; un test
  pour chaque vrai bug trouvé.
- **TV-008** : liste des ruptures dans les 10 fichiers concernés de `src/backend/`, décision
  écrite ; pas de code.
- **TV-002** : fichier généré, jamais édité ; typecheck vert.
- **TV-012** : plus aucun import de `app/` dans `src/modules/` ; textes et chiffres identiques ;
  `ARCHITECTURE.md` §2 mis à jour.
- **TV-013** : tableau numéro, état, preuve dans le code ; aucune issue fermée ni commentée.
- **TV-015** : `ecransSurSeed`, `liveSync`, `reachability` (2) et `themeCoverage` verts sous
  Windows et macOS ; aucune assertion affaiblie.
- **TV-016** : un test par cas, rouge avant le correctif ; aucun appel à Stripe en production.
- **TV-006** : preuve qu'aucun code, test ou script ne lit ce dossier (`AUDIT.md`, R.1).

## Décisions et actions du propriétaire

Aucun agent ne les fait sans son accord.

| ID | Action | Source |
| --- | --- | --- |
| OWN-1 | Appliquer les 4 migrations restantes, dans l'ordre, avant la fusion | PR 273 |
| OWN-2 | Fusionner la PR 273 | `memory/STATE.md` |
| OWN-3 | Allumer les tâches planifiées et les e-mails | `AUDIT.md`, « À décider » |
| OWN-4 | Compléter ou retirer les 10 langues partielles | `AUDIT.md`, R.5 |
| OWN-5 | Supprimer le compte de test `tv-capture-e2e` et ses fichiers | `memory/STATE.md` |
| OWN-6 | Neural Brain (PR 254, fermée) : reprendre ou abandonner | `memory/STATE.md` |
| OWN-7 | Fixer un plafond pour les modèles payés à l'usage, ou garder l'interdiction | `AI_USAGE_BUDGET.md` |
