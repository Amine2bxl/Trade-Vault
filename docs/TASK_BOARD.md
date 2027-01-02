# Tableau des tâches

Règles : [`AGENT_COORDINATION.md`](AGENT_COORDINATION.md). Une ligne par tâche ;
ne modifier que la sienne, pour éviter les conflits. Un identifiant ne se
réutilise pas. Ordre et raisons : [`PRODUCT_ROADMAP.md`](PRODUCT_ROADMAP.md).

Statuts : **à prendre**, **en cours**, **bloquée**, **à intégrer**, **terminée**.
« Prévu » n'est pas une réservation : la tâche commence quand son statut passe
« en cours ».

## Tâches des agents

| ID | Prio | Tâche | Statut | Agent | Dépend de |
| --- | --- | --- | --- | --- | --- |
| TV-001 | P0 | Documents de coordination | terminée | Claude Mac | |
| TV-009 | P0 | Relire migrations, RLS, authentification, points d'entrée de la PR 273 | terminée | Claude Windows | |
| TV-007 | P0 | Mettre à jour les dépendances dans leur version majeure | terminée | Claude Mac | |
| TV-003 | P0 | Parcours complet avec un vrai compte, sur la préversion | bloquée | prévu : Claude Mac | OWN-1 |
| TV-014 | P1 | Corriger les 15 avertissements `exhaustive-deps` | à prendre | prévu : Claude Mac | |
| TV-008 | P1 | Évaluer le passage à zod 4 | terminée | Claude Windows, décision D-040 | |
| TV-002 | P1 | Régénérer `src/integrations/supabase/types.ts` | bloquée | prévu : Claude Mac | OWN-1 |
| TV-004 | P1 | Essayer l'extension sur Alltra et TradingView, en tirer des fixtures | bloquée | | comptes du propriétaire |
| TV-005 | P2 | Historique des marchés : source qui répond 403, à vérifier depuis Vercel | à prendre | | |
| TV-017 | P1 | Lire les rapports MetaTrader 4 et 5 à l'import | terminée | Claude Mac | |
| TV-018 | P1 | Synchronisation MetaTrader 5 : conception et revue de sécurité, puis code | à prendre | prévu : Claude Mac | OWN-2 |
| TV-019 | P1 | Partager un trade en image | terminée | Claude Mac | |
| TV-023 | P2 | Partager un mois en image, sur le même modèle | à prendre | | |
| TV-024 | P1 | Passer à zod 4 selon D-040 | terminée | Claude Windows, relu par Claude Mac | |
| TV-020 | P2 | Rendement par prop firm (payouts moins frais) | à prendre | | OWN-1 |
| TV-021 | P2 | Import Excel (`.xlsx`) | à prendre | | |
| TV-022 | P2 | Évaluer Recharts 3 : ruptures, poids, tests | terminée | Claude Windows, décision D-041 | |
| TV-025 | P2 | Remettre à jour `scripts/l0-ui-check/flow.mjs` (libellés, journal, mois) | terminée | Claude Windows, vérifié sur Mac (10 contrôles sur 10) par Claude Mac | |
| TV-026 | P1 | Refonte visuelle : thème, composants communs, tableau de bord, journal, puis les autres écrans (D-042) | en cours | Claude Mac, `claude/tv-026-identite` | |
| TV-027 | P1 | Refondre la page Statistiques (refonte rouverte par le propriétaire le 2026-12-29) | terminée | Claude Windows, relu par Claude Mac | |
| TV-028 | P1 | Refondre la page Rapports, puis Monte-Carlo (refonte D-042) | terminée | Claude Windows, relu par Claude Mac | |
| TV-029 | P1 | Relire la refonte avec un œil neuf : écrans de Claude Mac, fenêtre « Nouveau trade » et mode terminal en 390 px | terminée | Claude Windows, points 1 et 2 vérifiés dans le code par Claude Mac, [`TV-029_RELECTURE.md`](TV-029_RELECTURE.md) | |
| TV-030 | P1 | Corriger les points 1 à 7 de TV-029 : filtre du journal, fond du terminal, focus des fenêtres, « Nouveau trade » à 390 px | terminée | Claude Windows, relu et complété par Claude Mac | |
| TV-031 | P1 | Remettre le Calendrier et les Statistiques d'avant la refonte (demande du propriétaire, D-043) | à relire | Claude Windows, `claude/tv-031-calendrier-stats` | |
| TV-032 | P1 | Remettre le tableau de bord d'avant la refonte : Terre en fond, courbe d'equity verte (demande du propriétaire, D-044) | à relire | OpenCode (Mac), `claude/tv-026-identite` | |
| TV-033 | P1 | Remettre le fond étoilé par défaut, scène Cosmos (demande du propriétaire, D-045) | à relire | session du Mac, `claude/tv-026-identite` | |
| TV-034 | P1 | Remettre l'ancien logo TradeVault, en chrome et particules, chargement compris (demande du propriétaire, D-046) | à relire | session du Mac, `claude/tv-026-identite` | |
| TV-035 | P1 | Orbe `thinking-orbs` dans la case de réflexion de Jarvis, scène à gauche plus posée, particules moins étalées (demande du propriétaire, D-047) | à relire | session du Mac, `claude/tv-026-identite` | |
| TV-036 | P1 | Entrée liquide de TradeVault, fond flou qui se défloute, mot TradeVault en Geist chrome (demande du propriétaire, D-048) | à relire | session du Mac, `claude/tv-026-identite` | |
| TV-037 | P1 | Loupe de la barre du haut : `ExpandingSearch` (icône → champ → résultats), argent/blanc/noir, règle pour toutes les loupes (demande du propriétaire, D-049) | à relire | session du Mac, `claude/tv-026-identite` | |
| TV-038 | P1 | Formulaire de trade : ouverture ample, images et fichiers à gauche / texte à droite, fichiers et PDF joints, barre de style des notes (demande du propriétaire, D-051) | à relire | session du Mac, `claude/tv-026-identite` - migration `20261229120000_trade_attachments.sql` à appliquer | |
| TV-039 | P1 | Tableau de bord sans Terre 3D ni « À corriger aujourd'hui », marque et favicon agrandis, mot plus serré, loupe plus propre (demande du propriétaire, D-052) | à relire | session du Mac, `claude/tv-026-identite` | |
| TV-040 | P1 | Checklist et calcul de taille côte à côte, page épurée, interface du calcul refaite (demande du propriétaire, D-053) | à relire | session du Mac, `claude/tv-026-identite` | |
| TV-041 | P1 | Formulaire de trade allégé : retrait du calcul de taille, des prix et du plan, des mesures avancées, de l'avant et de l'après-trade ; confluences et erreurs restructurées (demande du propriétaire, D-054) | à relire | session du Mac, `claude/tv-026-identite` | |
| TV-042 | P1 | Aperçu d'un trade agrandi, repères lisibles, images et fichiers à gauche, notes modifiables à droite (demande du propriétaire, D-055) | à relire | session du Mac, `claude/tv-026-identite` | |
| TV-043 | P1 | Plan de trading refait en document à plat, sans cartes arrondies ni pastilles (demande du propriétaire, D-056) | à relire | session du Mac, `claude/tv-026-identite` | |
| TV-044 | P1 | Bouton de téléchargement animé (reprise du Download Button beUI) pour l'export CSV du journal et les fichiers joints (demande du propriétaire, D-057) | à relire | session du Mac, `claude/tv-026-identite` | |
| TV-045 | P1 | Surlignage des notes avec l'effet Blur Highlight (adaptation locale de React Bits Pro, faute de clé de registre) (demande du propriétaire, D-058) | à relire | session du Mac, `claude/tv-026-identite` | |
| TV-046 | P1 | Captures des trades gardées en 4K dans la bibliothèque (au lieu de 1920 px), repli de qualité si > 4,5 Mo (demande du propriétaire, D-059) | à relire | session du Mac, `claude/tv-026-identite` | |
| TV-047 | P1 | Captures en plein écran : zoom net (molette, pincement, double-clic, boutons), qualité JPEG 0,95 (demande du propriétaire, D-060) | à relire | session du Mac, `claude/tv-026-identite` | |
| TV-048 | P1 | Intro : logo fixe et net (sans dérive ni respiration), vraie barre de chargement 3 px avec pourcentage (demande du propriétaire, D-061) | à relire | session du Mac, `claude/tv-026-identite` | |
| TV-049 | P1 | Aperçu d'un trade : deux colonnes égales sans cadres imbriqués, notes modifiables et surlignables, sans redirections ni répétitions, risque/confluences/exécution épurés (demande du propriétaire, D-062) | à relire | session du Mac, `claude/tv-026-identite` | |
| TV-012 | P2 | Sortir `mistakeClusters` de `app/` | terminée | OpenCode (Mac), relu par Claude Mac | |
| TV-013 | P2 | Trier les issues ouvertes : faites, périmées, valables | terminée | Hermes (Mac), 7 preuves sur 33 contrôlées par Claude Mac, [`ISSUES_TRIAGE.md`](ISSUES_TRIAGE.md) | |
| TV-015 | P2 | Rendre 5 tests indépendants du séparateur de chemin Windows | terminée | OpenCode (Windows), relu par Claude Windows et Claude Mac | |
| TV-016 | P1 | Fiabiliser les webhooks de paiement : reprise après coupure, rotation du secret Stripe, coupon recréé | terminée | Claude Windows, relu par Claude Mac | |
| TV-006 | P3 | Supprimer `shots4/` | terminée | session du Mac, à identifier | |

