/**
 * Coil's own timers, pure and unit-tested (tests/coil.test.ts): everything
 * that isn't the per-pixel stack search (glsl.ts). `stepCoil()` advances all
 * of it together each frame:
 *
 * - `bands` and `wound`, how far the paste has streamed outward: in stripe
 *   periods, and as the turn that streaming gives a twisted stack. Both are
 *   summed frame by frame, each frame at the twist it was drawn with; the sum
 *   is never rescaled. One flow phase times the current period and twist looks
 *   the same until a slider moves, or a reset blends to another twist: then the
 *   whole history is rescaled and the figure whirls.
 * - `level`, the music's own level, eased. It sets the ceiling the coil may
 *   grow to: `L_REST` in silence, `L_BIG` in a loud song.
 * - `L`/`Ltarget`, the outer copy's log-size: `Ltarget` climbs to the ceiling,
 *   sinks slowly when the ceiling drops, and falls back by
 *   `input.breatheDrop` on a Breathe edge; `L` eases toward it.
 * - `push`/`pushAge`, the kick: an envelope that swells the figure, surges
 *   the bands, and times the ring of light glsl.ts sends to the rim.
 * - `spinDeg`, the whole figure's rotation.
 * - `shape`/reset morph: a New shape edge starts an UNINTERRUPTIBLE
 *   `RESET_DURATION_SEC`-long morph (a running one swallows later New shape
 *   and Breathe edges) that eases `L` down to `L_SMALL` while every shape
 *   field lerps to a fresh roll. `armsBlend` is a continuous field like the
 *   rest, so a 2-arm <-> 4-arm reset grows the extra lobes instead of popping
 *   them in.
 *
 * Sizes are in half-heights of the frame, and true ones: `shapeReach()` is how
 * far a rolled silhouette really goes, and the shader divides it out, so every
 * roll is drawn as large as `L` says.
 *
 * `COIL_RAMP` is the one stripe-ramp table: glsl.ts templates its
 * `paletteRamp` from it and `coilPaletteRGB` evaluates it in plain TS, so
 * tests/coil.test.ts checks the very colours and breakpoints that ship.
 */

export interface ShapeParams {
  /** Radians; lobes sit at baseAngle + j*(pi/2), j = 0..3. */
  baseAngle: number;
  /** 0..~0.55: how far a lobe's centre sits from the origin. */
  verm: number;
  /** ~0.5..1: a lobe's radial (outward) semi-axis. */
  lobeA: number;
  /** ~0.25..0.7: a lobe's tangential semi-axis. */
  lobeB: number;
  /** -0.3..0.3: cos(2*arms*phi) radius wobble, for pinched/bow-tie variety. */
  wobble: number;
  /** 0.8..2.2 rad/e-fold either way: how much each nested copy winds relative to the
   *  next (the *rolled* amount — the Twist setting scales this at render
   *  time, never baked in here). */
  twist: number;
  /** 0 = only the two lobes at baseAngle/baseAngle+pi (a 2-arm shape); 1 =
   *  all four lobes at full strength (4-arm); continuous so a reset morph
   *  can crossfade between them. */
  armsBlend: number;
}

export interface CoilState {
  bands: number;
  wound: number;
  L: number;
  Ltarget: number;
  /** The music's level, eased over LEVEL_EASE_SEC, 0..1. */
  level: number;
  /** The kick's swell right now, and the size it is easing toward. */
  push: number;
  pushHeld: number;
  /** Seconds since the last kick, and how hard it was. */
  pushAge: number;
  pushSize: number;
  spinDeg: number;
  shape: ShapeParams;
  resetting: boolean;
  resetElapsed: number;
  resetFrom: ShapeParams;
  resetTo: ShapeParams;
  resetLStart: number;
  readonly rng: () => number;
}

export interface CoilInputs {
  /** Seconds since the last step; caller clamps (see index.ts). */
  dt: number;
  /** e-folds/s the bands stream and Ltarget rises at, already shaped by the Flow setting
   *  and its drive. */
  flowRatePerSec: number;
  /** The Twist setting, which scales the rolled twist. */
  twistAmount: number;
  /** 0..1: how loud the music is, from Flow's drive. Sets the size ceiling. */
  level: number;
  pushFired: boolean;
  /** 0..1: the Push setting times the hit's own size. */
  pushAmount: number;
  /** A Breathe edge fired this frame — ignored while resetting. */
  breatheFired: boolean;
  /** e-folds Ltarget drops by on a Breathe edge — already scaled by the
   *  Breathe setting. */
  breatheDrop: number;
  /** A New-shape edge fired this frame — ignored while a reset is already
   *  running (uninterruptible). */
  newShapeFired: boolean;
  /** deg/s the whole picture spins at — already shaped by the Spin setting
   *  + its drive. */
  spinRateDegPerSec: number;
}

