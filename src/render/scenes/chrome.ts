// Liquid Chrome: a mirror of liquid metal. Tight ribbons wrap into eddies,
// between them the surface opens into calm pools, and one big smooth dome
// heaves out of it, or two when the song is loud. Built against a measured
// reference (docs/scenes/chrome.md, References and Measurements).
//
// The surface is one slope with four parts. Domes: two bumps on one spot that
// part with Split (chromeDomes), the form the eye lands on. Ribbons: contours of h, a
// smoothed distance to orbiting cell points (cellField), bent by two fbm warp
// fields, each band a rounded ridge (bandProfile). Swells: a few long sine
// waves (SWELL_WAVES) that curve everything, pools included. Ripples: a ring
// per kick, from a dome. A mask m, from the swells and the domes, sets how
// tight the ribbons are and how tall they stand.
//
// The picture is what that slope reflects, and nothing else: a near-black room
// with a big lamp and a strip lamp (lamp()), each swinging at its own pace
// (LAMP_SWINGS). Away from the domes it is dimmer and out of focus. The palette only tints the
// reflections. All slopes are worked out along with their fields (vnoise says
// why), and the lamps' edges are never sharper than a pixel of reflection.
//
// Motion: every fbm octave of every call site drifts in its own direction
// (FLOW_SITE_RATES, turned by FLOW_OCTAVE_TURN per octave), so the octaves
// slide past each other and the field boils with no net drift. The band
// phase moves the contours in and out of the eddies. All of it follows one
// phase, accumulated in JS, and reaches the shader wrapped, as noiseHash.ts's
// header requires; the shader never sees a growing phase.
//
// Music: loudness speeds the flow and brings up the lamps (Flow); the smoothed
// bass winds the ribbons around the domes and heaves the swells (Swirl); a loud
// section parts the domes, pulls the view back and spreads the second colour
// (Split, key `spread`); and a kick starts a ripple that bends and lights the
// metal only where its crest passes (Hit ripple, key `shine`), so the frame as
// a whole never flashes. Each reads its drive, never a signal.
import { createFullscreenScene } from "../fullscreenScene.ts";
import { NOISE_HASH_GLSL, NOISE_MASK, wrapFlow } from "../noiseHash.ts";
import { card } from "./chrome.card.ts";
import { levelOf } from "../signals.ts";

/** Octaves of every fbm in FRAG. */
export const FBM_OCTAVES = 2;
/** Per fbm call site — warp x, warp y — its drift in noise cells per unit
 *  of flow phase, in the octave's own lattice frame. The two point different
 *  ways so the warp bends rather than travels, and nothing drifts across the
 *  screen as a whole. */
export const FLOW_SITE_RATES: ReadonlyArray<readonly [number, number]> = [
  [0.21, -0.12],
  [-0.15, 0.19],
];
/** How far each octave's drift turns from the one below it, in radians,
 *  and how much faster it runs — the octaves sliding past each other is
 *  what reads as boiling instead of scrolling. */
export const FLOW_OCTAVE_TURN = 2.4;
export const FLOW_OCTAVE_SPEEDUP = 1.35;
/** uDrift layout: per call site, per octave, an [x, y] pair. */
export const FLOW_LEN = FLOW_SITE_RATES.length * FBM_OCTAVES * 2;
/** The large swells: per wave its direction in radians, radians per screen
 *  height, height, and radians of travel per unit of flow phase. Sines and not
 *  noise, because a pool is a bare mirror and a noise lattice shows in one as
 *  boxes. No two share a direction or a simple ratio of lengths, so the sum
 *  never lines up into stripes. */
export const SWELL_WAVES: ReadonlyArray<readonly [number, number, number, number]> = [
  [0.45, 4.1, 0.3, 0.55],
  [2.15, 5.3, 0.25, -0.7],
  [3.9, 7.0, 0.17, 0.9],
  [1.25, 9.4, 0.11, 1.2],
  [5.5, 12.1, 0.07, -1.5],
];
/** Radians per unit of flow phase that each cell's point turns on its
 *  orbit (half the points turn the other way). */
