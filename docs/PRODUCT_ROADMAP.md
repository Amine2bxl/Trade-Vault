# Feuille de route : ordre d'exécution

Ce document fixe l'**ordre**. Le détail de chaque sujet reste dans
[`ROADMAP.md`](ROADMAP.md), [`AUDIT.md`](AUDIT.md) et
[`EXECUTION_2.0.md`](EXECUTION_2.0.md) ; les tâches, dans [`TASK_BOARD.md`](TASK_BOARD.md).

**Objectif mesuré** : l'activation. Beaucoup d'inscrits, peu de premiers trades,
presque aucun retour après sept jours. Un chantier qui n'aide ni l'activation, ni
la rétention, ni la fiabilité attend.

## 1. Sortir la PR 273

L'écran de départ, l'import fiable, le journal gratuit illimité et la refonte visuelle sont écrits
mais pas en production. Rien d'autre n'a autant d'effet sur l'activation.

- Fait : revue des migrations et des accès (TV-009), dépendances (TV-007).
- Reste : Rapports et Monte Carlo (TV-028).
- Propriétaire : quatre migrations dans l'ordre, puis fusion (OWN-1, OWN-2).
- Parcours complet avec un vrai compte (TV-003).

## 2. Fiabiliser

- Dépendances manquantes dans les hooks React : un bug réel du journal est venu
  de là (TV-014).
- Webhooks de paiement (TV-016).
- Validation des entrées : passage à zod 4 à évaluer (TV-008).
- Types Supabase régénérés (TV-002).
- Extension essayée sur les vrais sites (TV-004).

## 3. Activer et retenir

Après deux semaines de mesures dans `/dev/growth` :

- Import : NinjaTrader, TradingView, TopStep et les rapports MetaTrader 4 et 5
  (TV-017) sont reconnus. Ajouter Excel (TV-021), puis Rithmic, cTrader et IBKR,
  avec de vrais fichiers (G1).
- Synchronisation MetaTrader 5 : les concurrents l'offrent gratuitement (TV-018).
- Partager en image, montants masqués par défaut : trade fait (TV-019), mois à faire (TV-023).
- Rendement par prop firm : payouts moins frais (TV-020).
- Règles de prop firms préchargées (G2).
- E-mails du premier trade, une fois les clés posées (OWN-3).

L'ordre de cette étape dépend des mesures : il sera revu à ce moment-là.

## 4. Alléger le code

- `TradeModal.tsx` (1 867 lignes), `Onboarding.tsx` (1 815), `App.tsx` (1 739) :
  à découper, un fichier à la fois, sans changement de comportement.
- Fait : `modules/patterns` ne dépend plus de `app/` (TV-012).

## Hors programme

Replay de marché, réseau social, duels : présents chez les concurrents, écartés
ici ([`AI_RESEARCH_CACHE.md`](AI_RESEARCH_CACHE.md)). Nouveaux agents IA dans le produit, RAG et MCP : sans
effet démontré sur l'activation. À rouvrir sur décision du propriétaire.

La refonte visuelle est rouverte depuis le 2026-12-29 par le propriétaire :
TV-026 et TV-027, décision D-042.
