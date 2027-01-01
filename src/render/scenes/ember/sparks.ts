/**
 * The sparks that fly up out of Ember's fire: a fixed pool, stepped here with
 * no GL in it so it can be tested, and the shaders that draw it as one
 * additive instanced draw over the fire. A few are born at the burners all the
 * time, more as the highs come up, and each kick throws a handful of
 * faster ones. They climb on their own paths, not on the fluid's, so the air
 * has a second motion in it. One in SOFT_ONE_IN is large, dim and out of
 * focus: close to the viewer.
 */

import { BURNERS, burnerAt } from "./motion.ts";

export const MAX_SPARKS = 720;
export const SPARK_FLOATS = 8;

/** Sparks a second at Sparks 1: at rest, and at a full drive. */
const RATE_REST = 10;
const RATE_FULL = 90;
/** Sparks one full-size kick throws at Sparks 1 and Kick lift 1. */
const BURST = 24;
/** How much faster a kick's sparks leave. */
const BURST_SPEED = 1.7;
const SOFT_ONE_IN = 10;
/** Climb in screen heights a second at Rise speed 1. */
const CLIMB_MIN = 0.12;
const CLIMB_MAX = 0.42;
const LIFE_MIN = 1.5;
const LIFE_MAX = 4;
/** Radius of a sharp spark and of a soft one, in screen heights. */
const SHARP_MIN = 0.0014;
const SHARP_MAX = 0.0042;
const SOFT_MIN = 0.006;
const SOFT_MAX = 0.014;

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Seconds lived, and to live; dead when age >= life. */
  age: number;
  life: number;
  radius: number;
  soft: boolean;
  seed: number;
}

export interface SparkPool {
  sparks: Spark[];
  /** Where the next birth looks for a free slot, so a full pool gives up its oldest. */
  next: number;
  /** Fraction of a spark still owed. */
  owed: number;
}

export interface SparkStep {
  dt: number;
  /** The Sparks setting; 0 draws none. */
  amount: number;
  /** What the setting's wire brings, 0..1. */
  drive: number;
  /** This frame's kick, 0 for none. */
  kick: number;
  rise: number;
  aspect: number;
  /** The burners' clock (motion.ts). */
  burnClock: number;
}

export function createSparkPool(): SparkPool {
  return {
    sparks: Array.from({ length: MAX_SPARKS }, () => ({ x: 0, y: 0, vx: 0, vy: 0, age: 1, life: 0, radius: 0, soft: false, seed: 0 })),
    next: 0,
    owed: 0,
  };
}

function birth(pool: SparkPool, p: SparkStep, speed: number, random: () => number): void {
  const s = pool.sparks[pool.next];
  pool.next = (pool.next + 1) % MAX_SPARKS;
  const b = burnerAt(Math.min(BURNERS - 1, Math.floor(random() * BURNERS)), p.burnClock);
  s.x = b.x + (random() - 0.5) * 0.08;
  s.y = -0.01 + 0.12 * random();
  s.soft = random() < 1 / SOFT_ONE_IN;
  s.vy = (CLIMB_MIN + (CLIMB_MAX - CLIMB_MIN) * random()) * speed * (s.soft ? 1.3 : 1);
  s.vx = 0.16 * (random() - 0.5) * speed;
  s.age = 0;
  s.life = LIFE_MIN + (LIFE_MAX - LIFE_MIN) * random();
  s.radius = s.soft ? SOFT_MIN + (SOFT_MAX - SOFT_MIN) * random() : SHARP_MIN + (SHARP_MAX - SHARP_MIN) * random() ** 3;
  s.seed = random();
}

/** Sideways speed: two unrelated sways a spark, wider as it climbs into the open air. */
function swayOf(s: Spark): number {
  const wide = 0.12 * Math.sin(s.age * (1.7 + 2.3 * s.seed) + 40 * s.seed) + 0.08 * Math.sin(s.age * (4.1 + 3 * s.seed) + 90 * s.seed);
  return wide * Math.min(1, 0.3 + s.age);
}

export function stepSparks(pool: SparkPool, p: SparkStep, random: () => number = Math.random): void {
  const dt = Math.max(0, p.dt);
  for (const s of pool.sparks) {
    if (s.age >= s.life) continue;
    s.age += dt;
    s.x += ((s.vx + swayOf(s)) * p.rise * dt) / Math.max(0.1, p.aspect);
    s.y += s.vy * p.rise * dt;
    s.vy *= Math.exp(-0.12 * dt);
  }
  if (p.amount <= 0) {
    pool.owed = 0;
    return;
  }
  const drive = Math.min(1, Math.max(0, p.drive));
  pool.owed += dt * p.amount * (RATE_REST + (RATE_FULL - RATE_REST) * drive);
  while (pool.owed >= 1) {
    pool.owed -= 1;
    birth(pool, p, 1, random);
  }
  const thrown = Math.round(BURST * Math.max(0, p.kick) * p.amount);
  for (let i = 0; i < thrown; i++) birth(pool, p, BURST_SPEED * (0.6 + 0.6 * random()), random);
}

