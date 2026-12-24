import { createFullscreenScene } from "../fullscreenScene.ts";
import { card } from "./cloud.card.ts";
import { NOISE_HASH_GLSL, NOISE_MASK, wrapFlow } from "../noiseHash.ts";
import { createNoiseCells, NOISE_CELLS_GLSL } from "../noiseCells.ts";

/**
 * Cosmic Cloud — a night storm lit from inside: blue cloud with fine curling
 * filaments, one bright heart wandering slowly behind it, and threads of light
 * a kick sends running outward. The cloud churns in place: no pan, no zoom, no
 * spin, no cuts. Only the light travels.
 *
 * Built from `/ref` on a silent screensaver loop (bundle
 * `tools/.cache/refs/bo8_Igv-Lyg/`, record `docs/scenes/cloud.md`), which gave
 * the structure, the churn and the blue. The light, the violet and every
 * reaction are our own.
 *
 * The picture is a noise field read through two nested domain warps, plus a
 * ridged high-frequency layer for the filaments, weighted toward the cloud
 * edges where the reference draws them. The churn comes from moving the
 * warps, not the field: each noise call site gets an offset that runs on a
 * closed Lissajous path (CHURN_PATHS), so the warps reshape the cloud
 * without carrying it anywhere — the reference's phase correlation showed
 * zero global shift. Two incommensurate rates per site keep the paths from
 * lining up, so the picture never repeats the way the reference's loop
 * does. The offsets are bounded and computed in JS (`churnOffsets`), so the
 * noise hash never sees a growing coordinate (noiseHash.ts's header).
 *
 * Light: brightness falls off with the distance from the heart (`heartAt`),
 * bent by the outer warp so no disc shows. A far, soft layer of violet haze
 * sits behind the holes near the heart.
 *
 * Reactions, each on a drive (drives.ts): `surge` speeds the churn up and
 * swells the heart (energy), `wave` starts a light wave at the heart on a kick
 * (`advanceWaves`), which lights the threads most and the cloud less.
 *
 * Colour: `cloudRamp`, black through violet and blue to ice. `colours` blends
 * toward the room palette's ramp instead, with the same darks.
 */

/** Per noise call site in FRAG (the outer warp, the inner warp, the
 *  filaments, the far haze), the radius of its offset path in noise cells and its angular
 *  rates along x and y, in radians per unit of churn phase. */
export const CHURN_PATHS: ReadonlyArray<{ radius: number; wx: number; wy: number }> = [
  { radius: 1.3, wx: 0.31, wy: 0.23 },
  { radius: 1.1, wx: -0.41, wy: 0.37 },
  { radius: 0.9, wx: 0.53, wy: -0.47 },
  { radius: 1.6, wx: 0.11, wy: -0.09 },
];
const SITE_WARP_OUTER = 0;
const SITE_WARP_INNER = 1;
const SITE_FILAMENT = 2;
const SITE_FAR = 3;
export const CHURN_LEN = CHURN_PATHS.length * 2;

/** Longest frame step that still counts as motion — a hidden tab hands in
 *  seconds of dt, and the cloud should resume, not lurch. */
const MAX_STEP_SEC = 0.25;

const TWO_PI = Math.PI * 2;

/** Fills `out` with every call site's offset at churn phase `ph`: bounded by
 *  each path's radius however long the page runs, and continuous in `ph`.
 *  The angle is reduced in float64 before cos/sin so precision holds too. */
export function churnOffsets(ph: number, out: Float32Array = new Float32Array(CHURN_LEN)): Float32Array {
  for (let s = 0; s < CHURN_PATHS.length; s++) {
    const { radius, wx, wy } = CHURN_PATHS[s];
    const ax = (ph * wx) % TWO_PI;
    const ay = (ph * wy) % TWO_PI;
    out[s * 2] = radius * Math.cos(ax);
    out[s * 2 + 1] = radius * Math.sin(ay);
  }
  return out;
}

