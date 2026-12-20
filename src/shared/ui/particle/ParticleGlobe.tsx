"use client";

/**
 * PARTICLE GLOBE — la Terre en poudre blanche, avec des arcs néon entre villes.
 *
 * Même grammaire que `ParticleAgent` : un seul nuage `gl.POINTS`, un fragment
 * shader en disques doux prémultipliés, aucun bloom, aucun post-traitement.
 * La terre est un semis de Fibonacci filtré par les contours de `land.ts` ;
 * son limbe s'allume par la même formule de rim-light que le buste, et les
 * côtes sont soulignées (les grains y sont plus denses et plus clairs). Une
 * coque de grains autour du limbe tient lieu d'atmosphère.
 *
 * Les arcs sont des tubes de grains le long d'un grand cercle, parcourus par
 * une comète dont la vitesse, l'altitude et l'éclat suivent `value` (le
 * critère métier).
 *
 * FOCUS DE ZONE — `focus` amène une région géographique au premier plan :
 * la caméra pivote (chemin le plus court) et zoome en douceur, la zone
 * s'allume, des ondes concentriques et une onde de choc en partent, et une
 * balise 3D (colonne de lumière, anneaux orbitaux, satellite) se déploie
 * au-dessus d'elle. C'est le point d'accroche prévu pour les news
 * économiques en direct, les rapports et toute activité liée à une zone.
 *
 * Tout est calculé dans le vertex shader à partir de la graine de chaque
 * grain : changer les villes ou les liens ne recrée que des VBO, changer de
 * zone ne touche que des uniformes.
 */

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { cn } from "../cn";
import { deviceBudget } from "../deviceBudget";
import { isLandAt } from "./land";
import {
  COMMON_UNIFORMS,
  PARTICLE_FRAGMENT,
  PARTICLE_VERTEX_PREAMBLE,
  clamp,
  clamp01,
  createParticleRuntime,
  createProgram,
  gaussian,
  hexToRgb,
  lighten,
  seeded,
  useReducedMotion,
  type ParticleProgram,
  type ParticleRuntime,
  type PointerState,
} from "./runtime";

/* ───────────────────────────── API ───────────────────────────── */

export interface ParticleGlobeCity {
  id: string;
  /** Latitude en degrés (−90..90). */
  lat: number;
  /** Longitude en degrés (−180..180). */
  lon: number;
  /** Importance 0..1 : taille du marqueur, halo, ondes. Défaut 0.6. */
  weight?: number;
}

export interface ParticleGlobeLink {
  from: string;
  to: string;
  /**
   * Le critère du lien, 0..1 : épaisseur, altitude de l'arc, vitesse de la
   * comète et éclat. C'est ici que la donnée métier (volume, corrélation,
   * tension, flux…) entre dans l'image.
   */
  value: number;
}

/**
 * Zone géographique mise au premier plan — un pays, une place financière, la
 * zone d'une publication économique. `null` rend la main à la rotation libre.
 */
export interface ParticleGlobeFocus {
  /** Identifiant libre (devise, pays, événement…) pour distinguer deux focus. */
  id?: string;
  /** Latitude du centre de la zone en degrés (−90..90). */
  lat: number;
  /** Longitude du centre de la zone en degrés (−180..180). */
  lon: number;
  /** Rayon angulaire de la zone en degrés (6..70). Défaut 24. */
  span?: number;
  /** Grossissement de la caméra (1..2.4). Défaut 1.45. */
  zoom?: number;
}

export interface ParticleGlobeProps {
  cities: ParticleGlobeCity[];
  links: ParticleGlobeLink[];
  /** Zone à mettre au premier plan ; `null`/absent = rotation libre. */
  focus?: ParticleGlobeFocus | null;
  /** Couleur néon des arcs et de l'atmosphère. Défaut : le vert menthe produit. */
  accent?: string;
  /** Vitesse de rotation en radians/seconde. Défaut 0.1. */
  spin?: number;
  /** Grille de latitude/longitude et liseré d'atmosphère. Défaut true. */
  atmosphere?: boolean;
  /** La Terre se tourne à la main : on la saisit, elle suit le geste, garde
   *  son élan, puis revient d'elle-même à sa zone (ou à sa rotation). */
  draggable?: boolean;
  /** Clé de continuité : la rotation, l'inclinaison et l'horloge sont gardées
   *  entre deux montages (l'écran remonte quand l'unité % / $ ou l'œil change). */
  stateKey?: string;
  className?: string;
  ariaLabel?: string;
}

/** Le geste en cours : déplacements cumulés depuis le dernier tic. */
interface DragState {
  active: boolean;
  dx: number;
  dy: number;
}

/** Après un geste, la main garde la Terre ce temps-là (s) avant que le focus
 *  ou la rotation libre ne reprennent la main. */
const HAND_HOLD = 3.2;
/** Frottement de l'élan (par seconde) : un lancer s'éteint en ~1 s. */
const HAND_FRICTION = 2.6;
/** Vitesse d'élan maximale (rad/s) : au plus un quart de tour de glisse. */
const HAND_MAX_SPEED = 4;

/** Rotation gardée au-delà du montage : la Terre ne revient pas en arrière
 *  quand la page est remontée (bascule % / $ ou œil de la barre du haut). */
interface GlobeMotion {
  spin: number;
  tilt: number;
  clock: number;
}
const globeMotion = new Map<string, GlobeMotion>();

/* ───────────────────────────── Shader ───────────────────────────── */