## Critères d'acceptation

Pour toutes : portes vertes, aucun test affaibli, compte rendu complet.

- **TV-009** : chaque point avec fichier, ligne, scénario et preuve ; failles transmises en privé.
- **TV-007** : `package.json` et `bun.lock` seulement ; aucune version majeure changée ;
  `bun audit --prod` relu, alertes restantes expliquées ; application lancée en local.
- **TV-003** : inscription, premier trade, import CSV, statistiques, déconnexion ; 1440 et 390 px ;
  compte de test supprimé ensuite.
- **TV-014** : 0 avertissement `exhaustive-deps` ; aucun désactivé sans raison écrite ; un test
  pour chaque vrai bug trouvé.
- **TV-008** : liste des ruptures dans les 10 fichiers concernés de `src/backend/`, décision
  écrite ; pas de code.
- **TV-002** : fichier généré, jamais édité ; typecheck vert.
- **TV-017** : totaux égaux à ceux de MetaTrader sur un vrai rapport ; ordres non exécutés
  exclus ; second import sans doublon ; bureau et mobile.
- **TV-018** : aucun mot de passe de courtier demandé ; jeton révocable, lié à un compte ;
  écriture limitée aux trades de ce compte ; deuxième envoi sans doublon.
- **TV-019** : montants masqués par défaut ; aucune image envoyée à un serveur ; français et anglais.
- **TV-020** : lit `cash_ledger`, aucune nouvelle table sans accord.
- **TV-021** : poids ajouté mesuré et chargé seulement à l'import ; fichier hostile testé.
- **TV-022** : décision écrite ; pas de code dans l'application.
- **TV-024** : portes vertes et essai en navigateur (connexion, import, Jarvis) sur la fausse base.
- **TV-026** : mêmes données et mêmes actions qu'avant sur chaque écran ; 1440 et 390 px capturés ;
  résultat lisible sans la couleur ; mouvement réduit respecté ; portes vertes.