export const FBM_OCTAVES = 5;
export const FBM_LACUNARITY = 2.03;
/** How far the cloud field's time axis moves, in its coarsest octave's
 *  noise cells per unit of churn phase, and how much faster each finer
 *  octave boils than the one above it. Both tuned so ours loses its
 *  likeness to itself at the reference's pace and curve shape: scaling the
 *  time axis by FBM_LACUNARITY per octave made fine detail flicker away
 *  well before the shapes changed (docs/scenes/cloud.md). */
export const BOIL_RATE = 0.5;
export const BOIL_OCTAVE_GROWTH = 1;

/** Golden-ratio stagger between octaves' depths: value noise loses contrast
 *  halfway between two lattice slices, and octaves passing that point
 *  together made the whole picture breathe. */
const BOIL_STAGGER = 0.618;

/** Fills `out` with each cloud octave's position along the time axis, each
 *  wrapped into the lattice period — the hash is periodic there, so the
 *  wrap is invisible (noiseHash.ts's header). */
export function boilDepths(ph: number, out: Float32Array = new Float32Array(FBM_OCTAVES)): Float32Array {
  let z = ph * BOIL_RATE;
  for (let k = 0; k < FBM_OCTAVES; k++) {
    out[k] = wrapFlow(z + k * BOIL_STAGGER);
    z *= BOIL_OCTAVE_GROWTH;
  }
  return out;
}

/** The churn rate with Churn and Surge at their tops and a full reading on the
 *  wire. A stronger wire churns no faster: beyond this the cloud flickers. */
export const CHURN_RATE_MAX = 8.75;
/** The heart keeps the churn's pace up to here, just above what the default
 *  settings reach on loud music. The waves are drawn around the heart, so a
 *  faster one would drag them sideways while they are still bright. */
export const HEART_RATE_MAX = 3;

/** One frame of a phase that runs at `rate`, at most `maxRate`. */
export function advanceChurn(ph: number, dtSec: number, rate: number, maxRate = CHURN_RATE_MAX): number {
  if (!(dtSec > 0) || !Number.isFinite(rate)) return ph;
  return ph + Math.min(dtSec, MAX_STEP_SEC) * Math.min(maxRate, Math.max(0, rate));
}

/** Where the heart sits at its phase `ph`, as a share of the half-width
 *  and half-height: a slow wander that starts off-centre. Reduced in float64
 *  like the churn paths. */
export function heartAt(ph: number, out: Float32Array = new Float32Array(2)): Float32Array {
  out[0] = 0.42 * Math.cos(((ph * 0.07) % TWO_PI) + 2.4);
  out[1] = 0.3 * Math.sin(((ph * 0.11) % TWO_PI) + 0.6);
  return out;
}

/** Light waves alive at once. A new wave takes the oldest slot, so WAVE_SLOTS
 *  times WAVE_GAP_SEC has to outlast a wave (WAVE_FADE_SEC). */
export const WAVE_SLOTS = 8;
/** A hit this soon after a wave started joins that wave. */
export const WAVE_GAP_SEC = 0.14;
/** The shader skips a wave weaker than this; its light no longer shows. */
const WAVE_UNSEEN = 0.01;
/** How far a wave runs from the heart, in half-heights: past the far corner
 *  of a wide screen it would only be wasted light. */
const WAVE_REACH = 2.6;
const WAVE_SPREAD_SEC = 0.35;
const WAVE_FADE_SEC = 0.45;

interface LightWaves {
  age: Float32Array;
  size: Float32Array;
  radius: Float32Array;
  strength: Float32Array;
}

export function createWaves(): LightWaves {
  return {
    age: new Float32Array(WAVE_SLOTS).fill(1e3),
    size: new Float32Array(WAVE_SLOTS),
    radius: new Float32Array(WAVE_SLOTS),
    strength: new Float32Array(WAVE_SLOTS),
  };
}

/** One frame of the waves, in place: `hit` is 0 for no hit, else its size.
 *  A wave starts fast and slows as it runs out, fading as it goes. */
