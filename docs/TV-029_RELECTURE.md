# TV-029 : relecture de la refonte

Relu le 2026-12-29 sous Windows par Claude Windows, version `7b5c5b02`, base
simulée (20 trades), Chromium, français, 1440 × 900 et 390 × 844. Lecture et
essais seulement : aucun fichier de l'application n'est modifié.

**Suite** : les points 1 à 7 sont corrigés par TV-030. Les remarques non bloquantes restent ouvertes.

Aucun défaut n'empêche d'utiliser l'application. Les deux premiers méritent
d'être corrigés avant la publication.

## À corriger avant la publication

### 1. Journal : un filtre actif que rien n'annonce (1440 et 390 px)

1. Ouvrir Erreurs, puis « Voir les trades » sous « Revenge trade ».
2. Le journal affiche « P&L total -$200.00, 1 trade, 0.0% » au lieu de
   +$2,220.00 et 20 trades.

Rien ne dit que la liste est filtrée. Le panneau Filtres montre « Tout » partout
et son bouton « Réinitialiser » est grisé : on ne peut pas sortir de cette vue
depuis la page. Un trader peut prendre ces chiffres pour ceux de son compte.

Cause : le bandeau de `Journal.tsx:707` ne s'affiche que pour `deepFilter.trades`
(liens de Jarvis), et ni `activeFilterCount` ni `resetFilters` ne tiennent compte
de `deepFilter`. La même condition existe sur `main` : défaut antérieur à la refonte.

![Journal filtré et panneau Filtres](assets/tv-029/01-filtre-invisible.webp)

### 2. Mode terminal : la page se lit à travers (1440 et 390 px)

Checklist, bouton Terminal. Le titre, les onglets et la barre du bas restent
visibles derrière les textes, encore 3,5 s après l'ouverture. À 390 px, la fenêtre
commence en plus à 12 px du haut au lieu de couvrir l'écran.

- Fond mesuré : `rgba(16, 17, 19, 0.76)`, alors que `checklist.css` demande
  `var(--tv-bg)`, opaque. La règle `!important` de `argent.css:441` l'emporte.
- Les 12 px viennent de la règle de feuille mobile, `styles.css:6253`, plus
  spécifique que `.tv-dialog-wrap.tv-terminal-wrap`.

![Terminal à 390 et 1440 px](assets/tv-029/02-terminal-transparent.webp)

## Accessibilité au clavier (1440 px)

### 3. Les fenêtres ne gardent pas le focus et ne le rendent pas

- Tab finit par sortir de la fenêtre vers la page cachée : au 56ᵉ appui dans
  « Nouveau trade », au 9ᵉ dans le terminal.
- Après Échap, le focus tombe sur `body` au lieu de revenir au bouton d'ouverture,
  que l'on ait ouvert à la souris ou au clavier.

Cause : `shared/ui/Modal.tsx` donne le focus au panneau, sans boucle ni retour.
Même code sur `main`.

### 4. Nouveau trade : la croix des confluences est invisible au focus

Opacité mesurée à 0 quand la croix a le focus : elle n'apparaît qu'au survol
(`RemovableChip`, `sm:opacity-0 sm:group-hover:opacity-100`).

## Fenêtre « Nouveau trade » à 390 px

### 5. Supprimer une confluence par erreur est facile

La croix mesure 18 × 21 px, collée au libellé. Un appui retire la confluence de la
liste enregistrée, sans confirmation ni annulation.

### 6. La raison du bouton grisé est coupée

Le pied affiche « Il manque le symbole… » : 124 px disponibles pour 242 px de texte.
On ne lit pas que le risque ou le résultat manque aussi.

### 7. Détails

- Champs de 36 px à côté de boutons de 44 px : « Montant du risque » et
  « Multiple R:R » sont décalés de 4 px sur la même ligne.
- « Capture avec Win+Maj+S, puis colle avec Ctrl+V » s'affiche sur un téléphone.

![Nouveau trade, haut et bas du formulaire](assets/tv-029/03-nouveau-trade.webp)

## Autres remarques, non bloquantes

- **Plan de trading, 390 px**, après « Appliquer le plan recommandé » : libellés
  coupés, « Risque max / tr… » et « Perte max / se… ».
- **Erreurs, 1440 et 390 px** : « Erreurs par trade 0.13 » porte sur les 30 jours
  qui précèdent le dernier trade (2 / 15), sans le dire, à côté de « Total des erreurs 2 » et « 1 / 20 trades », qui
  portent sur tout l'historique (2 / 20 donnerait 0.10).
- **Calendrier, 390 px** : au meilleur jour du mois (8 octobre), la barre passe derrière
  le numéro et l'étoile ; ils restent lisibles.
- **R moyen** : « +0.59 R » au tableau de bord, « 0.59R » au journal ; dans la liste,
  « 0.80R » sur ordinateur et « 0.8R » sur téléphone.
- **Barre du bas, 390 px** (avis) : sur Calendrier, « Menu » est allumé alors que la
  page est un onglet de Journal ; de même pour Erreurs et Statistiques.

![Plan de trading et calendrier à 390 px](assets/tv-029/04-plan-calendrier.webp)

## Soupçons écartés

- Champs sous 16 px sur téléphone : voulu, le zoom d'iOS est coupé dans
  `shell/App.tsx`. Non vérifié sur un vrai iPhone.
- « Sans risque initial : 5 » dans Réglages contre 6 trades sans R au journal : le
  sixième est compté dans « Imports pas encore relus ».

## Vérifié et correct

- Les sept écrans : aucun débordement, aucune erreur dans la console.
- Nouveau trade à 390 px : NQ, risque 200, R 1.5 donne 300 de P&L ; enregistré, puis
  présent au journal et au tableau de bord (21 trades, +$2,520.00).
- Brouillon conservé après Échap. Recherche dans Réglages. Mois d'octobre du
  calendrier. Le terminal reprend le biais choisi dans la checklist.

## Pas vérifié

Safari, téléphone physique, clavier tactile à l'écran, anglais et autres langues,
plan verrouillé et séance en cours dans le terminal, voix, modification d'un trade
existant, compte réel.