/** Log-size of the figure's reach at full music: past the frame's top and
 *  bottom, short of its sides on a landscape screen. */
export const L_BIG = Math.log(1.25);
/** The size it settles to in silence. */
export const L_REST = Math.log(0.8);
/** The smallest it ever gets: a reset, or the deepest Breathe. Smaller reads
 *  as a dot in an empty frame. */
export const L_SMALL = Math.log(0.55);
/** How long a reset's peel-and-morph takes — matches burst 016.63's ~0.8s
 *  spin-down with no hard cut. */
export const RESET_DURATION_SEC = 0.8;
/** L's own chase rate toward Ltarget between resets (1/s) — a lag, not a
 *  snap, which is what reads as "breathing" rather than a ramp. */
const L_EASE_PER_SEC = 3.2;
/** e-folds/s the coil regrows at before the flow's own rate is added. Faster,
 *  and a Breathe is over before the eye has it. */
const GROW_BASE_PER_SEC = 0.2;
/** e-folds/s it settles at once the music has dropped below its size. */
const SINK_PER_SEC = 0.4;
const LEVEL_EASE_SEC = 1;
/** The level at which the ceiling reaches L_BIG: a full mix rarely reads 1. */
const FULL_LEVEL = 1 / 1.5;
const PUSH_RISE_SEC = 0.03;
const PUSH_DECAY_PER_SEC = 8;
/** e-folds/s the bands surge outward at under a full push. */
const PUSH_SURGE_PER_SEC = 4.5;
/** e-folds that count as one stripe period of streaming: a period at the
 *  default Stripes. Fixed, so as many bands leave the centre per second
 *  whether they are wide or thin, and thin ones don't strobe. */
export const STREAM_PERIOD = 0.367;

const TWO_PI = Math.PI * 2;

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Shortest signed angular delta from a to b, in (-pi, pi] — so a reset's
 *  baseAngle lerp always turns the short way round. */
function angleDelta(a: number, b: number): number {
  let d = (b - a) % TWO_PI;
  if (d > Math.PI) d -= TWO_PI;
  if (d < -Math.PI) d += TWO_PI;
  return d;
}

/** Mulberry32 — the same small deterministic PRNG slats/ambience/storm each
 *  keep their own copy of (see slats/layout.ts's own doc comment): a seed
 *  reproduces a whole session's roll sequence, which is what makes this
 *  module's reset tests stable. */
export function createRng(seed: number): () => number {
  let s = (seed >>> 0) || 0x9e3779b9;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Ranges chosen to span the ref's silhouettes (bow-tie with no twist up to
 *  its 11 s coil at about ±1.5 — docs/scenes/coil.md): arms {2,4} (-> armsBlend 0
 *  or 1, coin-flipped); verm 0..0.55; lobeA 0.5..1; lobeB 0.25..0.7; wobble
 *  -0.3..0.3; twist 0.8..2.2 rad/e-fold either way (nearer zero, the Twist
 *  slider has nothing to scale). baseAngle is a full free spin
 *  (0..2pi) — the ranges above don't constrain it, only "a base angle"
 *  exists at all. */
export function rollShape(rng: () => number): ShapeParams {
  const roll = {
    baseAngle: rng() * TWO_PI,
    verm: rng() * 0.55,
    lobeA: 0.5 + rng() * 0.5,
    lobeB: 0.25 + rng() * 0.45,
    wobble: (rng() * 2 - 1) * 0.3,
  };
  const u = rng() * 2 - 1;
  return {
    ...roll,
    twist: (u < 0 ? -1 : 1) * (0.8 + 1.4 * Math.abs(u)),
    armsBlend: rng() < 0.5 ? 0 : 1,
  };
}

const REACH_SAMPLES = 96;

/** How far the silhouette glsl.ts draws for `s` reaches from its centre, in
 *  the shader's own units. Mirrors its lobeSdf/coilSdf: four ellipses, then
 *  the wobble on the radius. Without it one roll draws at a quarter of the
 *  size of another. */