export function advanceWaves(w: LightWaves, dtSec: number, hit: number): void {
  const dt = Math.min(Math.max(0, dtSec), MAX_STEP_SEC);
  let oldest = 0;
  let newest = 0;
  for (let i = 0; i < WAVE_SLOTS; i++) {
    w.age[i] += dt;
    if (w.age[i] > w.age[oldest]) oldest = i;
    if (w.age[i] < w.age[newest]) newest = i;
  }
  if (hit > 0) {
    const size = Math.min(hit, 1);
    if (w.age[newest] < WAVE_GAP_SEC) {
      w.size[newest] = Math.max(w.size[newest], size);
    } else {
      w.age[oldest] = 0;
      w.size[oldest] = size;
    }
  }
  for (let i = 0; i < WAVE_SLOTS; i++) {
    w.radius[i] = WAVE_REACH * (1 - Math.exp(-w.age[i] / WAVE_SPREAD_SEC));
    w.strength[i] = w.size[i] * Math.exp(-w.age[i] / WAVE_FADE_SEC);
  }
}

/** The heart swells with the loudness over about this long, so it follows
 *  the song's sections and leaves the single hits to the waves. */
const HEART_SMOOTH_SEC = 1.5;
const HEART_MAX = 1.5;

export function advanceHeart(level: number, dtSec: number, target: number): number {
  const dt = Math.min(Math.max(0, dtSec), MAX_STEP_SEC);
  const to = Math.min(Math.max(0, target), HEART_MAX);
  return level + (to - level) * (1 - Math.exp(-dt / HEART_SMOOTH_SEC));
}

/** One standard deviation of the warped fbm FRAG reads as the cloud,
 *  measured on our own frames. */
const CLOUD_SPREAD = 0.1125;
/** Octave gain of the cloud's own fbm — tuned against the reference's
 *  spatial autocorrelation (docs/scenes/cloud.md). */
const CLOUD_GAIN = 0.62;

