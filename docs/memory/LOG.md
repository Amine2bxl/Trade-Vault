# Journal (ajout seulement)

## 2026-11-29 — Synchro des backtests, fondations
- Livré : migration `backtest_platforms`, `src/modules/platforms`, `/api/platforms/*`, `extension/`, Réglages → Plateformes connectées, `docs/BACKTEST_SYNC.md`.
- Erreur trouvée par l'E2E : la fenêtre ouverte en onglet était refusée (contrôle `!sender.tab`) → contrôle par origine de l'extension.
- Erreur trouvée par l'E2E : `captureVisibleTab` refusé avec permission d'hôte ciblée → `activeTab` (D-003).
- Commandes utiles : `bun run ext:build|ext:zip|ext:typecheck|ext:e2e`, `bash scripts/test-sql.sh`.
- Dev local : `npx vite dev --host 127.0.0.1` (IPv6 indisponible dans le conteneur) ; banc `/dev/ui?screen=platforms&state=connected`.
- Leçon : les tests de mutation sur le SQL (stop initial, risque ressaisi) ont confirmé que les assertions mordent.
