# État du projet — mémoire durable

## Objectif
TradeVault : journal de trading et espace de performance, Jarvis coach IA.
Chantiers : synchro des backtests par extension Chrome ; capture (image, note, dictée) qui remplit
le journal ; refonte visuelle de l'app (Inter, icônes, anti-gabarit).

## État actuel (2026-12-16)
- `main` contient #257, #258, #260 (8 captures + note 5 000 car., Inter D-008, icônes D-009),
  #259 (extension v0.6.x : un trade par ordre d'entrée D-010, revue dans la page D-011) et #256
  (moteur de capture, respect du plan, Inbox, liens, Stripe par offre, Mode Terminal, setups manqués ;
  règle « le résultat, jamais le processus » D-020, garde-fou `tests/outputNotProcess.test.ts`).
- Base : migrations de #256 (`plan_vs_execution`, `missed_setup_model`, `lifetime_license`,
  `capture_items`) et de #257 (`backtest_platforms`, `backtest_any_site`) appliquées en production.
- Extension : adaptateurs Alltra / TradingView NON vérifiés sur les vrais sites (affiché dans le panneau).
- PR #264 (refonte UI) : filets d'erreur par zone, « Try again » qui recharge sur code introuvable, Analyses
  sans exception hors bornes (branche `claude/jolly-gauss-v7zku4`, PR brouillon vers la branche de #264).
- PR #254 (Neural Brain) : non fusionnée, exclue de #256 à la demande du propriétaire ; affiche la
  provenance et la méthode des découvertes, contraire à D-020.

## Décisions clés
- ENV-001 à ENV-004 : environnement cloud figé, `graphify-out/` hors git, skills design du dépôt
  prioritaires, mémoire dans `docs/memory/`.
- D-001 (remplacée par D-005) / D-005 : extension générique sur tout site de backtest, risque CGU accepté.
- D-002 : positions ouvertes dans `platform_positions`, jamais dans `trades`.
- D-004 : ingestion en rôle de service derrière un jeton d'extension, écritures par fonctions SQL.
- D-006 (remplace D-003) : captures forcées, `<all_urls>` demandé à l'activation d'un site.
- D-007 : compte de la connexion au choix parmi TOUS les comptes.
- D-008 : une seule police, Inter. D-009 : icônes Phosphor + `tradeGlyphs`, Lucide seulement en vitrine.
- D-010 : un trade par ordre d'entrée. D-011 : revue dans la page, adaptateurs déclarés non vérifiés.
- D-012 à D-019 : checklist (un cerveau, deux peaux), le calculé ne se stocke pas, journal jamais
  bloqué, voix du Mode Terminal, setups manqués, un seul moteur de capture, l'IA lit / le domaine
  tranche, la capture n'écrit jamais dans le journal.
- D-020 : le résultat, jamais le processus (règle universelle, `AGENTS.md`).
- D-023 (remplace D-022) : une seule police, Geist ; coupe Orbita (barre 40 px depuis D-025, titre de page visible + phrase,
  colonne 1280 px, CTA en pilule) ; Jarvis a un corps en particules, globe sous le héros et sur News,
  courbe d'equity en particules en bas de Mistakes (2026-12-20).
- D-024 : trois plans (sol, voile, verre flottant), cinq environnements de fond (Apparence), apparition au
  défilement, traînée de mercure, budget d'appareil sur la 3D, un seul buste Jarvis (2026-12-20).
- D-025 : la page coule (mode ajusté retiré, sauf Jarvis et mur Premium), le fond suit le défilement, étoiles
  filantes discrètes ; barre personnalisable (épingles `navPins.ts`, « Plus », G + lettre) ; dictée Jarvis en grains.
- D-026 : News = la Terre libre (sans cadre, se tourne à la main) + fil à droite, trois filtres (importance, devises,
  date) ; réponses de Jarvis qui s'écrivent en se décodant (2026-12-20).
- D-027 (2026-12-20) : chiffres masqués « ••••• » (œil barré), bascule $/% sans rechargement, palette des cinq environnements dans la barre du haut ; pages fusionnées — Taille de position sous la Checklist (`#sizing`), Objectifs sous le Plan (`#goals`), anciennes adresses redirigées vers l'ancre de l'hôte.
- Numérotation : #256, #259 et #260 avaient chacune leur D-00x ; renumérotées à la fusion du 2026-12-16.

## Prochaines étapes
1. Décider du sort de #254 (Neural Brain) : retravailler selon D-020 ou fermer.
2. Tester l'extension sur la vraie plateforme et sur TradingView (pages réelles → fixtures).
3. Supprimer le compte de test `tv-capture-e2e@test.dev` et ses fichiers Storage (accord requis).
4. Publication Chrome Web Store (fiche, politique de confidentialité, justification des permissions).
5. Régénérer `src/integrations/supabase/types.ts` (tables `platform_*` absentes des types générés).
6. Vitrine : Phosphor et passe anti-gabarit (exclue de #260).
7. Jarvis : recherche avec liens, journal vocal ; rattachement trade ↔ séance ; revue de séance.

## Questions ouvertes
- Service worker `sw-push.js` : repli sans cache cassé, cache des fichiers sans limite — corriger ? (accord requis)
- Exempter le compte de backtest de la limite de comptes de l'offre gratuite ? (aujourd'hui : non)
- Clips français du Mode Terminal : ElevenLabs (payant) ou F5-TTS local ?
- Bougies OHLC réelles / MAE-MFE : fournisseur intraday payant ?