const FRAG = `
${NOISE_HASH_GLSL}
${NOISE_CELLS_GLSL}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  vec4 c = cellCorners(i);
  return mix(mix(c.x, c.y, u.x), mix(c.z, c.w, u.x), u.y);
}

// Rotated between octaves so no ridge lines up with the screen axes. The
// weights are normalised, so any gain keeps the result centred on 0.5.
float fbmGain(vec2 p, float gain) {
  float v = 0.0;
  float amp = 1.0;
  float total = 0.0;
  mat2 m = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < ${FBM_OCTAVES}; i++) {
    v += amp * vnoise(p);
    total += amp;
    p = m * p * ${FBM_LACUNARITY.toFixed(3)} + vec2(1.7, 9.2);
    amp *= gain;
  }
  return v / total;
}

float fbm(vec2 p) {
  return fbmGain(p, 0.5);
}

// Value noise with time as a third lattice axis, periodic in it like the
// other two, so the cloud boils in place instead of sliding anywhere.
float hash3Cell(vec3 c) {
  uint h = cellBits(c.xy, ${NOISE_MASK}, 1u) ^ (uint(int(c.z) & ${NOISE_MASK}) * 0x85ebca6bu);
  return float(uhash(h) >> 8u) * (1.0 / 16777216.0);
}

float vnoise3(vec2 p, float t) {
  vec3 i = floor(vec3(p, t));
  vec3 f = vec3(p, t) - i;
  vec3 u = f * f * (3.0 - 2.0 * f);
  float a0 = mix(mix(hash3Cell(i), hash3Cell(i + vec3(1.0, 0.0, 0.0)), u.x),
                 mix(hash3Cell(i + vec3(0.0, 1.0, 0.0)), hash3Cell(i + vec3(1.0, 1.0, 0.0)), u.x), u.y);
  float a1 = mix(mix(hash3Cell(i + vec3(0.0, 0.0, 1.0)), hash3Cell(i + vec3(1.0, 0.0, 1.0)), u.x),
                 mix(hash3Cell(i + vec3(0.0, 1.0, 1.0)), hash3Cell(i + vec3(1.0, 1.0, 1.0)), u.x), u.y);
  return mix(a0, a1, u.z);
}

// fbmGain with each octave read at its own depth along the time axis
// (uBoilDepth, already scaled and wrapped per octave by boilDepths).
float fbmBoil(vec2 p, float gain) {
  float v = 0.0;
  float amp = 1.0;
  float total = 0.0;
  mat2 m = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < ${FBM_OCTAVES}; i++) {
    v += amp * vnoise3(p, uBoilDepth[i]);
    total += amp;
    p = m * p * ${FBM_LACUNARITY.toFixed(3)} + vec2(1.7, 9.2);
    amp *= gain;
  }
  return v / total;
}

vec2 fbm2(vec2 p) {
  return vec2(fbm(p), fbm(p + vec2(5.2, 1.3)));
}

vec2 churn(int site) {
  return vec2(uChurnOffset[site * 2], uChurnOffset[site * 2 + 1]);
}

// The scene's own colours: black, violet in thin cloud, blue through the
// body, ice only in the densest lit cores. Every lit stop carries green:
// pure display blue has almost no luminance, on a projector least of all.
// Straight between its stops: an eased step goes flat at each stop, which
// drew the cloud as plates with contours round them.
float seg(float a, float b, float v) {
  return clamp((v - a) / (b - a), 0.0, 1.0);
}

vec3 cloudRamp(float v) {
  vec3 c = mix(vec3(0.004, 0.002, 0.02), vec3(0.09, 0.02, 0.26), seg(0.03, 0.25, v));
  c = mix(c, vec3(0.03, 0.10, 0.72), seg(0.25, 0.50, v));
  c = mix(c, vec3(0.10, 0.36, 1.0), seg(0.50, 0.74, v));
  c = mix(c, vec3(0.50, 0.78, 1.0), seg(0.74, 0.90, v));
  return mix(c, vec3(0.93, 0.98, 1.0), seg(0.90, 1.0, v));
}

void main() {
  vec2 uv = roomUv(vUv);
  float aspect = uResolution.x / uResolution.y;
  // Half-height units, centred.
  vec2 s = (uv - 0.5) * vec2(aspect, 1.0) * 2.0;
  vec2 p = s / max(uScale, 0.05);
  // Keeps the noise coordinate positive and away from the lattice origin.
  p += vec2(37.0, 61.0);

  vec2 w1 = fbm2(p * 1.3 + churn(${SITE_WARP_OUTER})) - 0.5;
  vec2 q = p + uWarp * 0.55 * w1;
  vec2 w2 = fbm2(q * 1.6 + vec2(2.3, 7.1) + churn(${SITE_WARP_INNER})) - 0.5;
  vec2 r = q + uWarp * 0.35 * w2;

  // Distance from the heart, bent by the cloud's own warp so neither the
  // light nor a wave shows as a disc.
  vec2 toHeart = s - vec2(uHeartX * aspect, uHeartY);
  float d = length(toHeart * vec2(0.8, 1.0) + 0.9 * w1);
  float fall = exp(-0.9 / (1.0 + 0.35 * uHeartLevel) * d * d);
  float lit = mix(0.38, 1.12 + 0.26 * uHeartLevel, fall);

  float wave = 0.0;
  for (int i = 0; i < ${WAVE_SLOTS}; i++) {
    if (uWaveStrength[i] < ${WAVE_UNSEEN}) continue;
    float k = (d - uWaveRadius[i]) / 0.42;
    wave += uWaveStrength[i] * exp(-k * k);
  }
  wave = clamp(wave * uWave, 0.0, 2.0);

  // The warped fbm is near-normal around 0.5 with a spread of CLOUD_SPREAD;
  // z puts it in standard units so the tone curve below can be fitted to
  // the reference's measured blue percentiles (docs/scenes/cloud.md).
  // A slower-falling gain than the warps': the reference carries much more
  // of its contrast in mid-size grain than plain fbm does.
  float cloud = fbmBoil(r * 2.2, ${CLOUD_GAIN.toFixed(3)});
  float z = (cloud - 0.5) / ${CLOUD_SPREAD.toFixed(3)};
  // Ridged noise on the warped coordinate: thin bright creases that curl
  // with the cloud. Weighted toward the cloud's edges, where the reference
  // draws its threads.
  // A wave widens the threads as well as brightening them: brightening
  // alone barely showed, the ridges being so thin.
  float n = fbm(r * 4.5 + vec2(9.4, 3.3) + churn(${SITE_FILAMENT}));
  float ridge = pow(1.0 - abs(2.0 * n - 1.0), mix(7.0, 4.5, min(wave, 1.0)));
  float edge = smoothstep(-1.2, 0.0, z) * (1.0 - smoothstep(1.0, 2.2, z));
  float threads = ridge * edge * uFilaments;

  // The heart is already bright: lifted as much as the rest, a kick turned
  // it into one white sheet.
  float light = uLight * lit;
  float lift = 1.0 + 0.9 * wave * (1.0 - 0.75 * fall);
  float body = max((0.385 + 0.183 * z + 0.036 * z * z) * light * lift, 0.0);
  // A soft shoulder instead of a clip. The body tops out short of white, which
  // is left to the threads, so the lit part keeps its shading under a hit.
  body = body < 0.62 ? body : 0.62 + 0.33 * (1.0 - exp(-(body - 0.62) / 0.33));
  // A wave lights the threads by itself, not only as far as the heart does:
  // that is what carries it out into the dark.
  float v = body + (1.0 - body) * (1.0 - exp(-threads * (0.8 * light + 2.4 * wave * uLight)));

  // A second cloud far behind, soft and slower, seen only through the holes
  // and only where the heart's light reaches: holes elsewhere stay black. The
  // bit of near warp hides the noise lattice, which showed as upright lines.
  float far = fbm(s * 0.9 / max(uScale, 0.05) + vec2(71.0, 23.0) + churn(${SITE_FAR}) + 0.6 * w1);
  float haze = smoothstep(0.40, 0.68, far) * pow(fall, 0.7) * (1.0 - smoothstep(0.15, 0.62, v)) * uLight;

  vec3 own = cloudRamp(v) + vec3(0.25, 0.06, 0.52) * haze;
  vec3 room = mix(uPalGround, palRamp(v), smoothstep(0.08, 0.62, v)) + palRamp(0.2) * 0.3 * haze;
  outColor = vec4(mix(own, room, uColours), 1.0);
}
`;