export const ORBIT_RATE = 0.45;
/** Bands the contours travel per unit of flow phase (outward from an eddy's
 *  peak when positive). */
export const BAND_RATE = 0.35;
/** Flow's rate in silence and what a full loudness reading adds to it, both
 *  as a share of the setting: low enough at rest that silence is calm. */
export const FLOW_REST = 0.35;
export const FLOW_LOUD = 1.3;
/** Seconds the bass swell takes to rise and to sink by e. Raw bass bends the
 *  whole field at once, which lurches and hides the kick's ripple. */
export const SWELL_RISE_SEC = 0.15;
export const SWELL_FALL_SEC = 0.9;
/** How sharply cellField's smooth minimum picks the nearest point — higher
 *  gives harder creases where two points' rings meet. */
export const CELL_SMOOTH = 7;
/** Hit ripples alive at once: a kick takes over the oldest. */
export const RING_COUNT = 4;
/** A ripple's radius when its kick lands and what it grows by, in screen
 *  heights, the seconds it takes to cover all but 1/e of that, and the seconds
 *  it fades by e. It opens already wide and fades fast: one that grew from a
 *  point did most of its moving after the kick was over. */
export const RING_START = 0.16;
export const RING_REACH = 0.9;
export const RING_SPREAD_SEC = 0.3;
export const RING_FADE_SEC = 0.22;

export interface ChromeRings {
  /** Per ring: its origin, placed like a dome (chromeDomes), age, strength. */
  rings: Array<{ x: number; y: number; age: number; strength: number }>;
  /** Kicks so far: they strike the two domes in turn. */
  count: number;
}

export function createRings(): ChromeRings {
  return { rings: Array.from({ length: RING_COUNT }, () => ({ x: 0, y: 0, age: 0, strength: 0 })), count: 0 };
}

/** Ages the ripples, starts one of size `kick` when it is above 0, and fills
 *  `out` with each one's (x, y, radius, height). A ripple starts on one of the
 *  two `domes` (chromeDomes), the form people are looking at, and keeps that
 *  origin while the dome moves on. */
export function advanceRings(state: ChromeRings, dtSec: number, kick: number, domes: Float32Array, out: Float32Array = new Float32Array(RING_COUNT * 4)): Float32Array {
  for (const ring of state.rings) ring.age += Math.max(0, dtSec);
  if (kick > 0) {
    const n = ++state.count;
    const ring = state.rings[(n - 1) % RING_COUNT];
    const dome = ((n - 1) % 2) * 4;
    ring.x = domes[dome];
    ring.y = domes[dome + 1];
    ring.age = 0;
    ring.strength = kick;
  }
  state.rings.forEach((ring, i) => {
    out[i * 4] = ring.x;
    out[i * 4 + 1] = ring.y;
    const radius = RING_START + RING_REACH * (1 - Math.exp(-ring.age / RING_SPREAD_SEC));
    out[i * 4 + 2] = radius;
    // Thinner as it widens, or the whole frame flashes on every kick.
    out[i * 4 + 3] = ring.strength * Math.exp(-ring.age / RING_FADE_SEC) * (RING_START / radius) ** 0.35;
  });
  return out;
}

/** Fills `out` with each fbm octave's drift offset at flow phase `ph`,
 *  wrapped into the lattice period — see the header. */
export function chromeFlows(ph: number, out: Float32Array = new Float32Array(FLOW_LEN)): Float32Array {
  for (let site = 0; site < FLOW_SITE_RATES.length; site++) {
    const [rx, ry] = FLOW_SITE_RATES[site];
    let speed = 1;
    for (let k = 0; k < FBM_OCTAVES; k++) {
      const a = k * FLOW_OCTAVE_TURN;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const o = (site * FBM_OCTAVES + k) * 2;
      out[o] = wrapFlow(ph * speed * (c * rx - s * ry));
      out[o + 1] = wrapFlow(ph * speed * (s * rx + c * ry));
      speed *= FLOW_OCTAVE_SPEEDUP;
    }
  }
  return out;
}