export function shapeReach(s: ShapeParams): number {
  const arms = lerp(2, 4, s.armsBlend);
  let reach = 0;
  for (let i = 0; i < REACH_SAMPLES; i++) {
    const phi = (i / REACH_SAMPLES) * TWO_PI;
    let r = 0;
    for (let j = 0; j < 4; j++) {
      const k = j % 2 === 0 ? 1 : Math.max(s.armsBlend, 0.001);
      const a = 1 / (s.lobeA * k) ** 2;
      const b = 1 / (s.lobeB * k) ** 2;
      const ang = phi - s.baseAngle - (j * Math.PI) / 2;
      const c = Math.cos(ang);
      const n = Math.sin(ang);
      // The far crossing of a ray from the centre with an ellipse set
      // `verm` out along its own axis.
      const qa = a * c * c + b * n * n;
      const qb = a * c * s.verm;
      const disc = qb * qb - qa * (a * s.verm * s.verm - 1);
      if (disc >= 0) r = Math.max(r, (qb + Math.sqrt(disc)) / qa);
    }
    reach = Math.max(reach, r * (1 + s.wobble * Math.cos(2 * arms * phi)));
  }
  return Math.max(reach, 0.05);
}

/** The largest size the music allows at this level. */
export function sizeCeiling(level: number): number {
  return lerp(L_REST, L_BIG, clamp01(level / FULL_LEVEL));
}

function lerpShape(a: ShapeParams, b: ShapeParams, t: number): ShapeParams {
  return {
    baseAngle: a.baseAngle + angleDelta(a.baseAngle, b.baseAngle) * t,
    verm: lerp(a.verm, b.verm, t),
    lobeA: lerp(a.lobeA, b.lobeA, t),
    lobeB: lerp(a.lobeB, b.lobeB, t),
    wobble: lerp(a.wobble, b.wobble, t),
    twist: lerp(a.twist, b.twist, t),
    armsBlend: lerp(a.armsBlend, b.armsBlend, t),
  };
}

/** Smoothstep ease for the reset's L lerp and shape crossfade — 0 velocity
 *  at both ends, so the peel starts and lands soft rather than snapping. */
function smooth01(t: number): number {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
}

export function createCoilState(seed = 1): CoilState {
  const rng = createRng(seed);
  const shape = rollShape(rng);
  return {
    bands: 0,
    wound: 0,
    L: L_REST,
    Ltarget: L_REST,
    level: 0,
    push: 0,
    pushHeld: 0,
    pushAge: 10,
    pushSize: 0,
    spinDeg: 0,
    shape,
    resetting: false,
    resetElapsed: 0,
    resetFrom: shape,
    resetTo: shape,
    resetLStart: L_REST,
    rng,
  };
}

/** Advances every timer one tick. Returns a new state object (the `rng`
 *  closure itself is shared/mutated, same as any other frame-to-frame
 *  generator — only the plain numeric/shape fields are replaced). */
export function stepCoil(state: CoilState, input: CoilInputs): CoilState {
  const dt = Math.max(0, input.dt);

  const level = state.level + (clamp01(input.level) - state.level) * (1 - Math.exp(-dt / LEVEL_EASE_SEC));
  const ceiling = sizeCeiling(level);

  const pushSize = input.pushFired ? input.pushAmount : state.pushSize;
  const pushAge = input.pushFired ? 0 : state.pushAge + dt;
  const pushHeld = input.pushFired ? Math.max(state.pushHeld, input.pushAmount) : state.pushHeld * Math.exp(-dt * PUSH_DECAY_PER_SEC);
  const push = state.push + (pushHeld - state.push) * (1 - Math.exp(-dt / PUSH_RISE_SEC));

  // The paste keeps streaming through a reset: the peel shrinks the outer
  // copy, it doesn't pause the flow.
  const streamed = (input.flowRatePerSec + PUSH_SURGE_PER_SEC * push) * dt;
  const bands = state.bands + streamed / STREAM_PERIOD;
  const wound = state.wound + streamed * state.shape.twist * input.twistAmount;

  let { L, Ltarget, resetting, resetElapsed, resetFrom, resetTo, resetLStart, shape } = state;

  if (resetting) {
    resetElapsed += dt;
    const t = clamp01(resetElapsed / RESET_DURATION_SEC);
    const eased = smooth01(t);
    L = lerp(resetLStart, L_SMALL, eased);
    shape = lerpShape(resetFrom, resetTo, eased);
    if (t >= 1) {
      resetting = false;
      resetElapsed = 0;
      L = L_SMALL;
      Ltarget = L_SMALL;
      shape = resetTo;
    }
    // Breathe is ignored while a reset owns L (state header's "uninterruptible"
    // note) — input.breatheFired simply isn't read on this branch. A later
    // New-shape edge can't interrupt either, for the same reason.
  } else {
    // Growth has its own base rate on top of the flow: on the flow alone the
    // Breathe fall-backs outpace regrowth.
    if (Ltarget <= ceiling) Ltarget = Math.min(ceiling, Ltarget + (GROW_BASE_PER_SEC + input.flowRatePerSec) * dt);
    else Ltarget = Math.max(ceiling, Ltarget - SINK_PER_SEC * dt);
    // A fall-back is *to* a size below the ceiling, not *by* an amount, so
    // edges landing while the coil still regrows don't stack it down.
    if (input.breatheFired) Ltarget = Math.max(L_SMALL, Math.min(Ltarget, ceiling - input.breatheDrop));
    L += (Ltarget - L) * Math.min(1, dt * L_EASE_PER_SEC);

    if (input.newShapeFired) {
      resetting = true;
      resetElapsed = 0;
      resetLStart = L;
      resetFrom = shape;
      resetTo = rollShape(state.rng);
    }
  }

  const spinDeg = state.spinDeg + input.spinRateDegPerSec * dt;

  return {
    bands,
    wound,
    L,
    Ltarget,
    level,
    push,
    pushHeld,
    pushAge,
    pushSize,
    spinDeg,
    shape,
    resetting,
    resetElapsed,
    resetFrom,
    resetTo,
    resetLStart,
    rng: state.rng,
  };
}