const VERT = `
${PARTICLE_VERTEX_PREAMBLE}

attribute vec3 aPos;
attribute vec3 aFrom;
attribute vec3 aTo;
attribute vec4 aArc;    // arc : (lift, omega, phase, valeur) · ville : (classe, rayon, angle, poids)
                        // terre : (côte 0/1, …) · atmosphère : (altitude, …) · balise : (classe, angle, paramètre, vitesse)
attribute vec3 aSeed;
attribute float aKind;  // 0 terre · 1 grille · 2 ville · 3 arc · 4 atmosphère · 5 balise de zone

uniform float uSpin;
uniform float uTilt;
uniform float uPulse;     // secondes depuis le dernier changement de critères
uniform float uZoom;      // grossissement courant (focus de zone)
uniform vec3 uFocusDir;   // direction locale de la zone visée (avant rotation)
uniform float uFocusAmt;  // 0..1 présence de la zone
uniform float uFocusSpan; // rayon angulaire de la zone (radians)
uniform float uFocusAge;  // secondes depuis le début du focus

const float CAMERA = 6.0;
const float PI = 3.14159265;

vec3 slerpDir(vec3 a, vec3 b, float t, float omega) {
  float so = sin(omega);
  if (so < 0.0001) return normalize(mix(a, b, t));
  return (sin((1.0 - t) * omega) * a + sin(t * omega) * b) / so;
}

float focusAngle(vec3 local) {
  return acos(clamp(dot(normalize(local), uFocusDir), -1.0, 1.0));
}

// Ondes concentriques qui s'échappent de la zone, plus l'onde de choc unique
// émise au moment où la zone est visée.
float focusRing(float d) {
  float band = max(sin(d * 20.0 - uTime * 3.2), 0.0);
  float rings = pow(band, 6.0) * (1.0 - smoothstep(uFocusSpan * 0.84, uFocusSpan, d));
  rings *= smoothstep(0.0, 0.06, d);
  float bd = (d - uFocusAge * 0.62) * 9.0;
  float launch = exp(-bd * bd) * exp(-uFocusAge * 1.15);
  return (rings + launch * 0.9) * uFocusAmt;
}

void main() {
  float kind = aKind;
  float isLandDot = 1.0 - step(0.5, kind);
  float isGrid = step(0.5, kind) * (1.0 - step(1.5, kind));
  float isCity = step(1.5, kind) * (1.0 - step(2.5, kind));
  float isArc = step(2.5, kind) * (1.0 - step(3.5, kind));
  float isAtmo = step(3.5, kind) * (1.0 - step(4.5, kind));
  float isBeacon = step(4.5, kind);

  vec2 screen = vec2(0.0);
  float light = 0.0;
  vec3 color = vec3(1.0);
  float persp = 1.0;
  float sizeMix = 0.0;

  if (isLandDot + isGrid + isAtmo > 0.5) {
    float radius = 1.0;
    if (isAtmo > 0.5) radius = 1.0 + aArc.x;
    vec3 p = turn(aPos * radius, vec2(uSpin, uTilt));
    persp = CAMERA / (CAMERA - p.z);
    screen = p.xy * persp;
    vec3 toCam = normalize(vec3(-p.xy, CAMERA - p.z));
    float facing = dot(p, toCam);
    float rim = pow(1.0 - clamp(abs(facing), 0.0, 1.0), 2.6);
    float key = max(dot(p, normalize(vec3(-0.5, 0.8, 0.55))), 0.0);
    float front = smoothstep(-0.14, 0.10, facing);

    if (isLandDot > 0.5) {
      float coast = aArc.x;
      float d = focusAngle(aPos);
      float zone = (1.0 - smoothstep(uFocusSpan * 0.5, uFocusSpan, d)) * uFocusAmt;
      float ring = focusRing(d);
      // Le solide noir et brillant : sombre de face, lumineux sur le limbe.
      // Les côtes sont plus claires et plus épaisses : les continents se lisent.
      light = (0.11 + 0.35 * key * key + 1.2 * rim) * mix(0.04, 1.0, front);
      light *= (0.84 + 0.32 * aSeed.z) * (1.0 + 0.9 * coast);
      color = mix(mix(vec3(0.84, 0.89, 0.95), vec3(1.0), rim), vec3(1.0), coast * 0.55);
      sizeMix = coast * 0.22;
      // Zone visée : elle s'allume, les ondes la traversent, le reste s'efface.
      light += (zone * (0.3 + 0.5 * coast) + ring * (0.75 + 0.35 * coast)) * front;
      color = mix(
        color,
        mix(uAccentLight, vec3(1.0), 0.35),
        clamp(zone * 0.5 + ring * 0.65, 0.0, 0.85)
      );
      light *= 1.0 - 0.45 * uFocusAmt * smoothstep(uFocusSpan * 1.2, uFocusSpan * 2.0, d);
    } else if (isGrid > 0.5) {
      float d = focusAngle(aPos);
      float zone = (1.0 - smoothstep(uFocusSpan * 0.5, uFocusSpan, d)) * uFocusAmt;
      float ring = focusRing(d);
      // La grille reste un repère : bien plus discrète que les terres.
      light = (0.018 + 0.11 * rim) * mix(0.02, 1.0, front);
      light *= 1.0 + zone * 1.3 + ring * 1.5 * front;
      color = mix(mix(vec3(0.50, 0.58, 0.66), uAccent, 0.3), uAccentLight, zone * 0.6);
    } else {
      // L'atmosphère : une coque de grains autour du limbe. Les grains proches
      // de la surface dessinent le liseré, ceux plus haut font un halo doux.
      float halo = clamp(aArc.x / 0.057, 0.0, 1.0);
      light = rim * 1.25 * (1.0 - 0.8 * halo) * mix(0.10, 1.0, smoothstep(-0.05, 0.25, facing));
      light += 0.04 * front * (1.0 - halo);
      color = mix(uAccent, uAccentLight, rim);
      sizeMix = 1.15 - 0.3 * halo;
    }
    light *= 0.86 + 0.14 * sin(uTime * 1.3 + aSeed.x * 40.0);
  } else if (isCity > 0.5) {
    vec3 p = turn(aPos, vec2(uSpin, uTilt));
    persp = CAMERA / (CAMERA - p.z);
    float visible = smoothstep(-0.10, 0.06, p.z);
    screen = p.xy * persp;

    float cls = aArc.x;   // 0 noyau · 1 halo · 2 onde qui s'élargit
    float rr = aArc.y;
    float ang = aArc.z;
    float w = clamp(aArc.w, 0.2, 1.0);
    float beat = 0.75 + 0.25 * sin(uTime * 2.1 + aSeed.x * 6.283 + w * 4.0);
    vec2 dir = vec2(cos(ang), sin(ang));

    float d = focusAngle(aPos);
    float zone = (1.0 - smoothstep(uFocusSpan * 0.5, uFocusSpan, d)) * uFocusAmt;

    if (cls < 0.5) {
      float rpx = pow(rr, 1.5) * (5.0 + 9.0 * w) * 0.5;
      screen += dir * rpx * uPx;
      light = (1.8 - 1.0 * rr) * beat;
      color = mix(vec3(1.0), uAccentLight, 0.45);
      sizeMix = 0.35;
    } else if (cls < 1.5) {
      float rpx = (4.0 + 15.0 * rr) * (0.55 + 0.45 * w);
      screen += dir * rpx * uPx;
      light = (1.0 - rr) * 0.75 * w * (0.7 + 0.3 * sin(uTime * 1.7 + ang * 2.0 + aSeed.x * 9.0));
      color = mix(uAccent, uAccentLight, 0.35);
      sizeMix = 0.25;
    } else {
      float rt = fract(uTime * 0.30 + aSeed.x);
      float rpx = 4.0 + rt * 30.0 * (0.6 + 0.4 * w);
      screen += dir * rpx * uPx;
      light = pow(1.0 - rt, 2.2) * 1.1 * w;
      color = uAccentLight;
      sizeMix = 0.5;
    }
    light *= visible * (1.0 + zone * 0.55);
  } else if (isArc > 0.5) {
    // ARCS — un grand cercle soulevé, parcouru par une comète.
    vec3 a = normalize(turn(normalize(aFrom), vec2(uSpin, uTilt)));
    vec3 b = normalize(turn(normalize(aTo), vec2(uSpin, uTilt)));
    float t = aPos.x;
    float u = aPos.y;
    float lift = aArc.x;
    float omega = aArc.y;
    float phase = aArc.z;
    float value = clamp(aArc.w, 0.0, 1.0);

    vec3 dir = slerpDir(a, b, t, omega);
    vec3 p = dir * (1.0 + lift * sin(PI * t));
    persp = CAMERA / (CAMERA - p.z);
    screen = p.xy * persp;

    // Un cœur fin et brillant, et un tiers des grains en halo large : c'est
    // la superposition des gros disques doux qui fait le néon, sans bloom.
    float wide = step(0.67, aSeed.z);
    vec2 radial = normalize(p.xy + vec2(0.00001));
    float widthPx = mix(1.8 + 2.2 * value, 7.0 + 20.0 * value, wide) * (0.5 + 0.5 * aSeed.y);
    screen += radial * u * widthPx * uPx;

    float speed = 0.12 + 0.18 * value;
    float head = fract(t - uTime * speed + phase);
    float comet = pow(1.0 - head, 6.0) * (0.85 + 0.65 * value);
    float cometHalo = pow(1.0 - head, 2.5);
    // L'onde qui traverse le réseau quand les critères changent.
    float waveD = (t * 1.25 - uPulse * 1.7) * 5.0;
    float wave = exp(-waveD * waveD) * exp(-uPulse * 1.25);
    float ends = smoothstep(0.0, 0.035, t) * smoothstep(1.0, 0.965, t);
    float core = 1.0 - wide;

    light = (0.20 + 0.58 * value) * mix(1.0, 0.22, wide);
    light += comet * mix(3.0, 0.85, wide);
    light += cometHalo * (0.4 + 0.6 * value) * mix(0.7, 0.34, wide);
    light += wave * mix(2.2, 0.7, wide);
    light *= ends;

    color = mix(uAccent, uAccentLight, clamp(comet * 0.8 + cometHalo * 0.28 + 0.14, 0.0, 1.0));
    color = mix(color, vec3(1.0), core * 0.5);
    sizeMix = mix(0.55 + 0.55 * value, 2.9, wide);

    // Derrière le globe : assombri, puis presque effacé dans le disque.
    light *= mix(1.0, 0.28, smoothstep(0.2, -0.55, p.z));
    float occl = step(p.z, 0.0) * smoothstep(1.03, 0.93, length(p.xy));
    light *= 1.0 - 0.90 * occl;
  } else {
    // BALISE DE ZONE — colonne de lumière, anneaux orbitaux, cœur et satellite
    // autour de uFocusDir. Purement procédurale : aucun VBO à reconstruire.
    vec3 f = normalize(uFocusDir);
    vec3 helper = abs(f.y) > 0.95 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
    vec3 e1 = normalize(cross(f, helper));
    vec3 e2 = cross(f, e1);
    float cls = aArc.x;
    float ang = aArc.y;
    float par = aArc.z;
    float spd = aArc.w;
    vec3 p = vec3(0.0);

    if (cls < 0.5) {
      // Colonne : les grains s'élèvent de la zone en s'écartant un peu.
      float rise = fract(par + uTime * 0.16);
      float phi = aSeed.x * 6.2831853;
      vec3 dir = normalize(f + (e1 * cos(phi) + e2 * sin(phi)) * (0.025 + 0.055 * rise));
      p = dir * (1.004 + rise * 0.46);
      p = turn(p, vec2(uSpin, uTilt));
      persp = CAMERA / (CAMERA - p.z);
      screen = p.xy * persp;
      light = pow(1.0 - rise, 1.7) * 1.05 * uFocusAmt;
      color = mix(uAccentLight, vec3(1.0), 0.35 * (1.0 - rise));
      sizeMix = 0.55;
    } else if (cls < 1.5) {
      // Anneaux orbitaux : deux cercles à deux altitudes, sens opposés.
      float a = ang + uTime * spd;
      vec3 dir = normalize(f * cos(par) + (e1 * cos(a) + e2 * sin(a)) * sin(par));
      p = dir * (1.04 + 0.035 * aSeed.y + 0.02 * sin(a * 1.0 + spd * 3.0));
      p = turn(p, vec2(uSpin, uTilt));
      persp = CAMERA / (CAMERA - p.z);
      screen = p.xy * persp;
      light = 0.85 * uFocusAmt * (0.65 + 0.35 * sin(a * 2.0 + uTime * 2.0));
      color = mix(uAccent, uAccentLight, 0.55);
      sizeMix = 0.3;
    } else if (cls < 2.5) {
      // Cœur : disque dense posé sur la surface, au centre de la zone.
      float rn = sqrt(par / 0.07);
      float a = ang + uTime * 0.3;
      vec3 dir = normalize(f * cos(rn) + (e1 * cos(a) + e2 * sin(a)) * sin(rn));
      p = dir * 1.006;
      p = turn(p, vec2(uSpin, uTilt));
      persp = CAMERA / (CAMERA - p.z);
      screen = p.xy * persp;
      light = (1.0 - par / 0.07) * 1.15 * uFocusAmt;
      light *= 0.72 + 0.28 * sin(uTime * 2.6 + aSeed.x * 6.2831853);
      color = mix(uAccentLight, vec3(1.0), 0.5);
      sizeMix = 0.4;
    } else {
      // Satellite : une comète en orbite haute au-dessus de la zone.
      float a = ang + uTime * spd;
      vec3 dir = normalize(f * cos(par) + (e1 * cos(a) + e2 * sin(a)) * sin(par));
      p = dir * (1.1 + 0.025 * aSeed.y);
      p = turn(p, vec2(uSpin, uTilt));
      persp = CAMERA / (CAMERA - p.z);
      screen = p.xy * persp;
      light = pow(1.0 - aSeed.z, 1.6) * 1.05 * uFocusAmt;
      color = uAccentLight;
      sizeMix = 0.6;
    }

    // Derrière le globe : assombri puis masqué par le disque.
    light *= mix(0.2, 1.0, smoothstep(-0.25, 0.2, p.z));
    float occl = step(p.z, 0.0) * smoothstep(1.02, 0.94, length(p.xy));
    light *= 1.0 - 0.85 * occl;
  }

  // Le curseur écarte les grains et les allume au passage.
  vec2 away = screen - uPointer.xy;
  float near = exp(-dot(away, away) * 14.0) * uPointer.z;
  screen += normalize(away + 0.0001) * near * 0.055;
  light += near * 0.4 * (1.0 - isArc * 0.6);

  gl_Position = vec4(uCenter + screen * uZoom * uUnit, 0.0, 1.0);
  float pointPx = uSize * (0.7 + 0.55 * aSeed.y) * persp * (1.0 + sizeMix * 0.55);
  gl_PointSize = clamp(pointPx * uZoom, 1.0, 22.0 * uDpr);
  vColor = color;
  vAlpha = clamp(light * uDensity, 0.0, 1.0);
}
`;