const cells = createNoiseCells();

export const cloudScene = createFullscreenScene(card.id, card.name, FRAG, {
  beforeDraw: ({ gl }, prog) => cells.bind(gl, prog, 0),
  onDispose: ({ gl }) => cells.dispose(gl),
  settings: card.settings,
  extraUniformDecls: `uniform float uChurnOffset[${CHURN_LEN}];
uniform float uBoilDepth[${FBM_OCTAVES}];
uniform float uHeartX;
uniform float uHeartY;
uniform float uHeartLevel;
uniform float uWaveRadius[${WAVE_SLOTS}];
uniform float uWaveStrength[${WAVE_SLOTS}];`,
  extraUniforms: (() => {
    const offsets = new Float32Array(CHURN_LEN);
    const depths = new Float32Array(FBM_OCTAVES);
    const heart = new Float32Array(2);
    const waves = createWaves();
    let ph = 0;
    let heartPh = 0;
    let heartLevel = 0;
    return (frame, anim, getSetting, drives) => {
      const surge = getSetting("surge") * drives.value("surge", frame.energy);
      const rate = getSetting("churn") * (1 + surge);
      ph = advanceChurn(ph, anim.dtSec, rate);
      heartPh = advanceChurn(heartPh, anim.dtSec, rate, HEART_RATE_MAX);
      heartLevel = advanceHeart(heartLevel, anim.dtSec, surge);
      advanceWaves(waves, anim.dtSec, drives.fired("wave", anim.song.kickOnset) ? drives.hitSize("wave") : 0);
      heartAt(heartPh, heart);
      return {
        uChurnOffset: churnOffsets(ph, offsets),
        uBoilDepth: boilDepths(ph, depths),
        uHeartX: heart[0],
        uHeartY: heart[1],
        uHeartLevel: heartLevel,
        uWaveRadius: waves.radius,
        uWaveStrength: waves.strength,
      };
    };
  })(),
});
