# Rapport de qualité

Dernier passage seulement ; l'historique est dans git.

## 2026-12-29 - refonte TV-026, TV-027, TV-028 et TV-030, sur macOS

| Contrôle | Résultat |
| --- | --- |
| Typecheck, application et extension | vert |
| Lint | 0 erreur, 50 avertissements |
| Build | vert |
| Tests : heure locale, New York, Auckland | 2 638 verts à chaque passage |
| Tests sous Windows (TV-027, TV-028, par Claude Windows) | 2 611, puis 2 619, 2 624 et 2 636 verts |
| Tests SQL | non lancés : aucune migration dans ce lot |
| Parcours (`flow.mjs`, base simulée) | 10 contrôles sur 10 sur Mac : import CSV, saisie du risque, rapport hérité sans ses chiffres invérifiables, rapport recalculé en méthode 3, aucune exception |
| Impression du rapport (bouton « Exporter en PDF ») | une page pour décembre (en cours) et octobre (clos) sur le compte de démonstration ; deux pages pour décembre avant l'équilibrage des colonnes |
| Monte-Carlo | capital, creux et objectif en 1440 et 390 px, sans débordement ni erreur ; « Moitié du risque » remplit la comparaison ; « Réinitialiser » rend le risque médian du journal |
| Checklist | plan vide refusé avec les champs manquants, puis rempli et verrouillé ; bureau et mobile |
| Visuel, 1440 et 390 px | pages connectées regardées, sans débordement ni erreur console ; vitrine et connexion regardées en 1440 px, vitrine sans débordement à 390 px |
| Traductions | clés français / anglais couvertes ; clés de TV-027 dans les 12 langues, celles de la checklist en français et anglais |
| Relecture à l'œil neuf (TV-029) | 7 défauts corrigés par TV-030 ; sur Mac, 1440 et 390 px : filtre annoncé et effaçable (Journal, Captures), terminal opaque et plein écran, page ouverte en haut, retour à la position quittée ; Échap ferme la capture sans fermer le formulaire (1440 px) |
| Migrations de la PR 273 | répétées sur Postgres 17, pas exécutées en production |

Pas fait : vrai compte (TV-003), Safari, téléphone physique, mesure de
performance, lecteur d'écran, page
Statistiques avec des trades rapprochés du calendrier économique, dialogue
d'impression réel, profil multi-compte réel, longue synthèse IA dans le PDF,
glisser au doigt et vitesse de Monte-Carlo sur un appareil lent.