const ATTRIBUTES = ["aPos", "aFrom", "aTo", "aArc", "aSeed", "aKind"] as const;
const UNIFORMS = [
  ...COMMON_UNIFORMS,
  "uSpin",
  "uTilt",
  "uPulse",
  "uZoom",
  "uFocusDir",
  "uFocusAmt",
  "uFocusSpan",
  "uFocusAge",
] as const;

/* ───────────────────────────── Géométrie ───────────────────────────── */

const KIND = { land: 0, grid: 1, city: 2, arc: 3, atmo: 4, beacon: 5 } as const;

interface GlobeGeometry {
  pos: Float32Array;
  from: Float32Array;
  to: Float32Array;
  arc: Float32Array;
  seed: Float32Array;
  kind: Float32Array;
  count: number;
}

interface BeaconGeometry {
  arc: Float32Array;
  seed: Float32Array;
  kind: Float32Array;
  count: number;
}

/** Inclinaison au repos : le pôle Sud est offert à la caméra, l'Antarctique se lit. */
const IDLE_TILT = -0.32;
const TAU = Math.PI * 2;
const DEG = Math.PI / 180;

/** Bornes de la zone visée : rayon angulaire (degrés) et grossissement. */
const FOCUS_SPAN_MIN = 6;
const FOCUS_SPAN_MAX = 70;
const FOCUS_ZOOM_MIN = 1;
const FOCUS_ZOOM_MAX = 2.4;
const FOCUS_SPAN_DEFAULT = 24;
const FOCUS_ZOOM_DEFAULT = 1.35;

