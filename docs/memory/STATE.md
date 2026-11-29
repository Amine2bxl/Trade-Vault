# État du projet — mémoire durable

## Objectif
TradeVault : journal de trading et espace de performance, Jarvis coach IA.
Chantier en cours : synchro automatique des backtests (Alltra Optimizer) par extension Chrome.

## État actuel (2026-11-29)
- Synchro des backtests EN PRODUCTION : PR #257 fusionnée dans `main` (`ea13b05`), migrations
  `backtest_platforms` et `backtest_any_site` appliquées sur Supabase le 2026-11-29 (vérifiées :
  tables, contraintes, fonctions service_role seulement, RLS, temps réel ; trades existants intacts).
- PR #258 (branche `claude/awesome-allen-lrb678`, NON fusionnée, attend l'accord du propriétaire) :
  ouverture auto du `TradeModal` ; extension v0.4.0 : fenêtre de validation ouverte seule à chaque
  trade clos (2 captures, risque, entrée/sortie, R ; plan, qualité /5, note), captures forcées
  (`<all_urls>` à l'activation, D-006), panneau latéral, lien `/journal?trade=`. Aucune migration.
- Extension : détecteur générique, tout site activé (D-005), TradingView compris. Aucune vraie
  plateforme encore vérifiée.
- Portes vertes : typecheck, lint (0 erreur), build, 2 265 tests (UTC, New York, Auckland),
  SQL, extension (typecheck, 48 tests, E2E Chromium 44/44).

## Décisions clés
- D-001 (remplacée par D-005) : pas d'adaptateur Alltra sans permission écrite.
- D-005 : extension générique sur tout site de backtest, sans attendre Alltra — risque CGU accepté par le propriétaire.
- D-002 : positions ouvertes dans `platform_positions`, jamais dans `trades` — aucune stat ne peut compter un trade ouvert.
- D-006 (remplace D-003) : captures forcées, `<all_urls>` demandé à l'activation d'un site ; détecteur limité aux sites activés.
- D-004 : ingestion en rôle de service derrière un jeton d'extension (empreinte), écritures par fonctions SQL.

## Prochaines étapes
1. Fusionner PR #258 (sur demande du propriétaire), puis tester v0.4.0 sur sa vraie plateforme et
   sur TradingView ; ajuster le parseur sur leurs textes réels.
2. Publication Chrome Web Store (fiche, politique de confidentialité, justification des permissions).
3. Régénérer `src/integrations/supabase/types.ts` (tables `platform_*` absentes des types générés).

## Questions ouvertes
- Exempter le compte de backtest de la limite de comptes de l'offre gratuite ? (aujourd'hui : non)
- Publication sur le Chrome Web Store (compte développeur, fiche, politique de confidentialité).
