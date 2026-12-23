// The drop population behind Oil Drops, kept pure so tests can run it under
// node: where every drop is, how big, which colour family, whether it sits
// inside another drop or carries a lens ring, and how it all moves. index.ts
// steps it once per frame and copies it into the instance buffer.
//
// Units: a width unit is the room's full width, so x runs 0..1 and y runs
// 0..aspect (height over width). A radius, a speed and a distance are all in
// width units, which is what the measurements were taken in (percent of
// frame width, docs/scenes/oildrops.md).
//
// Motion is one analytic flow, so nothing is read back from the GPU: a
// slide-turn-spread sheet (SheetState: a translation, a rotation and a
// spread about the frame's centre, each easing toward a target that is
// re-rolled every few seconds) plus eddies, the curl of a value-noise field
// with EDDY_WAVELENGTH-sized cells, so that neighbours agree about where to
// go and drops farther apart don't. Drops press against each other without
// merging: an overlapping pair is pushed apart until it overlaps by
// CONTACT_OVERLAP of the smaller radius, the smaller one giving way, and
// nothing ever joins. An inner drop (`host` >= 0) rides its host and wanders
// a little inside it. A drop that drifts out of the frame is dropped, and
// while the population is a little under its target a new one enters from the
// side the flow comes in from; far off the target (the Drops slider moved)
// drops grow in place or shrink away, so the slider acts at once. Size works
// the same way: every drop keeps its `base` radius and eases to it.
//
// A kick starts a ring (`Ring`) at the edge of one of the big drops, which
// swells. The ring runs outward and jolts each drop it passes away from its
// centre, once. A jolt is an offset on a damped spring, and only its change is
// added to the position, so drops jump apart and come back instead of slowly
// emptying the middle of the frame. A pour (`pour()`) sets a cluster of drops
// down inside the frame at size zero, grows them over GROW_SEC so the contact
// push shoves the neighbours aside, and starts a ring of its own. Poured drops
// come on top of the Drops target, so they go again: after a while, when newer
// pours need the room, or as the slider goes down.

/** The instance buffer's capacity, and so the most drops ever on screen. It is
 *  one budget: the Drops slider's top (COUNT_MIN + COUNT_SPAN) leaves room for
 *  NEST_ROOM inner drops and for what pours put down, POUR_STAY plus the ones
 *  still shrinking away. Contact compares every pair, so it stays tight. */
export const MAX_DROPS = 400;
/** Floats per instance in the buffer index.ts uploads: x, y, drawn radius,
 *  seed, family, lens flag, how freshly a ring hit it, one spare. */
export const DROP_FLOATS = 8;

/** The radius distribution, as its quantile function: (share of drops
 *  below, radius in width units) knots, interpolated in log radius, then
 *  scaled by the Size setting. The knots are the measured red-on-blue
 *  clip's (docs/scenes/oildrops.md, Measurements): its detector's floor,
 *  its median, its 90th percentile and its largest drop. A log-normal was
 *  tried first and could not hold the floor, the median and the 90th
 *  percentile at once. R_MAX keeps a pool from swallowing the frame. */
export const RADIUS_QUANTILES: ReadonlyArray<readonly [share: number, radius: number]> = [
  [0, 0.0031],
  [0.5, 0.0067],
  [0.9, 0.0447],
  [1, 0.107],
];
export const R_MIN = RADIUS_QUANTILES[0][1];
export const R_MAX = 0.17;
/** The small drops of a pour stay under this radius, and its few medium ones
 *  lie between POUR_MID_MIN and POUR_MID_MAX before Size: a pour reads as a
 *  handful of drops and not one new pool. */
const POUR_R_MAX = 0.035;
const POUR_MID_MIN = 0.04;
const POUR_MID_MAX = 0.07;
/** What a full-size pour puts down at Pour = 1, the cluster's reach and the
 *  ring it starts, against a kick's. */
const POUR_SMALL = 9;
const POUR_MID = 3;
const POUR_SPREAD = 0.14;
const POUR_RING = 1.6;
/** The most drops one pour sets down (Pour's top at a hit of size 1), the most
 *  that stay, and how long one stays: at least POUR_HOLD_SEC, and up to
 *  POUR_HOLD_SPREAD longer by its seed, so a cluster doesn't go all at once. */
const POUR_MOST = 24;
export const POUR_STAY = 48;
const POUR_HOLD_SEC = 12;
const POUR_HOLD_SPREAD = 10;
/** How long a new drop takes to grow in (GROW_BACK is the pull of the curve
 *  that takes it about 8 % past its size and back) and a surplus one to go. */
const GROW_SEC = 0.5;
const GROW_BACK = 1.5;
const LEAVE_SEC = 0.6;
/** Where a new drop's growth starts: above zero, so it has a size to touch with. */
const GROW_FROM = 0.02;
/** How fast drops take on a new Size. */
const SIZE_TAU_SEC = 0.4;

/** How far two drops may overlap, as a share of the smaller radius: the
 *  clips' touching drops press into each other by about a tenth. */
export const CONTACT_OVERLAP = 0.1;
/** Contact is undone on positions, not velocities: CONTACT_PASSES relaxation
 *  passes a frame, each taking CONTACT_RELAX of the remaining overlap out,
 *  and no drop moved more than CONTACT_MAX_STEP a frame, so a pour shoves
 *  its neighbours aside rather than firing them across the frame. A velocity
 *  push was tried first: its resting overlap grew with the flow and shrank
 *  with the radius, so beads sat deep inside pools. */
