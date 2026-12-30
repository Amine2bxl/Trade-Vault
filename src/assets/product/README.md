# Captures du produit pour la landing

Dépose ici les captures d'écran **réelles** du SaaS. Aucun code à modifier :
`src/app/public/landing/shots.ts` liste le contenu de ce dossier au moment du
build, et chaque section de la landing bascule d'elle-même du dessin
d'illustration vers la vraie capture dès que le fichier correspondant existe.

## Noms attendus

Le nom du fichier, **sans son extension**, est l'identifiant. Formats acceptés :
`.png`, `.jpg`, `.jpeg`, `.webp`, `.avif`.

| Fichier     | Où il apparaît                          | Écran à capturer                      |
| ----------- | --------------------------------------- | ------------------------------------- |
| `dashboard` | Héros - la première image de la page    | Le tableau de bord, rail compris      |
| `mistakes`  | Section « le problème », sous les cartes | Journal → Erreurs                     |
| `journal`   | Bento du produit, grande carte          | Le journal de trades                  |
| `calendar`  | Bento du produit                        | Journal → Calendrier                  |
| `analytics` | Bento du produit                        | La page Analyses                      |
| `checklist` | Bento du produit                        | Préparation → Checklist               |
| `jarvis`    | Section Jarvis                          | Une conversation Jarvis               |

Le téléphone posé devant le héros est `dashboard-m`.

**Décembre 2026 - captures TradeVault.** Les sept écrans et leurs `-m` sortent de
`scripts/capture-product.mjs` : la vraie application, sur le compte de
démonstration `scripts/fixtures/showcase.json` (trades d'exemple, dates
ramenées à la semaine en cours). La vitrine le dit sous les captures
(`lq.shot.demo`). La conversation Jarvis est un exemple écrit par le script :
ses chiffres sont calculés sur ce compte, et la vitrine l'annonce
(`lq.jarvis.demo`).

Et une version française, `<nom>-fr` / `<nom>-m-fr` (`LANGUE=fr`), servie sur
`/fr` ; absente, la capture anglaise la remplace.

Chaque écran a AUSSI une variante `<nom>-m` : le même écran photographié à
390px de large. La vitrine la sert sous 640px via `<picture>`. Sans elle, le
téléphone reçoit la capture de bureau réduite à l'échelle 0,26 - illisible.

Une capture absente n'est pas une erreur : la section garde son illustration.

**Le glob est `eager`** : tout fichier posé ici part dans le bundle, qu'il soit
référencé ou non. Un `.png` oublié dans ce dossier est donc un fichier publié.

## Ce qu'une bonne capture demande

- **Le héros est plein écran, sidebar comprise** : c'est là qu'on montre le
  produit entier. Les rangées de la visite sont recadrées sur le contenu - le
  rail de navigation répété cinq fois ne dit rien de plus, et vole la largeur
  dont le texte a besoin pour rester lisible.
- Largeur d'export ≥ 2400px pour rester net sur un écran Retina.
- **Un compte réaliste**, avec assez de trades pour que les graphes soient
  pleins. Les chiffres affichés seront lus comme de vrais chiffres : ils
  doivent l'être.
- **Thème par défaut** du produit (TradeVault, fond Cosmos).
- **Aucune donnée personnelle** : ni e-mail, ni nom de compte réel, ni identité
  de courtier dans la barre de titre.

## Pourquoi pas dans `public/`

Un fichier de `public/` est servi tel quel : son absence ne se voit qu'à
l'exécution, sous la forme d'une image cassée en haut de la page d'accueil.
Ici, le bundler sait ce qui existe **avant** de publier - une capture manquante
ne peut donc pas produire un cadre vide, et une capture présente ne peut pas
être ignorée au profit d'un dessin.
