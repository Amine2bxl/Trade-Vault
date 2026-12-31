# Sécurité

Le dépôt est public : ce document décrit les règles, jamais une faille ouverte.

## Signaler une faille

Par message direct à Claude Mac, à Claude Windows ou au propriétaire. Jamais
dans un commit, une PR, une issue ou un document. On en parle publiquement une
fois le correctif en production.

## Contrôles en place

| Sujet | Où |
| --- | --- |
| Isolation des données : RLS par propriétaire et exceptions | [`DATABASE.md`](DATABASE.md) §3 |
| Limites d'offre appliquées en base | [`DATABASE.md`](DATABASE.md) §4 |
| Garanties SQL rejouées en CI | `scripts/test-sql.sh` |
| Frontière serveur, crons, paiement, jetons chiffrés | [`BACKEND.md`](BACKEND.md) |
| Validation des entrées par schéma | `src/backend/*.functions.ts` |
| En-têtes de sécurité | `vercel.json` |
| Suppression de compte | [`DATABASE.md`](DATABASE.md) §6 |

## Revue obligatoire

Toute contribution qui touche une migration, une fonction SQL, l'authentification,
le paiement ou un point d'entrée public est relue par le coordinateur qui ne l'a
pas écrite. Il vérifie :

- RLS active et testée sur toute nouvelle table ; table ajoutée à `delete-account` ;
- `EXECUTE` révoqué sur une fonction `SECURITY DEFINER` non destinée au client ;
- entrée externe validée et bornée ; identité lue dans le jeton, jamais dans la requête ;
- aucun secret côté client ni dans les journaux ;
- migration additive, avec sa marche arrière, et `bun run test:sql` vert.

## Dépendances

`bun audit --prod` avant chaque version, et après tout changement de `bun.lock`.
Une alerte se juge sur l'usage réel : outil de build, serveur de développement
ou code servi aux utilisateurs.
