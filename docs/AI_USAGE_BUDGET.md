# Budget d'usage de l'IA

## Plafonds

Fixés par le propriétaire (OWN-7). Aucun chiffre n'est supposé à sa place.

| Limite | Valeur |
| --- | --- |
| Par jour | non fixée |
| Par semaine | non fixée |
| Par fournisseur | non fixée |
| Par tâche | non fixée |
| Seuil d'alerte | non fixé |
| Seuil d'arrêt | non fixé |

**Tant que rien n'est fixé** : aucun appel payé à l'usage ou de facturation
inconnue. Restent permis les outils locaux, les modèles locaux, les offres
gratuites et les sessions Claude ouvertes par le propriétaire.

## Quand un seuil est atteint

- **Alerte** : prévenir le coordinateur de la machine ; plus d'appel facultatif.
- **Arrêt** : tout appel payant s'arrête. Outil local, ou réaffectation. Dépasser
  un plafond demande l'accord du propriétaire, avant l'appel.

## Avant un appel externe

1. La réponse est-elle dans la documentation ou [`AI_RESEARCH_CACHE.md`](AI_RESEARCH_CACHE.md) ?
2. Un autre agent s'en occupe-t-il déjà ([`TASK_BOARD.md`](TASK_BOARD.md)) ?
3. Un script ou un modèle local suffit-il ?
4. La question contient-elle un secret, une donnée d'utilisateur ou une faille
   non corrigée ? Alors elle ne part pas.

## Journal

Origine des chiffres : **M** mesuré sur la machine, **F** donné par le
fournisseur, **E** estimé par un outil d'après un tarif public. Un chiffre
absent s'écrit « inconnu ».

| Date | Agent | Fournisseur, modèle | Tâche | But | Appels | Entrée | Sortie | Coût | Utile |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-12-29 | OpenCode (Mac) | Groq, `gpt-oss-120b` | TV-001 | Disponibilité | 1 | 6 341 (M) | 10, plus 21 de réflexion (M) | 0,002 $ (E) ; facturé : inconnu | oui |
| 2026-12-29 | OpenCode (Mac) | Ollama, `qwen2.5-coder:7b` | TV-001 | Disponibilité | 1 | environ 2 100 en tout (M) | compris | 0 | oui |
| 2026-12-29 | Hermes (Mac) | Nous Portal | TV-001 | Disponibilité | 1 | 8 332 en tout (M) | compris | inconnu ; offre gratuite | oui |
| 2026-12-29 | Codex (Mac) | ChatGPT | TV-001 | Disponibilité | 1 | inconnu | aucune : refusé | inconnu | oui : limite constatée |
| 2026-12-29 | OpenCode (Windows) | OpenCode, `deepseek-v4.1-flash-free` | TV-001, TV-015 | Disponibilité, puis code | 2 tâches | inconnu | inconnu | 0 : modèle affiché gratuit (F) | oui |
| 2026-12-29 | OpenCode (Windows) | OpenCode, `deepseek-v4.1-flash-free` | TV-027 | Relecture d'un diff de 40 Ko | 2 | inconnu | aucune : délai dépassé (150 s, puis 540 s) | 0 : modèle affiché gratuit (F) | non |
| 2026-12-29 | Hermes (Windows) | inconnu | TV-001 | Disponibilité | 1 | inconnu | inconnu | inconnu | oui |

## Constats

- Une question d'un mot coûte 6 000 à 8 000 jetons par OpenCode ou Hermes : leurs
  consignes partent à chaque appel. Regrouper les petites demandes, ou appeler
  Ollama directement (31 jetons d'entrée pour la même question).
- `opencode-cli run` lancé en arrière-plan reste bloqué sans rien envoyer si son entrée
  standard est ouverte : ajouter `</dev/null`.
- `deepseek-v4.1-flash-free` : gratuit pour un temps limité ; selon la documentation d'OpenCode,
  aucune conservation et aucun entraînement sur les données. D'autres modèles gratuits en font.
