# DA « Poussière » - le langage visuel de `ParticleAgent`

> Document de référence portable. Il décrit **exactement** ce qui produit
> l'effet « nuage de particules blanches 3D » du composant `ParticleAgent`,
> puis comment la même grammaire s'applique à n'importe quelle forme ou donnée
> (Terre 3D avec arcs néon, courbe d'equity, colonnes d'analytics…).
>
> Pour une version condensée à coller dans un prompt d'IA :
> [`PARTICLE_DA_PROMPT.md`](PARTICLE_DA_PROMPT.md).

## 1. Signature en une phrase

**De la poussière blanche sur du noir pur** : des milliers de points d'environ
1 px, doux, prémultipliés, dessinés en un seul `gl.POINTS`, dont les
superpositions composent des solides noirs et brillants - sombres de face,
incandescents sur le limbe - sans aucun bloom ni post-traitement. La donnée ne
change jamais la matière : elle change la **lumière**, la **vitesse** et la
**géométrie** de la poussière.

Les sept signatures à ne jamais casser :

1. **Fond noir pur** (`#000`, le conteneur porte `bg-black`). Rien d'autre.
2. **Grains minuscules et doux** : disque `smoothstep(0.5, 0.25, d)`, jamais
   un point net, jamais un sprite texturé.
3. **Mélange prémultiplié** `ONE, ONE_MINUS_SRC_ALPHA` : le halo naît de
   l'empilement des grains, pas d'un flou.
4. **Un seul draw call** `gl.POINTS` ; tout le parallaxe / éclairage / état
   est calculé par particule dans le **vertex shader**.
5. **Éclairage de solide noir brillant** : `facing` faible = sombre,
   `rim` = incandescent, `key` haut-gauche, `bounce` bas.
6. **Mouvement élastique** : les grains arrivent en désordre puis sont tirés
   par des ressorts CPU amortis ; les changements d'état s'estompent en
   ~0,5 s ; une onde traverse la forme quand la donnée change.
7. **Le curseur agit** : il écarte les grains (`repulsion`) et les allume
   (`+0.35..0.45`).

## 2. Palette et tokens

| Rôle | Valeur | Usage |
| --- | --- | --- |
| Fond | `#000000` | toujours |
| Poussière | `vec3(1.0)` blanc pur | matière par défaut |
| Accent | `--tv-accent` `#31d68a` | néon sémantique (arcs, barre mise en avant, atmosphère) |
| Accent clair | `lighten(accent, 0.55)` | cœur des comètes, croisements |
| Perte | `--tv-chart-red` `#f87171` | drawdown, barres négatives |
| Highlight courbe | `--tv-highlight` `#61f8ab` | courbe d'equity positive |
| Main chaude | `vec3(1.0, 0.72, 0.44)` | teinte ambre de la main de l'agent |
| Nouvelle couleur de marque | `#9CE1FF` (Icy Cyan) | modules equity/analytics et UI de marque (marque TradeVault) |

Règle : le blanc est la matière ; **la couleur n'est jamais décorative**, elle
est sémantique (accent = donnée active / positif, rouge = perte / négatif).
Dans le bank `/dev/ui?screen=particles` (décision monochrome) l'accent est
l'Icy Cyan `#9CE1FF` ; le vert `#31d68a` n'y est plus utilisé.
Dans un autre produit, remplacer l'accent par le jeton de marque local.

```ts
// runtime.ts - conversions
hexToRgb("#31d68a")            // → [r, g, b] dans 0..1
lighten(rgb, 0.55)             // → éclaircit vers le blanc (cœur du néon)
```

## 3. Le socle de rendu

### 3.1 Contexte et fusion

```ts
const gl = canvas.getContext("webgl", {
  alpha: true,
  antialias: false,
  premultipliedAlpha: true,
});
gl.disable(gl.DEPTH_TEST);
gl.enable(gl.BLEND);
gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
gl.clearColor(0, 0, 0, 0);
```

