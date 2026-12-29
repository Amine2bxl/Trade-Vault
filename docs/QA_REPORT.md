# Rapport de qualité

Dernier passage seulement ; l'historique est dans git.

## 2026-12-29 — `da29312e` et documents de coordination, sur macOS

| Contrôle | Résultat |
| --- | --- |
| Typecheck, application et extension | vert |
| Lint | 0 erreur, 61 avertissements |
| Build | vert |
| Tests : heure locale, New York, Auckland | 2 567 verts à chaque passage |
| Tests SQL | non lancés ici (pas de Postgres) ; verts en CI sur `da29312e` |
| Préversion Vercel | déployée pour `da29312e` ; pages non ouvertes dans ce passage |
| Traductions | clés français / anglais couvertes par les tests ; 10 langues partielles |
| Dépendances | mises à jour à faire (TV-007) |
| Responsive et visuel | non lancés : aucun changement d'interface ; dernier passage dans [`AUDIT.md`](AUDIT.md) |
| Performance | non mesurée ; dernière mesure dans [`AUDIT.md`](AUDIT.md) |
| Migrations, RLS, points d'entrée | revue en cours par Claude Windows (TV-009) |
| Parcours avec un vrai compte | jamais fait (TV-003) |

Avertissements du lint : 27 `only-export-components`, 18 `no-explicit-any`,
15 `exhaustive-deps`, 1 variable inutilisée.