function unitVec(lat: number, lon: number): [number, number, number] {
  const la = lat * DEG;
  const lo = lon * DEG;
  const c = Math.cos(la);
  return [c * Math.sin(lo), Math.sin(la), c * Math.cos(lo)];
}

/** Écart signé ramené dans (−π, π] : le chemin le plus court sur le globe. */
function shortestAngle(delta: number): number {
  let d = (delta + Math.PI) % TAU;
  if (d < 0) d += TAU;
  return d - Math.PI;
}

function buildBeacon(small: boolean): BeaconGeometry {
  const rand = seeded(7719);
  const count = small ? 320 : 760;
  const arc = new Float32Array(count * 4);
  const seed = new Float32Array(count * 3);
  const kind = new Float32Array(count);
  const colCount = Math.round(count * 0.38);
  const ringCount = Math.round(count * 0.36);
  const coreCount = Math.round(count * 0.16);

  for (let i = 0; i < count; i++) {
    const o = i * 4;
    if (i < colCount) {
      // Colonne de lumière.
      arc[o] = 0;
      arc[o + 1] = 0;
      arc[o + 2] = rand();
      arc[o + 3] = 0;
    } else if (i < colCount + ringCount) {
      // Anneaux orbitaux : deux cercles (6° et 11°), sens opposés.
      const outer = i % 2 === 0;
      arc[o] = 1;
      arc[o + 1] = rand() * TAU;
      arc[o + 2] = (outer ? 0.2 : 0.115) + (rand() - 0.5) * 0.012;
      arc[o + 3] = outer ? 0.85 : -1.15;
    } else if (i < colCount + ringCount + coreCount) {
      // Cœur : disque dense sur la surface.
      arc[o] = 2;
      arc[o + 1] = rand() * TAU;
      arc[o + 2] = rand() * 0.07;
      arc[o + 3] = 0;
    } else {
      // Satellite : comète en orbite haute (traînée par la graine).
      arc[o] = 3;
      arc[o + 1] = gaussian(rand) * 0.22;
      arc[o + 2] = 0.26 + gaussian(rand) * 0.012;
      arc[o + 3] = 1.25;
    }
    seed[i * 3] = rand();
    seed[i * 3 + 1] = rand();
    seed[i * 3 + 2] = rand();
    kind[i] = KIND.beacon;
  }
  return { arc, seed, kind, count };
}