const CONTACT_PASSES = 3;
const CONTACT_RELAX = 0.7;
const CONTACT_MAX_STEP = 0.012;

/** The flow: drift at Drift = 1 in width units per second, how much a full
 *  loudness reading multiplies it by, and the sheet's shape. The quiet clip's
 *  drops moved about a quarter of a percent of the width per second and the
 *  sweeping clip's about four, which is Drift at its default in silence and
 *  at full loudness. */
export const DRIFT_SPEED = 0.01;
const RUSH_GAIN = 12;
/** Rotation and spread of the sheet, relative to its translation. */
const SHEET_TURN = 0.6;
const SHEET_SPREAD = 0.3;
/** How often the sheet is given a new target and how long it takes to get
 *  there: the clips' slide-turn-spread fit changed over a few seconds. */
const SHEET_RETARGET_SEC = 4;
const SHEET_TAU_SEC = 2.5;
/** The eddies: the noise cells' size (neighbours agreed to 10–20 % of the
 *  width apart, then stopped), their speed relative to the drift, and how
 *  fast the eddy pattern itself moves on. */
const EDDY_WAVELENGTH = 0.16;
const EDDY_SPEED = 1.8;
const EDDY_DRIFT = 0.4;
/** Value noise's curl needs a gain to come out at about the drift speed:
 *  measured on the noise below (tests/oildrops.test.ts checks the ratio). */
const EDDY_GAIN = 1.2;
const EDDY_H = 0.004;

/** A ring: how far it runs from the drop it starts at (width units), how
 *  quickly it gets there, how long it lives, and how its jolt fades with
 *  distance. It bursts out and slows down: at an even pace the drops across
 *  the frame were hit one after another until the next kick, and no moment
 *  stood out. */
export const RING_COUNT = 4;
const RING_RUN = 0.65;
const RING_TAU_SEC = 0.14;
const RING_SEC = 0.75;
const RING_REACH = 0.45;
/** The jolt: the speed a ring of strength 1 gives a drop, and the spring that
 *  brings it back. An impulse peaks at about 0.045 of its speed on this
 *  spring, some 0.12 s after the hit. JOLT_MAX_SPEED keeps rings that arrive
 *  together from firing beads across the frame. */
const JOLT_SPEED = 2.3;
const JOLT_MAX_SPEED = 3;
const JOLT_STIFF = 9;
const JOLT_DAMP = 0.85;
/** The strongest a ring gets in the paint. The shader shifts the paint by up to
 *  0.02 of this inside a band 0.022 wide: above about 1.28 the paint folds over
 *  itself and its veins show twice. */
export const RING_PAINT_MAX = 1.25;
/** How it depends on the drop's size (a drop of SHOVE_REF_R moves as given;
 *  bigger drops less, down to the floor). */
const SHOVE_REF_R = 0.01;
const SHOVE_SIZE_POW = 0.4;
const SHOVE_MIN = 0.5;
const SHOVE_MAX = 1.8;
/** How far the drop a kick starts at swells and how fast that and the light a
 *  passing ring leaves on a rim fade. */
const SWELL = 0.14;
const SWELL_SEC = 0.35;
const HIT_SEC = 0.25;
/** A kick starts at one of this many biggest drops, inside this share of the
 *  frame's middle. */
const SOURCE_PICKS = 6;
const SOURCE_MIDDLE = 0.7;

/** Inner drops: how big a host has to be, how often one carries an inner
 *  drop, the inner radius as a share of the host's, and how fast the inner
 *  drop wanders inside. A quarter to a fifth of the clips' big drops held
 *  one. */
const NEST_MIN_R = 0.0125;
const NEST_PROB = 0.3;
const NEST_RATIO_MIN = 0.32;
const NEST_RATIO_MAX = 0.55;
const NEST_WANDER = 0.08;
/** The gap an inner drop keeps from its host's edge, in host radii, and how
 *  much of a jolt it lags behind. */
const NEST_GAP = 0.08;
const NEST_SLOSH = 0.6;
/** The most inner drops there are (MAX_DROPS). */
export const NEST_ROOM = 44;
/** The lens ring: a clear ring around about a quarter of the drops at least
 *  LENS_MIN_R wide. */
const LENS_MIN_R = 0.025;
const LENS_PROB = 0.25;

/** How far past the frame a drop may go before it is dropped, and how far
 *  outside a new one enters. */
const EXIT_MARGIN = 0.03;
const ENTRY_MARGIN = 0.01;
const PLACE_TRIES = 24;
/** Missing more drops than this, the frame is filled from inside, up to
 *  FILL_PER_FRAME a frame, instead of waiting for drops to drift in. */
const FEW_MISSING = 4;
const FILL_PER_FRAME = 3;
/** The Drops setting to a population: COUNT_MIN at 0, COUNT_MIN + COUNT_SPAN
 *  at 1, bowed so the default lands near the quiet clip's eighty. */
export const COUNT_MIN = 16;
export const COUNT_SPAN = 284;

/** Longest frame step that still counts as motion: a hidden tab hands in
 *  seconds of dt, and the drops should resume, not fly. */
