# Rapport de qualité

Dernier passage seulement ; l'historique est dans git.

## 2026-12-29 — `1c70ae79` (TV-007), sur macOS

| Contrôle | Résultat |
| --- | --- |
| Typecheck, application et extension | vert |
| Lint | 0 erreur, 61 avertissements |
| Build | vert |
| Tests : heure locale, New York, Auckland | 2 567 verts à chaque passage |
| Tests sous Windows (`da29312e`, par Claude Windows) | 2 562 verts, 5 rouges : séparateur de chemin dans les tests (TV-015) |
| Tests SQL | non lancés ici (pas de Postgres) ; verts en CI sur `da29312e` |
| Préversion Vercel | déployée pour `da29312e` ; pages non ouvertes dans ce passage |
| Traductions | clés français / anglais couvertes par les tests ; 10 langues partielles |
| Dépendances | `bun audit` : de 50 alertes à 4 ; restent zod 3 (TV-008), esbuild et deux de `minimatch`, outils de développement |
| Responsive et visuel | 19 pages connectées en 1440 et 390 px, base simulée : aucun débordement, aucune erreur console ; trois pages regardées |
| Performance | non mesurée ; dernière mesure dans [`AUDIT.md`](AUDIT.md) |
| Migrations de la PR 273 | relues par Claude Windows : rien ne s'oppose à les appliquer dans l'ordre ; pas exécutées en production |
| Parcours avec un vrai compte | jamais fait (TV-003) |

Avertissements du lint : 27 `only-export-components`, 18 `no-explicit-any`,
15 `exhaustive-deps`, 1 variable inutilisée.