- **TV-027** : mêmes chiffres qu'avant ; vert et rouge réservés au résultat ; 1440 et 390 px ;
  mouvement réduit respecté ; aucune dépendance ajoutée.
- **TV-028** : mêmes chiffres et mêmes actions qu'avant (ouvrir un mois, recalculer, imprimer) ; vert et
  rouge réservés au résultat ; 1440 et 390 px ; impression vérifiée ; `flow.mjs` vert ; aucune dépendance ajoutée.
- **TV-029** : lecture et essais seulement, aucun fichier de l'application modifié ; chaque défaut avec
  écran, taille, étapes et capture ; bloquant ou non.
- **TV-030** : un commit par point ; le journal filtré l'annonce et se réinitialise, d'où que vienne le
  filtre ; terminal opaque et plein écran à 390 px ; focus gardé puis rendu, y compris avec une liste
  ouverte dans la fenêtre ou deux fenêtres superposées ; `flow.mjs` vert.
- **TV-012** : plus aucun import de `app/` dans `src/modules/` ; textes et chiffres identiques ;
  `ARCHITECTURE.md` §2 mis à jour.
- **TV-013** : tableau numéro, état, preuve dans le code ; aucune issue fermée ni commentée.
- **TV-015** : `ecransSurSeed`, `liveSync`, `reachability` (2) et `themeCoverage` verts sous
  Windows et macOS ; aucune assertion affaiblie.
