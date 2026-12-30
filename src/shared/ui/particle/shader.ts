import { BUST_LIFT } from "./shapes";

/**
 * LE SHADER DU MANNEQUIN - repris du composant Particle Agent fourni, réduit
 * aux motifs utiles à la Mistake Map.
 *
 * Le CPU tient la forme (chaque particule est un point sur un ressort, vers sa
 * place sur le buste) ; le GPU calcule tout le visible en un seul tirage
 * `gl.POINTS` : pose de la tête, poussée du pointeur, motif de lumière de
 * chaque état et éclairage. Les motifs disponibles sont volontairement peu
 * nombreux : chaque famille d'erreurs en allume un, sans lien anatomique.
 */
export const VERT = `
attribute vec3 aPos;
attribute vec3 aNor;
attribute vec3 aSeed;

uniform vec2 uCenter;
uniform vec2 uScale;
uniform float uSize;
uniform float uTime;

uniform vec2 uBody;
uniform vec2 uHead;
uniform float uRoll;
uniform vec3 uPointer;
uniform vec2 uRipple;

uniform float uThink;
uniform float uRows;
uniform float uBars;
uniform float uGlitch;
uniform float uShed;
uniform float uDensity;
uniform float uDpr;

varying float vAlpha;
varying float vCool;

const float CAMERA = 5.0;
const float CHIN = ${BUST_LIFT.toFixed(3)};

float hash(float n) {
  return fract(sin(n * 12.9898) * 43758.5453);
}

// Yaw autour de y, puis pitch autour de x.
vec3 turn(vec3 v, vec2 by) {
  float cy = cos(by.x);
  float sy = sin(by.x);
  float cp = cos(by.y);
  float sp = sin(by.y);
  vec3 a = vec3(cy * v.x + sy * v.z, v.y, -sy * v.x + cy * v.z);
  return vec3(a.x, cp * a.y - sp * a.z, sp * a.y + cp * a.z);
}

void main() {
  vec3 n0 = normalize(aNor + 0.0001);

  float hy = aPos.y - CHIN;
  float head = smoothstep(0.08, 0.26, hy);
  float front = smoothstep(0.0, 0.6, n0.z);
  float around = atan(aPos.x, aPos.z);

  float glow = 0.0;
  float lift = 0.0;

  // ONDE - un anneau qui se propage depuis le haut du torse, au clic.
  float reach = distance(aPos, vec3(0.0, CHIN + 0.5, 0.35));
  float ring = exp(-pow((reach - uRipple.x * 1.7) * 8.0, 2.0)) * exp(-uRipple.x * 2.2) * uRipple.y;
  glow += ring * 0.8;
  lift += ring * 0.05;

  // RÉFLEXION - des bandes de lumière tournent autour de la tête, des vagues
  // montent dans le corps. (Famille « plan non suivi ».)
  float band = floor(hy * 10.0);
  float speed = (hash(band) - 0.5) * 5.0;
  float streak = pow(0.5 + 0.5 * sin(around * 2.0 + uTime * speed + hash(band + 7.0) * 6.283), 5.0);
  float climb = pow(0.5 + 0.5 * sin(aPos.y * 7.0 - uTime * 4.5), 10.0);
  glow += uThink * mix(climb * 0.55, streak * 1.1, head);
  lift += uThink * head * streak * 0.035 * (0.5 + aSeed.z);

  // RELECTURE - un faisceau descend sur la face et laisse des lignes écrites.
  float row = floor(aPos.y * 14.0);
  float inked = step(fract(aPos.y * 14.0), 0.3) * step(0.12, hash(row + 3.0));
  float belowChin = CHIN - aPos.y;
  float pageHalf = max(
    0.4 * smoothstep(0.1, -0.05, belowChin),
    clamp(0.16 + (belowChin - 0.1) * 1.9, 0.2, 1.0)
  );
  float across = mix(aPos.x / (pageHalf * 1.8), around / 3.7, head) + 0.5;
  float text = inked * step(0.0, across) * step(across, 0.7 + 0.3 * hash(row));
  float page = mix(front, smoothstep(-0.45, 0.0, n0.z), head);
  float pass = min(fract(uTime * 0.28) / 0.6, 1.0);
  float beamY = 1.15 - pass * 2.4;
  float beam = exp(-pow((aPos.y - beamY) * 14.0, 2.0));
  float ink = mix(0.62, 0.34, head);
  glow += uRows * page * (text * smoothstep(beamY, beamY + 0.05, aPos.y) * ink + beam * 0.5);

  // ANALYSE - des colonnes montent et descendent dans le buste, avec un
  // sommet brillant. (Famille « gestion du risque ».)
  float cell = aPos.x * 8.0 + 0.5;
  float level = -1.0 + (0.45 + 0.55 * (0.5 + 0.5 * sin(uTime * 1.6 + hash(floor(cell)) * 6.283))) * 2.0;
  float inColumn = step(0.18, fract(cell));
  float cap = exp(-pow((aPos.y - level) * 18.0, 2.0));
  glow += uBars * front * inColumn * (step(aPos.y, level) * 0.4 + cap * 0.9);

  // ERREUR - le buste est coupé en tranches ; quelques-unes glissent sur le
  // côté et s'allument. (Famille « gestion du risque ».)
  vec3 home = aPos;
  float slice = floor(aPos.y * 16.0);
  float beat = floor(uTime * 7.0);
  float slip = (hash(slice + beat * 1.7) - 0.5) * step(0.72, hash(slice * 3.1 + beat));
  home.x += uGlitch * slip * 0.22;
  glow += uGlitch * abs(slip) * 0.9;

  // DÉBIT - un peu des grains des côtés de la tête la quittent : vers
  // l'extérieur, en montant, puis s'effacent avant de revenir. L'écart est
  // contenu (D-047) : les grains restent près du buste, sans se répandre
  // dans toute la page.
  // (Famille « impatience ».)
  float leaving = uShed * step(aSeed.x, 0.32) * head * smoothstep(0.1, 0.3, abs(aPos.x));
  float trip = fract(uTime * 0.25 + aSeed.y);
  home += leaving * 0.32 * vec3(
    sign(aPos.x) * trip * (0.18 + 0.35 * aSeed.z),
    trip * trip * 0.14 + (aSeed.z - 0.5) * trip * 0.12,
    (aSeed.x - 0.16) * trip * 0.5
  );
  glow += leaving * (1.0 - trip) * 0.6;
  float fade = 1.0 - leaving * trip;

  // Dérive au repos : chaque particule erre un peu autour de sa place.
  vec3 drift = vec3(
    sin(uTime * (0.5 + aSeed.x) + aSeed.y * 6.283),
    cos(uTime * (0.4 + aSeed.y) + aSeed.z * 6.283),
    sin(uTime * (0.45 + aSeed.z) + aSeed.x * 6.283)
  );
  vec3 p = home + (drift * 0.005 + n0 * lift);

  // POSE - la tête tourne autour de la base du cou, puis tout le buste suit.
  float bend = smoothstep(-0.05, 0.3, hy);
  vec3 pivot = vec3(0.0, CHIN + 0.02, 0.0);
  p = turn(p - pivot, uHead * bend);
  vec3 n = turn(n0, uHead * bend);
  float cr = cos(uRoll * bend);
  float sr = sin(uRoll * bend);
  p = vec3(cr * p.x - sr * p.y, sr * p.x + cr * p.y, p.z) + pivot;
  n = vec3(cr * n.x - sr * n.y, sr * n.x + cr * n.y, n.z);
  p = turn(p, uBody);
  n = turn(n, uBody);

  float persp = CAMERA / (CAMERA - p.z);
  vec2 screen = p.xy * persp;

  // POINTEUR - les particules s'écartent un peu autour du curseur et s'y
  // allument (écart réduit, D-047).
  vec2 away = screen - uPointer.xy;
  float near = exp(-dot(away, away) * 14.0) * uPointer.z;
  screen += normalize(away + 0.0001) * near * 0.04;

  gl_Position = vec4(uCenter + screen * uScale, 0.0, 1.0);

  // ÉCLAIRAGE - un solide noir et brillant : sombre de face, clair sur le
  // bord, avec une lumière principale en haut à gauche et un rebond sous le
  // menton. Les faces opposées sont presque éteintes, d'où l'effet de volume.
  vec3 toCamera = normalize(vec3(-p.xy, CAMERA - p.z));
  float facing = dot(n, toCamera);
  float rim = pow(1.0 - clamp(abs(facing), 0.0, 1.0), 2.4);
  float key = max(dot(n, normalize(vec3(-0.5, 0.8, 0.55))), 0.0);
  float bounce = max(dot(n, normalize(vec3(0.0, -0.85, 0.5))), 0.0);
  float light = 0.07 + 0.45 * key * key + 1.1 * rim + 0.7 * pow(bounce, 3.0);
  light *= 1.0 - 0.3 * max(max(uThink, uRows), max(uBars, uGlitch));
  light += glow + near * 0.45;
  light *= fade;
  light *= mix(0.1, 1.0, smoothstep(-0.2, 0.15, facing));
  // Le bas du torse se dissout dans la poussière au lieu de finir sur une
  // ligne droite : la coupure est plus longue et ne se lit plus.
  float hem = smoothstep(-1.06, -0.04, aPos.y);
  hem = mix(hem, smoothstep(-0.92, -0.62, aPos.y), uRows);
  light *= hem;
  light *= 0.85 + 0.15 * sin(uTime * 1.3 + aSeed.x * 40.0);
  // Dessiné petit, chaque grain rend proportionnellement moins de lumière.
  light *= uDensity;

  float bodySize = max(1.0, uSize * (0.8 + 0.7 * light) * persp * (0.75 + 0.5 * aSeed.y));
  gl_PointSize = bodySize;
  vAlpha = clamp(light, 0.0, 1.0);
  // Près d'un quart des grains tirent vers un argent plus froid.
  vCool = step(0.74, aSeed.z);
}
`;

export const FRAG = `
precision mediump float;
varying float vAlpha;
varying float vCool;

void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.25, d) * vAlpha;
  // Prémultiplié : blanc, avec une poignée de grains d'argent froid - TradeVault
  // est noir et blanc depuis le 2026-12-20, le cyan glacé est retiré.
  vec3 tint = mix(vec3(1.0), vec3(0.78, 0.8, 0.84), vCool);
  gl_FragColor = vec4(tint * a, a);
}
`;