Pas de WebGL2, pas de depth buffer, pas de FBO, pas de post-traitement.
`canvas.width = round(cssWidth * dpr)` avec **`dpr = min(devicePixelRatio, 2)`**.

### 3.2 Fragment shader (contrat exact, commun à tous les modules)

```glsl
precision mediump float;
varying float vAlpha;
varying vec3 vColor;

void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.25, d) * vAlpha;
  gl_FragColor = vec4(vColor * a, a);   // prémultiplié
}
```

### 3.3 Taille des grains et densité

Le monde est exprimé en **unités de forme** ; `unit` = nombre de pixels CSS
d'une unité (une hauteur de tête pour le buste, le rayon de sphère pour le
globe…). La projection vers l'écran est :

```glsl
gl_Position = vec4(uCenter + screen * uUnit, 0.0, 1.0);
// uCenter = (cx/width*2 - 1, 1 - cy/height*2)
// uUnit   = (unit*2/width, unit*2/height)      (pixels CSS → NDC)
```

Uniforme de taille de base, calculé côté JS :

```ts
uSize    = Math.max(1, unit * 0.0052) * dpr;     // ~1 px CSS, multiplié par dpr
uPx      = 1 / unit;                             // 1 pixel CSS en unités de forme
uDensity = clamp((unit / 150) ** 0.9, 0.16, 1);  // moins de lumière par grain si petit
```

Dans le vertex shader :

```glsl
float pointPx = uSize * (0.75 + 0.5 * aSeed.y) * persp * facteurHalo;
gl_PointSize = clamp(pointPx, 1.0, 18.0 * uDpr); // 22..24 pour les halos très larges
vAlpha = clamp(light * uDensity, 0.0, 1.0);
```

- `aSeed.y` (0..1) fait varier chaque grain de ±25 % : c'est ce qui donne
  l'aspect « poudre » plutôt que « grille ».
- **Les grains ne grossissent presque pas avec la lumière** : c'est `vAlpha`
  et le nombre de grains superposés qui portent la luminosité.
- `uDensity` compense la sur-densité quand la forme est dessinée petite
  (sous ~150 px par unité, chaque grain donne proportionnellement moins).