const MAX_STEP_SEC = 0.1;

/** Colour families, by index: the shader's per-family shading table
 *  (glsl.ts's FAMILY_SHADING) and colours are in this order. */
export const FAMILY_RED = 0;
export const FAMILY_MAGENTA = 1;
export const FAMILY_ORANGE = 2;
export const FAMILY_PINK = 3;
export const FAMILY_YELLOW = 4;
export const FAMILY_PURPLE = 5;
export const FAMILY_COUNT = 6;
/** Per Paint option (card.ts's PAINTS), the families and their shares. */
const FAMILY_MIX: ReadonlyArray<ReadonlyArray<readonly [family: number, share: number]>> = [
  [
    [FAMILY_RED, 0.75],
    [FAMILY_MAGENTA, 0.15],
    [FAMILY_ORANGE, 0.1],
  ],
  [
    [FAMILY_PINK, 0.45],
    [FAMILY_ORANGE, 0.25],
    [FAMILY_YELLOW, 0.15],
    [FAMILY_PURPLE, 0.15],
  ],
  [
    [FAMILY_RED, 0.75],
    [FAMILY_MAGENTA, 0.15],
    [FAMILY_ORANGE, 0.1],
  ],
];

interface Drop {
  x: number;
  y: number;
  /** The radius now, the one it was dealt before Size, and its own cap. An
   *  inner drop's `base` is its share of the host's radius. What is drawn and
   *  what touches is bodyRadius(). */
  r: number;
  base: number;
  rMax: number;
  /** 0 to 1 while it grows in; a leaving drop runs it from 1 back to 0. */
  grow: number;
  leaving: boolean;
  /** The share of `r` it had when it started to leave: it may still have been
   *  growing, and shrinks from there. */
  leftAt: number;
  /** Set down by a pour: not counted against the Drops target, or the
   *  population would shrink back at once. */
  poured: boolean;
  ageSec: number;
  seed: number;
  family: number;
  lens: number;
  /** Index of the drop this one sits inside, or -1. */
  host: number;
  /** Offset from the host's centre, for an inner drop. */
  ox: number;
  oy: number;
  vx: number;
  vy: number;
  /** The jolt: an offset on a spring (already part of x and y) and its speed. */
  jx: number;
  jy: number;
  jvx: number;
  jvy: number;
  /** Fading from a kick that started here, and from a ring that passed. */
  swell: number;
  hit: number;
}

interface Ring {
  x: number;
  y: number;
  /** Where it started, from the centre. */
  r0: number;
  ageSec: number;
  strength: number;
  /** The drops it has jolted, and the one it started at: a bead can outrun
   *  the front and would be hit again. */
  done: Set<Drop>;
}

interface SheetState {
  tx: number;
  ty: number;
  turn: number;
  spread: number;
  /** Where each is heading, and the time left until a new target. */
  ttx: number;
  tty: number;
  tturn: number;
  tspread: number;
  untilSec: number;
}

/** What one step of the population needs from the scene. */
export interface StepParams {
  /** Height over width of the room. */
  aspect: number;
  /** The population to hold, before any pour. */
  count: number;
  /** The Size setting. */
  size: number;
  /** Which Paint option is on. */
  paint: number;
  /** The drift speed this frame, width units per second (driftSpeed()). */
  speed: number;
  /** A kick's jolt this frame, 0 for none, else its size times the Shove
   *  setting. */
  shove: number;
  /** A pour this frame, 0 for none, else its size times the Pour setting. */
  pour: number;
}

export interface DropSim {
  readonly drops: Drop[];
  readonly sheet: SheetState;
  readonly rings: Ring[];
  /** The drop the last kick started at, so the next one starts elsewhere. */
  lastSource: Drop | null;
  /** How far the paint has slid, in width units: index.ts wraps it per
   *  octave for the paint shader. */
  paintX: number;
  paintY: number;
  /** Where the eddy pattern has moved on to, in noise cells. */
  eddyPhase: number;
  /** The Paint option the families were last dealt for. */
  paintMode: number;
  /** Everything random comes from the seed and a count of what it is for, one
   *  stream per drop born, kick or pour. With one stream for all, a slider
   *  moved a hair changed how many numbers were drawn before the next drop,
   *  and dealt the whole frame anew. */
  readonly seed: number;
  births: number;
  events: number;
  readonly sheetRng: () => number;
  readonly wanderRng: () => number;
}

/** `x` up to `knee`, then easing toward `top`, with no kink where it starts. */
export function easeOver(x: number, knee: number, top: number): number {
  return x <= knee ? x : knee + (top - knee) * (1 - Math.exp((knee - x) / (top - knee)));
}

/** The drift speed this frame: Drift, lifted by its wire's reading, so with
 *  nothing plugged in (reading 0) the slider alone sets the pace. Past a full
 *  reading it eases off below twice that lift. */
export function driftSpeed(drift: number, reading: number): number {
  return DRIFT_SPEED * Math.max(0, drift) * (1 + RUSH_GAIN * easeOver(Math.max(0, reading), 1, 2));
}

/** The Drops setting to a population. */
export function dropCount(drops: number): number {
  const d = Math.min(1, Math.max(0, drops));
  return Math.round(COUNT_MIN + COUNT_SPAN * d * d);
}