function buildGlobeGeometry(
  cities: readonly ParticleGlobeCity[],
  links: readonly ParticleGlobeLink[],
  withAtmosphere: boolean,
  small: boolean,
): GlobeGeometry {
  const pos: number[] = [];
  const from: number[] = [];
  const to: number[] = [];
  const arc: number[] = [];
  const seed: number[] = [];
  const kind: number[] = [];
  const rand = seeded(20261219);
  const Z3: [number, number, number] = [0, 0, 0];
  const Z4: [number, number, number, number] = [0, 0, 0, 0];

  const add = (
    k: number,
    p: readonly number[],
    s: readonly number[],
    f: readonly number[] = Z3,
    t: readonly number[] = Z3,
    a: readonly number[] = Z4,
  ) => {
    pos.push(p[0], p[1], p[2]);
    seed.push(s[0], s[1], s[2]);
    kind.push(k);
    from.push(f[0], f[1], f[2]);
    to.push(t[0], t[1], t[2]);
    arc.push(a[0], a[1], a[2], a[3]);
  };

  // 1. LA TERRE — Fibonacci sur TOUTE la sphère, filtré par le masque des
  //    terres. Les terres couvrent ~29 % de la surface : on surechantillonne
  //    sans arrêt anticipé, sinon le quota serait atteint dans l'hémisphère
  //    nord (plus dense en terres) avant d'atteindre l'Australie ou
  //    l'Antarctique. Chaque grain sait s'il borde une côte : les contours
  //    sont plus clairs et plus denses.
  const landTarget = small ? 20000 : 54000;
  const LAND_SHARE = 0.29;
  const candidates = Math.ceil(landTarget / LAND_SHARE);
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < candidates; i++) {
    const y = 1 - ((i + 0.5) / candidates) * 2;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const th = golden * i;
    const x = Math.cos(th) * r;
    const z = Math.sin(th) * r;
    const lat = Math.asin(y) / DEG;
    const lon = Math.atan2(x, z) / DEG;
    if (!isLandAt(lon, lat)) continue;
    const coast =
      isLandAt(lon + 1.0, lat) && isLandAt(lon - 1.0, lat)
        ? isLandAt(lon, lat + 1.0) && isLandAt(lon, lat - 1.0)
          ? 0
          : 1
        : 1;
    add(KIND.land, [x, y, z], [rand(), rand(), rand()], Z3, Z3, [coast, 0, 0, 0]);
  }

  // 2. LA GRILLE — méridiens et parallèles en pointillés très discrets, puis
  //    l'atmosphère : une coque de grains du limbe (altitude dans aArc.x).
  if (withAtmosphere) {
    const step = small ? 5 : 2.5;
    for (let lat = -60; lat <= 60; lat += 30) {
      for (let lon = -180; lon < 180; lon += step) {
        add(KIND.grid, unitVec(lat, lon), [rand(), rand(), rand()]);
      }
    }
    for (let lon = -180; lon < 180; lon += 30) {
      for (let lat = -75; lat <= 75; lat += step) {
        add(KIND.grid, unitVec(lat, lon), [rand(), rand(), rand()]);
      }
    }
    const atmoCount = small ? 1500 : 3600;
    for (let i = 0; i < atmoCount; i++) {
      const y = 1 - ((i + 0.5) / atmoCount) * 2;
      const r = Math.sqrt(Math.max(0, 1 - y * y));
      const th = golden * i;
      const off = 0.007 + Math.pow(rand(), 1.7) * 0.05;
      add(KIND.atmo, [Math.cos(th) * r, y, Math.sin(th) * r], [rand(), rand(), rand()], Z3, Z3, [
        off,
        0,
        0,
        0,
      ]);
    }
  }

  // 3. LES VILLES — un nœud dense, un halo, une onde qui s'élargit.
  const vecById = new Map<string, [number, number, number]>();
  const validCities = cities
    .filter((c) => Number.isFinite(c.lat) && Number.isFinite(c.lon))
    .slice(0, 48);
  for (const city of validCities) vecById.set(city.id, unitVec(city.lat, city.lon));

  // Les arcs d'abord : les marqueurs des villes se posent par-dessus.
  const sortedLinks = links
    .filter((l) => Number.isFinite(l.value) && vecById.has(l.from) && vecById.has(l.to))
    .slice()
    .sort((a, b) => b.value - a.value)
    .slice(0, 28);

  for (const link of sortedLinks) {
    if (link.from === link.to) continue;
    const a = vecById.get(link.from)!;
    const b = vecById.get(link.to)!;
    const value = clamp01(link.value);
    const omega = Math.acos(clamp(a[0] * b[0] + a[1] * b[1] + a[2] * b[2], -1, 1));
    if (omega < 0.06) continue;
    const lift = 0.06 + 0.16 * value + 0.065 * (omega / Math.PI);
    const grains = Math.round(
      (small ? 180 : 400) +
        (small ? 360 : 880) * (0.4 + 0.6 * value) * (0.55 + 0.45 * (omega / Math.PI)),
    );
    const phase = rand() * 0.45;
    for (let i = 0; i < grains; i++) {
      // `t` stratifié : le tube n'a pas de trous.
      const t = (i + rand()) / grains;
      const wide = rand() > 0.72;
      const u = wide ? rand() * 2 - 1 : clamp(gaussian(rand) * 0.42, -1.5, 1.5);
      const seedZ = wide ? 0.8 + rand() * 0.2 : rand() * 0.6;
      add(KIND.arc, [t, u, rand()], [rand(), rand(), seedZ], a, b, [lift, omega, phase, value]);
    }
  }

  for (const city of validCities) {
    const v = vecById.get(city.id)!;
    const w = clamp(city.weight ?? 0.6, 0.2, 1);
    const phase = rand();
    const core = small ? 44 : 90;
    const halo = small ? 130 : 300;
    const ripple = small ? 90 : 220;
    for (let i = 0; i < core; i++) {
      add(KIND.city, v, [phase, rand(), rand()], Z3, Z3, [0, rand(), rand() * TAU, w]);
    }
    for (let i = 0; i < halo; i++) {
      add(KIND.city, v, [phase, rand(), rand()], Z3, Z3, [1, rand(), rand() * TAU, w]);
    }
    for (let i = 0; i < ripple; i++) {
      add(KIND.city, v, [phase, rand(), rand()], Z3, Z3, [2, rand(), rand() * TAU, w]);
    }
  }

  return {
    pos: Float32Array.from(pos),
    from: Float32Array.from(from),
    to: Float32Array.from(to),
    arc: Float32Array.from(arc),
    seed: Float32Array.from(seed),
    kind: Float32Array.from(kind),
    count: kind.length,
  };
}

/** Signature des entrées qui exigent de reconstruire les VBO (hors focus). */
function geometryKey(d: Readonly<GlobeData>): string {
  const cities = d.cities.map((c) => `${c.id}:${c.lat}:${c.lon}:${c.weight ?? 0.6}`).join(",");
  const links = d.links.map((l) => `${l.from}>${l.to}:${l.value}`).join(",");
  return `${d.atmosphere ? 1 : 0}|${cities}|${links}`;
}

