# État du projet — mémoire durable

## Objectif
LUNEA (ex-TradeVault) : journal de trading et espace de performance, Jarvis coach IA.
Priorité mesurée : l'activation. Beaucoup d'inscrits, peu de premier trade, presque aucun retour après 7 jours.

## État actuel (2026-12-23)
- Une seule PR ouverte : #269 (branche `claude/wonderful-ride-804cvl`), qui réunit #264, #266 et #268 et la passe
  complète décrite dans `docs/AUDIT.md`, phase 3. #264 et #268 fermées, leurs branches gardées.
- Cinq migrations additives écrites, PAS appliquées en production : `unlimited_free_trades` (2.0), `cron_runs`,
  `access_hardening`, `example_trades_quota` (exemples hors quota + verrou), `activation_cohorts`.
- Tâches planifiées et e-mails éteints : `CRON_SECRET`, `RESEND_API_KEY` et `EMAIL_FROM` absents de Vercel.
- Extension : adaptateurs Alltra / TradingView NON vérifiés sur les vrais sites.

- Exécution de TradeVault 2.0 : avancement par fonctionnalité dans `docs/EXECUTION_2.0.md`.

## Décisions clés
- ENV-001 à ENV-004 : cloud figé, `graphify-out/` hors git, mémoire `docs/memory/`.
- D-002 / D-004 / D-010 : positions ouvertes hors de `trades`, ingestion par jeton et fonctions SQL, un trade par ordre d'entrée.
- D-005 à D-007, D-011 : extension sur tout site de backtest, captures forcées, revue dans la page.
- D-012 à D-019 : checklist à un cerveau, le calculé ne se stocke pas, journal jamais bloqué, un moteur de capture.
- D-020 : le résultat, jamais le processus (règle universelle, `docs/PRODUCT.md`).
- D-023 : une seule police, Geist. D-024 : trois plans, cinq environnements. D-025 : la page coule.
- D-026 : News = Terre libre + fil. D-027 : chiffres masqués, bascule $/%, pages fusionnées.
- D-028 : pleine largeur jusqu'à 1920 px, pages condensées. D-029 : LUNEA partout.
- D-030 : une seule barre, titres sans phrase. D-031 : journal en ligne du temps, calendrier en relief.
- D-032 : polices servies par le site ; l'app ne se charge pas pour un visiteur.
- D-033 : compte neuf guidé ; exemples hors quota ; P&L ou R suffit.
- D-034 : activation mesurée sur les tables du produit, sans traceur ; rappel du premier trade éteint par défaut.
- D-037 : trades et imports illimités en gratuit, un compte ; migration à passer avant la mise en production.
- D-039 : questions de Jarvis tirées des chiffres, jamais envoyées seules.
- D-038 : outil public « coût des erreurs », calculé dans le navigateur.
- D-036 : cinq entrées nommées, saisonnalité sous Timing, curseurs et simulateur retirés.
- D-035 : un marché se regroupe à la lecture, le symbole enregistré ne change pas.

## Prochaines étapes
1. Propriétaire : appliquer les 5 migrations, fusionner #269, puis suivre « À décider » de `docs/AUDIT.md`.
2. Lire `/dev/growth` chaque semaine : premier trade et retour à 7 jours.
3. Tester l'extension sur la vraie plateforme et sur TradingView (pages réelles → fixtures).
4. Publication Chrome Web Store (fiche, politique de confidentialité, permissions).
5. Régénérer `src/integrations/supabase/types.ts` après les migrations.
6. Jarvis : recherche avec liens, journal vocal, rattachement trade ↔ séance.
7. Supprimer le compte de test `tv-capture-e2e` et ses fichiers (accord requis).

## Questions ouvertes
- #254 (Neural Brain) : retravailler selon D-020 ou abandonner ?
- E-mails de fin d'essai, relance et code VAULT20 : garder ou retirer ?
- Bonne adresse du compte X ? Le lien menait à une page absente.
- Voix du Mode Terminal : les clips anglais disent « TradeVault » (à refaire, payant) ; clips français ?
- Bougies OHLC réelles, MAE-MFE : fournisseur payant ?
