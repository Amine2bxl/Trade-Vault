# État du projet — mémoire durable

## Objectif
TradeVault : journal de trading et espace de performance, Jarvis coach IA.
Chantier en cours : synchro automatique des backtests (Alltra Optimizer) par extension Chrome.

## État actuel (2026-11-29)
- Synchro des backtests EN PRODUCTION : PR #257 fusionnée dans `main` (`ea13b05`), migrations
  `backtest_platforms` et `backtest_any_site` appliquées sur Supabase le 2026-11-29 (vérifiées :
  tables, contraintes, fonctions service_role seulement, RLS, temps réel ; trades existants intacts).
- Extension v0.2.0 (`extension/release`, `bun run ext:zip`) : détecteur générique, tout site de
  backtest activé (D-005). Aucune vraie plateforme encore vérifiée.
- Portes vertes : typecheck, lint (0 erreur), build, 2 260 tests (UTC, New York, Auckland),
  SQL, extension (typecheck, build, 48 tests, E2E Chromium 33/33).

## Décisions clés
- D-001 (remplacée par D-005) : pas d'adaptateur Alltra sans permission écrite.
- D-005 : extension générique sur tout site de backtest, sans attendre Alltra — risque CGU accepté par le propriétaire.
- D-002 : positions ouvertes dans `platform_positions`, jamais dans `trades` — aucune stat ne peut compter un trade ouvert.
- D-003 : captures via `activeTab` (geste par onglet), pas `<all_urls>` — host permission ciblée insuffisante (constaté).
- D-004 : ingestion en rôle de service derrière un jeton d'extension (empreinte), écritures par fonctions SQL.

## Prochaines étapes
1. Tester l'extension sur la vraie plateforme du propriétaire ; ajuster le parseur sur ses textes réels.
2. Publication Chrome Web Store (fiche, politique de confidentialité, justification des permissions).
3. Régénérer `src/integrations/supabase/types.ts` (tables `platform_*` absentes des types générés).

## Questions ouvertes
- Exempter le compte de backtest de la limite de comptes de l'offre gratuite ? (aujourd'hui : non)
- Publication sur le Chrome Web Store (compte développeur, fiche, politique de confidentialité).