function validFocus(f: ParticleGlobeFocus | null | undefined): ParticleGlobeFocus | null {
  if (!f || !Number.isFinite(f.lat) || !Number.isFinite(f.lon)) return null;
  return f;
}

function focusKeyOf(f: ParticleGlobeFocus | null): string {
  if (!f) return "";
  return `${f.id ?? ""}:${f.lat}:${f.lon}:${f.span ?? FOCUS_SPAN_DEFAULT}:${
    f.zoom ?? FOCUS_ZOOM_DEFAULT
  }`;
}

/* ───────────────────────────── Moteur ───────────────────────────── */

interface GlobeData {
  cities: readonly ParticleGlobeCity[];
  links: readonly ParticleGlobeLink[];
  focus: ParticleGlobeFocus | null | undefined;
  accent: string;
  spin: number;
  atmosphere: boolean;
}

interface GlobeEngine {
  applyData(): void;
  refresh(): void;
  destroy(): void;
}

function createGlobeEngine(
  canvas: HTMLCanvasElement,
  reduced: boolean,
  pointer: { readonly current: PointerState },
  drag: { readonly current: DragState },
  stateKey: string | undefined,
  read: () => GlobeData,
  onFail: () => void,
): GlobeEngine | null {
  // Écran étroit ou appareil modeste : la géométrie allégée.
  const small = window.innerWidth < 640 || deviceBudget().low;
  const savedMotion = stateKey ? globeMotion.get(stateKey) : undefined;
  let unitPx = 1;
  let sizeBase = 1;
  let spinAngle = savedMotion?.spin ?? 0.5;
  let tilt = savedMotion?.tilt ?? IDLE_TILT;
  let zoom = 1;
  let clock = savedMotion?.clock ?? 0;
  const keepMotion = () => {
    if (stateKey) globeMotion.set(stateKey, { spin: spinAngle, tilt, clock });
  };
  let pulseAge = 99;
  let ptrX = 0;
  let ptrY = 0;
  let presence = 0;
  let lookX = 0;
  let lookY = 0;
  // La main : élan du dernier geste et temps restant avant de rendre la Terre.
  let velSpin = 0;
  let velTilt = 0;
  let handHold = 0;

  // État du focus de zone (tout est lissé dans onTick).
  let focusDir: [number, number, number] = [0, 0, 1];
  let focusKey = "";
  let focusAmt = 0;
  let focusSpan = FOCUS_SPAN_DEFAULT * DEG;
  let focusAge = 99;

  let accentRgb: [number, number, number] = [0.19, 0.84, 0.54];
  let accentLight: [number, number, number] = lighten(accentRgb, 0.55);
  let geometry: GlobeGeometry | null = null;
  let lastGeometryKey = "";

  let runtime: ParticleRuntime | null = null;
  let program: ParticleProgram | null = null;
  const buffers: Partial<Record<(typeof ATTRIBUTES)[number], WebGLBuffer | null>> = {};
  const beacon: BeaconGeometry = buildBeacon(small);
  const beaconBuffers: Partial<Record<"aArc" | "aSeed" | "aKind", WebGLBuffer | null>> = {};
  const BEACON_ATTRS: readonly (readonly ["aArc" | "aSeed" | "aKind", number])[] = [
    ["aArc", 4],
    ["aSeed", 3],
    ["aKind", 1],
  ];

  const drawFrame = (time: number) => {
    if (!runtime || !program || !geometry || !geometry.count) return;
    const g = runtime.gl;
    if (!runtime.width || !runtime.height) return;
    g.clear(g.COLOR_BUFFER_BIT);
    g.useProgram(program.program);

    const arrays: [(typeof ATTRIBUTES)[number], Float32Array, number][] = [
      ["aPos", geometry.pos, 3],
      ["aFrom", geometry.from, 3],
      ["aTo", geometry.to, 3],
      ["aArc", geometry.arc, 4],
      ["aSeed", geometry.seed, 3],
      ["aKind", geometry.kind, 1],
    ];
    for (const [name, data, size] of arrays) {
      const loc = program.attributes[name];
      if (loc < 0) continue;
      g.bindBuffer(g.ARRAY_BUFFER, buffers[name] ?? null);
      g.enableVertexAttribArray(loc);
      g.vertexAttribPointer(loc, size, g.FLOAT, false, 0, 0);
      if (!buffers[name]) g.bufferData(g.ARRAY_BUFFER, data, g.STATIC_DRAW);
    }

    const u = program.uniforms;
    g.uniform2f(u.uCenter, 0, 0);
    g.uniform2f(u.uUnit, (unitPx * 2) / runtime.width, (unitPx * 2) / runtime.height);
    g.uniform1f(u.uDpr, runtime.dpr);
    g.uniform1f(u.uSize, sizeBase);
    g.uniform1f(u.uPx, 1 / unitPx);
    g.uniform1f(u.uDensity, clamp((unitPx / 150) ** 0.9, 0.16, 1));
    g.uniform1f(u.uTime, time);
    g.uniform3f(u.uPointer, ptrX, ptrY, presence);
    g.uniform3f(u.uAccent, accentRgb[0], accentRgb[1], accentRgb[2]);
    g.uniform3f(u.uAccentLight, accentLight[0], accentLight[1], accentLight[2]);
    g.uniform3f(u.uLoss, 0.97, 0.44, 0.44);
    // Le regard du curseur s'efface quand une zone est visée.
    const lookGain = 1 - 0.75 * focusAmt;
    g.uniform1f(u.uSpin, spinAngle + lookX * 0.22 * lookGain);
    g.uniform1f(u.uTilt, tilt + lookY * 0.14 * lookGain);
    g.uniform1f(u.uPulse, pulseAge);
    g.uniform1f(u.uZoom, zoom);
    g.uniform3f(u.uFocusDir, focusDir[0], focusDir[1], focusDir[2]);
    g.uniform1f(u.uFocusAmt, focusAmt);
    g.uniform1f(u.uFocusSpan, focusSpan);
    g.uniform1f(u.uFocusAge, focusAge);
    g.drawArrays(g.POINTS, 0, geometry.count);

    // La balise de zone : un petit second tirage de points, même programme,
    // même matière — seulement quand une zone est présente.
    if (focusAmt > 0.004) {
      for (const [name, size] of BEACON_ATTRS) {
        const loc = program.attributes[name];
        if (loc < 0) continue;
        g.bindBuffer(g.ARRAY_BUFFER, beaconBuffers[name] ?? null);
        g.enableVertexAttribArray(loc);
        g.vertexAttribPointer(loc, size, g.FLOAT, false, 0, 0);
      }
      g.drawArrays(g.POINTS, 0, beacon.count);
    }
  };

  runtime = createParticleRuntime({
    canvas,
    reduced,
    onResize(width, height, dpr) {
      unitPx = Math.max(1, Math.min(width, height) * 0.32);
      sizeBase = Math.max(1, unitPx * 0.0052) * dpr;
    },
    onTick(dt) {
      const d = read();
      clock += dt;
      pulseAge += dt;
      focusAge += dt;
      const { x, y, on: hovering } = pointer.current;
      const hand = drag.current;
      // La surface suit le doigt : un pixel de geste = un pixel d'arc au
      // limbe (rayon `unitPx × zoom`). Glisser à droite fait tourner vers la
      // droite, glisser vers le bas amène le Nord.
      if (hand.active || hand.dx !== 0 || hand.dy !== 0) {
        const k = 1 / (unitPx * zoom);
        const dSpin = hand.dx * k;
        const dTilt = hand.dy * k;
        hand.dx = 0;
        hand.dy = 0;
        spinAngle += dSpin;
        tilt = clamp(tilt + dTilt, -1.2, 1.2);
        if (dt > 0) {
          // Élan borné : un coup sec lance la Terre, il ne la fait pas
          // tourner sur elle-même pendant des secondes.
          velSpin = clamp(velSpin * 0.6 + (dSpin / dt) * 0.4, -HAND_MAX_SPEED, HAND_MAX_SPEED);
          velTilt = clamp(velTilt * 0.6 + (dTilt / dt) * 0.4, -HAND_MAX_SPEED, HAND_MAX_SPEED);
        }
        if (hand.active) handHold = HAND_HOLD;
      }
      if (!hand.active) {
        spinAngle += velSpin * dt;
        tilt = clamp(tilt + velTilt * dt, -1.2, 1.2);
        const decay = Math.exp(-dt * HAND_FRICTION);
        velSpin *= decay;
        velTilt *= decay;
        handHold = Math.max(0, handHold - dt);
      }
      const held = hand.active || handHold > 0;
      // Pendant le geste, le regard du curseur se tait : un seul maître.
      const on = hovering && !held;
      const rect = canvas.getBoundingClientRect();
      // Le zoom grossit aussi l'espace de forme : on divise par `zoom` pour
      // que le curseur reste aligné sur les grains.
      const ux = (x - rect.left - rect.width / 2) / (unitPx * zoom);
      const uy = -(y - rect.top - rect.height / 2) / (unitPx * zoom);
      presence += ((on ? 1 : 0) - presence) * Math.min(1, dt * 5);
      if (on) {
        const quick = Math.min(1, dt * 10);
        ptrX += (ux - ptrX) * quick;
        ptrY += (uy - ptrY) * quick;
      }
      const lazy = Math.min(1, dt * 3);
      lookX += ((on ? clamp(ux / 2.4, -1, 1) : 0) - lookX) * lazy;
      lookY += ((on ? clamp(-uy / 2.0, -1, 1) : 0) - lookY) * lazy;

      const f = validFocus(d.focus);
      // Vol de caméra : ~1 s pour amener la zone au centre.
      const ease = Math.min(1, dt * 2.4);
      if (f) {
        // La zone reste vivante : une lente respiration l'oscille autour de
        // son centre au lieu de figer la Terre dès qu'elle est visée.
        const sway = Math.sin(clock * 0.45) * 0.07;
        const targetTilt = clamp(f.lat * DEG + Math.sin(clock * 0.32) * 0.035, -1.2, 1.2);
        // La main prime : la caméra ne revient sur la zone qu'une fois la
        // Terre rendue, par le même vol doux.
        if (!held) {
          spinAngle += shortestAngle(-f.lon * DEG + sway - spinAngle) * ease;
          tilt += (targetTilt - tilt) * ease;
        }
        const targetZoom = clamp(f.zoom ?? FOCUS_ZOOM_DEFAULT, FOCUS_ZOOM_MIN, FOCUS_ZOOM_MAX);
        const targetSpan =
          clamp(f.span ?? FOCUS_SPAN_DEFAULT, FOCUS_SPAN_MIN, FOCUS_SPAN_MAX) * DEG;
        zoom += (targetZoom - zoom) * ease;
        focusSpan += (targetSpan - focusSpan) * ease;
        focusAmt += (1 - focusAmt) * Math.min(1, dt * 2.6);
      } else {
        // Retour à la rotation libre, depuis l'angle courant (aucun saut).
        // Tenue en main, la Terre ne tourne que par le geste et son élan.
        if (!held) {
          spinAngle += dt * d.spin * (1 - 0.55 * presence);
          const idleTilt = IDLE_TILT + Math.sin(clock * 0.27) * 0.05;
          tilt += (idleTilt - tilt) * Math.min(1, dt * 0.8);
        }
        zoom += (1 - zoom) * ease;
        focusAmt += (0 - focusAmt) * Math.min(1, dt * 2.2);
      }
      keepMotion();
    },
    onDraw: drawFrame,
    onContextLost: onFail,
  });
  if (!runtime) return null;
  const gl = runtime.gl;

  program = createProgram(gl, VERT, PARTICLE_FRAGMENT, ATTRIBUTES, UNIFORMS);
  if (!program) {
    runtime.destroy();
    return null;
  }
  gl.useProgram(program.program);

  // Les VBO de la balise sont statiques : créés une fois avec le programme.
  const beaconData: Record<"aArc" | "aSeed" | "aKind", Float32Array> = {
    aArc: beacon.arc,
    aSeed: beacon.seed,
    aKind: beacon.kind,
  };
  for (const name of ["aArc", "aSeed", "aKind"] as const) {
    const buffer = gl.createBuffer();
    beaconBuffers[name] = buffer;
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, beaconData[name], gl.STATIC_DRAW);
  }

  return {
    applyData() {
      if (!runtime || !program) return;
      const d = read();
      accentRgb = hexToRgb(d.accent);
      accentLight = lighten(accentRgb, 0.55);

      // Villes, liens, grille : on ne reconstruit les VBO que si eux changent.
      const key = geometryKey(d);
      if (key !== lastGeometryKey) {
        // Première pose : pas d'onde au chargement ; les changements de
        // critères, eux, envoient une onde le long des arcs.
        pulseAge = lastGeometryKey ? 0 : 99;
        lastGeometryKey = key;
        geometry = buildGlobeGeometry(d.cities, d.links, d.atmosphere, small);
        const arrays: [(typeof ATTRIBUTES)[number], Float32Array][] = [
          ["aPos", geometry.pos],
          ["aFrom", geometry.from],
          ["aTo", geometry.to],
          ["aArc", geometry.arc],
          ["aSeed", geometry.seed],
          ["aKind", geometry.kind],
        ];
        const g = runtime.gl;
        for (const [name, data] of arrays) {
          let buffer = buffers[name];
          if (!buffer) {
            buffer = g.createBuffer();
            buffers[name] = buffer;
          }
          g.bindBuffer(g.ARRAY_BUFFER, buffer);
          g.bufferData(g.ARRAY_BUFFER, data, g.STATIC_DRAW);
        }
      }

      // Focus de zone : simple changement d'uniformes, la géométrie reste.
      const f = validFocus(d.focus);
      const nextKey = focusKeyOf(f);
      if (nextKey !== focusKey) {
        focusKey = nextKey;
        focusAge = 0;
        if (f) {
          focusDir = unitVec(f.lat, f.lon);
          // La zone reparaît pendant le vol au lieu de sauter d'un coup.
          focusAmt = Math.min(focusAmt, 0.3);
        }
      }
      if (reduced) {
        // Mouvement réduit : pas de vol, la cible est posée immédiatement.
        if (f) {
          spinAngle = -f.lon * DEG;
          tilt = clamp(f.lat * DEG, -1.2, 1.2);
          zoom = clamp(f.zoom ?? FOCUS_ZOOM_DEFAULT, FOCUS_ZOOM_MIN, FOCUS_ZOOM_MAX);
          focusSpan = clamp(f.span ?? FOCUS_SPAN_DEFAULT, FOCUS_SPAN_MIN, FOCUS_SPAN_MAX) * DEG;
          focusAmt = 1;
        } else {
          zoom = 1;
          focusAmt = 0;
          tilt = IDLE_TILT;
        }
        focusAge = 0;
        keepMotion();
        drawFrame(0);
      }
    },
    refresh() {
      runtime?.refresh();
    },
    destroy() {
      keepMotion();
      const g = runtime?.gl;
      if (g) {
        for (const name of ATTRIBUTES) {
          const buffer = buffers[name];
          if (buffer) g.deleteBuffer(buffer);
        }
        for (const name of ["aArc", "aSeed", "aKind"] as const) {
          const buffer = beaconBuffers[name];
          if (buffer) g.deleteBuffer(buffer);
        }
        if (program) g.deleteProgram(program.program);
      }
      runtime?.destroy();
      runtime = null;
      program = null;
    },
  };
}