// --- Palette mirror (see this file's header) --------------------------------

type RGB = readonly [number, number, number];

/** The measured k-means stripe colours and where one period changes
 *  between them (index.ts's header). `stops` are the phases u in [0,1) at
 *  which each run ends: solid red to stops[0], red->pink to stops[1],
 *  pink->white to stops[2], solid blue to stops[3], blue->lilac to
 *  stops[4], lilac->white to 1 — a sharp red edge at 0 and a sharp blue
 *  edge at stops[2]. */
export const COIL_RAMP = {
  red: [0.769, 0.176, 0.314] as RGB, // #c42d50
  pink: [0.835, 0.482, 0.584] as RGB, // #d57b95
  blue: [0.365, 0.549, 0.863] as RGB, // #5d8cdc
  lilac: [0.745, 0.729, 0.843] as RGB, // #bebad7
  white: [0.91, 0.902, 0.949] as RGB, // #e8e6f2
  stops: [0.15, 0.25, 0.5, 0.65, 0.75] as readonly [number, number, number, number, number],
};

function mix3(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  t: number,
): [number, number, number] {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

/** One stripe period: a SHARP red edge at t=0, a solid red run, a fade to white
 *  by t=0.5; the same in blue through pale lilac from t=0.5 to
 *  white by t=1 — evaluated from COIL_RAMP, the same table glsl.ts's
 *  `paletteRamp` is generated from. `t` wraps. */
export function coilPaletteRGB(t: number): [number, number, number] {
  const { red, pink, blue, lilac, white, stops } = COIL_RAMP;
  const u = t - Math.floor(t);
  if (u < stops[0]) return [...red];
  if (u < stops[1]) return mix3(red, pink, (u - stops[0]) / (stops[1] - stops[0]));
  if (u < stops[2]) return mix3(pink, white, (u - stops[1]) / (stops[2] - stops[1]));
  if (u < stops[3]) return [...blue];
  if (u < stops[4]) return mix3(blue, lilac, (u - stops[3]) / (stops[4] - stops[3]));
  return mix3(lilac, white, (u - stops[4]) / (1 - stops[4]));
}

/** Size of the offscreen ping-pong targets for a drawing buffer bw x bh at
 *  quality `scale`: ONE factor for both axes, capped so the long side stays
 *  within `maxDim`. Clamping width and height independently (the first
 *  version) changed the aspect on any canvas wider than the cap, and the
 *  blit then stretched the picture. */
export function coilTargetSize(bw: number, bh: number, scale: number, maxDim: number): { w: number; h: number } {
  const s = scale * Math.min(1, maxDim / Math.max(bw * scale, bh * scale, 1));
  return { w: Math.max(1, Math.round(bw * s)), h: Math.max(1, Math.round(bh * s)) };
}

/** How many New-shape grid pulses make one reset at each step of the slider,
 *  or 0 for never. */
export function newShapeDivisor(step: number): number {
  const n = Math.round(step);
  return n <= 0 ? 0 : 2 ** Math.max(0, 3 - n);
}
