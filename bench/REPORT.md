# Banc d'essai — héros de la landing et rétention

Travail jetable sur `claude/bench-avant` : pas de PR, pas de fusion, aucune écriture en base.

## 1. Héros modifié (fait)

- Sur-titre : « For prop-firm challenges and funded traders » / « Pour les challenges prop-firm et les comptes financés ».
- Sous-titre : il nomme les trois fuites qui font sauter un challenge (revenge sizing, overtrading,
  entrées hors plan). « Tes erreurs en euros » disparaît : la cible trade NQ/ES en dollars.
  Promesse surlignée : « one thing to fix before your next session ».
- CTA du héros : « Start free » / « Commencer gratuitement » (nouvelle clé `lq.hero.cta`). La barre de
  navigation garde « Get Started » parce qu'elle a besoin d'un libellé court.
- Mise en page : structure inchangée. Le sous-titre plus court passe de 5 à 4 lignes à 390 px,
  ce qui fait remonter la capture produit dans le premier écran.
- Captures : `bench/hero-1440.png` et `bench/hero-390.png`. Pas de défilement horizontal, en EN comme en FR.

## 2. Trois variantes titre + sous-titre

Aucune ne promet un gain. Toutes respectent la règle « Négation / Constat / Capacité + contre-temps ».

### A. Le moment qui casse le compte
- **Angle** : la perte qui suit la perte, c'est-à-dire le revenge trading, première cause d'un challenge raté.
- EN : **You passed the setup. You failed the next trade.**
  Sub : TradeVault shows the size you took after each loss, what it cost you, and the one rule to hold tomorrow.
- FR : **Le setup était bon. C'est le trade d'après qui a coûté.**
  Sous-titre : TradeVault te montre la taille prise après chaque perte, ce qu'elle t'a coûté, et la seule règle à tenir demain.

### B. Le prix d'un challenge raté
- **Angle** : comparer le coût de l'outil à celui d'un challenge raté, pas aux autres journaux.
- EN : **Your strategy isn't what fails challenges. Your rules on a red day are.**
  Sub : Every broken rule, priced in dollars from your own trades. One fix before the next session.
- FR : **Ce n'est pas ta stratégie qui rate les challenges. C'est tes règles un jour rouge.**
  Sous-titre : Chaque règle cassée, chiffrée en dollars sur tes propres trades. Une correction avant la prochaine session.

### C. La preuve, pas l'avis
- **Angle** : une IA qui prouve ce qu'elle avance (Claim → Evidence), contre les coachs qui « ont un avis ».
- EN : **Your coach has opinions. This one shows the trades.**
  Sub : Every point Jarvis makes comes with its period, its sample size and a link to the trades behind it.
- FR : **Ton coach a des avis. Celui-ci montre les trades.**
  Sous-titre : Chaque remarque de Jarvis donne sa période, son échantillon et le lien vers les trades concernés.

Point de vigilance pour C : la règle D-020 interdit d'afficher la méthode à l'écran, et
« sa période, son échantillon » s'en approche. Le `n` est permis, la méthode non. À valider avant usage.

## 3. Les 5 changements qui amélioreraient le plus la rétention

1. **Évaluer les relances côté serveur, pas seulement dans l'onglet ouvert.**
   La relance « Five days without a session » (`src/modules/notifications/rules.ts:314-330`) est évaluée
   par `dispatchCodedNotifications`, appelée seulement depuis le client (`src/app/shell/App.tsx:786`),
   avec un journal en `localStorage` (`rules.ts:531-545`). Un trader qui n'ouvre plus l'app ne la reçoit
   donc jamais, alors que c'est précisément lui qu'elle vise. À faire : brancher ces règles sur le tick
   quotidien déjà en place (`src/server.ts:206`) et envoyer une notification push.

2. **Le plan gratuit n'atteint jamais le premier diagnostic.**
   Le plan gratuit est limité à 10 trades par mois (`src/domain/plans.ts:415`), alors qu'un motif demande
   au moins 30 trades (`src/modules/patterns/thresholds.ts:22`). Un utilisateur gratuit doit donc attendre
   trois mois avant sa première découverte, et un trader NQ actif atteint la limite en deux jours.
   Le blocage de la saisie va aussi contre l'esprit de D-014 (« enregistrer un trade réellement pris reste
   possible », `docs/memory/DECISIONS.md:165-173`). À faire : laisser la saisie libre et limiter
   Jarvis ou l'analyse à la place (`jarvisPerDay` existe déjà).

3. **Envoyer la revue de la semaine par e-mail.**
   La revue hebdomadaire existe dans la boîte de réception (`rules.ts:349-352`) et expire au bout de 7 jours
   (`src/modules/notifications/policy.ts:27`). Les seuls e-mails existants sont l'accueil, la fin d'essai et
   la relance de reconquête (`src/backend/lifecycle-emails.server.ts:110`, `:205`, `:231`). Le moment de
   rétention le plus fort du produit (« ta semaine en une carte, UNE priorité pour lundi ») ne quitte jamais
   l'app. À faire : ajouter un e-mail hebdomadaire dans le même cron (`vercel.json`, `lifecycle-emails`).

4. **Réactiver l'import automatique Tradovate.**
   Il est masqué depuis le 2026-11-15 (`docs/FEATURES.md:31`, `HIDDEN_PAGES`), alors que le code de
   synchronisation et ses crons tournent toujours (`vercel.json`, `broker-sync`). La saisie manuelle est la
   première raison d'abandonner un journal. Tradovate est très utilisé par les prop firms futures
   (non vérifié ici). À faire : valider l'OAuth sur un vrai compte, puis réafficher la page.

5. **Montrer sur l'accueil combien de trades il reste avant le premier diagnostic.**
   Ce décompte existe déjà, mais seulement dans Analytics (`src/app/features/analytics/EdgeLabCard.tsx:90`,
   `MIN_TRADES - n`). L'accueil n'en montre rien (aucune référence à `MIN_TRADES` dans
   `src/app/features/dashboard/`). Placé sur l'accueil, il donne un objectif proche (« encore 12 trades »)
   pendant la phase où l'abandon est le plus fréquent. Ça reste conforme à D-020 : on montre un résultat
   attendu et son `n`, pas la méthode.

## Non vérifié

- Aucune donnée réelle de rétention ou de churn n'a été lue (base interdite) : le classement est un raisonnement produit, pas une mesure.
- Les variantes du point 2 n'ont pas été intégrées ni testées en page.
- Les erreurs console sur les captures viennent toutes des variables Supabase absentes du conteneur, pas du héros.