/** mulberry32: a small seeded generator, so a test can replay a run. */
export function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gauss(rng: () => number): number {
  const u = Math.max(rng(), 1e-12);
  const v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** The radius at a share `u` (0..1) of the distribution, before Size. */
export function radiusAtShare(u: number): number {
  const q = RADIUS_QUANTILES;
  const x = Math.min(1, Math.max(0, u));
  for (let i = 1; i < q.length; i++) {
    if (x <= q[i][0]) {
      const t = (x - q[i - 1][0]) / (q[i][0] - q[i - 1][0]);
      return Math.exp(Math.log(q[i - 1][1]) + t * (Math.log(q[i][1]) - Math.log(q[i - 1][1])));
    }
  }
  return q[q.length - 1][1];
}

/** A dealt radius at a Size, clamped. */
export function sizedRadius(base: number, size: number, rMax = R_MAX): number {
  return Math.min(rMax, Math.max(R_MIN, base * size));
}

/** The radius a drop is drawn and touches with. */
export function bodyRadius(d: Pick<Drop, "r" | "grow" | "leaving" | "leftAt" | "swell">): number {
  return d.r * grownShare(d) * (1 + SWELL * d.swell);
}

function grownShare(d: Pick<Drop, "grow" | "leaving" | "leftAt">): number {
  if (d.leaving) return d.leftAt * d.grow * d.grow * (3 - 2 * d.grow);
  const u = d.grow - 1;
  return 1 + (GROW_BACK + 1) * u * u * u + GROW_BACK * u * u;
}

/** Starts a drop shrinking away from the size it has now. */
function leave(d: Drop): void {
  if (d.leaving) return;
  d.leftAt = grownShare(d);
  d.leaving = true;
  d.grow = 1;
}

/** A family for a drop under a Paint option, by the option's shares. */
function dealFamily(rng: () => number, paint: number): number {
  const mix = FAMILY_MIX[Math.min(FAMILY_MIX.length - 1, Math.max(0, Math.round(paint)))];
  let u = rng();
  for (const [family, share] of mix) {
    u -= share;
    if (u <= 0) return family;
  }
  return mix[mix.length - 1][0];
}

// A small integer hash and the value noise the eddies are the curl of. In
// JS, not GLSL, so the drops and the paint share nothing but the sheet; the
// eddies only ever move drops.
function hash2(ix: number, iy: number): number {
  let h = (ix * 374761393 + iy * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Value noise in [0, 1] with a smooth interpolant. */
function valueNoise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

/** The eddy field's stream function at a point. */
function stream(x: number, y: number, phase: number): number {
  const f = 1 / EDDY_WAVELENGTH;
  return valueNoise(x * f + phase, y * f + 17.3 + 0.7 * phase) + 0.5 * valueNoise(x * f * 2.1 + 41.7 - phase, y * f * 2.1 + 0.5 * phase);
}

/** The eddies' velocity at a point for a unit drift speed: the curl of the
 *  stream function, scaled. */
export function eddyVelocity(x: number, y: number, phase: number, out: [number, number]): [number, number] {
  const h = EDDY_H;
  const dx = (stream(x + h, y, phase) - stream(x - h, y, phase)) / (2 * h);
  const dy = (stream(x, y + h, phase) - stream(x, y - h, phase)) / (2 * h);
  out[0] = dy * EDDY_GAIN * EDDY_WAVELENGTH;
  out[1] = -dx * EDDY_GAIN * EDDY_WAVELENGTH;
  return out;
}

/** The sheet's velocity at a point, for a unit drift speed. */
function sheetVelocity(sheet: SheetState, x: number, y: number, aspect: number, out: [number, number]): [number, number] {
  const px = x - 0.5;
  const py = y - 0.5 * aspect;
  out[0] = sheet.tx + sheet.turn * -py + sheet.spread * px;
  out[1] = sheet.ty + sheet.turn * px + sheet.spread * py;
  return out;
}

function retargetSheet(sheet: SheetState, rng: () => number): void {
  const a = rng() * 2 * Math.PI;
  const m = 0.6 + 0.8 * rng();
  sheet.ttx = Math.cos(a) * m;
  sheet.tty = Math.sin(a) * m;
  sheet.tturn = (rng() * 2 - 1) * SHEET_TURN;
  sheet.tspread = (rng() * 2 - 1) * SHEET_SPREAD;
  sheet.untilSec = SHEET_RETARGET_SEC * (0.6 + 0.8 * rng());
}

/** One step of the sheet's easing toward its target, re-rolled when due. */
function advanceSheet(sheet: SheetState, dtSec: number, rng: () => number): void {
  sheet.untilSec -= dtSec;
  if (sheet.untilSec <= 0) retargetSheet(sheet, rng);
  const k = 1 - Math.exp(-dtSec / SHEET_TAU_SEC);
  sheet.tx += (sheet.ttx - sheet.tx) * k;
  sheet.ty += (sheet.tty - sheet.ty) * k;
  sheet.turn += (sheet.tturn - sheet.turn) * k;
  sheet.spread += (sheet.tspread - sheet.spread) * k;
}

export function createDropSim(seed = (Math.random() * 4294967296) >>> 0): DropSim {
  const sheetRng = createRng(seed);
  const sheet: SheetState = { tx: 0, ty: 0, turn: 0, spread: 0, ttx: 0, tty: 0, tturn: 0, tspread: 0, untilSec: 0 };
  retargetSheet(sheet, sheetRng);
  sheet.tx = sheet.ttx;
  sheet.ty = sheet.tty;
  sheet.turn = sheet.tturn;
  sheet.spread = sheet.tspread;
  return { drops: [], sheet, rings: [], lastSource: null, paintX: 0, paintY: 0, eddyPhase: sheetRng() * 100, paintMode: -1, seed, births: 0, events: 0, sheetRng, wanderRng: createRng(seed ^ 0x5bd1e995) };
}

const birthRng = (sim: DropSim): (() => number) => createRng(sim.seed + Math.imul(++sim.births, 0x9e3779b1));
const eventRng = (sim: DropSim): (() => number) => createRng(~sim.seed + Math.imul(++sim.events, 0x9e3779b1));

/** Whether a drop of radius r at (x, y) would press into any free drop more
 *  than contact allows. Inner drops are skipped: they sit inside a host
 *  this test already covers. */
function crowded(sim: DropSim, x: number, y: number, r: number): boolean {
  for (const d of sim.drops) {
    if (d.host >= 0) continue;
    const rr = bodyRadius(d);
    const allowed = r + rr - CONTACT_OVERLAP * Math.min(r, rr);
    const dx = d.x - x;
    const dy = d.y - y;
    if (dx * dx + dy * dy < allowed * allowed) return true;
  }
  return false;
}

function makeDrop(rng: () => number, x: number, y: number, r: number, paint: number, grow: number): Drop {
  return {
    x,
    y,
    r,
    base: r,
    rMax: R_MAX,
    grow,
    leaving: false,
    leftAt: 1,
    poured: false,
    ageSec: 0,
    seed: rng(),
    family: dealFamily(rng, paint),
    lens: rng() < LENS_PROB && r >= LENS_MIN_R ? 1 : 0,
    host: -1,
    ox: 0,
    oy: 0,
    vx: 0,
    vy: 0,
    jx: 0,
    jy: 0,
    jvx: 0,
    jvy: 0,
    swell: 0,
    hit: 0,
  };
}

const innerCount = (sim: DropSim): number => sim.drops.reduce((n, d) => n + (d.host >= 0 ? 1 : 0), 0);

/** Adds a drop, and with luck an inner drop inside it; returns it, or null
 *  when the buffer is full. `base` is its radius before Size. */
function addDrop(sim: DropSim, rng: () => number, x: number, y: number, base: number, p: StepParams, grow = 1, rMax = R_MAX): Drop | null {
  if (sim.drops.length >= MAX_DROPS) return null;
  const r = sizedRadius(base, p.size, rMax);
  const host = makeDrop(rng, x, y, r, p.paint, grow);
  host.base = base;
  host.rMax = rMax;
  sim.drops.push(host);
  // A ring that has gone by already doesn't jolt what appears behind it.
  for (const ring of sim.rings) if (nearSide(ring, host) < ringRadius(ring)) ring.done.add(host);
  if (r >= NEST_MIN_R && rng() < NEST_PROB && sim.drops.length < MAX_DROPS && innerCount(sim) < NEST_ROOM) {
    const ratio = NEST_RATIO_MIN + (NEST_RATIO_MAX - NEST_RATIO_MIN) * rng();
    const reach = r * (1 - ratio - NEST_GAP);
    const a = rng() * 2 * Math.PI;
    const m = Math.sqrt(rng()) * Math.max(0, reach);
    const inner = makeDrop(rng, x + Math.cos(a) * m, y + Math.sin(a) * m, r * ratio, p.paint, grow);
    inner.base = ratio;
    inner.host = sim.drops.length - 1;
    inner.ox = Math.cos(a) * m;
    inner.oy = Math.sin(a) * m;
    inner.lens = 0;
    sim.drops.push(inner);
  }
  return host;
}

/** A spot inside the frame where a drop of radius r fits, or null. */
function freeSpot(sim: DropSim, rng: () => number, r: number, aspect: number): [number, number] | null {
  for (let t = 0; t < PLACE_TRIES; t++) {
    const x = rng();
    const y = rng() * aspect;
    if (!crowded(sim, x, y, r)) return [x, y];
  }
  return null;
}

/** Fills the empty frame, biggest first so they pack. Every sampled radius is
 *  placed, inner drops on top: stopping at the count would leave the small
 *  tail of the distribution out and the frame half covered. */
function fillFrame(sim: DropSim, p: StepParams): void {
  const all: Array<[base: number, rng: () => number]> = [];
  for (let i = 0; i < Math.min(MAX_DROPS, p.count); i++) {
    const rng = birthRng(sim);
    all.push([radiusAtShare(rng()), rng]);
  }
  all.sort((a, b) => b[0] - a[0]);
  for (const [base, rng] of all) {
    const at = freeSpot(sim, rng, sizedRadius(base, p.size), p.aspect);
    if (at) addDrop(sim, rng, at[0], at[1], base, p);
  }
}

const scratch: [number, number] = [0, 0];

/** The whole flow at a point, in width units per second. */
function flowVelocity(sim: DropSim, x: number, y: number, p: StepParams, out: [number, number]): [number, number] {
  sheetVelocity(sim.sheet, x, y, p.aspect, out);
  const sx = out[0];
  const sy = out[1];
  eddyVelocity(x, y, sim.eddyPhase, out);
  out[0] = p.speed * (sx + EDDY_SPEED * out[0]);
  out[1] = p.speed * (sy + EDDY_SPEED * out[1]);
  return out;
}

/** Puts one new drop just outside the frame on a side the flow comes in
 *  from; returns whether it managed to. */
function enterDrop(sim: DropSim, p: StepParams): boolean {
  const rng = birthRng(sim);
  const base = radiusAtShare(rng());
  const r = sizedRadius(base, p.size);
  const a = p.aspect;
  // Inflow at each side's midpoint: left, right, bottom, top.
  const sides: Array<[number, number, number]> = [];
  const mids: Array<[number, number]> = [
    [0, a / 2],
    [1, a / 2],
    [0.5, 0],
    [0.5, a],
  ];
  const normals: Array<[number, number]> = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  let total = 0;
  for (let s = 0; s < 4; s++) {
    flowVelocity(sim, mids[s][0], mids[s][1], p, scratch);
    const inflow = Math.max(0, scratch[0] * normals[s][0] + scratch[1] * normals[s][1]) + 1e-6;
    total += inflow;
    sides.push([s, inflow, total]);
  }
  for (let t = 0; t < PLACE_TRIES; t++) {
    const u = rng() * total;
    let side = 3;
    for (const [s, , cum] of sides) {
      if (u <= cum) {
        side = s;
        break;
      }
    }
    const along = rng();
    const off = r + ENTRY_MARGIN;
    const x = side === 0 ? -off : side === 1 ? 1 + off : along;
    const y = side === 2 ? -off : side === 3 ? a + off : along * a;
    if (!crowded(sim, x, y, r)) {
      addDrop(sim, rng, x, y, base, p);
      return true;
    }
  }
  return false;
}

/** Holds the population at the Drops target, and lets poured drops go when
 *  their time is up. */
function holdCount(sim: DropSim, p: StepParams): void {
  for (const d of sim.drops) if (d.poured && d.ageSec > POUR_HOLD_SEC + POUR_HOLD_SPREAD * d.seed) leave(d);
  const staying = sim.drops.filter((d) => d.host < 0 && !d.poured && !d.leaving);
  const missing = Math.min(MAX_DROPS, p.count) - staying.length;
  // By seed, so the same drops go whichever way the slider got there.
  if (missing < 0) {
    for (const d of staying.sort((a, b) => a.seed - b.seed).slice(0, -missing)) leave(d);
    // The slider went down: as many poured drops go with them.
    retirePoured(sim, -missing);
  }
  if (missing <= 0 || sim.drops.length >= MAX_DROPS) return;
  if (missing > FEW_MISSING) {
    let added = 0;
    for (let i = 0; i < FILL_PER_FRAME; i++) {
      const rng = birthRng(sim);
      const base = radiusAtShare(rng());
      const at = freeSpot(sim, rng, sizedRadius(base, p.size), p.aspect);
      if (at && addDrop(sim, rng, at[0], at[1], base, p, GROW_FROM)) added++;
    }
    if (added > 0) return;
  }
  enterDrop(sim, p);
}

/** Lets the `n` poured drops go that have been there longest. */
function retirePoured(sim: DropSim, n: number): void {
  const poured = sim.drops.filter((d) => d.poured && !d.leaving).sort((a, b) => b.ageSec - a.ageSec);
  for (const d of poured.slice(0, Math.max(0, n))) leave(d);
}

function startRing(sim: DropSim, x: number, y: number, r0: number, strength: number, source?: Drop): Ring {
  if (sim.rings.length >= RING_COUNT) sim.rings.shift();
  const ring: Ring = { x, y, r0, ageSec: 0, strength, done: new Set(source ? [source] : []) };
  sim.rings.push(ring);
  return ring;
}

/** Starts a kick's ring at one of the big drops near the middle. */
function kick(sim: DropSim, strength: number, aspect: number): void {
  const lo = (1 - SOURCE_MIDDLE) / 2;
  const inMiddle = (d: Drop) => d.x > lo && d.x < 1 - lo && d.y > lo * aspect && d.y < (1 - lo) * aspect;
  const picks = sim.drops
    .filter((d) => d.host < 0 && !d.leaving && d !== sim.lastSource && inMiddle(d))
    .sort((a, b) => b.r - a.r)
    .slice(0, SOURCE_PICKS);
  const source = picks[Math.floor(eventRng(sim)() * picks.length)];
  if (!source) {
    startRing(sim, 0.5, aspect / 2, 0, strength);
    return;
  }
  sim.lastSource = source;
  source.swell = Math.max(source.swell, Math.min(1.5, strength));
  source.hit = 1;
  startRing(sim, source.x, source.y, source.r, strength, source);
}

/** Where a ring's front is. */
const ringRadius = (ring: Ring): number => ring.r0 + RING_RUN * (1 - Math.exp(-ring.ageSec / RING_TAU_SEC));

/** How far a ring runs before it meets a drop: to its near side, so a big one
 *  doesn't wait. */
const nearSide = (ring: Ring, d: Drop): number => Math.max(0, Math.hypot(d.x - ring.x, d.y - ring.y) - d.r);

/** Moves the rings on and jolts the drops their fronts passed. */
function advanceRings(sim: DropSim, dt: number): void {
  for (const ring of sim.rings) {
    ring.ageSec += dt;
    const front = ringRadius(ring);
    for (const d of sim.drops) {
      if (d.host >= 0 || ring.done.has(d)) continue;
      const dx = d.x - ring.x;
      const dy = d.y - ring.y;
      const dist = Math.hypot(dx, dy);
      const meets = nearSide(ring, d);
      if (dist < 1e-5 || meets >= front) continue;
      ring.done.add(d);
      const push = ring.strength * Math.exp(-meets / RING_REACH);
      const v = JOLT_SPEED * push * shoveFactor(d.r);
      d.jvx += (dx / dist) * v;
      d.jvy += (dy / dist) * v;
      const over = Math.hypot(d.jvx, d.jvy) / JOLT_MAX_SPEED;
      if (over > 1) {
        d.jvx /= over;
        d.jvy /= over;
      }
      d.hit = Math.min(1, Math.max(d.hit, push));
    }
  }
  while (sim.rings.length && sim.rings[0].ageSec > RING_SEC) sim.rings.shift();
}

/** Each ring as the paint shader wants it: x, y, radius, strength left, which
 *  is at most RING_PAINT_MAX. */
export function packRings(sim: DropSim, out: Float32Array): void {
  out.fill(0);
  sim.rings.forEach((ring, i) => {
    const left = Math.max(0, 1 - ring.ageSec / RING_SEC);
    out.set([ring.x, ring.y, ringRadius(ring), easeOver(ring.strength, 1, RING_PAINT_MAX) * left], i * 4);
  });
}

/** Sets a cluster down around a random spot inside the frame, at size zero:
 *  a few medium drops among small ones, and a ring that makes room. */
function pour(sim: DropSim, amount: number, p: StepParams): void {
  const rng = eventRng(sim);
  const cx = 0.2 + 0.6 * rng();
  const cy = (0.2 + 0.6 * rng()) * p.aspect;
  const most = Math.min(amount, POUR_MOST / (POUR_MID + POUR_SMALL));
  const mid = Math.max(1, Math.round(POUR_MID * most));
  const small = Math.max(1, Math.round(POUR_SMALL * most));
  const staying = sim.drops.filter((d) => d.poured && !d.leaving).length;
  retirePoured(sim, staying + mid + small - POUR_STAY);
  const ring = startRing(sim, cx, cy, 0, POUR_RING * Math.min(1, amount));
  for (let i = 0; i < mid + small; i++) {
    const isMid = i < mid;
    const base = isMid ? POUR_MID_MIN + (POUR_MID_MAX - POUR_MID_MIN) * rng() : radiusAtShare(rng());
    const a = rng() * 2 * Math.PI;
    const m = Math.sqrt(rng()) * POUR_SPREAD;
    const d = addDrop(sim, rng, cx + Math.cos(a) * m, cy + Math.sin(a) * m, base, p, GROW_FROM, isMid ? R_MAX : POUR_R_MAX);
    if (!d) return;
    d.poured = true;
    ring.done.add(d);
  }
}

/** Deals every drop a new family for the Paint option in force. */
function redeal(sim: DropSim, paint: number): void {
  const rng = eventRng(sim);
  for (const d of sim.drops) d.family = dealFamily(rng, paint);
  sim.paintMode = paint;
}

/** Removes the drops that have left the frame or shrunk away, and the inner
 *  drops of any host removed, keeping every `host` index right. A jolt alone
 *  never takes a drop out: it is coming back. */
function cull(sim: DropSim, aspect: number): void {
  const drops = sim.drops;
  const keep = new Array<boolean>(drops.length);
  for (let i = 0; i < drops.length; i++) {
    const d = drops[i];
    const m = bodyRadius(d) + EXIT_MARGIN;
    const x = d.x - d.jx;
    const y = d.y - d.jy;
    keep[i] = d.host < 0 && !(d.leaving && d.grow <= 0) && x > -m && x < 1 + m && y > -m && y < aspect + m;
  }
  for (let i = 0; i < drops.length; i++) {
    const d = drops[i];
    if (d.host >= 0) keep[i] = keep[d.host];
  }
  const remap = new Int32Array(drops.length);
  let n = 0;
  for (let i = 0; i < drops.length; i++) remap[i] = keep[i] ? n++ : -1;
  if (n === drops.length) return;
  const next: Drop[] = [];
  for (let i = 0; i < drops.length; i++) {
    if (!keep[i]) continue;
    const d = drops[i];
    if (d.host >= 0) d.host = remap[d.host];
    next.push(d);
  }
  drops.length = 0;
  for (const d of next) drops.push(d);
}

/** How much a drop of radius r takes of a jolt. */
export function shoveFactor(r: number): number {
  return Math.min(SHOVE_MAX, Math.max(SHOVE_MIN, (SHOVE_REF_R / Math.max(r, 1e-6)) ** SHOVE_SIZE_POW));
}

/** One frame of the population. */
export function stepDrops(sim: DropSim, dtSec: number, p: StepParams): void {
  const dt = Math.min(Math.max(0, dtSec), MAX_STEP_SEC);
  const drops = sim.drops;
  if (sim.paintMode !== p.paint) redeal(sim, p.paint);

  advanceSheet(sim.sheet, dt, sim.sheetRng);
  sim.eddyPhase += dt * p.speed * EDDY_DRIFT / EDDY_WAVELENGTH;
  sim.paintX += dt * p.speed * sim.sheet.tx;
  sim.paintY += dt * p.speed * sim.sheet.ty;

  if (p.shove > 0) kick(sim, p.shove, p.aspect);
  if (p.pour > 0) pour(sim, p.pour, p);
  advanceRings(sim, dt);

  const sizing = 1 - Math.exp(-dt / SIZE_TAU_SEC);
  const swellFade = Math.exp((-3 * dt) / SWELL_SEC);
  const hitFade = Math.exp((-3 * dt) / HIT_SEC);
  for (const d of drops) {
    d.swell *= swellFade;
    d.hit *= hitFade;
    d.ageSec += dt;
    if (d.leaving) d.grow = Math.max(0, d.grow - dt / LEAVE_SEC);
    else if (d.grow < 1) d.grow = Math.min(1, d.grow + dt / GROW_SEC);
    if (d.host >= 0) continue;
    d.r += (sizedRadius(d.base, p.size, d.rMax) - d.r) * sizing;
    flowVelocity(sim, d.x, d.y, p, scratch);
    d.vx = scratch[0];
    d.vy = scratch[1];
    // The spring is integrated speed first, which stays stable at the longest step.
    d.jvx -= (JOLT_STIFF * JOLT_STIFF * d.jx + 2 * JOLT_DAMP * JOLT_STIFF * d.jvx) * dt;
    d.jvy -= (JOLT_STIFF * JOLT_STIFF * d.jy + 2 * JOLT_DAMP * JOLT_STIFF * d.jvy) * dt;
    d.jx += d.jvx * dt;
    d.jy += d.jvy * dt;
    d.x += (d.vx + d.jvx) * dt;
    d.y += (d.vy + d.jvy) * dt;
  }

  // Contact: overlapping pairs are moved apart, the smaller drop giving way.
  for (let pass = 0; pass < CONTACT_PASSES; pass++) {
    for (let i = 0; i < drops.length; i++) {
      const a = drops[i];
      if (a.host >= 0) continue;
      const ra = bodyRadius(a);
      for (let j = i + 1; j < drops.length; j++) {
        const b = drops[j];
        if (b.host >= 0) continue;
        const rb = bodyRadius(b);
        const allowed = ra + rb - CONTACT_OVERLAP * Math.min(ra, rb);
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        const d2 = dx * dx + dy * dy;
        if (d2 >= allowed * allowed) continue;
        let dist = Math.sqrt(d2);
        if (dist < 1e-6) {
          dx = 1;
          dy = 0;
          dist = 1;
        }
        const move = Math.min(CONTACT_MAX_STEP, (allowed - dist) * CONTACT_RELAX);
        const ma = ra * ra;
        const mb = rb * rb;
        const wa = mb / (ma + mb);
        const nx = dx / dist;
        const ny = dy / dist;
        a.x -= nx * move * wa;
        a.y -= ny * move * wa;
        b.x += nx * move * (1 - wa);
        b.y += ny * move * (1 - wa);
      }
    }
  }

  // Inner drops ride their host and wander a little inside it, lagging behind
  // when it is jolted.
  for (const d of drops) {
    if (d.host < 0) continue;
    const h = drops[d.host];
    const was = d.r;
    d.r = d.base * h.r;
    d.leaving = h.leaving;
    d.leftAt = h.leftAt;
    d.grow = h.grow;
    d.swell = h.swell;
    d.hit = h.hit;
    const scale = d.r / was;
    d.ox = d.ox * scale + (gauss(sim.wanderRng) * NEST_WANDER * h.r * Math.sqrt(dt) * 10 - h.jvx * NEST_SLOSH) * dt;
    d.oy = d.oy * scale + (gauss(sim.wanderRng) * NEST_WANDER * h.r * Math.sqrt(dt) * 10 - h.jvy * NEST_SLOSH) * dt;
    const reach = Math.max(0, 1 - d.base - NEST_GAP) * bodyRadius(h);
    const m = Math.hypot(d.ox, d.oy);
    if (m > reach) {
      d.ox *= reach / m;
      d.oy *= reach / m;
    }
    d.x = h.x + d.ox;
    d.y = h.y + d.oy;
    d.vx = h.vx;
    d.vy = h.vy;
  }

  cull(sim, p.aspect);
  if (drops.length === 0) fillFrame(sim, p);
  else holdCount(sim, p);
}

/** Writes the population into `out` in drawing order (biggest first, so a
 *  host is under its inner drop) and returns how many instances to draw. */
export function packDrops(sim: DropSim, out: Float32Array, order: number[]): number {
  const drops = sim.drops;
  order.length = 0;
  for (let i = 0; i < drops.length; i++) order.push(i);
  order.sort((i, j) => bodyRadius(drops[j]) - bodyRadius(drops[i]));
  let n = 0;
  for (const i of order) {
    const d = drops[i];
    const o = n * DROP_FLOATS;
    if (o + DROP_FLOATS > out.length) break;
    out[o] = d.x;
    out[o + 1] = d.y;
    out[o + 2] = bodyRadius(d);
    out[o + 3] = d.seed;
    out[o + 4] = d.family;
    out[o + 5] = d.lens;
    out[o + 6] = d.hit;
    out[o + 7] = 0;
    n++;
  }
  return n;
}