- **TV-016** : un test par cas, rouge avant le correctif ; aucun appel à Stripe en production.
- **TV-006** : preuve qu'aucun code, test ou script ne lit ce dossier (`AUDIT.md`, R.1).

## Décisions et actions du propriétaire

Aucun agent ne les fait sans son accord.

| ID | Action | Source |
| --- | --- | --- |
| OWN-1 | Appliquer les 4 migrations restantes, dans l'ordre, avant la fusion | [`RELEASE_PR273.md`](RELEASE_PR273.md) |
| OWN-2 | Fusionner la PR 273 | [`RELEASE_PR273.md`](RELEASE_PR273.md) |
| OWN-3 | Allumer les tâches planifiées et les e-mails | `AUDIT.md`, « À décider » |
| OWN-4 | Compléter ou retirer les 10 langues partielles | `AUDIT.md`, R.5 |
| OWN-5 | Supprimer le compte de test `tv-capture-e2e` et ses fichiers | `memory/STATE.md` |
| OWN-6 | Neural Brain (PR 254, fermée) : reprendre ou abandonner | `memory/STATE.md` |
| OWN-7 | Fixer un plafond pour les modèles payés à l'usage, ou garder l'interdiction | `AI_USAGE_BUDGET.md` |
| TV-050 | P1 | Setups manqués, formulaire de trade et captures : fiche ouverte à deux colonnes, champs dépliés à plat, formulaire sans cadres imbriqués ni filets, visualisation sans bordure (demande du propriétaire, D-063) | à relire | session du Mac, `claude/tv-026-identite` | |
| TV-051 | P1 | Dock morphant en haut à droite de la navbar : recherche, notifications (page supprimée), comptes, apparence, lecteur de musique local, réglages rapides ; animation et morphing du composant React Bits Pro reproduits (demande du propriétaire, D-064) | à relire | session du Mac, `claude/tv-026-identite` | |
| TV-052 | P1 | Page Setups manqués : synthèse en bandeau ouvert, plus de colonne vide ni de liste qui défile dans un cadre, cartes par mois sans filets, ligne repliée allégée (demande du propriétaire, D-065) | à relire | session du Mac, `claude/tv-026-identite` | |
| TV-053 | P1 | Bascule % / $ et œil : réécrire les chiffres sans remonter la page ni perdre son état, robuste aux clics rapides (demande du propriétaire, D-066) | à relire | session du Mac, `claude/tv-026-identite` | |
| TV-054 | P1 | Dock morphant dans la matière des CTA, 5 entrées dans l'ordre demandé, réglages rapides dans Musique, lecteur de musique réel (catalogue public iTunes, couvertures, historique, recherche) et îlot dynamique (demande du propriétaire, D-067) | à relire | session du Mac, `claude/tv-026-identite` | |
| TV-055 | P1 | Panneau Musique sous la navbar (mobile et largeur intermédiaire), réglages rapides remontés au-dessus de la recherche, parcours d'écoute complet vérifié, connexion Spotify OAuth PKCE + lecteur intégré (D-068 ; activation réelle en attente du Client ID Spotify) | à relire | session du Mac, `claude/tv-026-identite` | |
| TV-056 | P1 | Dock : entrée Réglages plate, coque fermée au rayon 9 du CTA, Spotify configurable par Client ID à l'exécution (redirection OAuth indiquée), SoundCloud par lecteur officiel + navigation réelle (D-069 ; connexion Spotify réelle en attente de l'application Spotify du propriétaire) | à relire | session du Mac, `claude/tv-026-identite` | |
| TV-057 | P1 | Jarvis : sélecteur de 18 modèles gratuits réels (OpenRouter `:free`, Gemini, Groq dont ChatGPT GPT-OSS et Qwen3), modèle par défaut OpenRouter Free, choix transmis et épinglé côté serveur avec repli (D-070 ; Opus/Astra payants non inclus, clés serveur à configurer) | à relire | session du Mac, `claude/tv-026-identite` | |
