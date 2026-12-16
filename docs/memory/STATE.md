# État du projet — mémoire durable

## Objectif
TradeVault : journal de trading et espace de performance, Jarvis coach IA.
Chantiers : synchro des backtests par extension Chrome ; refonte visuelle de l'app (Inter, icônes, anti-gabarit).

## État actuel (2026-12-12)
- PR #260 (branche `claude/amazing-newton-wjoagz`, brouillon) : TradeModal 8 captures + note 5 000 caractères ;
  Inter partout (D-008) ; icônes Phosphor + jeu métier (D-009) ; passe anti-gabarit sur l'app connectée. Non fusionnée.
- Synchro des backtests EN PRODUCTION : PR #257 fusionnée dans `main` (`ea13b05`), migrations
  `backtest_platforms` et `backtest_any_site` appliquées sur Supabase le 2026-11-29 (vérifiées :
  tables, contraintes, fonctions service_role seulement, RLS, temps réel ; trades existants intacts).
- PR #258 FUSIONNÉE dans `main` (`e2f8629`) et DÉPLOYÉE le 2026-11-29 (routes `/api/platforms/*`
  vérifiées en production : 401 sans jeton). Contenu : ouverture auto du `TradeModal` ; extension
  v0.5.0 = mini TradeVault (compte au choix D-007, journal, calendrier, confirmation visuelle),
  fenêtre de validation à chaque trade clos, captures forcées (D-006), lien `/journal?trade=`.
- Branche `claude/awesome-allen-lrb678` (PR #259, NON fusionnée) : extension v0.6.0 — un trade par ordre
  d'entrée (D-010), adaptateurs Alltra / TradingView / générique NON vérifiés sur les vrais sites,
  revue dans la page (D-011), synchro hors ligne sans abandon, panneau Overview / Journal / Calendar.
- Portes vertes : typecheck, lint (0 erreur), build, 2 313 tests (UTC, New York, Auckland),
  SQL, extension (typecheck, E2E Chromium 62/62 sur pages de test).

## Décisions clés
- D-001 (remplacée par D-005) : pas d'adaptateur Alltra sans permission écrite.
- D-005 : extension générique sur tout site de backtest, sans attendre Alltra — risque CGU accepté par le propriétaire.
- D-002 : positions ouvertes dans `platform_positions`, jamais dans `trades` — aucune stat ne peut compter un trade ouvert.
- D-008 : un trade par ordre d'entrée (moteur `executions.ts`). D-009 : revue dans la page ; adaptateurs déclarés non vérifiés.
- D-007 : compte de la connexion au choix parmi TOUS les comptes (choix du propriétaire).
- D-006 (remplace D-003) : captures forcées, `<all_urls>` demandé à l'activation d'un site ; détecteur limité aux sites activés.
- D-004 : ingestion en rôle de service derrière un jeton d'extension (empreinte), écritures par fonctions SQL.
- D-008 : une seule police, Inter (chiffres tabulaires 700/600/texte).
- D-009 : icônes Phosphor + `tradeGlyphs` métier ; Lucide ne reste que dans la vitrine.

## Prochaines étapes
1. Obtenir du propriétaire des pages RÉELLES d'Alltra et de TradingView (historique des ordres,
   notification d'exécution, horloge du rejeu) → fixtures → adaptateurs vérifiés ; fusionner PR #259.
2. Publication Chrome Web Store (fiche, politique de confidentialité, justification des permissions).
3. Régénérer `src/integrations/supabase/types.ts` (tables `platform_*` absentes des types générés).
4. Vitrine : passer aussi à Phosphor et faire sa passe anti-gabarit (exclue de PR #260 à la demande du propriétaire).

## Questions ouvertes
- Exempter le compte de backtest de la limite de comptes de l'offre gratuite ? (aujourd'hui : non)
- Publication sur le Chrome Web Store (compte développeur, fiche, politique de confidentialité).