/** `x` itself up to `from`, then easing towards `from + room`. A wire's reading
 *  can reach 4, and a slider's typed value lies up to its own width past its end. */
function ease(x: number, from: number, room: number): number {
  return x <= from ? x : from + room * (1 - Math.exp((from - x) / room));
}

/** How far past a full loudness reading Flow still speeds up. */
export const FLOW_ROOM = 0.5;
/** The deepest twist: Swirl's top at a full bass reading, and how far past it
 *  a stronger wire still goes. Far above, the warp folds the ribbons into
 *  shreds. */
export const TWIST_FULL = 1.2;
export const TWIST_ROOM = 0.3;

/** What the shader bends the metal by: Swirl times the bass swell, limited. */
export function chromeTwist(swirl: number, swell: number): number {
  return ease(swirl * swell, TWIST_FULL, TWIST_ROOM);
}

/** The flow phase's next value, integrated, so a change in Flow or in the
 *  loudness only ever changes the speed going forward. */
export function advanceChromePhase(ph: number, dtSec: number, flow: number, reading: number): number {
  return ph + Math.max(0, dtSec) * flow * (FLOW_REST + FLOW_LOUD * ease(Math.max(0, reading), 1, FLOW_ROOM));
}

/** The domes: how far the middle between them circles from the frame's, their
 *  distance apart and their radius, in screen heights, as one (the first) and
 *  fully split (the second). */
export const DOME_ORBIT = [0.22, 0.09] as const;
export const DOME_APART = 1;
export const DOME_RADIUS = [0.42, 0.36] as const;
/** How far the line between the domes rocks out of level, in radians. */
export const DOME_ROCK = 0.5;

/** Fills `out` with both domes' (x, y, radius, 0) at orbit angle `orbit` and
 *  split 0 to 1, measured from the middle of the frame. */
export function chromeDomes(orbit: number, split: number, out: Float32Array = new Float32Array(8)): Float32Array {
  const mix = ([a, b]: readonly [number, number]) => a + (b - a) * split;
  const lean = DOME_ROCK * Math.sin(orbit);
  for (let i = 0; i < 2; i++) {
    const side = (i === 0 ? -0.5 : 0.5) * DOME_APART * split;
    out[i * 4] = mix(DOME_ORBIT) * Math.cos(orbit) + side * Math.cos(lean);
    out[i * 4 + 1] = mix(DOME_ORBIT) * Math.sin(orbit) + side * Math.sin(lean);
    out[i * 4 + 2] = mix(DOME_RADIUS);
  }
  return out;
}

/** Seconds the domes take to part or to join by e: slow enough that a hit wired
 *  to Split leans on them and never jerks the view. */
export const SPLIT_SEC = 2.5;

/** The split (0 to 1) after `dtSec`, on its way to `target`. */
export function advanceSplit(split: number, dtSec: number, target: number): number {
  const to = Math.min(1, Math.max(0, target));
  return to + (split - to) * Math.exp(-Math.max(0, dtSec) / SPLIT_SEC);
}

/** The lamps' light at rest, as a share of full, the loudness that brings them
 *  all the way up, and the seconds they take to rise and to sink. The room is
 *  dim in silence, or a still of it looks as busy as the loudest passage. */
export const LAMP_REST = 0.4;
const LAMP_FULL_AT = 1;
const LAMP_RISE_SEC = 0.25;
const LAMP_FALL_SEC = 0.6;
/** Above 1 keeps a verse dim and saves the light for the loud part. */
const LAMP_CURVE = 2.5;

/** The lamps' light (LAMP_REST to 1) after `dtSec` of a loudness reading. */
export function advanceLamps(light: number, dtSec: number, reading: number): number {
  const target = LAMP_REST + (1 - LAMP_REST) * Math.min(1, Math.max(0, reading) / LAMP_FULL_AT) ** LAMP_CURVE;
  const tau = target > light ? LAMP_RISE_SEC : LAMP_FALL_SEC;
  return target + (light - target) * Math.exp(-Math.max(0, dtSec) / tau);
}

