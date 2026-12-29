# Fichiers réservés

Règles : [`AGENT_COORDINATION.md`](AGENT_COORDINATION.md). Une réservation dure
le temps d'une tâche. Réserver au plus juste : des fichiers ou un dossier de
feature, jamais `src/` entier.

## Réservations en cours

| Tâche | Agent | Fichiers |
| --- | --- | --- |
| TV-015 | OpenCode (Windows) | `tests/ecransSurSeed.test.tsx`, `tests/liveSync.test.ts`, `tests/reachability.test.ts`, `tests/themeCoverage.test.ts` |
| TV-012 | OpenCode (Mac) | `src/domain/mistakeClusters.ts`, `src/app/types.ts` (réexport), `src/app/trading/mistakeClusters.ts`, `src/modules/patterns/detectors.ts`, `src/modules/patterns/derive.ts` |
| TV-016 | Claude Windows | `src/backend/billing.server.ts`, `src/backend/crypto-pay.server.ts`, `src/backend/promo.server.ts`, `tests/paymentWebhooks.test.ts` |

Exception : chaque coordinateur modifie les lignes de ses tâches dans
`TASK_BOARD.md` et dans ce fichier sans demander d'accord. Les autres documents
de coordination sont tenus par Claude Mac ; Claude Windows y remplit les parties
Windows.

## Accord obligatoire de Claude Mac

Ces fichiers touchent toute l'application ou plusieurs tâches à la fois.

| Fichiers | Pourquoi |
| --- | --- |
| `supabase/migrations/` | Base réelle ; additif seulement, ordre des dates |
| `src/integrations/supabase/` | Client et authentification ; `types.ts` est généré |
| `src/backend/require-admin.ts`, `src/backend/require-pro.ts`, `src/backend/admin-access.ts` | Contrôle d'accès |
| `src/server.ts`, `vercel.json` | Endpoints, en-têtes de sécurité, tâches planifiées |
| `package.json`, `bun.lock`, `vite.config.ts` | Dépendances et build |
| `src/styles.css`, `src/app/theme/`, `src/app/utils/themes.ts` | Thème commun |
| `src/shared/ui/` | Primitives utilisées partout |
| `src/app/types.ts`, `src/app/shell/navigation.ts`, `src/app/shell/pageModules.ts` | Liste des écrans et navigation |
| `src/domain/` | Calculs partagés client et serveur |
| `.github/workflows/` | Portes CI |

## Fichiers partagés sans réservation

- `src/app/i18n/translations.ts` et `src/app/i18n/locales/` : ajouter ses clés
  près de celles de sa feature, ne pas réordonner ni reformater.
- `src/routeTree.gen.ts` : généré ; en cas de conflit, relancer `bun run build`.
- `docs/CHANGELOG.md`, `docs/memory/` : ajouter, ne pas réécrire les entrées des autres.
