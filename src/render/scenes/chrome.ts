// Liquid Chrome: a mirror of liquid metal. Tight ribbons wrap into eddies,
// and between them the surface opens into calm pools. Built against a measured
// reference (docs/scenes/chrome.md, References and Measurements).
//
// The surface is one slope with three parts. Ribbons: contours of h, a
// smoothed distance to orbiting cell points (cellField), bent by two fbm warp
// fields, each band a rounded ridge (bandProfile). Swells: a few long sine
// waves (SWELL_WAVES) that curve everything, pools included. Ripples: a ring
// per kick. A mask m, from the swells and one big pool that circles the
// middle, sets how tight the ribbons are and how tall they stand.
//
// The picture is what that slope reflects, and nothing else: a near-black room
// with a big lamp and a strip lamp (lamp()). The palette only tints the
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
// Music: loudness speeds the flow and brings up the lamps (Flow), the smoothed bass deepens the warp
// and heaves the swells (Swirl), and a kick starts a ripple that bends and
// lights the metal only where its crest passes (Hit ripple, key `shine`), so
// the frame as a whole never flashes. Each reads its drive, never a signal.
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
export const RING_FADE_SEC = 0.16;
/** Share of the frame, around its middle, a ripple may start in. */
export const RING_SPAN = 0.7;

export interface ChromeRings {
  /** Per ring: x and y from the middle in shares of the frame, age, strength. */
  rings: Array<{ x: number; y: number; age: number; strength: number }>;
  /** Kicks so far: the next one's place in the sequence of origins. */
  count: number;
}

export function createRings(): ChromeRings {
  return { rings: Array.from({ length: RING_COUNT }, () => ({ x: 0, y: 0, age: 0, strength: 0 })), count: 0 };
}

/** Ages the ripples, starts one of size `kick` when it is above 0, and fills
 *  `out` with each one's (x, y, radius, height). Origins follow the R2
 *  low-discrepancy sequence: neighbours in time land far apart, and a run
 *  repeats exactly, which a random place would not. */
