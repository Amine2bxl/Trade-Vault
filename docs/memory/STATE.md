# État du projet - mémoire durable

## Objectif
TradeVault (ex-TradeVault) : journal de trading et espace de performance, Jarvis coach IA.
Priorité mesurée : l'activation. Beaucoup d'inscrits, peu de premier trade, presque aucun retour après 7 jours.

## État actuel (2026-12-29)
- Une seule PR vers `main`, branche `claude/gallant-heisenberg-asce8o` : elle réunit #269 (TradeVault et audit),
  #271 (TradeVault 2.0) et #272 (dates de l'import CSV). Les trois sont fermées, leurs branches gardées.
- Production (lu le 2026-12-29) : `cron_runs` appliquée. Restent quatre migrations, dans l'ordre :
  `access_hardening`, `example_trades_quota`, `activation_cohorts`, `unlimited_free_trades`.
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
- D-028 : pleine largeur jusqu'à 1920 px, pages condensées. D-029 : TradeVault partout.
- D-030 : une seule barre, titres sans phrase. D-031 : journal en ligne du temps, calendrier en relief.
- D-032 : polices servies par le site ; l'app ne se charge pas pour un visiteur.
- D-033 : compte neuf guidé ; exemples hors quota ; P&L ou R suffit.
- D-034 : activation mesurée sur les tables du produit, sans traceur ; rappel du premier trade éteint par défaut.
- D-042 : l'instrument, refonte visuelle (obsidienne, graphite, argent rare) ; dans la PR 273, par choix du propriétaire (2026-12-29).
- D-043 : Calendrier et Statistiques gardent leur dessin d'avant D-042, par choix du propriétaire.
- D-044 : le tableau de bord garde son dessin d'avant D-042 (Terre en fond, courbe verte), par choix du propriétaire.
- D-045 : le fond étoilé (scène Cosmos) revient par défaut, par choix du propriétaire.
- D-046 : l'ancien logo TradeVault revient, en chrome et particules (sans vert néon), y compris au chargement.
- D-047 : Jarvis a l'orbe de réflexion `thinking-orbs`, une scène à gauche plus posée et des particules moins étalées.
- D-048 : entrée liquide de TradeVault (flou → net), fond flou qui se défloute à l'agrandissement, mot TradeVault en Geist chrome.
- D-049 : la loupe de la barre du haut est un `ExpandingSearch` (icône → champ → résultats), noir/blanc/argent ; règle pour toutes les loupes futures.
- D-050 : logo net, ciel flou qui se défloute au même rythme que le logo ; loupe ouverte = dock éteint, champ seul et propre.
- D-051 : formulaire de trade en deux colonnes (images et fichiers à gauche, texte à droite), fichiers/PDF joints (migration `trade_attachments`), barre de style des notes.
- D-052 : tableau de bord sans la Terre 3D ni « À corriger aujourd'hui » ; marque et favicon agrandis, mot plus serré ; loupe plus propre avec suggestions à l'ouverture.
- D-053 : Checklist et calcul de taille de position côte à côte (calcul toujours visible, collé à droite), interface du calcul refaite, légère et fluide.
- D-054 : formulaire de trade allégé (sans calcul de taille, prix et plan, mesures avancées, avant/après trade), confluences et erreurs en deux blocs propres.
- D-055 : aperçu d'un trade agrandi (1240 px), repères en bande claire, images et fichiers à gauche, notes modifiables à droite puis analyse.
- D-056 : plan de trading refait en document à plat : sommaire, chapitres numérotés, champs soulignés, cases carrées, aucune carte arrondie.
- D-057 : bouton de téléchargement animé (remplissage balayé, libellé qui passe au blanc, repli en pastille cochée) pour l'export CSV du journal et les fichiers joints de l'aperçu.
- D-058 : surlignage des notes (`==texte==`, bouton Surligner, ⌘/Ctrl+Maj+H) avec l'effet Blur Highlight (paragraphe qui sort du flou, fond peint sur les phrases clés).
- D-059 : captures des trades gardées jusqu'à 3840 px (4K) dans la bibliothèque ; repli de qualité si le JPEG dépasse 4,5 Mo. Blur Highlight vérifié dans la feuille mobile (flou → net → surlignage peint).
- D-060 : plein écran des captures avec zoom net (ajustement → ~100 % des pixels réels), molette, pincement, double-clic, boutons ; qualité JPEG 0,95.
- D-061 : intro au logo fixe et net, fond sans filtre plein écran, barre de chargement 3 px avec reflet et pourcentage vivant (0 → 100 %).
- D-062 : aperçu d'un trade à plat (2 colonnes égales, sans cadres ni filets superflus), notes éditables/surlignables sur place (modale + feuille), stratégie/confluences/erreurs sans lien, résultat affiché une seule fois, exécution et conformité sans doublon.
- D-037 : trades et imports illimités en gratuit, un compte ; migration à passer avant la mise en production.
- D-039 : questions de Jarvis tirées des chiffres, jamais envoyées seules.
- D-038 : outil public « coût des erreurs », calculé dans le navigateur.
- D-036 : cinq entrées nommées, saisonnalité sous Timing, curseurs et simulateur retirés.
- D-035 : un marché se regroupe à la lecture, le symbole enregistré ne change pas.

## Prochaines étapes
1. Propriétaire : appliquer les 4 migrations restantes, fusionner la PR unique, puis suivre « À décider » de `docs/AUDIT.md`.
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
- D-063 : setups manqués à plat (fiche deux colonnes égales, ligne dépliée, éditeur), formulaire de trade ouvert sans panneaux ni filets (médias, confluences, import, notes) et visualisation des captures sans cadre.
- D-064 : dock morphant en haut à droite (recherche, notifications, comptes, apparence, musique locale, réglages rapides) ; la page Boîte de réception est supprimée au profit du panneau de notifications.
- D-065 : page Setups manqués sans colonne vide ni liste qui défile - synthèse en bandeau ouvert (total, mois, fuite, repères), filtres à plat, cartes par mois séparées par l'espace, ligne repliée allégée.
- D-066 : % / $ et œil sans remontage ni perte d'état - `useMoneyDisplay()` réécrit les montants sur place, bascules œil lisent l'état courant, un seul minuteur `tv-swap`.
- D-067 : dock morphant refait à la matière des CTA (coque 140 × 30 graphite), 5 entrées (Recherche, Inbox, Apparence, Compte, Musique), réglages rapides dans Musique, musique réelle via l'API publique iTunes (extraits 30 s, couvertures, historique local, recherche), îlot dynamique (lecture en cours visible coque fermée, Media Session).
- D-068 : panneau Musique ouvert posé sous la navbar en dessous de 1280 px (navbar cliquable), réglages rapides remontés au-dessus de la recherche (visibles sans défiler), Spotify branché par OAuth PKCE + lecteur officiel intégré ; la connexion réelle attend seulement `VITE_SPOTIFY_CLIENT_ID` et l'URL de redirection déclarée dans l'application Spotify.
- D-069 : dock à 6 entrées avec Réglages à plat et coque fermée au rayon 9 du CTA ; Spotify configurable dans le dock (Client ID en localStorage, URL de redirection affichée) et SoundCloud par lecteur officiel intégré + recherche externe réelle.
- D-070 : Jarvis propose 18 modèles gratuits réels dans le sélecteur du PromptBar (OpenRouter `:free`, Gemini, Groq — ChatGPT GPT-OSS 120B, Qwen3 32B, Llama 3.3) ; `openrouter/free` par défaut si OpenRouter est configuré, choix persisté et épinglé côté serveur avec repli ; Opus/Astra payants exclus.

