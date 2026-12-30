# Fournisseurs d'IA pour le développement

Outils des agents, à ne pas confondre avec les fournisseurs de Jarvis
([`AI.md`](AI.md)). Seulement des faits vérifiés. Aucun identifiant ni nom de
compte ici : le dépôt est public. Toutes les connexions sont celles du propriétaire.

« Facturation inconnue » vaut « payé à l'usage » : on ne s'en sert pas sans plafond.

## Services utilisables

Vérifiés le 2026-12-29, depuis le Mac.

| Fournisseur | Modèle vérifié | Accès | État | Facturation | Mesure de l'usage |
| --- | --- | --- | --- | --- | --- |
| Claude | Opus 5.6 | Claude Code | disponible | compte du propriétaire, détail non vérifié | non relevée |
| Ollama | `qwen2.5-coder:7b` | local | répond | gratuit, sur la machine | jetons, dans la réponse de l'API |
| Nous Portal | choisi par Hermes | Hermes | répond | offre gratuite, affichée par `hermes status` | `hermes insights`, `--usage-file` |

## Services à ne pas utiliser pour l'instant

| Fournisseur | Accès | État | Pourquoi | Mesure de l'usage |
| --- | --- | --- | --- | --- |
| Groq (`gpt-oss-120b`) | OpenCode | répond | facturation inconnue | `opencode stats --cost` |
| Anthropic par clé d'API | OpenCode | clé présente, non testée | payé à l'usage | `opencode stats --cost` |
| OpenAI | OpenCode | connexion présente, non testée | facturation inconnue | `opencode stats --cost` |
| OpenCode Go | OpenCode | clé présente, non testée | facturation inconnue | `opencode stats --cost` |
| ChatGPT / Codex | site dans Chrome, application | Codex : limite atteinte ; ChatGPT (site) : une question répondue le 2026-12-29 | retour annoncé le 2027-01-25 | message de limite seulement |
| Gemini (Google) | site dans Chrome, application | connecté sur le site, une question répondue le 2026-12-29 | non vérifié | inconnue |
| Perplexity | aucun | non connecté | - | - |
| Grok | aucun | non connecté | - | - |

Sous Windows, OpenCode répond avec `deepseek-v4.1-flash-free` par défaut
(vérifié par Claude Windows le 2026-12-29) : un modèle nommé gratuit, dont les
conditions n'ont pas été lues.

## Tarifs et limites

Aucun montant ni quota n'est recopié ici : ils changent. Pages officielles,
joignables le 2026-12-29, contenu non relu :

| Fournisseur | Page |
| --- | --- |
| Anthropic | <https://claude.com/pricing> |
| OpenAI | <https://openai.com/api/pricing/> |
| Groq | <https://groq.com/pricing>, limites : <https://console.groq.com/docs/rate-limits> |
| OpenCode Go | <https://opencode.ai/docs/go> |
| Gemini | <https://ai.google.dev/pricing> |
| Perplexity | <https://docs.perplexity.ai/getting-started/pricing> |
| Grok | <https://docs.x.ai/docs/models> |

## Piège

Le connecteur nommé « Gemini » dans Claude est la plateforme d'échange de
cryptomonnaies, pas l'IA de Google. Aucun agent ne s'en sert sur ce projet.