/** How far each lamp swings about the line of sight (radians, big lamp first),
 *  its pace per unit of flow phase, and its start: out of step, so the
 *  highlights slide over the metal in different directions. */
export const LAMP_SWINGS = [
  [0.3, 0.9, 0],
  [0.55, 0.63, 1],
] as const;

/** Fills `out` with both lamps' (cos, sin) at flow phase `ph`. */
export function chromeLampTurns(ph: number, out: Float32Array = new Float32Array(4)): Float32Array {
  LAMP_SWINGS.forEach(([reach, pace, start], i) => {
    const a = reach * Math.sin(ph * pace + start);
    out[i * 2] = Math.cos(a);
    out[i * 2 + 1] = Math.sin(a);
  });
  return out;
}

/** The bass swell after `dtSec`, on its way to `target`. */
export function advanceSwell(swell: number, dtSec: number, target: number): number {
  const tau = target > swell ? SWELL_RISE_SEC : SWELL_FALL_SEC;
  return target + (swell - target) * Math.exp(-Math.max(0, dtSec) / tau);
}

/** Fills `out` with each swell wave's phase at flow phase `ph`, wrapped. */
export function chromeSwells(ph: number, out: Float32Array = new Float32Array(SWELL_WAVES.length)): Float32Array {
  SWELL_WAVES.forEach(([, , , rate], i) => {
    out[i] = (ph * rate) % (2 * Math.PI);
  });
  return out;
}

const glf = (v: number): string => v.toFixed(5);
/** Sum of SWELL_WAVES and its gradient per screen height. */
const SWELLS_GLSL = SWELL_WAVES.map(([dir, k, height], i) => {
  const kx = k * Math.cos(dir);
  const ky = k * Math.sin(dir);
  return `  a = dot(p, vec2(${glf(kx)}, ${glf(ky)})) + uSwell[${i}] + ${glf(i * 1.7)};
  s += ${glf(height)} * vec3(sin(a), cos(a) * vec2(${glf(kx)}, ${glf(ky)}));`;
}).join("\n");

