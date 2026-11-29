# État du projet — mémoire durable

## Objectif
TradeVault : journal de trading et espace de performance, Jarvis coach IA.
Chantier en cours : synchro automatique des backtests (Alltra Optimizer) par extension Chrome.

## État actuel (2026-11-29)
- Branche `claude/awesome-allen-lrb678` : fondations de la synchro des backtests livrées et testées
  (migration `20261129120000_backtest_platforms`, `src/modules/platforms`, `/api/platforms/*`,
  `extension/`, Réglages → Plateformes connectées). Voir `docs/BACKTEST_SYNC.md`.
- Adaptateur Alltra NON écrit (D-001). Migration NON appliquée en production (la branche de
  preview Supabase la valide).
- Portes vertes : typecheck, lint (0 erreur), build, 2 236 tests (UTC, New York, Auckland),
  SQL, extension (typecheck, build, 23 tests, E2E Chromium 21/21).

## Décisions clés
- D-001 : pas d'adaptateur Alltra sans permission écrite — CGU Alltra §4 (bots/scrapers, reverse-engineering).
- D-002 : positions ouvertes dans `platform_positions`, jamais dans `trades` — aucune stat ne peut compter un trade ouvert.
- D-003 : captures via `activeTab` (geste par onglet), pas `<all_urls>` — host permission ciblée insuffisante (constaté).
- D-004 : ingestion en rôle de service derrière un jeton d'extension (empreinte), écritures par fonctions SQL.

## Prochaines étapes
1. Envoyer la demande d'autorisation à Alltra (modèle `docs/BACKTEST_SYNC.md` §11).
2. Appliquer la migration via la preview Supabase puis en production.
3. Si permission : écrire l'adaptateur sur captures réelles de l'Optimizer, tester à la main.

## Questions ouvertes
- Exempter le compte de backtest de la limite de comptes de l'offre gratuite ? (aujourd'hui : non)
- Publication sur le Chrome Web Store (compte développeur, fiche, politique de confidentialité).
