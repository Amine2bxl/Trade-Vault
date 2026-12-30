# Capacités des agents

« Essai » : l'agent répond, mais la qualité de son travail sur ce dépôt n'a pas
encore été mesurée. Il commence par une tâche bornée, relue en entier.

| Agent | Peut faire | Ne fait pas | Confiance |
| --- | --- | --- | --- |
| Claude Mac | Architecture, moteurs de chiffres, sécurité, design, intégration | Production, fusion dans `main` | référence |
| Claude Windows | Relecture, vérification, coordination Windows, contrôle de Windows | Intégration finale | référence |
| OpenCode (Mac) | Code borné, avec un modèle au choix | Fichiers à accord obligatoire | essai |
| Hermes (Mac) | Lecture, tri, documentation | Fichiers à accord obligatoire | essai |
| Freebuff (Mac) | Inconnu : pas encore testé | Tout, tant qu'il n'est pas testé | aucune |
| OpenCode (Windows) | Code borné : TV-015, portes vertes du premier coup, aucun défaut à la relecture | Fichiers à accord obligatoire | essai réussi |
| Hermes (Windows) | Lecture, tri | Fichiers à accord obligatoire | essai |
| Muse (Windows) | Inconnu : pas encore testé | Tout, tant qu'il n'est pas testé | aucune |

Après chaque tâche, le coordinateur met à jour la ligne avec un fait : tâche,
portes passées du premier coup ou non, défauts trouvés en relecture.
