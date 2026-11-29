# Décisions (ajout seulement)

## D-001 — Pas d'adaptateur Alltra sans permission écrite
- Date : 2026-11-29 · Statut : acceptée (choix du propriétaire)
- Contexte : CGU d'Alltra §4 (17 mars 2026) interdisent outils automatisés sans permission écrite et reverse-engineering ; Alltra est aussi un concurrent (journal).
- Décision : construire tout ce qui ne dépend pas d'Alltra ; manifeste sans accès à alltra.app ; registre d'adaptateurs vide.
- Écartées : adaptateur DOM malgré les CGU ; alternative manuelle (capture + saisie).
- Conséquences : aucun trade Alltra lu tant que la permission manque ; demande à envoyer (`docs/BACKTEST_SYNC.md` §11).

## D-002 — Positions ouvertes hors de `trades`
- Date : 2026-11-29 · Statut : acceptée
- Contexte : un trade ouvert dans `trades` serait compté (BE, P&L) par chaque lecteur oubliant un filtre.
- Décision : table `platform_positions` (miroir), ligne de journal créée à la clôture, une seule fois.
- Écartée : colonne `status` sur `trades` + filtres dans tous les lecteurs.
- Conséquences : Journal/Analytics/Calendrier inchangés ; positions ouvertes visibles dans Réglages → Plateformes connectées.

## D-003 — Captures par `activeTab`
- Date : 2026-11-29 · Statut : acceptée
- Contexte : Chromium refuse `captureVisibleTab` avec une permission d'hôte ciblée (« Either the '<all_urls>' or 'activeTab' permission is required »), constaté par le test E2E.
- Décision : `activeTab` + raccourci `Alt+Shift+K` ; un geste par onglet de backtest.
- Écartée : `<all_urls>` (accès à tous les sites).
- Conséquences : geste à vérifier à la main (non automatisable).

## D-004 — Ingestion en rôle de service derrière un jeton d'extension
- Date : 2026-11-29 · Statut : acceptée
- Contexte : l'extension n'a pas de session Supabase ; partager le refresh token de l'app casserait sa rotation.
- Décision : code d'appairage 256 bits (10 min, usage unique) → jeton `tvx_…` (empreinte SHA-256, 30 j glissants, révocable) ; écritures par `platform_ingest_position` / `platform_attach_screenshot` (`service_role` seul).
- Écartées : JWT Supabase fabriqué ; refresh token partagé.
- Conséquences : exception documentée à « service-role réservé aux crons et webhooks » (`docs/BACKEND.md`).
