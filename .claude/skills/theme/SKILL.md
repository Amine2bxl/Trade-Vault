---
name: theme
description: Loi de la couleur et des surfaces de TradeVault — tokens `--tv-*`, fond, plaques, liserés, accent rare, sémantique P&L, moteur de thème oklch. À charger avant d'écrire une couleur, un fond, une bordure, une ombre ou un état actif, avant d'ajouter un token, et avant toute modification de `src/styles.css` ou de `src/app/utils/themes.ts`. Se déclenche sur : couleur, fond, background, bordure, hex, accent, thème, dark mode, surface, carte, plaque, contraste.
---

# Thème — la couleur est rare

## La règle qui explique toutes les autres

> **« Rien ne rayonne. La profondeur vient de la VALEUR et du LISERÉ, jamais de
> la lumière. »**
>
> **Liquid (2026-10-31)** : la COUCHE DE NAVIGATION est en verre (translucide,
> flouté, arête spéculaire blanche d'1px, ombre noire) et repose sur un papier
> peint d'ambiance fixe. Voir `docs/DESIGN_SYSTEM.md` §1–2.
>
> **Lunea, trois plans (D-024, 2026-12-20)** : sol = un seul environnement
> (`data-scene` : cosmos, obsidian, horizon, mercury, eclipse) ; contenu =
> VOILE `--lu-veil` (sans flou, sans liseré) ; flottant = verre `--lu-float-*`
> (flou 20 px, `.tv-dialog` / `.tv-selection-panel` / `.glass-strong` hors de
> `.app-main`, repli opaque). Voir `docs/DESIGN_SYSTEM.md` §0.
>
> **Lueur d'ambiance (2026-11-15, décision du propriétaire)** : une lueur TRÈS
> légère est permise DERRIÈRE les blocs — `.tv-page::before` (chaque page) et
> `.tv-glow` (blocs choisis de la vitrine), intensité unique `--tv-glow-alpha`
> ≤ 0.08, toujours en pseudo-élément d'arrière-plan ; sous les cartes de
> contenu, le seul jeton `--tv-card-glow` (alpha ≤ 0.3). Aucune autre ombre
> colorée, ni sur un texte ni sur un bouton (`tests/liquidGlass.test.ts`).

Sur fond `#07080a`, une lueur est un défaut de rendu. Une carte n'est pas « au
dessus » parce qu'elle brille : elle est plus claire d'un cran et porte un
liseré d'un pixel. C'est tout le vocabulaire de profondeur du produit.

**Interdits absolus** : `box-shadow` coloré (halo, `glow`), `animate-ping`,
dégradé sur un texte / bouton / carte, verre (`backdrop-filter`) sur une carte
de contenu, fond animé, deuxième accent chromatique. Le flou n'existe que dans
le verre flottant (`--lu-float-blur`), avec ses replis opaques
(`tests/liquidGlass.test.ts`).

## Les tokens (source unique : `src/styles.css`)

Aucune valeur ci-dessous ne se recopie dans le JSX. On écrit
`var(--tv-plate-1)`, jamais `#16191c`.

### Fond et plaques — l'échelle de profondeur

| Token | Valeur | Rôle |
| --- | --- | --- |
| `--tv-bg` | `#010102` | Fond de page (html + body), presque noir absolu, sous le ciel étoilé |
| `--tv-plate-0` | `#050506` | Creux : champ, piste de barre, cellule vide |
| `--tv-plate-1` | `#08080a` | **La carte par défaut** |
| `--tv-plate-2` | `#0e0e10` | Élément posé DANS une carte, carte mise en avant |
| `--tv-plate-3` | `#151517` | Troisième niveau — rare, à justifier |
| `--tv-surface-hover` | `#18181b` | Survol d'une ligne cliquable |

### Verre (couche de navigation uniquement)

| Token | Valeur | Rôle |
| --- | --- | --- |
| `--tv-glass-fill` | `rgb(28 30 34 / .52)` | Capsules, barres légères |
| `--tv-glass-fill-solid` | `rgb(19 20 22 / .9)` | Barre mobile, barre compacte |
| `--tv-glass-fill-strong` | `rgb(22 24 27 / .94)` | Modales, feuilles, menus, sélecteurs |
| `--tv-glass-edge` | `rgb(255 255 255 / .09)` | Liseré du verre |
| `--tv-glass-specular` | arête haute blanche d'1px | Épaisseur du verre — jamais colorée |
| `--tv-glass-shadow` | ombre noire large | Ce qui flotte réellement |

On ne saute pas un cran. Une plaque 2 vit dans une plaque 1, pas sur le fond.

### Liserés

| Token | Valeur | Rôle |
| --- | --- | --- |
| `--tv-border` | `rgb(255 255 255 / .06)` | Le liseré par défaut |
| `--tv-border-strong` | `rgb(255 255 255 / .11)` | Survol, séparateur qui compte |
| `--tv-border-accent` | `rgb(var(--tv-accent-rgb) / .35)` | Élément sélectionné/actif |

### Texte

| Token | Valeur | Rôle |
| --- | --- | --- |
| `--tv-text-primary` | `#f4f5f6` | Titre, chiffre, ce qu'on lit |
| `--tv-text-secondary` | `#9ba1a6` | Corps de texte secondaire |
| `--tv-text-muted` | `#8f959b` | Mention, méta, placeholder |

La rampe `slate-*` de Tailwind a été **neutralisée et remontée** dans
`styles.css` pour tenir 4.5:1 sur le fond produit. `text-slate-400/500/600`
sont donc légitimes et contrastés — ne pas les « corriger » vers des valeurs
Tailwind d'origine.

### Accent — la couleur qui agit

| Token | Valeur | Rôle |
| --- | --- | --- |
| `--tv-accent` | `#dfe3e7` (argent LUNEA, lucid par défaut) | Accent de marque, themeable à chaud |
| `--tv-highlight` | `#ffffff` | Le cran clair : mot accentué d'un titre, icône active |
| `--tv-cta` / `-hover` / `-active` | oklch dérivé | **La seule surface pleinement colorée** |
| `.tv-accent-fill` | `--tv-cta` + texte blanc | Bouton primaire, pastille active, vignette d'icône qui compte |

L'accent ne remplit **jamais** un fond de section ni une carte. Il vit sur :
la marque, le CTA primaire, l'anneau de focus, le lien, l'état actif. Si un
écran a trois accents visibles, deux sont de trop.

### Sémantique — la donnée garde sa couleur

| Token | Valeur | Rôle |
| --- | --- | --- |
| `--tv-chart-green` | `#61f8ab` | Gagné — **ne bouge avec aucun thème** (vert mesuré sur la référence) |
| `--tv-chart-red` | `#f87171` | Perdu — idem |
| `--tv-success` / `--tv-warning` / `--tv-danger` | `#10b981` / `#f59e0b` / `#ef4444` | États d'interface |

`text-emerald-400` et `text-red-400` sont **branchés sur ces deux tokens** dans
`@theme` : ils ne peuvent plus diverger. Les utiliser est correct.

Le vert P&L (donnée) et le vert CTA (action) sont deux choses différentes.
Ne jamais peindre un P&L avec `--tv-cta`, ni un bouton avec `--tv-chart-green`.

### Rayon

`sm 10` · `md 12` · `lg 14` · `xl 16` · `2xl 22` · `3xl 28` · `4xl 36` ·
`--tv-shell-radius 32` (concentriques : bouton 12, champ 14, carte 22, feuille 28)

`rounded-xl` (contrôles) · `rounded-2xl` (cartes) · `rounded-3xl` (panneaux)
dominent. Élargir ces trois crans réarrondit tout le produit sans toucher un
composant — c'est voulu, ne pas court-circuiter avec `rounded-[13px]`.

### Élévation

`--tv-elev-1: none`. Oui, `none`. `elev-2` et `elev-3` sont des ombres
**noires et larges** réservées aux éléments qui flottent réellement (modale,
menu). Une carte ne porte aucune ombre.

## Le moteur de thème

`src/app/utils/themes.ts` — `DEFAULT_THEME_ID = "lucid"`. Le thème actif
réécrit `--tv-primary-h/-c` (teinte/chroma oklch) et les rampes en dérivent.
Conséquences pratiques :

- Une couleur **codée en dur** dans le JSX ignore le thème de l'utilisateur.
  C'est le bug de couleur le plus fréquent du produit.
- Le `:root` de `styles.css` est le **repli SSR/no-JS** : il doit rester
  synchrone avec lucid. Changer le thème par défaut = changer les deux.
- Stockage par appareil : `tv-themes-v2` + `tv-theme-vars-v2`, purgés à la
  déconnexion (`session-purge.ts`).

## Zone gelée

Trustpilot : `#00b67a` et ses composants. De vrais avis sont en production.
**Ne pas toucher, ne pas router via les primitives, ne pas retinter.**

## Checklist avant de livrer une couleur

- [ ] Zéro hex dans le JSX — un `var(--tv-*)` ou un utilitaire Tailwind mappé.
- [ ] La profondeur vient d'un cran de plaque + un liseré, pas d'une ombre.
- [ ] L'accent n'apparaît que sur action / focus / état actif / marque.
- [ ] Le P&L est vert/rouge données, indépendant du thème.
- [ ] Testé sur au moins deux thèmes (lucid + un autre) : rien ne « sort ».
- [ ] Contraste du texte réel ≥ 4.5:1 sur sa plaque.