const FRAG = `
${NOISE_HASH_GLSL}

const int OCT = ${FBM_OCTAVES};

// Value noise with its gradient: (value, d/dx, d/dy). Every slope the mirror
// reflects is worked out like this: dFdx repeats over 2x2 pixels, and the
// reflection magnifies that into a visible mesh.
vec3 vnoise(vec2 p, uint seed) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  float a = hashCell(i, ${NOISE_MASK}, seed);
  float b = hashCell(i + vec2(1.0, 0.0), ${NOISE_MASK}, seed);
  float c = hashCell(i + vec2(0.0, 1.0), ${NOISE_MASK}, seed);
  float d = hashCell(i + vec2(1.0, 1.0), ${NOISE_MASK}, seed);
  float k = a - b - c + d;
  return vec3(a + (b - a) * u.x + (c - a) * u.y + k * u.x * u.y,
              du * vec2(b - a + k * u.y, c - a + k * u.x));
}

// The large swells, in screen heights so Eddies leaves them alone:
// (height, gradient).
vec3 swells(vec2 p) {
  vec3 s = vec3(0.0);
  float a;
${SWELLS_GLSL}
  return s;
}

// One fbm call site, with its gradient: each octave adds its own wrapped
// drift (uDrift).
vec3 fbm(vec2 p, int site, uint seed) {
  vec3 sum = vec3(0.0);
  float amp = 0.5;
  float norm = 0.0;
  mat2 step = mat2(0.8, 0.6, -0.6, 0.8) * 2.03;
  mat2 frame = mat2(1.0);
  for (int k = 0; k < OCT; k++) {
    int o = (site * OCT + k) * 2;
    vec3 v = vnoise(p + vec2(uDrift[o], uDrift[o + 1]), seed + uint(k));
    sum += amp * vec3(v.x, v.yz * frame);
    norm += amp;
    p = step * p;
    frame = step * frame;
    amp *= 0.42;
  }
  return sum / norm;
}

// Smoothed distance to the nearest cell point, with its gradient: rings
// around each point, merging into parallel stripes between points, with the
// even spacing plain noise contours lack. Points sit in the middle of their
// cell and orbit it; uOrbit is that turn's cos and sin, so nothing here grows.
vec3 cellField(vec2 p) {
  const float K = ${CELL_SMOOTH.toFixed(1)};
  vec2 i = floor(p);
  vec2 f = fract(p);
  float acc = 1e-6;
  vec2 grad = vec2(0.0);
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 o = vec2(float(x), float(y));
      // A point strays at most 0.43 from its cell's middle: a cell this far off
      // can't reach here, so its hash is saved.
      vec2 mid = f - o - 0.5;
      if (dot(mid, mid) >= 2.66) continue;
      vec2 rnd = hash2Cell(i + o, ${NOISE_MASK}, 51u);
      float s = fract(rnd.y * 16.0) > 0.5 ? uOrbit[1] : -uOrbit[1];
      vec2 d = mid - 0.6 * mat2(uOrbit[0], s, -s, uOrbit[0]) * (rnd - 0.5);
      float d2 = dot(d, d);
      if (d2 >= 1.44) continue;
      // The window ends a point's reach before the 3x3 search does, or its
      // dropping out shows as a seam; the added square rounds the cone tip.
      float w = 1.0 - d2 / 1.44;
      float dist = sqrt(d2 + 0.012);
      float g = w * exp(-K * dist);
      acc += w * g;
      grad -= d * g * (4.0 / 1.44 + K * w / dist);
    }
  }
  return vec3(-log(acc), -grad / acc) / K;
}

// A band as a rounded ridge: 1 on its spine, 0 in the crease. Returns
// (height, slope, how fast the slope turns), per unit of band coordinate.
vec3 bandProfile(float x) {
  const float K = 1.6;
  float t = fract(x) * 2.0 - 1.0;
  float at = max(abs(t), 1e-3);
  // The crease is rounded: a slope that jumps there cuts a pool's edge open.
  float a6 = at * at * at * at * at * at;
  float up = pow(at, K - 1.0);
  return vec3(1.0 - up * at, -2.0 * K * up * (1.0 - a6) * sign(t),
              4.0 * K * abs((K - 1.0) - (K + 5.0) * a6) * up / max(at, 0.2));
}

// How much of a lamp a reflection sees: a box on the sphere of directions,
// seen along e (the reflected ray's xy), with its edge spread over soft.
float lamp(vec2 e, vec2 at, vec2 along, vec2 halfSize, float grow, float soft) {
  vec2 d = e - at;
  vec2 b = abs(vec2(dot(d, along), dot(d, vec2(-along.y, along.x)))) - halfSize - grow;
  float dist = length(max(b, 0.0)) + min(max(b.x, b.y), 0.0);
  float core = 1.0 - smoothstep(-soft * 0.5, soft, dist);
  // Satin spreads a lamp's light rather than adding to it.
  float satin = clamp(1.0 - uGloss, 0.0, 1.0);
  return max(core * (1.0 - 0.45 * satin * satin), 0.45 * min(0.5 + satin * 1.7, 1.0) * exp(-max(dist, 0.0) * 9.0));
}

// e as a lamp turned by (cos a, sin a) sees it.
vec2 turned(vec2 e, float ca, float sa) {
  return vec2(ca * e.x + sa * e.y, ca * e.y - sa * e.x);
}

const float DOME_WARP = 0.12;
// The steepest a dome's flank gets is 1.54 times this: enough to see the big
// lamp on its upper left and the strip lamp on its lower right wherever it is.
const float DOME_LEAN = 0.29;
// Radians a full twist winds the ribbons at a dome's middle, and how far out, in
// screen heights, the winding fades by e.
const float WIND = 2.5;
const float WIND_REACH = 0.55;

// The domes are laid out for a wide screen. A narrower one gets them smaller and
// a tall one also on end, or two would hang half over its edges.
float domeFit(float aspect) {
  return clamp(aspect / 1.6, 0.625, 1.0);
}
vec2 domeAt(vec2 at, float aspect) {
  return (aspect < 1.0 ? at.yx : at) * domeFit(aspect);
}

void main() {
  vec2 uv = roomUv(vUv);
  float aspect = uResolution.x / uResolution.y;
  // Typed values reach past both sliders. At 0 eddies the slopes divide by
  // zero. Eddies times Lines is what hatches: the cap is both sliders' tops.
  float zoom = max(uZoom, 0.1) * (1.0 + 0.35 * uSplit);
  float lines = min(uLines, 6.0 / zoom);
  float scale = 4.5 * zoom;
  vec2 p = (uv - 0.5) * vec2(aspect, 1.0) * scale + 7.3;

  float swirl = 0.9 * (1.0 + 0.5 * uTwist);
  vec3 qx = fbm(p * 0.6, 0, 11u);
  vec3 qy = fbm(p * 0.6 + vec2(5.2, 1.3), 1, 23u);
  vec2 q = vec2(qx.x, qy.x) - 0.5;
  float pixScale = scale / uResolution.y;

  // The domes: big smooth heaves of the same metal, where the eye lands. Each
  // is (1 - r^2/R^2)^2 inside its radius, joined as 1 - (1-b1)(1-b2), so two
  // on one spot draw one and two apart keep a saddle between them.
  vec2 c = (uv - 0.5) * vec2(aspect, 1.0);
  vec3 sw = swells(c);
  vec3 dome = vec3(0.0);
  float near = 1e3;
  for (int k = 0; k < 2; k++) {
    vec2 d = c - domeAt(uDome[k].xy, aspect) + DOME_WARP * q;
    float R = uDome[k].z * domeFit(aspect);
    near = min(near, length(d) / R);
    float a = max(1.0 - dot(d, d) / (R * R), 0.0);
    vec2 g = -4.0 * a / (R * R) * (d + DOME_WARP * 0.6 * scale * (d.x * qx.yz + d.y * qy.yz));
    dome = vec3(dome.x + a * a * (1.0 - dome.x), dome.yz * (1.0 - a * a) + g * (1.0 - dome.x));
  }

  // Pools: where the ribbons spread out and leave a bare mirror, in the
  // swells' troughs and on top of the domes; ribbons run up the flanks.
  float pt = clamp((dome.x - 0.12) / 0.5, 0.0, 1.0);
  float pool = pt * pt * (3.0 - 2.0 * pt);
  float st = clamp((sw.x + 0.45) / 0.5, 0.0, 1.0);
  float open = st * st * (3.0 - 2.0 * st);
  float m = open * (1.0 - pool);
  vec2 gm = ((1.0 - pool) * 12.0 * st * (1.0 - st) * sw.yz - open * 6.0 * pt * (1.0 - pt) / 0.5 * dome.yz) / scale;

  // The kicks' ripples: how high the crests stand here and which way they lean.
  float crest = 0.0;
  vec2 lean = vec2(0.0);
  for (int k = 0; k < ${RING_COUNT}; k++) {
    if (uRing[k].w * uShine < 0.004) continue;
    // Bent by the warp: a true circle looks laid on top of the metal.
    vec2 d = c - domeAt(uRing[k].xy, aspect) + 0.25 * q;
    float len = max(length(d), 1e-3);
    float u = (len - uRing[k].z) / 0.09;
    float bell = uRing[k].w * uShine * exp(-u * u);
    crest += bell;
    lean += d / len * u * bell;
  }
  crest = min(crest, 1.6);

  // Ribbons, skipped in the bare pools: this is where most of the cost is.
  vec2 slope = vec2(0.0);
  float lit = 1.0; // how open a ribbon's fold is to the room
  float blur = 0.0;
  if (m > 0.002) {
    // Bass winds the ribbons around each dome. Both turn the same way: opposite
    // turns would cancel while the domes are one.
    vec2 wound = vec2(0.0);
    mat2 J = mat2(1.0);
    float reach = WIND_REACH * domeFit(aspect);
    for (int k = 0; k < 2; k++) {
      vec2 d = c - domeAt(uDome[k].xy, aspect);
      float a = WIND * uTwist * mix(0.5, 1.0, uSplit) * exp(-dot(d, d) / (reach * reach));
      float ca = cos(a);
      float sa = sin(a);
      mat2 turn = mat2(ca, sa, -sa, ca);
      wound += turn * d - d;
      J += turn - mat2(1.0) + outerProduct(vec2(-sa * d.x - ca * d.y, ca * d.x - sa * d.y), -2.0 * a / (reach * reach) * d);
    }
    vec3 cell = cellField(p + scale * wound + swirl * 1.4 * q);
    // Around the field's middle value, so a change of density bunches the
    // ribbons at a pool's edge as little as it can.
    float h = cell.x - 0.35;
    // The field's gradient per unit of p, through the winding and the warp.
    vec2 gh = cell.yz * J + swirl * 1.4 * 0.6 * (cell.y * qx.yz + cell.z * qy.yz);
    float dens = lines * mix(0.3, 1.35, m);
    vec2 gx = gh * dens + h * lines * 1.05 * gm;
    // Bands per pixel: ribbons under about four pixels fade before they shimmer.
    float perPx = length(gx) * pixScale;
    float relief = m * (1.0 - smoothstep(0.22, 0.4, perPx));
    vec3 band = bandProfile(h * dens - uBandPhase - 0.8 * crest);
    // The factor is how tall a ridge stands against its width.
    slope = band.y * gx * 0.035 * relief;
    lit = mix(1.0, smoothstep(0.0, 0.5, band.x), relief);
    blur = min(0.07 * band.z * length(gx) * perPx * m, 0.6);
  }
  // Calm on a dome, or the swells tear its highlight apart.
  slope += sw.yz * 0.14 * (1.0 + 0.6 * uTwist) * (1.0 - 0.75 * smoothstep(0.0, 0.5, dome.x));
  slope += dome.yz * uDome[0].z * domeFit(aspect) * DOME_LEAN;
  slope -= lean * 0.9;
  vec3 n = normalize(vec3(-slope, 1.0));

  // The room the metal mirrors: near black, a big soft lamp at the upper
  // left and a thin strip at the lower right, so every ribbon has a lit flank
  // and an opposite one in the second colour.
  // The view fans out a little, so even a flat pool runs from dark to lit.
  vec2 e = reflect(normalize(vec3(c * 0.35, -1.0)), n).xy;
  // A typed Gloss may lie past 1, where an unclamped soft turns the lamps inside out.
  float satin = clamp(1.0 - uGloss, 0.0, 1.0);
  // Never sharper than a pixel's worth of reflection, or tight ribbons sparkle.
  // Away from the domes the metal is dimmer and out of focus: near and far.
  float far = smoothstep(0.9, 2.3, near);
  float soft = 0.012 + 0.28 * satin + 0.12 * satin * satin + blur + 0.18 * far;
  float lamps = uLamps * (1.0 - 0.45 * far);
  // Loud light also swells the lamps a little and fills the metal's body, so a
  // verse is fine lines on black and a chorus glows.
  float loud = (uLamps - ${LAMP_REST.toFixed(2)}) / ${(1 - LAMP_REST).toFixed(2)};
  float keyLamp = lamp(turned(e, uLampTurn[0], uLampTurn[1]), vec2(-0.30, 0.36), vec2(0.77, 0.64), vec2(0.70, 0.045), 0.12 * crest + 0.02 * loud, soft) * lit * lamps;
  float stripLamp = lamp(turned(e, uLampTurn[2], uLampTurn[3]), vec2(0.40, -0.34), vec2(0.65, 0.76), vec2(0.70, 0.02), 0.12 * crest + 0.02 * loud, soft) * lit * lamps;

  vec3 deep, flank, bright, glintCol;
  if (uColors < 0.5) {
    deep = vec3(0.0, 0.012, 0.012);
    flank = vec3(0.02, 0.42, 0.30);
    bright = vec3(0.10, 0.92, 0.30);
    glintCol = vec3(0.10, 0.82, 0.78);
  } else if (uColors < 1.5) {
    deep = uPalGround * 0.4;
    flank = palRamp(0.35);
    bright = palRamp(0.85);
    glintCol = uPalAccent;
  } else {
    deep = vec3(0.008, 0.009, 0.011);
    flank = vec3(0.30, 0.33, 0.37);
    bright = vec3(0.78, 0.84, 0.92);
    glintCol = vec3(0.95, 0.74, 0.52);
  }

  // The second colour spreads as the domes part, so the loud part of a song has
  // another balance of the same palette.
  flank = mix(flank, glintCol * 0.45, 0.6 * uSplit);

  // The dark is not empty: a faint glow behind the big lamp, gone again above
  // it, so a steep flank doesn't fill with flat colour.
  float up = dot(e, vec2(-0.55, 0.83));
  float sky = smoothstep(-0.1, 0.45, up) * (1.0 - 0.75 * smoothstep(0.5, 1.0, up));
  vec3 col = deep * (0.6 + 0.4 * lit) + flank * (0.05 + 0.40 * sky) * (0.75 + 0.65 * loud) * lit * lamps;
  col = mix(col, mix(bright, vec3(0.97, 1.0, 0.98), smoothstep(0.3, 0.9, keyLamp) * 0.95), keyLamp * 0.96);
  col = mix(col, mix(glintCol, vec3(0.95, 1.0, 1.0), smoothstep(0.6, 1.0, stripLamp) * 0.6), stripLamp * 0.8);
  col += mix(glintCol, vec3(1.0), 0.3) * crest * (0.04 + 0.9 * smoothstep(0.1, 0.8, length(e))) * lit;
  outColor = vec4(col, 1.0);
}
`;