export function advanceRings(state: ChromeRings, dtSec: number, kick: number, out: Float32Array = new Float32Array(RING_COUNT * 4)): Float32Array {
  for (const ring of state.rings) ring.age += Math.max(0, dtSec);
  if (kick > 0) {
    const n = ++state.count;
    const ring = state.rings[(n - 1) % RING_COUNT];
    ring.x = (((n * 0.7548776662) % 1) - 0.5) * RING_SPAN;
    ring.y = (((n * 0.5698402910) % 1) - 0.5) * RING_SPAN;
    ring.age = 0;
    ring.strength = kick;
  }
  state.rings.forEach((ring, i) => {
    out[i * 4] = ring.x;
    out[i * 4 + 1] = ring.y;
    out[i * 4 + 2] = RING_START + RING_REACH * (1 - Math.exp(-ring.age / RING_SPREAD_SEC));
    out[i * 4 + 3] = ring.strength * Math.exp(-ring.age / RING_FADE_SEC);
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

/** The lamps' light at rest, as a share of full, the loudness that brings them
 *  all the way up, and the seconds they take to rise and to sink. The room is
 *  dim in silence, or a still of it looks as busy as the loudest passage. */
export const LAMP_REST = 0.4;
const LAMP_FULL_AT = 0.5;
const LAMP_RISE_SEC = 0.35;
const LAMP_FALL_SEC = 2;

/** The lamps' light (LAMP_REST to 1) after `dtSec` of a loudness reading. */
export function advanceLamps(light: number, dtSec: number, reading: number): number {
  const target = LAMP_REST + (1 - LAMP_REST) * Math.min(1, Math.max(0, reading) / LAMP_FULL_AT);
  const tau = target > light ? LAMP_RISE_SEC : LAMP_FALL_SEC;
  return target + (light - target) * Math.exp(-Math.max(0, dtSec) / tau);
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
// cell and orbit it; uOrbit is wrapped to one turn, so nothing here grows.
vec3 cellField(vec2 p) {
  const float K = ${CELL_SMOOTH.toFixed(1)};
  vec2 i = floor(p);
  vec2 f = fract(p);
  float acc = 1e-6;
  vec2 grad = vec2(0.0);
  vec2 turn = vec2(cos(uOrbit), sin(uOrbit));
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 o = vec2(float(x), float(y));
      vec2 rnd = hash2Cell(i + o, ${NOISE_MASK}, 51u);
      float s = fract(rnd.y * 16.0) > 0.5 ? turn.y : -turn.y;
      vec2 d = f - o - 0.5 - 0.6 * mat2(turn.x, s, -s, turn.x) * (rnd - 0.5);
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

void main() {
  vec2 uv = roomUv(vUv);
  float aspect = uResolution.x / uResolution.y;
  // Typed values reach past both sliders. At 0 eddies the slopes divide by
  // zero; ribbons finer than both sliders' tops together break into moire.
  float zoom = max(uZoom, 0.1);
  float lines = min(uLines, 14.0 / zoom);
  float scale = 4.5 * zoom;
  vec2 p = (uv - 0.5) * vec2(aspect, 1.0) * scale + 7.3;

  float swirl = 0.9 * (1.0 + uTwist);
  vec3 qx = fbm(p * 0.6, 0, 11u);
  vec3 qy = fbm(p * 0.6 + vec2(5.2, 1.3), 1, 23u);
  vec2 q = vec2(qx.x, qy.x) - 0.5;
  float pixScale = scale / uResolution.y;

  // Pools: where the ribbons spread out and leave a bare mirror. One big one
  // circles the middle, so there is always a place for the eye to land.
  vec2 c = (uv - 0.5) * vec2(aspect, 1.0);
  vec3 sw = swells(c);
  vec2 toPool = c - 0.22 * vec2(cos(uOrbit), sin(uOrbit)) + 0.35 * q;
  float poolDist = length(toPool);
  float pool = 1.0 - smoothstep(0.12, 0.34, poolDist);
  float m = smoothstep(-0.45, 0.05, sw.x) * (1.0 - pool);

  // d smoothstep / d its input, written out for both masks.
  float st = clamp((sw.x + 0.45) / 0.5, 0.0, 1.0);
  float pt = clamp((poolDist - 0.12) / 0.22, 0.0, 1.0);
  vec2 poolGrad = toPool / max(poolDist, 1e-3);
  poolGrad = poolGrad / scale + 0.35 * 0.6 * (poolGrad.x * qx.yz + poolGrad.y * qy.yz);
  vec2 gm = (1.0 - pool) * 12.0 * st * (1.0 - st) * sw.yz / scale + smoothstep(-0.45, 0.05, sw.x) * 6.0 * pt * (1.0 - pt) / 0.22 * poolGrad;

  // The kicks' ripples: how high the crests stand here and which way they lean.
  float crest = 0.0;
  vec2 lean = vec2(0.0);
  for (int k = 0; k < ${RING_COUNT}; k++) {
    if (uRing[k].w * uShine < 0.004) continue;
    vec2 d = c - uRing[k].xy * vec2(aspect, 1.0);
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
    vec3 cell = cellField(p + swirl * 1.4 * q);
    // Around the field's middle value, so a change of density bunches the
    // ribbons at a pool's edge as little as it can.
    float h = cell.x - 0.35;
    // The field's gradient per unit of p, through the warp.
    vec2 gh = cell.yz + swirl * 1.4 * 0.6 * (cell.y * qx.yz + cell.z * qy.yz);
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
  slope += sw.yz * 0.14 * (1.0 + 0.6 * uTwist);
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
  float soft = 0.012 + 0.28 * satin + 0.12 * satin * satin + blur;
  float keyLamp = lamp(e, vec2(-0.30, 0.36), vec2(0.77, 0.64), vec2(0.70, 0.045), 0.12 * crest, soft) * lit * uLamps;
  float stripLamp = lamp(e, vec2(0.40, -0.34), vec2(0.65, 0.76), vec2(0.70, 0.02), 0.12 * crest, soft) * lit * uLamps;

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

  // The dark is not empty: a faint glow behind the big lamp, gone again above
  // it, so a steep flank doesn't fill with flat colour.
  float up = dot(e, vec2(-0.55, 0.83));
  float sky = smoothstep(-0.1, 0.45, up) * (1.0 - 0.75 * smoothstep(0.5, 1.0, up));
  vec3 col = deep * (0.6 + 0.4 * lit) + flank * (0.05 + 0.40 * sky) * lit * uLamps;
  col = mix(col, mix(bright, vec3(0.97, 1.0, 0.98), smoothstep(0.3, 0.9, keyLamp) * 0.95), keyLamp * 0.96);
  col = mix(col, mix(glintCol, vec3(0.95, 1.0, 1.0), smoothstep(0.6, 1.0, stripLamp) * 0.6), stripLamp * 0.8);
  col += mix(glintCol, vec3(1.0), 0.3) * crest * (0.04 + 0.6 * smoothstep(0.1, 0.8, length(e))) * lit;
  outColor = vec4(col, 1.0);
}
`;

export const chromeScene = createFullscreenScene(card.id, card.name, FRAG, {
  settings: card.settings,
  extraUniformDecls: `uniform float uDrift[${FLOW_LEN}];\nuniform float uBandPhase;\nuniform float uOrbit;\nuniform vec4 uRing[${RING_COUNT}];\nuniform float uTwist;\nuniform float uLamps;\nuniform float uSwell[${SWELL_WAVES.length}];`,
  extraUniforms: (() => {
    const flowBuf = new Float32Array(FLOW_LEN);
    const swellBuf = new Float32Array(SWELL_WAVES.length);
    let ph = 0;
    const rings = createRings();
    const ringBuf = new Float32Array(RING_COUNT * 4);
    let swell = 0;
    let lamps = LAMP_REST;
    return (frame, anim, getSetting, drives) => {
      ph = advanceChromePhase(ph, anim.dtSec, getSetting("flow"), drives.value("flow", levelOf(frame)));
      const hit = drives.fired("shine", anim.song.kickOnset);
      advanceRings(rings, anim.dtSec, hit ? drives.hitSize("shine") : 0, ringBuf);
      swell = advanceSwell(swell, anim.dtSec, Math.max(0, drives.value("swirl", anim.low)));
      lamps = advanceLamps(lamps, anim.dtSec, drives.value("flow", levelOf(frame), 1)); // with no wire, fully lit
      const bandPhase = ph * BAND_RATE;
      const orbit = (ph * ORBIT_RATE) % (2 * Math.PI);
      return { uDrift: chromeFlows(ph, flowBuf), uBandPhase: bandPhase - Math.floor(bandPhase), uOrbit: orbit, uRing: { vec4: ringBuf }, uTwist: chromeTwist(getSetting("swirl"), swell), uLamps: lamps, uSwell: chromeSwells(ph, swellBuf) };
    };
  })(),
});