/** Living sparks into `out`: x, y, radius, brightness, then velocity x and y
 *  in screen heights a second, temperature and softness. `glitter` 0..1 makes
 *  the sharp ones flicker. Returns how many. */
export function packSparks(pool: SparkPool, rise: number, glitter: number, out: Float32Array): number {
  let n = 0;
  for (const s of pool.sparks) {
    if (s.age >= s.life || s.y > 1.05) continue;
    const a = s.age / s.life;
    const o = n * SPARK_FLOATS;
    const flicker = 0.5 + 0.5 * Math.sin(s.age * (24 + 22 * s.seed) + 60 * s.seed);
    const twinkle = s.soft ? 1 : 1 + glitter * (2.2 * flicker ** 3 - 0.2);
    out[o] = s.x;
    out[o + 1] = s.y;
    out[o + 2] = s.radius;
    out[o + 3] = Math.min(1, s.age * 8) * (1 - a * a) * (s.soft ? 0.3 : 1) * twinkle;
    out[o + 4] = (s.vx + swayOf(s)) * rise;
    out[o + 5] = s.vy * rise;
    // Cools along the fire's own colours, from pale yellow to red.
    out[o + 6] = 0.99 - 0.35 * a;
    out[o + 7] = s.soft ? 1 : 0;
    n++;
  }
  return n;
}

/** How far a sharp spark is drawn out along its path, in seconds of its climb. */
const TRAIL_SEC = 0.018;

export const SPARK_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec4 aPlace;
layout(location = 2) in vec4 aLook;
uniform vec2 uResolution;
uniform vec4 uViewport;
out vec2 vAt;
out vec2 vShape;
out vec3 vLook;
void main() {
  // A spark thinner than a pixel and a half would crawl along the pixel grid.
  // One widened to that gives up brightness for it, so a small tile gets the
  // same light, not fat dots.
  float radius = max(aPlace.z, 0.75 * uViewport.w / uResolution.y);
  float trail = (1.0 - aLook.w) * ${TRAIL_SEC.toFixed(4)} * length(aLook.xy);
  vec2 along = normalize(aLook.xy + vec2(0.0, 1e-4));
  vec2 side = vec2(along.y, -along.x);
  vec2 reach = vec2(radius * 5.0, radius * 5.0 + trail);
  vAt = aCorner * reach;
  vShape = vec2(radius, trail);
  float dim = aPlace.z * (aPlace.z + trail) / (radius * (radius + trail));
  vLook = vec3(aPlace.w * dim, aLook.z, aLook.w);
  float aspect = (uResolution.x / uViewport.z) / (uResolution.y / uViewport.w);
  vec2 off = side * vAt.x + along * vAt.y;
  vec2 room = aPlace.xy + vec2(off.x / aspect, off.y);
  gl_Position = vec4((room - uViewport.xy) / uViewport.zw * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const sparkFrag = (rampGlsl: string, paletteGlsl: string): string => `#version 300 es
precision highp float;
in vec2 vAt;
in vec2 vShape;
in vec3 vLook;
out vec4 outColor;
uniform float uRoomColor;
${paletteGlsl}
${rampGlsl}
void main() {
  float d = length(vec2(vAt.x, max(abs(vAt.y) - vShape.y, 0.0))) / vShape.x;
  // Thins and dims from its head down to its tail.
  float head = clamp(0.5 + 0.5 * vAt.y / max(vShape.y, 1e-5), 0.0, 1.0);
  // Sharp: a hot core in a thin glow. Soft: an even disc with a blurred edge.
  float sharp = (exp(-d * d * mix(6.0, 1.3, head)) + 0.2 * exp(-d * 0.8) * (1.0 - smoothstep(3.0, 5.0, d))) * mix(0.15, 1.0, head * head);
  float disc = 1.0 - smoothstep(0.5, 1.5, d);
  vec3 color = mix(heatRamp(vLook.y), palRamp(vLook.y), uRoomColor);
  outColor = vec4(color * mix(sharp, disc, vLook.z) * vLook.x, 0.0);
}
`;