export const chromeScene = createFullscreenScene(card.id, card.name, FRAG, {
  settings: card.settings,
  extraUniformDecls: `uniform float uDrift[${FLOW_LEN}];\nuniform float uBandPhase;\nuniform float uOrbit[2];\nuniform vec4 uRing[${RING_COUNT}];\nuniform vec4 uDome[2];\nuniform float uSplit;\nuniform float uTwist;\nuniform float uLamps;\nuniform float uLampTurn[4];\nuniform float uSwell[${SWELL_WAVES.length}];`,
  extraUniforms: (() => {
    const flowBuf = new Float32Array(FLOW_LEN);
    const swellBuf = new Float32Array(SWELL_WAVES.length);
    let ph = 0;
    const rings = createRings();
    const ringBuf = new Float32Array(RING_COUNT * 4);
    const orbitBuf = new Float32Array(2);
    const domeBuf = new Float32Array(8);
    let split = 0;
    const turnBuf = new Float32Array(4);
    let swell = 0;
    let lamps = LAMP_REST;
    return (frame, anim, getSetting, drives) => {
      ph = advanceChromePhase(ph, anim.dtSec, getSetting("flow"), drives.value("flow", levelOf(frame)));
      const orbit = (ph * ORBIT_RATE) % (2 * Math.PI);
      split = advanceSplit(split, anim.dtSec, getSetting("spread") * drives.value("spread", anim.sectionIntensity, 1));
      orbitBuf[0] = Math.cos(orbit);
      orbitBuf[1] = Math.sin(orbit);
      chromeDomes(orbit, split, domeBuf);
      const hit = drives.fired("shine", anim.song.kickOnset);
      advanceRings(rings, anim.dtSec, hit ? drives.hitSize("shine") : 0, domeBuf, ringBuf);
      swell = advanceSwell(swell, anim.dtSec, Math.max(0, drives.value("swirl", anim.low)));
      lamps = advanceLamps(lamps, anim.dtSec, drives.value("flow", levelOf(frame), 1)); // with no wire, fully lit
      const bandPhase = ph * BAND_RATE;
      return { uDrift: chromeFlows(ph, flowBuf), uBandPhase: bandPhase - Math.floor(bandPhase), uOrbit: orbitBuf, uRing: { vec4: ringBuf }, uDome: { vec4: domeBuf }, uSplit: split, uTwist: chromeTwist(getSetting("swirl"), swell), uLamps: lamps, uLampTurn: chromeLampTurns(ph, turnBuf), uSwell: chromeSwells(ph, swellBuf) };
    };
  })(),
});