/* ───────────────────────────── React ───────────────────────────── */

export function ParticleGlobe({
  cities,
  links,
  focus = null,
  accent = "#31d68a",
  spin = 0.1,
  atmosphere = true,
  draggable = false,
  stateKey,
  className,
  ariaLabel,
}: ParticleGlobeProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<GlobeEngine | null>(null);
  const pointerRef = useRef<PointerState>({ x: 0, y: 0, on: false });
  const dragRef = useRef<DragState>({ active: false, dx: 0, dy: 0 });
  const lastRef = useRef<{ id: number; x: number; y: number } | null>(null);
  const dataRef = useRef<GlobeData>({ cities, links, focus, accent, spin, atmosphere });
  dataRef.current = { cities, links, focus, accent, spin, atmosphere };
  const reduced = useReducedMotion();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const engine = createGlobeEngine(
      canvas,
      reduced,
      pointerRef,
      dragRef,
      stateKey,
      () => dataRef.current,
      () => setFailed(true),
    );
    if (!engine) {
      setFailed(true);
      return;
    }
    engineRef.current = engine;
    return () => {
      engineRef.current = null;
      engine.destroy();
    };
  }, [reduced, stateKey]);

  useEffect(() => {
    engineRef.current?.applyData();
  }, [cities, links, focus, accent, atmosphere, reduced]);

  // Mouvement réduit : la Terre ne s'anime pas, elle ne se tourne donc pas.
  const canDrag = draggable && !reduced && !failed;

  const handleMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const last = lastRef.current;
    if (last && last.id === event.pointerId) {
      dragRef.current.dx += event.clientX - last.x;
      dragRef.current.dy += event.clientY - last.y;
      last.x = event.clientX;
      last.y = event.clientY;
    }
    if (event.pointerType === "touch") return;
    pointerRef.current = { x: event.clientX, y: event.clientY, on: true };
  };
  const handleDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!canDrag || (event.pointerType === "mouse" && event.button !== 0)) return;
    try {
      // Le geste continue hors de la Terre ; sans capture (pointeur déjà
      // relâché), il s'arrête simplement au bord.
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* rien : le geste reste local */
    }
    event.currentTarget.style.cursor = "grabbing";
    lastRef.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
    dragRef.current.active = true;
  };
  const handleEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (lastRef.current?.id !== event.pointerId) return;
    lastRef.current = null;
    dragRef.current.active = false;
    event.currentTarget.style.cursor = "grab";
  };

  return (
    <div
      role={ariaLabel ? "img" : undefined}
      aria-label={ariaLabel}
      className={cn("overflow-hidden", className ?? "relative h-[520px] w-full")}
      // Le geste horizontal tourne la Terre ; le vertical, sur un écran
      // tactile, reste au défilement de la page.
      style={canDrag ? { cursor: "grab", touchAction: "pan-y" } : undefined}
      onPointerDown={canDrag ? handleDown : undefined}
      onPointerUp={canDrag ? handleEnd : undefined}
      onPointerCancel={canDrag ? handleEnd : undefined}
      onLostPointerCapture={canDrag ? handleEnd : undefined}
      onPointerMove={handleMove}
      onPointerLeave={() => {
        pointerRef.current = { ...pointerRef.current, on: false };
      }}
    >
      {/* Sans WebGL : rien. Un décor qui manque ne s'excuse pas à l'écran. */}
      {failed ? null : (
        <canvas
          ref={canvasRef}
          aria-hidden
          className="pointer-events-none absolute inset-0 h-full w-full"
        />
      )}
    </div>
  );
}