- Le **halo** se fait avec des grains plus gros (`sizeMix` 0.3 à 1.15 → le
  facteur `(1 + sizeMix * 0.55)` va jusqu'à ×1,63) et plus nombreux, pas avec
  un flou.

Côté CPU, un facteur de perspective remplace un vrai rendu 3D :

```glsl
const float CAMERA = 5.0;              // 6.0 pour le globe
float persp = CAMERA / (CAMERA - p.z);
vec2 screen = p.xy * persp;
```

### 3.4 Le préambule vertex commun (`PARTICLE_VERTEX_PREAMBLE`)

Déclare `uCenter, uUnit, uDpr, uSize, uDensity, uPx, uTime, uPointer (vec3),
uAccent, uAccentLight, uLoss`, les varyings `vAlpha, vColor`, `hash(float)`,
`turn(vec3, vec2)` (lacet autour de y puis tangage autour de x, identique au
buste) et `glossyLight()`. Chaque shader déclare ensuite **ses** attributs
(`aPos`, `aTarget`, `aNormal`, `aSeed`, `aKind`…).

## 4. L'éclairage « solide noir brillant »

C'est **la** formule qui transforme un nuage de points en volume. Elle est
identique dans le buste, le globe et les barres d'analytics :

```glsl
vec3 toCamera = normalize(vec3(-p.xy, CAMERA - p.z));
float facing  = dot(n, toCamera);
float rim     = pow(1.0 - clamp(abs(facing), 0.0, 1.0), 2.4);
float key     = max(dot(n, normalize(vec3(-0.5, 0.8, 0.55))), 0.0);
float bounce  = max(dot(n, normalize(vec3(0.0, -0.85, 0.5))), 0.0);
float light   = 0.07 + 0.45 * key * key + 1.1 * rim + 0.7 * pow(bounce, 3.0);
light *= mix(0.08, 1.0, smoothstep(-0.2, 0.15, facing)); // faces cachées presque éteintes
```

- **face caméra** (`facing ≈ 1`) → `rim = 0`, `key` faible → quasi noir ;
- **limbe** (`facing ≈ 0`) → `rim = 1` → incandescent ;
- **faces arrière** → éteintes à 92 % : c'est ce qui fait « lire » un solide
  opaque alors qu'il n'y a ni depth test ni back-face culling.
- Le `bounce` par le bas sépare la mâchoire du cou (buste) ou le dessous
  d'un col (barres).
- Modulations ajoutées par-dessus : scintillement lent
  `light *= 0.86 + 0.14 * sin(uTime * 1.3 + aSeed.x * 40.0)`, et pour le
  buste le **hém** (fondu vers le bas : `smoothstep(-1.0, -0.3, y)`).

Pour une **sphère analytique** (Terre), la normale est la position :

```glsl
float facing = dot(p, toCamera);
float rim    = pow(1.0 - clamp(abs(facing), 0.0, 1.0), 2.6);
light = (0.10 + 0.34 * key * key + 1.15 * rim) * mix(0.04, 1.0, smoothstep(-0.14, 0.10, facing));
```

## 5. Physique et mouvement

### 5.1 Ressorts CPU (arrivée, secousse, morphing)

Chaque grain a une position `pos`, une vitesse `vel`, une cible `target` et
une raideur `stiff` tirée par particule : **`14 + rand() * 26`**.

```ts
const damp = Math.exp(-dt * 7);                 // dt plafonné à 0.033 s
for (let i = 0; i < n; i++) {
  const k = stiff[i] * dt;
  for (let j = i * 3; j < i * 3 + 3; j++) {
    const v = (vel[j] + (target[j] - pos[j]) * k) * damp;
    vel[j] = v;
    pos[j] += v * dt;
  }
}
```

- **Arrivée** : `pos` part d'un désordre aléatoire (`(rand()-0.5) * 4..6`) ;
  la dispersion des `stiff` étale l'assemblage sur ~1 à 3 s.
- **Révélation** : les grains n'apparaissent que lorsqu'ils sont arrivés :
  `arrive = 1 - smoothstep(0.02, 0.45, length(pos - target))`.
- **Changement de données** : on garde la matière et on ajoute une secousse à
  `vel` (`±0.35..0.45`), les ressorts rappellent la nouvelle cible.
- **Mouvement réduit** : `pos = target`, `vel = 0`, aucun rAF.

### 5.2 États et ondes

- **Crossfade d'état** (buste, courbe, barres) : les poids suivent la cible
  avec `ease = min(1, dt * 2.6)` → ~0,5 s, aucune coupure.
- **Onde au changement de données** (globe, courbe) : `uPulse` = secondes
  écoulées depuis le changement ; dans le shader
  `wave = exp(-((t * 1.25 - uPulse * 1.7) * 5)²) * exp(-uPulse * 1.25)`.
- **Balayage périodique** : `fract(uTime * f)` anime un faisceau
  (`exp(-((x - pass) * k)²)`), une comète (`pow(fract(t - uTime * speed + phase), k)`)
  ou des ondes qui s'élargissent (`fract(uTime * f + phase)` → rayon en px).
- **Scintillement** : `0.85 + 0.15 * sin(uTime * 1.3 + aSeed.x * 40.0)`.

### 5.3 Curseur

Coordonnées du pointeur converties en unités de forme autour du centre :
`ux = (x - rect.left - rect.width/2) / unit`, `uy = -(y - rect.top - rect.height/2) / unit`.
Présence lissée `presence += ((on ? 1 : 0) - presence) * min(1, dt * 5)` ;
position rapide `dt * 10..12` ; regard paresseux `dt * 3`.

```glsl
vec2 away = screen - uPointer.xy;
float near = exp(-dot(away, away) * 14.0) * uPointer.z * (1.0 - isLimb);
screen += normalize(away + 0.0001) * near * 0.09;   // 0.055 sur globe/courbe
light += near * 0.45;                                 // 0..0.4 selon module
```

### 5.4 Cycle de vie

- `requestAnimationFrame` **uniquement quand la toile intersecte le viewport**
  (`IntersectionObserver`) ; `cancelAnimationFrame` sinon.
- `ResizeObserver` → recalcul `unitPx`, `uSize`, `uDensity`, DPR plafonné 2.
- `prefers-reduced-motion: reduce` (via `useSyncExternalStore`) → une seule
  image posée, aucun rAF, rendu immédiat à chaque changement de données.
- Contexte WebGL perdu ou absent → repli texte discret (`WebGL indisponible`),
  jamais d'exception.
- Nettoyage complet au démontage (buffers, programme, observers).

## 6. Recette universelle : n'importe quelle donnée → poussière blanche 3D

### Étape 1 - Choisir la forme

| Forme | Comment échantillonner |
| --- | --- |
| **Surface de révolution** (buste) | profil `section(y)` → CDF d'aire sur 600 pas + rejet angulaire selon la vitesse du contour ; normales par différences finies |
| **Sphère** (globe) | spirale de Fibonacci sur toute la sphère filtrée par le masque 0,5° (`isLandAt(lon, lat)`) ; normale = position |
| **Série 1D** (courbe) | espace de forme `x ∈ [-1.2, 1.2]`, `y ∈ [-0.66, 0.62]` ; interpolation linéaire de la série |
| **Catégories** (barres) | boîtes 3D : 6 faces échantillonnées au prorata de leur aire, normale fixe par face |
| **Tout nuage 3D** | fournir `pos` + `normal` par grain ; le reste suit |

Règle : **toujours normer la forme dans un espace de ~2 unités**, centrée sur
l'origine, `y` vers le haut, `z` vers la caméra.

### Étape 2 - Distribuer la matière en classes (`aKind`)

| Classe | Rôle | Part des grains (ordre de grandeur) |
| --- | --- | --- |
| `core` / surface | le solide, épais de 1 à 2 σ | 50-70 % |
| `glow` / halo | gros grains doux, peu lumineux chacun, autour de l'arête | 15-25 % |
| `fill` | remplissage qui s'éteint en s'éloignant (courbe, aire) | 20-35 % |
| `spine` / arête | trait net qui porte la lecture | 3-8 % |
| `head` / nœud | amas dense au point actif + halo + ondes | 2-4 % |
| `grid` / repère | pointillés très discrets (grille, ligne de base) | 1-3 % |

Comptes de référence (desktop / mobile `< 640 px`) : buste 70 000 / 30 000
(+ 2 400 yeux, 18 000 anneaux, 17 200 bras) ; globe 54 000 terres / 20 000
(+ 3 600 / 1 500 atmosphère, ≈ 590 à 1 280 / 260 à 540 par arc, 760 / 320
grains de balise de zone) ; courbe ~20 500 / ~10 000 (dont 3 600 halo,
9 000 remplissage, 5 400 cœur, 1 700 arête, 240 tête, 560 anneaux, le reste en
grille) ; barres 26 000 réparties (minimum 900 par barre) / 12 000 (minimum
420).

### Étape 3 - Éclairer avec la formule du §4

- Surface/normal → `glossyLight(n, p, CAMERA)`.
- Sphère → variante analytique.
- Halo, remplissage, repère : **pas d'éclairage**, une petite lumière
  constante multipliée par une modulation (faisceau, onde, pulsation).
- Couleur : blanc ; `mix(..., uAccent, ...)` seulement pour un sens métier,
  `uLoss` pour une perte, jamais de dégradé arc-en-ciel.

### Étape 4 - Donner du rythme

- Un **mouvement lent permanent** (respiration ±0,02 sur la rotation ou
  l'échelle, balayage périodique, scintillement).
- Un **événement** par changement de donnée : secousse des ressorts + onde
  `uPulse` + pulsation des nœuds.
- Un **point focal** par module : la tête/le nœud actif (courbe), la barre
  `highlight` (analytics), les comètes et villes (globe) - et sur le globe,
  `focus` (zone géographique) pilote vol de caméra, éclairage de zone, ondes
  et balise 3D : le point d'accroche des news économiques et rapports en direct.

### Étape 5 - Faire piloter la géométrie par la donnée

La donnée ne teinte pas le nuage : elle décide **où** est la matière et
**combien** elle brille :

| Donnée | Effet visuel |
| --- | --- |
| valeur d'un lien `0..1` | altitude de l'arc (`lift`), épaisseur, luminosité, vitesse de la comète |
| poids d'une ville | taille du nœud, halo, rayon des ondes |
| drawdown `0..1` | teinte `uLoss` du remplissage et du halo sous le plus haut courant |
| valeur d'une barre | hauteur de la boîte (signe = au-dessus / en dessous de la ligne de base) |
| index `highlight` | teinte accent + anneaux pulsés + plume d'étincelles |
| niveau micro `level` | amplitude des ondes d'écoute / d'ouverture de bouche |

### Étape 6 - Vérifier

- [ ] Aucun `box-shadow`, `blur`, `filter`, `backdrop` ni canvas 2D : tout est
      dans le shader.
- [ ] Un seul `gl.POINTS` par composant ; aucun `drawArrays` supplémentaire.
- [ ] Les grains non arrivés sont invisibles (`arrive`), pas en suspension.
- [ ] Les faces arrière sont éteintes (solide lisible sans depth test).
- [ ] `dpr` plafonné à 2 ; `uDensity` actif ; comptes divisés par ~2 sur mobile.
- [ ] `prefers-reduced-motion` : image posée, pas de rAF.
- [ ] La forme tient dans le cadre à toutes les tailles (prévoir la marge des
      arcs : `unit = min(w, h) * 0.32` pour le globe).
- [ ] `role="img"` + `aria-label` optionnels ; canvas `aria-hidden`.

## 7. Les modules adaptés (dans `src/shared/ui/particle/`)

### 7.1 `ParticleGlobe` - Terre 3D, arcs néon et focus de zone

```ts
interface ParticleGlobeCity { id: string; lat: number; lon: number; weight?: number }
interface ParticleGlobeLink { from: string; to: string; value: number } // 0..1 = le critère
interface ParticleGlobeFocus {
  id?: string;   // rejoue l'animation de focus sur la même zone
  lat: number;   // degrés
  lon: number;   // degrés
  span?: number; // rayon angulaire de la zone, 6..70°, défaut 24
  zoom?: number; // grossissement caméra, 1..2.4, défaut 1.35
}
<ParticleGlobe cities={...} links={...} focus={focus | null} accent="#31d68a" spin={0.1}
               atmosphere className ariaLabel />
```

- **Géométrie** (rebâtie à chaque changement de `cities/links/atmosphere`) :
  - terres : Fibonacci sur **toute** la sphère (`golden = π(3−√5)`,
    candidats = cible / 0,29 ≈ 186 200, pas d'arrêt anticipé pour couvrir
    uniformément les hémisphères), filtré par `isLandAt(lon, lat)`
    (`land.ts` : 128 anneaux Natural Earth 1:110m, 4 994 points arrondis à
    0,1°, Antarctique refermée par le pôle Sud ; masque 0,5° 720×360
    rastérisé par balayage de lignes une fois par session, ~6 ms,
    lecture O(1)) ; 54 000 grains desktop / 20 000 mobile. Chaque grain
    porte `coast` (un voisin à 1,0° hors terre) : lumière
    `× (1 + 0.9·coast)` et côtes éclaircies vers le blanc ;
  - grille : parallèles −60..60 tous les 30°, méridiens tous les 30°, pas
    2,5° (5° mobile) - très discrète ;
  - atmosphère : 3 600 grains desktop / 1 500 mobile sur une coque
    `r = 1.007 + pow(rand(), 1.7)·0.05` ; liseré `rim = pow(1−|facing|, 2.6)` ;
  - villes : 90 grains noyau / 300 halo / 220 ondes (44 / 130 / 90 mobile),
    `weight` borné 0.2..1 ; noyau `pow(rr,1.5)·(5 + 9w)/2` px, halo 4-19 px,
    ondes `fract(0.30t + phase)` → rayon 4→34 px, alpha `pow(1−rt,2.2)` ;
    masqués derrière le globe (`smoothstep(−0.10, 0.06, p.z)`) ;
  - arcs : tri par `value` décroissant, 28 max, `slerp` le long du grand
    cercle, altitude `0.06 + 0.16·value + 0.065·(ω/π)`, grains stratifiés
    `(i + rand()) / grains` (≈ 590-1 280 desktop, 260-540 mobile), 28 % en
    halo large (`aSeed.z > 0.67`), écart radial écran `1.8+2.2·value` px
    (noyau) à `7+20·value` px (halo).
- **Shader des arcs** : comète
  `head = fract(t − uTime·(0.12 + 0.18·value) + phase)`,
  `comet = pow(1−head, 6)·(0.85+0.65·value)`, `cometHalo = pow(1−head, 2.5)` ;
  onde `uPulse` (silencieuse au premier chargement, déclenchée à chaque
  changement de critères) ; extrémités fondues ; couleur accent → accent
  clair → blanc au cœur ; occlusion derrière le disque
  (`step(p.z, 0) · smoothstep(1.03, 0.93, length(p.xy))`).
- **FOCUS DE ZONE** (`ParticleGlobeFocus` - prépare les news économiques,
  rapports et activités en direct : on passe la géographie de l'événement) :
  - **Caméra** : `ease = min(1, dt·2.4)` → vol ~1 s vers `spin = −lon`,
    `tilt = lat`, `zoom` et `span` cibles ; `focusAmt` monte à `dt·2.6`.
    Retour à `null` : rotation libre depuis l'angle courant, zoom → 1,
    `focusAmt` → 0. `id` fait partie de la clé de focus (rejoue l'animation
    sur la même zone). Mouvement réduit : cible posée net, image fixe.
  - **Zone** : en espace local, `d = acos(dot(aPos, uFocusDir))` ;
    `zone = (1 − smoothstep(0.5·span, span, d)) · uFocusAmt` ;
    `focusRing(d) = [pow(max(sin(20d − 3.2t), 0), 6) · (1 − smoothstep(0.84span, span, d))
    · smoothstep(0, 0.06, d) + 0.9 · exp(−((d − 0.62·age)·9)²) · exp(−1.15·age)] · uFocusAmt`
    (anneaux concentriques + onde de choc unique au moment du focus). Les
    terres de la zone s'allument (`0.3 + 0.5·coast` + anneaux
    `0.75 + 0.35·coast`), virent à l'accent clair/blanc ; la grille s'allume
    (`× (1 + 1.3·zone + 1.5·ring)`), le reste du globe s'assombrit
    (`× (1 − 0.45·uFocusAmt·smoothstep(1.2span, 2span, d))`).
  - **Balise 3D** : second `drawArrays(POINTS)` de 760 grains desktop / 320
    mobile (VBO statiques, même shader et même matière, dessiné seulement si
    `focusAmt > 0.004`) : colonne de lumière montant de la surface
    (`r = 1.004 + 0.46·rise`, `rise = fract(par + 0.16t)`, écartement
    0.025-0.08 rad), deux anneaux orbitaux à 0.115 et 0.2 rad (sens opposés,
    vitesses −1.15 / +0.85), cœur dense sur la surface (`r ≤ 0.07` rad,
    battement `sin(2.6t)`), satellite en orbite à 0.26 rad avec traînée par
    graine. Occlusion par le disque et atténuation à l'arrière comme les arcs.
  - **Uniformes seulement** : changer de zone ne reconstruit aucun VBO ni
    programme ; le curseur est divisé par `zoom` pour rester aligné sur les
    grains.
- **Cadrage** : `unitPx = min(w, h) · 0.32`, `sizeBase = max(1, unitPx·0.0052)·dpr` ;
  `spin` ralenti de 55 % quand le curseur est présent, regard
  `yaw + lookX·0.22`, `tilt + lookY·0.14`, `tilt ≈ −0.32 + sin(0.27t)·0.05`
  (au repos le pôle Sud est légèrement offert à la caméra, l'Antarctique
  reste lisible), effacés à 75 % par `focusAmt` ; `uDensity = clamp((unitPx/150)^0.9, 0.16, 1)`.

### 7.2 `ParticleEquityCurve` - courbe d'equity en grains

```ts
<ParticleEquityCurve values={number[]} accent="#61f8ab" loss="#f87171" grid className ariaLabel />
```

- **Espace de forme** : `x ∈ [−1.2, 1.2]`, base `−0.66`, haut `0.62`, marge
  de 10 % sur les valeurs ; `unitPx = min(w/2.75, h/1.7)`.
- **Classes** : remplissage sous la courbe (`depth = rand()^2.2`, lumière
  `(0.08 + 0.82*(1−depth)²)` → dense contre la courbe, éteint vers la base) ;
  halo gaussien ; cœur gaussien ; arête (`spine`, 1 700 grains stratifiés) ;
  tête (240 grains + halo + anneaux) ; grille pointillée discrète.
- **Drawdown** : pour chaque `tx`, `dd = (plusHautCourant − valeur)/amplitude`
  → le remplissage passe de l'accent au rouge `uLoss` (`smoothstep(0.01, 0.08, dd)`),
  le halo et le cœur se teintent aussi (pas l'arête blanche).
- **Vie** : faisceau qui balaie de gauche à droite toutes les ~6,25 s
  (`fract(uTime*0.16)`), atténué (arête `1,15 + 0,8·beam`, cœur
  `0,5 + 0,4·seed + 0,65·beam`, remplissage ×`1 + 0,5·beam`, halo
  `+0,3·beam`), et **retardé au démarrage** (`smoothstep(0.8, 2.6, uTime)`) ;
  onde `uPulse` repartant de la tête (mêmes amplitudes réduites ×0,6 environ) ;
  nœud tête pulsant (`0.72 + 0.28*sin(2.2t)`) + onde annulaire.
- **Démarrage en douceur** : au premier assemblage, chaque grain naît autour de
  sa cible (`±0,58` en x, `±0,4` en y) et non sur toute la toile, et aucune
  onde `uPulse` n'est déclenchée (`pulseAge = 4`) : la courbe se pose dans un
  nuage local, sans flash ni balayage. L'onde reste réservée aux changements
  de données. Première frame lisible vers ~1 s, posée vers ~2,5 s.

### 7.3 `ParticleAnalytics` - colonnes en solides de poussière

```ts
<ParticleAnalytics values={number[]} highlight={index} accent="#31d68a" loss="#f87171" className ariaLabel />
```

- **Géométrie** : jusqu'à 40 barres ; `cell = 3.0/n`, largeur `0.62*cell`,
  profondeur `min(0.24, 0.62*largeur)` ; hauteur ∝ `|v|/max|v| * 1.12` ;
  négatif = sous la ligne de base (`BASE_Y = −0.55`) ; `max(900, 26 000/n)`
  grains par barre (mobile : `max(420, 12 000/n)`) répartis sur les 6 faces au
  prorata de leur aire (face avant ×1,25, arrière ×0,45, dessus ×1,1).
- **Rendu** : chaque barre est tournée (`turn(p, vec2(uYaw, uPitch))`,
  `yaw ≈ 0.3 + lookX*0.16 + sin(0.25t)*0.035`, `pitch ≈ 0.13 + lookY*0.10`)
  et éclairée par `glossyLight` ; le dessus (normale locale +y) est
  sur-lumineux (×1,65) : c'est le capuchon blanc ; onde verticale
  `pow(0.5+0.5*sin(y*7 − 4.5t), 10)`.
- **Barre mise en avant** : teinte `uAccent`, +0,2 de lumière, deux anneaux
  pulsés et une plume d'étincelles qui s'élève du sommet.
- **Négatif** : `uLoss` sur toute la boîte.
- **Morphing** : ressorts CPU ; `unitPx = min(w/3.6, h/1.85)`.

## 8. Intégrer dans un projet React / Tailwind / TypeScript

- **Socle shadcn** : `components.json` à la racine, `aliases.ui` /
  `aliases.components` / `aliases.utils` pointant vers le dossier UI réel
  (ici `@/shared/ui`, utilitaire `cn` dans `@/shared/ui/cn`, CSS
  `src/styles.css`). `npx shadcn@latest add <composant>` écrira alors dans ce
  dossier. Sans `components.json`, shadcn suppose `@/components/ui`.
- **Aucune dépendance** pour `ParticleAgent` : React uniquement. Les modules
  du kit n'utilisent que React et `cn` (clsx + tailwind-merge).
- **Images / icônes** : `lucide-react` si besoin d'icônes autour des canvases ;
  aucune image n'est nécessaire pour l'effet.
- **Props de taille** : le composant racine porte `overflow-hidden bg-black`
  et **remplace** sa classe par défaut dès que `className` est fourni
  (`relative h-[560px] w-full` par défaut) → passer `relative h-[...] w-full`
  ou `absolute inset-0`.
- **Ne pas** charger les modules dans le barrel UI principal si le bundle
  initial est surveillé : import paresseux (`lazy(() => import(...))`) ou
  point d'entrée dédié (`@/shared/ui/particle`).
- **Banc visuel** : `/dev/ui?screen=particles` (développement uniquement).

## 9. Pièges connus

- **Oublier `bufferSubData`** pour `aPos` quand les ressorts CPU animent la
  position : le shader lit le VBO initial et la forme reste figée en poussière.
- **Multiplier `light` par `uDensity` avant `vAlpha`** seulement : ne pas
  oublier le `clamp(…, 0, 1)`.
- **Trop de lumière par grain dans un halo** : un halo se construit avec
  *beaucoup* de grains faibles ; un seul gros grain brillant fait une bille.
- **Utiliser `pow(x, y)` avec `x < 0`** en GLSL : toujours élever au carré via
  une variable intermédiaire (`float d = a - b; exp(-d * d)`).
- **Backticks dans un commentaire GLSL** à l'intérieur d'un template literal
  TS : ils ferment la chaîne. (Leçon vécue.)
- **Oublier `unit` sur mobile** : sans `uDensity` et sans réduction des
  comptes, la forme devient un pâté blanc.
- **`gl_PointSize` non plafonné** : certains pilotes coupent le point ou
  ralentissent ; plafonner à `18..24 * dpr`.

## 10. Fichiers sources

| Fichier | Rôle |
| --- | --- |
| `src/shared/ui/particle-agent.tsx` | composant d'origine (buste, 12 états, rig/bras, halo) |
| `src/shared/ui/particle-agent-demo.tsx` | démo d'origine (barre d'états) |
| `src/shared/ui/particle/runtime.ts` | socle WebGL commun : fragment shader, préambule, `glossyLight`, boucle, réduction de mouvement |
| `src/shared/ui/particle/ParticleGlobe.tsx` | Terre 3D + arcs néon pilotés par critère |
| `src/shared/ui/particle/ParticleEquityCurve.tsx` | courbe d'equity en particules + drawdown |
| `src/shared/ui/particle/ParticleAnalytics.tsx` | barres 3D éclairées comme le buste |
| `src/shared/ui/particle/land.ts` | contours Natural Earth 1:110m (tous continents + Antarctique jusqu'au pôle Sud), `isLand` + masque 0,5° `isLandAt` (copie autonome) |
| `src/shared/ui/particle/index.ts` | exports du kit |
| `src/app/features/particle-lab/ParticleLab.tsx` | banc visuel (dev seulement) |
| `src/routes/dev.ui.tsx` | écran `particles` → `/dev/ui?screen=particles` |
