import { NUM_BANDS } from "../../audio/types.ts";
import { createProgram, createFullscreenQuad, drawFullscreenQuad, type GLProgram } from "../gl.ts";
import type { SceneSetting } from "../sceneSettings.ts";
import { resolveSceneSetting } from "../autoTune.ts";
import { createScaledPhase } from "../flowClock.ts";
import type { Scene, SceneContext } from "../scene.ts";
import { SONG_EDGE_MIN_DIMMER } from "../animClock.ts";
import { levelOf } from "../signals.ts";
import { COMMON_UNIFORMS_GLSL, DRIVE_GLSL, ROOM_UV_GLSL, SAMPLE_BANDS_GLSL, settingUniformName, uploadCommonUniforms } from "../sceneCommon.ts";
import { PASSTHROUGH_DRIVES } from "../drives.ts";
import { card, SETTINGS } from "./ambience.card.ts";

// Ambience: an homage to the visualizers that shipped with the old Windows
// Media Player. One great sheet of fine dots rolls like a sea at night, dark
// and cool in the troughs and hot at the crests, with a faint light behind
// its far edge; a kick sends a thin ring of light and lift out across it.
// The lattice is really a set of dots free to take any *formation*: one dot,
// a line, the sheet, a tube, a cube, a tesseract. Every transition is a leg
// on that dimensional ladder (see FORM and JOURNEYS), so the sheet arrives
// from and leaves through a line or a dot; the scene opens on that unfold.
//
// Design notes on how it's built:
//
//  - The dots are **instanced quads** drawn from an empty VAO, not
//    gl.POINTS: a streak stretches one well past its own width. The quad
//    corner comes from gl_VertexID and the lattice cell from gl_InstanceID,
//    the same attribute-less trick chladni.ts uses for its grains.
//  - They composite with **premultiplied "over"** blending, not additive,
//    which would bloom white where dots crowd. The glow is a low skirt on
//    the same sprite that carries most of its own alpha. Fog, the row window
//    and the pixel floor scale the whole premultiplied vec4; scaling alpha
//    alone leaves dark rings.
//  - No depth test, because the soft edges blend. Dots differ in colour, so
//    they are drawn far to near instead, in an order per formation
//    (drawOrder); while two formations blend it is the nearer one's.
//  - A dot's colour is its **height** before any turn: the palette's ramp
//    from the troughs up. The music raises the waves, so it also heats them;
//    silence leaves a low, cool sea without a rule of its own.
//  - The sheet reaches past the camera, and loud waves can be taller than the
//    camera is high. `underEye` presses the sheet down around the camera, so
//    the view stays above the sea; a crest keeps its colour.
//  - A dot's position is `formation(id)` for two formations blended by a
//    transition progress, with a per-dot stagger (by row, column or radius)
//    so a change sweeps across the lattice. Then a 4D turn (`flip4`: rotate
//    the sheet's plane into the fourth axis and project with w-perspective,
//    so it passes through a line and re-expands mirrored), then a 3D tumble
//    about the look target. The tesseract formation is a genuine 4D lattice
//    (`latticeDims` factors the dot count into four) spun in two planes.
//  - **Motion streaks**: the vertex shader evaluates the dot at this frame's
//    animation state and at the previous frame's (`uAnim` / `uAnimPrev`)
//    and stretches the sprite into a capsule along its screen velocity.
//  - The **choreographer** (`createChoreographer`) owns everything animated
//    on the JS side: the pose (a new target on a bar boundary while the
//    tempo is locked, on a timer otherwise, eased exponentially), the
//    half-turns, and the journeys. No pose may rest edge-on (faceView).
//  - A kick's ring lives in a small pool (`createRingPool`). It is measured
//    from the look target through the lattice as it stands, so it is a
//    circle on the sheet and a shell through the cube. It is fastest at
//    birth and gone within a beat, which ties the movement to the hit. It
//    fires through drives.fired on anim's latched edges, never on
//    FeatureFrame.onset, which a render-capped tick can drop.
//  - Dot size is a share of the lattice spacing, projected, and held between
//    a pixel floor and a share of the slice's height, so gallery tiles and
//    the governor's render scale can't blow the dots up or lose them.
//  - dt comes from anim.timeSec deltas (clamped) rather than anim.dtSec: the
//    gallery's preview path hands render() an un-latched anim, and the delta
//    form behaves in both hosts (same as storm.ts and meshGrid.ts).
const ID = card.id;

export const MAX_PULSES = 8;
/** Seconds after an accepted ring during which another hit is folded into it. */
export const PULSE_REFRACTORY_SEC = 0.12;
/** Seconds a ring lives; past it the light is gone and the slot is free. */
export const RING_LIFE_SEC = 1.0;
/** How far a ring gets, in units of the sheet's half-depth, and the time
 *  constant it slows down with: most of the way within a third of a second,
 *  so the movement belongs to the hit and not to the beat after it. */
const RING_REACH = 1.9;
const RING_TRAVEL_SEC = 0.2;
const RING_FADE_SEC = 0.18;
/** A drop's rings: seconds after the drop, and strength. The first is the
 *  flash. The others are weak and close behind it, so they lengthen its fade
 *  and don't count as flashes of their own on top of the kicks. */
const DROP_RINGS: readonly (readonly [number, number])[] = [
  [0, 1],
  [0.15, 0.45],
  [0.3, 0.2],
];
const FREE_RUN_SEC_SLOW = 8; // seconds per pose with no tempo lock, Camera movement 0
const FREE_RUN_SEC_FAST = 2.5; // ...and at Camera movement 1
const BARS_PER_POSE_SLOW = 4;
const BARS_PER_POSE_FAST = 1;
const POSE_EASE_RATE = 0.9; // per second at Camera movement 0.5
const SOLID_HALF = 12.0; // world size the waves, the tube and the solids are measured in
const SHEET_X = 20.0; // world half-extent of the sheet across
const SHEET_Z = 14.0; // ...and into the frame: the near edge is just past the resting camera
const NEAR = 0.3;
const FOCAL_Y = 1.0 / Math.tan((60 * Math.PI) / 180 / 2);
/** Bars between journeys just above Transitions 0 (which means never) and at 1. */
const JOURNEY_BARS_RARE = 12;
const JOURNEY_BARS_OFTEN = 3;
/** The least angle, in radians, between the view and the sheet's plane that a
 *  pose may rest at. Under it the sheet is a ribbon. */
export const MIN_FACING = 0.3;
/** Seconds per bar assumed while no tempo is locked. */
const FREE_BAR_SEC = 2.0;

export type Rng = () => number;

/** Small deterministic generator so the pulse pool and the choreographer are
 *  testable and a seed reproduces a sequence of poses and journeys. */
export function createRng(seed: number): Rng {
  let s = (seed >>> 0) || 0x9e3779b9;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Lattice size for the quality detail proxy (see quality.ts). Both
 *  dimensions are non-increasing as quality drops. Sheet density multiplies
 *  these per frame — there is no buffer to rebuild. */
export function gridDimsForQuality(quality: number): { cols: number; rows: number } {
  if (quality >= 0.9) return { cols: 40, rows: 28 };
  if (quality >= 0.65) return { cols: 36, rows: 24 };
  if (quality >= 0.35) return { cols: 30, rows: 20 };
  return { cols: 24, rows: 16 };
}

/** Factors a dot count into `k` lattice sides as balanced as it can be,
 *  exactly when the count allows (so the cube and tesseract formations have
 *  no half-filled layer), otherwise with a product just past the count.
 *  Sides ascending. */
export function latticeDims(n: number, k: number): number[] {
  const count = Math.max(1, Math.floor(n));
  const exact = (m: number, sides: number): number[] | null => {
    if (sides === 1) return [m];
    const ideal = Math.round(Math.pow(m, 1 / sides));
    for (let off = 0; off <= m; off++) {
      for (const a of off === 0 ? [ideal] : [ideal - off, ideal + off]) {
        if (a < 2 || a > m || m % a !== 0) continue;
        const rest = exact(m / a, sides - 1);
        if (rest && Math.max(...rest, a) <= 3 * Math.min(...rest, a)) return [a, ...rest];
      }
      if (ideal - off < 2 && ideal + off > m) break;
    }
    return null;
  };
  const found = exact(count, k);
  if (found) return found.sort((a, b) => a - b);
  const side = Math.ceil(Math.pow(count, 1 / k));
  return new Array(k).fill(side);
}

export interface RingPool {
  /** vec4 per ring, uploaded as uPulse: radius in units of SOLID_HALF,
   *  strength, and two unused. The rings to draw come first. */
  readonly data: Float32Array;
  /** How many of `data` are rings to draw. */
  count(): number;
  /** Starts a ring at the look target, `delay` seconds from now. Refused
   *  inside the refractory window unless forced. */
  trigger(strength: number, force?: boolean, delay?: number): boolean;
  tick(dt: number): void;
}

export function createRingPool(slots = MAX_PULSES): RingPool {
  const data = new Float32Array(slots * 4);
  const birth = new Float32Array(slots); // strength at birth, 0 = free
  const age = new Float32Array(slots); // below 0 while a delayed ring waits
  let drawn = 0;
  let sinceLast = Infinity;

  function pack(): void {
    drawn = 0;
    for (let i = 0; i < slots; i++) {
      if (birth[i] === 0 || age[i] < 0) continue;
      data[drawn * 4] = RING_REACH * (1 - Math.exp(-age[i] / RING_TRAVEL_SEC));
      data[drawn * 4 + 1] = birth[i] * Math.exp(-age[i] / RING_FADE_SEC);
      drawn++;
    }
  }

  return {
    data,
    count: () => drawn,
    trigger(strength, force = false, delay = 0) {
      if (!Number.isFinite(strength) || strength <= 0) return false;
      if (!force && sinceLast < PULSE_REFRACTORY_SEC) return false;
      let slot = 0;
      for (let i = 0; i < slots; i++) {
        if (birth[i] === 0) {
          slot = i;
          break;
        }
        if (age[i] > age[slot]) slot = i;
      }
      birth[slot] = strength;
      age[slot] = -Math.max(0, delay);
      sinceLast = 0;
      pack();
      return true;
    },
    tick(dt) {
      if (!Number.isFinite(dt) || dt <= 0) return;
      sinceLast += dt;
      for (let i = 0; i < slots; i++) {
        if (birth[i] === 0) continue;
        age[i] += dt;
        if (age[i] >= RING_LIFE_SEC) birth[i] = 0;
      }
      pack();
    },
  };
}

// ---------------------------------------------------------------------------
// Formations, poses and the choreographer.

/** The formations a dot can be sent to; the value is what the shader
 *  switches on. In ladder order: each is one dimension up from the last. */
export const FORM = { DOT: 0, LINE: 1, SHEET: 2, TUBE: 3, CUBE: 4, TESSERACT: 5 } as const;
/** How a formation change sweeps across the lattice. */
export const STAGGER = { NONE: 0, ROWS: 1, COLS: 2, RADIAL: 3 } as const;

export interface Pose {
  yaw: number; // orbit angle about the sheet's up axis, radians
  el: number; // camera elevation above the sheet plane, radians (low = grazing)
  roll: number; // radians about the view axis
  dist: number; // world units from the look target
  tx: number; // look target on the sheet
  tz: number;
  kx: number; // sheet curvature across (bowl/ridge)
  kz: number; // ...and into the frame
  twist: number; // saddle term
  winCenter: number; // row window centre in the sheet's [-1,1] depth coordinate
  winWidth: number; // row window half-width; past WINDOW_OPEN the whole sheet shows
  rx: number; // the sheet's own tumble about the look target, radians
  ry: number;
  rz: number;
  sx: number; // stretch of the lattice across
  sz: number; // ...and into the frame
}

/** Floats per pose in the animation array — the field order of poseToArray. */
export const POSE_FLOATS = 16;
/** Animation array layout: the pose, then the ripple clock, the transition
 *  progress and the three 4D angles. The shader reads the same layout. */
export const ANIM = { FLOW: 16, PROGRESS: 17, ROT_XW: 18, ROT_ZW: 19, SPIN: 20 } as const;
export const ANIM_N = 21;
/** Row-window half-width at or beyond which no rows are masked. */
export const WINDOW_OPEN = 1.4;

export function poseToArray(p: Pose, out: Float32Array = new Float32Array(POSE_FLOATS)): Float32Array {
  out[0] = p.yaw;
  out[1] = p.el;
  out[2] = p.roll;
  out[3] = p.dist;
  out[4] = p.tx;
  out[5] = p.tz;
  out[6] = p.kx;
  out[7] = p.kz;
  out[8] = p.twist;
  out[9] = p.winCenter;
  out[10] = p.winWidth;
  out[11] = p.rx;
  out[12] = p.ry;
  out[13] = p.rz;
  out[14] = p.sx;
  out[15] = p.sz;
  return out;
}

/** The pose the scene opens on: a gentle three-quarter view of the whole
 *  sheet. Every random pose is an excursion around it scaled by Camera movement. */
export const REST_POSE: Readonly<Pose> = {
  yaw: 0.35,
  el: 0.42,
  roll: 0.0,
  dist: 15,
  tx: 0,
  tz: 0,
  kx: 0,
  kz: 0,
  twist: 0,
  winCenter: 0,
  winWidth: WINDOW_OPEN + 0.2,
  rx: 0,
  ry: 0,
  rz: 0,
  sx: 1,
  sz: 1,
};

/** Draws a pose whose every field sits within `range` (0..1) of REST_POSE's
 *  own excursion limits; range 0 is REST_POSE exactly. Far out in the range
 *  some poses show only a band of rows. A drawn pose may still be edge-on:
 *  faceView() is what a pose goes through before the camera rests there. */
export function randomPose(rng: Rng, range: number): Pose {
  const r = Math.max(0, Math.min(1, range));
  const sym = (scale: number) => (rng() * 2 - 1) * scale * r + 0; // + 0: never a -0 at range 0
  const partial = r > 0.7 && rng() < 0.3;
  const stretchy = rng() < 0.4 * r;
  return {
    yaw: REST_POSE.yaw + sym(1.1),
    el: REST_POSE.el + sym(0.32),
    roll: sym(0.25),
    // Mostly further away: close up the sheet is no longer a sheet.
    dist: REST_POSE.dist + r * (-3 + 9 * rng()),
    tx: sym(4),
    tz: sym(4),
    kx: sym(1.0),
    kz: sym(1.0),
    twist: sym(0.8),
    winCenter: sym(0.5),
    winWidth: partial ? 0.3 + rng() * 0.5 : REST_POSE.winWidth,
    rx: sym(0.25),
    ry: sym(0.5),
    rz: sym(0.2),
    sx: stretchy ? 0.6 + rng() * 1.1 : 1,
    sz: stretchy ? 0.6 + rng() * 1.1 : 1,
  };
}

/** The angle between the view and the sheet's plane at a pose, in radians:
 *  0 is edge-on, a half pi is straight down on it. The same rotations as the
 *  shader's tumble() and project(). */
export function facingAngle(p: Readonly<Pose>): number {
  const sx = Math.sin(p.rx);
  const cx = Math.cos(p.rx);
  const sy = Math.sin(p.ry);
  const sz = Math.sin(p.rz);
  const cz = Math.cos(p.rz);
  const nx = sx * sy * cz - cx * sz;
  const ny = sx * sy * sz + cx * cz;
  const nz = sx * Math.cos(p.ry);
  const ce = Math.cos(p.el);
  const dot = nx * Math.sin(p.yaw) * ce + ny * Math.sin(p.el) - nz * Math.cos(p.yaw) * ce;
  return Math.asin(Math.min(1, Math.abs(dot)));
}

/** Turns a pose that would rest edge-on toward the viewer, in place: first
 *  the camera climbs, then the sheet's tilt (what `rx` and `rz` hold beyond
 *  the half-turns `baseX` and `baseZ`) gives way. */
export function faceView(p: Pose, baseX = 0, baseZ = 0): Pose {
  for (let n = 0; n < 40 && facingAngle(p) < MIN_FACING; n++) {
    if (p.el < 1.1) p.el += 0.05;
    else {
      p.rx = baseX + (p.rx - baseX) * 0.5;
      p.rz = baseZ + (p.rz - baseZ) * 0.5;
    }
  }
  return p;
}

export function barsPerPose(movement: number): number {
  const d = Math.max(0, Math.min(1, movement));
  return Math.round(BARS_PER_POSE_SLOW + (BARS_PER_POSE_FAST - BARS_PER_POSE_SLOW) * d);
}

export function freeRunSec(movement: number): number {
  const d = Math.max(0, Math.min(1, movement));
  return FREE_RUN_SEC_SLOW + (FREE_RUN_SEC_FAST - FREE_RUN_SEC_SLOW) * d;
}

/** Bars between journeys, or Infinity at 0: the lattice then stays a sheet. */
export function journeyBars(transitions: number): number {
  const t = Math.max(0, Math.min(1, transitions));
  if (t === 0) return Infinity;
  return Math.round(JOURNEY_BARS_RARE + (JOURNEY_BARS_OFTEN - JOURNEY_BARS_RARE) * t);
}

/** One step of a journey: blend the lattice from one formation to another
 *  over `bars`, sweeping by `stagger`. A leg whose two formations match is a
 *  dwell — used to turn the sheet through the fourth axis (`flip4`) or to
 *  spin the tesseract (`spin`) without moving the dots' formation. */
export interface Leg {
  from: number;
  to: number;
  stagger: number;
  bars: number;
  /** Adds a half-turn to the sheet's 4D rotation in this plane over the leg. */
  flip4?: "xw" | "zw";
  /** Spins the tesseract's two planes through two full turns over the leg. */
  spin?: boolean;
}

const { DOT, LINE, SHEET, TUBE, CUBE, TESSERACT } = FORM;
const { ROWS, COLS, RADIAL } = STAGGER;

/** The journeys the choreographer picks between while the lattice is up.
 *  Every one starts and ends on the sheet. */
export const JOURNEYS: Readonly<Record<string, readonly Leg[]>> = {
  // The reference's own opening, run in full: fold the sheet down to a
  // line, the line down to a dot, then build it back.
  unfold: [
    { from: SHEET, to: LINE, stagger: ROWS, bars: 1 },
    { from: LINE, to: DOT, stagger: COLS, bars: 0.5 },
    { from: DOT, to: LINE, stagger: COLS, bars: 0.5 },
    { from: LINE, to: SHEET, stagger: ROWS, bars: 1 },
  ],
  roll: [
    { from: SHEET, to: TUBE, stagger: ROWS, bars: 1 },
    { from: TUBE, to: TUBE, stagger: ROWS, bars: 1 },
    { from: TUBE, to: SHEET, stagger: ROWS, bars: 1 },
  ],
  stack: [
    { from: SHEET, to: CUBE, stagger: ROWS, bars: 1 },
    { from: CUBE, to: CUBE, stagger: ROWS, bars: 1 },
    { from: CUBE, to: SHEET, stagger: ROWS, bars: 1 },
  ],
  turnX: [{ from: SHEET, to: SHEET, stagger: STAGGER.NONE, bars: 2, flip4: "xw" }],
  turnZ: [{ from: SHEET, to: SHEET, stagger: STAGGER.NONE, bars: 2, flip4: "zw" }],
  tesseract: [
    { from: SHEET, to: TESSERACT, stagger: RADIAL, bars: 1 },
    { from: TESSERACT, to: TESSERACT, stagger: RADIAL, bars: 4, spin: true },
    { from: TESSERACT, to: SHEET, stagger: RADIAL, bars: 1 },
  ],
};

/** The opening: the lattice climbs from a single dot to the sheet. Quick, because
 *  the first second is what a visitor sees of the scene. */
export const OPENING_LEGS: readonly Leg[] = [
  { from: DOT, to: LINE, stagger: COLS, bars: 0.15 },
  { from: LINE, to: SHEET, stagger: ROWS, bars: 0.6 },
];

interface ChoreoOptions {
  range: number; // Camera movement setting: how far a pose strays, and how often one comes
  flip: number; // Flip setting
  transitions: number; // Transitions setting
}

interface ChoreoEvents {
  /** A section drop: start a journey now if nothing is running. */
  drop?: boolean;
  /** Nobody plays: the view wanders at half speed, and no flip or journey begins. */
  silent?: boolean;
}

export interface Choreographer {
  /** Everything animated, ANIM_N floats: the eased pose, then ANIM's slots. */
  readonly anim: Float32Array;
  /** The two formations being blended (equal while idle) and the sweep. */
  formA(): number;
  formB(): number;
  stagger(): number;
  target(): Readonly<Pose>;
  /** The journey in progress, or null. */
  journey(): string | null;
  retarget(range: number, flip: number): void;
  /** Starts a journey by name (ignored while one runs). */
  start(name: string): boolean;
  advance(dt: number, barPhase: number, tempoLock: number, opts: ChoreoOptions, events?: ChoreoEvents): void;
}

export function createChoreographer(rng: Rng = Math.random): Choreographer {
  const anim = new Float32Array(ANIM_N);
  let target: Pose = { ...REST_POSE };
  const targetArr = poseToArray(target);
  poseToArray(target, anim);
  anim[ANIM.PROGRESS] = 0;
  // The tumble's half-turn base: targets are base + tilt, so a flip is a
  // base one half-turn further and the ease carries the sheet right over.
  const baseRot = [0, 0, 0];
  let lastBarPhase = 0;
  let bars = 0;
  let barsSinceJourney = 0;
  let poseTimer = 0;
  let barTimer = 0;
  let flipDue = 0;
  let barSec = FREE_BAR_SEC; // estimated from the bar clock while locked
  let formA: number = SHEET;
  let formB: number = SHEET;
  let stag: number = STAGGER.NONE;
  let legs: readonly Leg[] = [];
  let legIndex = 0;
  let legProgress = 0;
  let journeyName: string | null = null;
  let flipBase = [0, 0]; // xw, zw angles the current flip leg started from
  let spinBase = 0;
  let lastJourney = "";
  const names = Object.keys(JOURNEYS);

  function retarget(range: number, flip: number): void {
    target = randomPose(rng, range);
    // A tumble target a half-turn away, so the sheet turns right over on its
    // way there. Counted, not rolled: every step of Flip is a rate of its own.
    flipDue += Math.max(0, Math.min(1, flip));
    if (flipDue >= 1 - 1e-6) {
      flipDue -= 1;
      const axis = rng() < 0.6 ? 0 : 2;
      baseRot[axis] += (rng() < 0.5 ? 1 : -1) * Math.PI;
    }
    target.rx += baseRot[0];
    target.ry += baseRot[1];
    target.rz += baseRot[2];
    faceView(target, baseRot[0], baseRot[2]);
    poseToArray(target, targetArr);
    poseTimer = 0;
  }

  function beginLegs(list: readonly Leg[], name: string | null): void {
    legs = list;
    legIndex = 0;
    legProgress = 0;
    journeyName = name;
    const leg = legs[0];
    formA = leg.from;
    formB = leg.to;
    stag = leg.stagger;
    flipBase = [anim[ANIM.ROT_XW], anim[ANIM.ROT_ZW]];
    spinBase = anim[ANIM.SPIN];
  }

  function finishLeg(): void {
    const leg = legs[legIndex];
    formA = leg.to;
    if (leg.flip4 === "xw") anim[ANIM.ROT_XW] = flipBase[0] + Math.PI;
    if (leg.flip4 === "zw") anim[ANIM.ROT_ZW] = flipBase[1] + Math.PI;
    if (leg.spin) anim[ANIM.SPIN] = spinBase + 4 * Math.PI;
    legIndex++;
    if (legIndex < legs.length) {
      const next = legs[legIndex];
      formA = next.from;
      formB = next.to;
      stag = next.stagger;
      legProgress = 0;
      // The new leg starts at its own beginning (every leg's `from` is the
      // previous leg's `to`, so this is the picture the old leg ended on).
      // Left at 1, the frame that swaps the forms would draw the new leg's
      // finished state for one frame.
      anim[ANIM.PROGRESS] = 0;
      flipBase = [anim[ANIM.ROT_XW], anim[ANIM.ROT_ZW]];
      spinBase = anim[ANIM.SPIN];
    } else {
      formB = formA;
      legs = [];
      legProgress = 0;
      anim[ANIM.PROGRESS] = 0;
      journeyName = null;
      barsSinceJourney = 0;
    }
  }

  function start(name: string): boolean {
    const list = JOURNEYS[name];
    if (!list || legs.length > 0 || formA !== SHEET) return false;
    beginLegs(list, name);
    lastJourney = name;
    return true;
  }

  function pickJourney(): void {
    const pool = names.filter((n) => n !== lastJourney);
    start(pool[Math.floor(rng() * pool.length) % pool.length]);
  }

  // The scene opens on the ladder: a dot that unfolds into the sheet.
  beginLegs(OPENING_LEGS, "opening");

  return {
    anim,
    formA: () => formA,
    formB: () => formB,
    stagger: () => stag,
    target: () => target,
    journey: () => journeyName,
    retarget,
    start,
    advance(dt, barPhase, tempoLock, opts, events = {}) {
      const step = Number.isFinite(dt) ? Math.max(0, dt) : 0;
      const locked = tempoLock > 0.5;
      let bar = false;
      let pose = false;
      if (locked) {
        const dPhase = barPhase - lastBarPhase;
        if (dPhase > 0 && step > 0) barSec += (step / dPhase - barSec) * 0.1;
        if (barPhase < lastBarPhase - 0.5) {
          bar = true;
          bars++;
          pose = bars % barsPerPose(opts.range) === 0;
        }
      } else {
        // Two clocks: Camera movement sets how often a pose comes, and must
        // not change how often a journey does.
        barTimer += step;
        poseTimer += events.silent ? step / 2 : step;
        if (barTimer >= FREE_BAR_SEC) {
          bar = true;
          barTimer = 0;
        }
        pose = poseTimer >= freeRunSec(opts.range);
        barSec = FREE_BAR_SEC;
      }
      barSec = Math.max(0.4, Math.min(6, barSec));
      lastBarPhase = barPhase;

      if (pose) retarget(opts.range, events.silent ? 0 : opts.flip);
      if (bar && !events.silent) {
        barsSinceJourney++;
        if (legs.length === 0 && barsSinceJourney >= journeyBars(opts.transitions)) pickJourney();
      }
      if (events.drop && opts.transitions > 0 && legs.length === 0 && rng() < 0.7) pickJourney();

      if (legs.length > 0) {
        const leg = legs[legIndex];
        legProgress += step / Math.max(0.05, leg.bars * barSec);
        const p = Math.min(1, legProgress);
        const e = p * p * (3 - 2 * p);
        anim[ANIM.PROGRESS] = p;
        if (leg.flip4 === "xw") anim[ANIM.ROT_XW] = flipBase[0] + Math.PI * e;
        if (leg.flip4 === "zw") anim[ANIM.ROT_ZW] = flipBase[1] + Math.PI * e;
        if (leg.spin) anim[ANIM.SPIN] = spinBase + 4 * Math.PI * e;
        if (legProgress >= 1) {
          const opened = journeyName === "opening" && legIndex === legs.length - 1;
          finishLeg();
          // The first view comes with the finished sheet, not bars later, so
          // Camera movement shows from the start.
          if (opened) retarget(opts.range, 0);
        }
      } else {
        anim[ANIM.PROGRESS] = 0;
      }

      const rate = POSE_EASE_RATE * (0.5 + Math.max(0, Math.min(1, opts.range)));
      const k = 1 - Math.exp(-step * (events.silent ? rate / 2 : rate));
      for (let i = 0; i < POSE_FLOATS; i++) anim[i] += (targetArr[i] - anim[i]) * k;
    },
  };
}

/** The camera from the look target, in the sheet's own frame (after flip4(),
 *  before tumble()), into `out`. `out[1]` is its height over the sheet's plane,
 *  below 0 while the sheet shows its underside. */
export function eyeOverSheet(anim: Float32Array, out: Float32Array): void {
  const [yaw, el, , dist] = anim;
  const x = Math.sin(yaw) * Math.cos(el) * dist;
  const y = Math.sin(el) * dist;
  const z = -Math.cos(yaw) * Math.cos(el) * dist;
  const cz = Math.cos(anim[13]);
  const sz = Math.sin(anim[13]);
  const x1 = x * cz + y * sz;
  const y1 = -x * sz + y * cz;
  const cy = Math.cos(anim[12]);
  const sy = Math.sin(anim[12]);
  const z1 = x1 * sy + z * cy;
  const cx = Math.cos(anim[11]);
  const sx = Math.sin(anim[11]);
  out[0] = x1 * cy - z * sy;
  out[1] = y1 * cx + z1 * sx;
  out[2] = -y1 * sx + z1 * cx;
}

export interface DrawOrder {
  /** The lattice's sides as the dot pass walks them, the first one fastest. */
  sides: Float32Array;
  /** 1 for each side whose far end is its last index. */
  back: Float32Array;
  /** The tube's far row, from which the pass works round to the near one on both
   *  sides; -1 elsewhere. */
  farRow: number;
}

export function createDrawOrder(): DrawOrder {
  return { sides: new Float32Array([1, 1, 1, 1]), back: new Float32Array(4), farRow: -1 };
}

/** The order that draws formation `form` far to near, seen from `eye`
 *  (eyeOverSheet). The tesseract's is close and not exact: its four axes share
 *  three dimensions. */
export function drawOrder(form: number, anim: Float32Array, eye: Float32Array, cols: number, rows: number, dims3: readonly number[], dims4: readonly number[], out: DrawOrder): void {
  // Away from the camera, along the lattice's axes before flip4().
  const ax = -eye[0] * Math.cos(anim[ANIM.ROT_XW]);
  const ay = -eye[1];
  const az = -eye[2] * Math.cos(anim[ANIM.ROT_ZW]);
  let sides = [cols, rows, 1, 1];
  let away = [ax, az, 0, 0];
  out.farRow = -1;
  if (form === FORM.TUBE) {
    const v = Math.atan2(ay, az) / Math.PI;
    out.farRow = Math.round((v * 0.5 + 0.5) * (rows - 1));
  } else if (form === FORM.CUBE || form === FORM.TESSERACT) {
    const solid = form === FORM.CUBE ? [...dims3, 1] : dims4;
    // Walked backwards, a lattice with an unfilled layer would skip dots.
    if (solid.reduce((a, b) => a * b, 1) === cols * rows) {
      sides = [...solid];
      const spin = anim[ANIM.SPIN];
      const half = spin * 0.5;
      away =
        form === FORM.CUBE
          ? [ax, ay, az, 0]
          : [
              ax * Math.cos(half),
              ay * Math.cos(spin) - ax * Math.sin(spin) * Math.sin(half),
              az,
              -ay * Math.sin(spin) - ax * Math.cos(spin) * Math.sin(half),
            ];
    }
  }
  for (let i = 0; i < 4; i++) {
    out.sides[i] = sides[i];
    out.back[i] = away[i] > 0 ? 1 : 0;
  }
}

const settingByKey = new Map(SETTINGS.map((s) => [s.key, s]));
function settingFor(key: string): SceneSetting {
  const spec = settingByKey.get(key);
  if (!spec) throw new Error(`ambience: unknown setting "${key}"`);
  return spec;
}

const settingsUniformsGlsl = SETTINGS.map((s) => `uniform float ${settingUniformName(s.key)};`).join("\n");
const driveUniformsGlsl = DRIVE_GLSL(SETTINGS);

// Shared by every program: the room aspect and a small
// hash/value-noise family of this scene's own. Requires COMMON_UNIFORMS_GLSL
// before it.
const AMBIENCE_GLSL = `
// Aspect of the full room-space canvas, not this device's slice of it.
float roomAspect() {
  return (uResolution.x / max(uViewport.z, 0.0001)) / (uResolution.y / max(uViewport.w, 0.0001));
}

float hash21(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

// Quad corner for vertex 0..3 of an instanced triangle strip, in [-1,1]².
vec2 quadCorner(int vertexId) {
  return vec2((vertexId & 1) == 1 ? 1.0 : -1.0, vertexId >= 2 ? 1.0 : -1.0);
}
`;

// Opaque ground pass: previewRenderer.ts documents that scenes must cover
// the frame every tick (the gallery never clears). The palette's
// ground, vignetted, and the light behind the sheet's far edge, brighter in a
// loud section.
const BG_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
${COMMON_UNIFORMS_GLSL}
${settingsUniformsGlsl}
${driveUniformsGlsl}
${ROOM_UV_GLSL}
${AMBIENCE_GLSL}
uniform vec4 uHorizon; // screen height of the sheet's far edge, the camera roll's cosine and sine, and the light behind it
out vec4 outColor;

void main() {
  vec2 rUv = roomUv(vUv);
  vec2 p = (rUv - 0.5) * vec2(roomAspect(), 1.0);
  float vig = mix(0.55, 1.0, smoothstep(1.3, 0.15, length(p)));
  vec3 ground = uPalGround * 0.8 * vig;
  // Light behind the sheet's far edge: it fades up slowly, down at once.
  float up = 2.0 * (p.y * uHorizon.y + p.x * uHorizon.z) - uHorizon.x;
  float glow = exp(-up * up * (up > 0.0 ? 8.3 : 20.0) - p.x * p.x * 0.7);
  ground += palRamp(0.2) * glow * mix(0.16, 0.42, uSectionIntensity) * uHorizon.w;
  // The gradient is dark and wide: without a grain under one step it bands.
  ground += (hash21(gl_FragCoord.xy) - 0.5) / 255.0;
  outColor = vec4(max(ground, 0.0), 1.0);
}
`;

const DOT_VERT = `#version 300 es
precision highp float;
${COMMON_UNIFORMS_GLSL}
${settingsUniformsGlsl}
${driveUniformsGlsl}
${SAMPLE_BANDS_GLSL}
${AMBIENCE_GLSL}
uniform vec2 uGridDims;              // (cols, rows) of the lattice this frame
uniform vec3 uDims3;                 // cube formation's lattice sides
uniform vec4 uDims4;                 // tesseract formation's lattice sides
uniform int uFormA;                  // the formations being blended, see FORM
uniform int uFormB;
uniform int uStagger;                // how the blend sweeps the lattice, see STAGGER
uniform float uAnim[${ANIM_N}];      // this frame's animation state, see ANIM
uniform float uAnimPrev[${ANIM_N}];  // last frame's, for the motion streaks
uniform int uRings;                  // how many of uPulse are live, from the first slot
uniform vec4 uPulse[${MAX_PULSES}];  // live rings, see RingPool.data
uniform float uDtNorm;               // (1/60) / last frame's dt: streak length per 60 Hz frame
out vec2 vQ;        // quad-local coordinate: y in [-1,1], x in +-(1 + vStretch)
out float vStretch; // capsule half-length in units of the quad's half-height
out float vFade;    // fog * row window, applied to the whole premultiplied colour
out float vCore;    // radius of the disc's core as a fraction of the quad's half-height
out float vAa;      // one pixel, in quad-local units
flat out vec3 vCol; // the dot's colour, from its height and the ring on it
flat out float vLit; // 0..1, how much light it gives off: crests and rings
uniform vec4 uOrderSides; // the order the dots are drawn in, see DrawOrder
uniform vec4 uOrderBack;
uniform float uFarRow;
uniform vec3 uEye;       // see eyeOverSheet

#define S ${SOLID_HALF.toFixed(1)}
#define SHEET_X ${SHEET_X.toFixed(1)}
#define SHEET_Z ${SHEET_Z.toFixed(1)}
#define NEAR ${NEAR.toFixed(2)}
#define FOCAL_Y ${FOCAL_Y.toFixed(5)}
#define WINDOW_OPEN ${WINDOW_OPEN.toFixed(2)}
#define PI 3.14159265
#define D4 (S * 2.4)         // distance of the 4D eye along w
#define STAG 0.6             // how much of the transition the sweep spreads over
#define RING_SIGMA 0.08
#define RING_LIFT 2.2
#define EYE_GAP 2.0          // how far under the camera the sheet stays, straight below it
#define EYE_SLOPE 0.35       // ...and how much higher it may rise per unit away from there
// Held at the slider's top: past it a custom value walls the camera in, or flashes
// more often than the ring's max allows.
#define WAVE_HEIGHT min(uWaveHeight, ${settingFor("waveHeight").max.toFixed(2)})
#define KICK_RING min(uKickRing, ${settingFor("kickRing").max.toFixed(2)})

// The animation state the position functions read; main() points it at
// uAnim and then at uAnimPrev so the same code yields this frame's and the
// last frame's positions.
float A[${ANIM_N}];

vec3 lookTarget() { return vec3(A[4], 0.0, A[5]); }

// The sheet's height: ripples fed by the low and mid bands, a slow noise
// roll, and the pose's curvature (bowl / ridge / saddle).
float sheetHeight(float u, float v) {
  float t = A[${ANIM.FLOW}];
  // Clamped: several wires at double weight add up to four times a full one.
  float music = clamp(waveHeightDrive(uEnergy), 0.0, 1.5);
  float x = u * SHEET_X / S, z = v * SHEET_Z / S;
  float h = WAVE_HEIGHT * S * 0.16 * (
      (0.4 + 0.9 * music) * sin(x * 2.4 + t * 1.3)
    + (0.3 + 0.7 * music) * sin(z * 3.1 - t * 1.1 + x * 0.7) * 0.8
    + 1.2 * (vnoise(vec2(x * 1.3 + t * 0.15, z * 1.3 - t * 0.11)) - 0.5));
  return h + S * 0.35 * (A[6] * u * u + A[7] * v * v + A[8] * u * v);
}

// A solid is a thing to see whole: on a screen too narrow for it, it shrinks,
// dots and all, and moves to the look target by as much.
float fitOf(int id) {
  return id < 4 ? 1.0 : min(1.0, 0.17 + 0.6 * roomAspect());
}

// Where a dot sits in each formation. The dot and the line sit on the look
// target so they land mid-frame; the rest are anchored to the world.
vec3 formation(int id, int cell, float u, float v) {
  float sx = A[14], sz = A[15];
  if (id == 0) return lookTarget();
  if (id == 1) return lookTarget() + vec3(u * SHEET_X * sx, 0.0, 0.0);
  if (id == 2) return vec3(u * SHEET_X * sx, sheetHeight(u, v), v * SHEET_Z * sz);
  if (id == 3) {
    // The sheet rolled into a tube about the across axis, keeping a little
    // of its ripple so it still breathes.
    float th = v * PI;
    float R = S * 0.36 * sz;
    float h = sheetHeight(u, v) * 0.3;
    return vec3(u * SHEET_X * 0.8 * sx, (R + h) * sin(th), (R + h) * cos(th));
  }
  float fit = fitOf(id);
  vec3 middle = lookTarget() * (1.0 - fit);
  if (id == 4) {
    int nx = int(uDims3.x), ny = int(uDims3.y);
    int a = cell - (cell / nx) * nx;
    int q = cell / nx;
    int b = q - (q / ny) * ny;
    int c = q / ny;
    vec3 f = vec3(float(a), float(b), float(c)) / max(uDims3 - 1.0, vec3(1.0)) * 2.0 - 1.0;
    return middle + fit * f * S * vec3(0.42 * min(sx, 1.0), 0.36, 0.42 * min(sz, 1.0));
  }
  // 5: a 4D lattice, spun in two planes and projected with w-perspective —
  // cells swell as they come toward the 4D eye and shrink as they go away,
  // which is what reads as the lattice turning inside out.
  int nx = int(uDims4.x), ny = int(uDims4.y), nz = int(uDims4.z);
  int a = cell - (cell / nx) * nx;
  int q1 = cell / nx;
  int b = q1 - (q1 / ny) * ny;
  int q2 = q1 / ny;
  int c = q2 - (q2 / nz) * nz;
  int d = q2 / nz;
  vec4 p4 = (vec4(float(a), float(b), float(c), float(d)) / max(uDims4 - 1.0, vec4(1.0)) * 2.0 - 1.0) * S * 0.34;
  float sp = A[${ANIM.SPIN}];
  float c1 = cos(sp), s1 = sin(sp);
  float y = p4.y * c1 - p4.w * s1;
  float w = p4.y * s1 + p4.w * c1;
  p4.y = y; p4.w = w;
  float c2 = cos(sp * 0.5), s2 = sin(sp * 0.5);
  float x = p4.x * c2 - p4.w * s2;
  w = p4.x * s2 + p4.w * c2;
  p4.x = x; p4.w = w;
  float k = D4 / max(D4 - p4.w, 0.2 * S);
  return middle + fit * p4.xyz * k;
}

// The 4D turn: the sheet's plane rotated into the w axis about the look
// target, then projected back with w-perspective. At a quarter turn the
// rotated axis has collapsed to a line; at a half turn the sheet is back,
// mirrored.
vec3 flip4(vec3 p) {
  vec3 l = p - lookTarget();
  float ax = A[${ANIM.ROT_XW}], az = A[${ANIM.ROT_ZW}];
  float w = l.x * sin(ax) + l.z * sin(az);
  l.x *= cos(ax);
  l.z *= cos(az);
  float k = D4 / max(D4 - w, 0.2 * S);
  return lookTarget() + l * k;
}

// The sheet's own tumble about the look target.
vec3 tumble(vec3 p) {
  vec3 l = p - lookTarget();
  float cx = cos(A[11]), sx = sin(A[11]);
  l = vec3(l.x, l.y * cx - l.z * sx, l.y * sx + l.z * cx);
  float cy = cos(A[12]), sy = sin(A[12]);
  l = vec3(l.x * cy + l.z * sy, l.y, -l.x * sy + l.z * cy);
  float cz = cos(A[13]), sz = sin(A[13]);
  l = vec3(l.x * cz - l.y * sz, l.x * sz + l.y * cz, l.z);
  return lookTarget() + l;
}

// The rings a kick sends out, at a point q (relative to the look target)
// of whatever shape the lattice has: a circle on the sheet, a shell through
// the cube. Clamped, because a wire can deliver several hits' worth.
float ringAt(vec3 q) {
  float d = length(q) / S;
  float r = 0.0;
  for (int k = 0; k < uRings; k++) {
    vec4 p = uPulse[k];
    float x = (d - p.x) / RING_SIGMA;
    r += p.y * exp(-0.5 * x * x);
  }
  return min(r, 1.2);
}

// How far a ring lifts a formation's dots, against the sheet's: a solid keeps its shape.
float liftOf(int id) {
  return id == 2 ? 1.0 : id == 3 ? 0.3 : 0.0;
}

// Presses the sheet down where it would reach the camera (file header). Fades
// out while the sheet stands on edge in a turn and has no upper side.
vec3 underEye(vec3 p, float amount) {
  vec3 l = p - lookTarget();
  float side = uEye.y < 0.0 ? -1.0 : 1.0;
  float high = uEye.y * side;
  float room = high - EYE_GAP + EYE_SLOPE * length(l.xz - uEye.xz) - l.y * side;
  float down = 0.5 * (sqrt(room * room + 0.5) - room);
  p.y -= side * down * amount * smoothstep(1.5, 3.5, high);
  return p;
}

// Set by worldPos for the dot it placed: the ring on it, and its height above
// the middle of its shape before any turn. Last frame's position keeps this
// frame's ring (fresh = false): a streak shows the dot travelling, not the lift.
float gRing;
float gHeight;
float gSheet; // 0..1, how much of the dot's shape is the sheet
float gFit;   // the size its shape is drawn at, see fitOf

vec3 worldPos(int cell, float u, float v, float sweep, bool fresh) {
  vec3 pa = formation(uFormA, cell, u, v);
  vec3 p = pa;
  float lift = liftOf(uFormA);
  gSheet = float(uFormA == 2);
  gFit = fitOf(uFormA);
  if (uFormB != uFormA) {
    vec3 pb = formation(uFormB, cell, u, v);
    float tl = clamp(A[${ANIM.PROGRESS}] * (1.0 + STAG) - sweep * STAG, 0.0, 1.0);
    float e = tl * tl * (3.0 - 2.0 * tl);
    p = mix(pa, pb, e);
    lift = mix(lift, liftOf(uFormB), e);
    gSheet = mix(gSheet, float(uFormB == 2), e);
    gFit = mix(gFit, fitOf(uFormB), e);
    // A little lift mid-way, so a dot swings to its new place rather than
    // sliding along a straight line.
    p.y += sin(PI * e) * 0.12 * length(pb - pa);
  }
  gHeight = p.y;
  if (fresh) gRing = ringAt(p - lookTarget());
  p.y += KICK_RING * RING_LIFT * gRing * lift;
  return tumble(underEye(flip4(p), gSheet));
}

// Camera on an orbit about the look target, rolled about its own axis.
// Returns room-space NDC, the clamped view depth, and the raw view depth.
vec4 project(vec3 world) {
  float yaw = A[0], el = A[1], roll = A[2], dist = A[3];
  vec3 target = lookTarget();
  vec3 eye = target + vec3(sin(yaw) * cos(el), sin(el), -cos(yaw) * cos(el)) * dist;
  vec3 fwd = normalize(target - eye);
  vec3 right = normalize(cross(fwd, vec3(0.0, 1.0, 0.0)));
  vec3 up = cross(right, fwd);
  float cr = cos(roll), sr = sin(roll);
  vec3 right2 = right * cr + up * sr;
  vec3 up2 = up * cr - right * sr;
  vec3 rel = world - eye;
  vec3 view = vec3(dot(rel, right2), dot(rel, up2), dot(rel, fwd));
  float viewZ = max(view.z, NEAR);
  vec2 ndc = vec2(view.x * FOCAL_Y / roomAspect(), view.y * FOCAL_Y) / viewZ;
  return vec4(ndc, viewZ, view.z);
}

vec2 toDevice(vec2 ndc) {
  vec2 uv01 = (ndc * 0.5 + 0.5 - uViewport.xy) / uViewport.zw;
  return uv01 * 2.0 - 1.0;
}

void main() {
  vec2 corner = quadCorner(gl_VertexID);
  int cols = max(int(uGridDims.x), 2);
  int rows = max(int(uGridDims.y), 2);
  // Far to near: dots of different colours lie over each other in a fold.
  ivec4 side = ivec4(uOrderSides);
  int rest = gl_InstanceID;
  ivec4 at;
  at.x = rest % side.x; rest /= side.x;
  at.y = rest % side.y; rest /= side.y;
  at.z = rest % side.z;
  at.w = rest / side.z;
  if (uFarRow >= 0.0) {
    // From the far row, one to this side and one to that, round to the near one.
    int step2 = (at.y + 1) / 2;
    at.y = (int(uFarRow) + ((at.y & 1) == 1 ? step2 : rows - step2)) % rows;
    if (uOrderBack.x > 0.5) at.x = side.x - 1 - at.x;
  } else {
    at = ivec4(mix(vec4(at), vec4(side - 1 - at), uOrderBack));
  }
  int cell = at.x + side.x * (at.y + side.y * (at.z + side.z * at.w));
  int i = cell % cols;
  int j = cell / cols;
  float u = float(i) / float(cols - 1) * 2.0 - 1.0;
  float v = float(j) / float(rows - 1) * 2.0 - 1.0;

  float sweep = 0.0;
  if (uStagger == 1) sweep = v * 0.5 + 0.5;
  else if (uStagger == 2) sweep = u * 0.5 + 0.5;
  else if (uStagger == 3) sweep = length(vec2(u, v)) * 0.7071;

  // This frame's position and last frame's, for the streak.
  A = uAnim;
  vec3 world = worldPos(cell, u, v, sweep, true);
  float ringNow = gRing;
  float sheet = gSheet;
  float fit = gFit;
  // Turned right over, the sheet shows its underside: the crests stay the top.
  float height = gHeight * cos(A[11]) * cos(A[13]);
  vec4 pr = project(world);
  A = uAnimPrev;
  vec4 prPrev = project(worldPos(cell, u, v, sweep, false));
  A = uAnim;
  float viewZ = pr.z;

  // Radius: a share of the lattice spacing, breathing with this column's
  // band, a little larger on a ring.
  float band = sampleBands(abs(u));
  float breathe = 0.85 + 0.4 * band;
  float ring = KICK_RING * ringNow;
  float grow = 1.0 + 0.6 * ring;
  float spacing = 2.0 * SHEET_X / float(cols - 1);
  // A denser sheet is also a fuller one: with the same share of the gap at
  // every density, the steps in the middle of the slider all look alike.
  float share = sqrt(max(uSheetDensity, ${settingFor("sheetDensity").min.toFixed(2)}) / 4.0);
  // Never past touching its neighbours: merged dots hide the wave.
  float rWorld = min(spacing * 0.2 * share * uDotSize * breathe * grow, spacing * 0.48) * fit;
  float rNdc = rWorld * FOCAL_Y / viewZ;
  // Everything on screen is a fraction of this slice's height (gallery tiles
  // are tiny); the pixel floor keeps the far rows from dissolving.
  vec2 vpPx = max(uResolution * uViewport.zw, vec2(1.0));
  float trueR = rNdc * 0.5 * vpPx.y;
  float rPx = clamp(trueR, 1.2, max(0.012 * vpPx.y, 1.2));
  float glowExt = 1.0 + 0.9 * uGlow * mix(0.5, 1.0, uDetail);
  float Rpx = rPx * glowExt;
  vCore = 1.0 / glowExt;
  vAa = 1.5 / max(Rpx, 1.0);

  float fog = exp(-pow(viewZ * uFog / 32.0, 2.0));
  float win = A[10] >= WINDOW_OPEN ? 1.0 : mix(1.0, smoothstep(A[10], A[10] - 0.3, abs(v - A[9])), sheet);
  float ahead = smoothstep(NEAR, NEAR + 2.0, pr.w);
  // A dot held up by the pixel floor gives off no more light than its true
  // size would: without this the far rows fuse into a bright solid band.
  float small = min(trueR / 1.2, 1.0);
  vFade = fog * win * ahead * small * sqrt(small);

  float tone = clamp(smoothstep(-3.0, 4.0, height) + 0.12 * (uSectionIntensity - 0.5), 0.0, 1.0);
  float hot = min(ring, 1.0);
  vec3 col = palRamp(mix(0.16, 0.74, tone)) * mix(0.5, 1.15, tone);
  vCol = mix(col, palRamp(0.85) * 1.5, hot);
  vLit = max(tone, hot);

  if (vFade < 0.003) {
    gl_Position = vec4(3.0, 3.0, 0.0, 1.0); // off screen, degenerate
    return;
  }

  // Streak: the screen-space step since last frame, normalised to a 60 Hz
  // frame, stretches the sprite into a capsule along its direction of
  // travel. Capped so a dot that teleported (a fresh journey) can't smear
  // across the frame.
  vec2 devNow = toDevice(pr.xy);
  vec2 devPrev = toDevice(prPrev.xy);
  vec2 dpx = (devNow - devPrev) * 0.5 * vpPx;
  float travel = length(dpx) * uDtNorm * step(NEAR, prPrev.w);
  float halfLen = min(travel * 0.45, Rpx * 3.5);
  vec2 dir = travel > 1e-4 ? normalize(dpx) : vec2(1.0, 0.0);
  vec2 perp = vec2(-dir.y, dir.x);
  float su = halfLen / Rpx;
  vStretch = su;
  vQ = vec2(corner.x * (1.0 + su), corner.y);
  vec2 offPx = dir * (corner.x * (Rpx + halfLen)) + perp * (corner.y * Rpx);
  gl_Position = vec4(devNow + offPx / (0.5 * vpPx), 0.0, 1.0);
}
`;

const DOT_FRAG = `#version 300 es
precision highp float;
in vec2 vQ;
in float vStretch;
in float vFade;
in float vCore;
in float vAa;
flat in vec3 vCol;
flat in float vLit;
${COMMON_UNIFORMS_GLSL}
${settingsUniformsGlsl}
${driveUniformsGlsl}
${AMBIENCE_GLSL}
out vec4 outColor;

void main() {
  // A capsule: the disc, extended along the streak by vStretch.
  float dx = max(abs(vQ.x) - vStretch, 0.0);
  float d = length(vec2(dx, vQ.y));
  // Opaque core with a one-pixel antialiased rim; a low skirt outside it
  // (see file header on why the blend is "over").
  float core = 1.0 - smoothstep(vCore - vAa, vCore + vAa * 0.25, d);
  float skirt = clamp(1.0 - (d - vCore) / max(1.0 - vCore, 1e-3), 0.0, 1.0);
  float halo = uGlow * 0.26 * mix(0.3, 1.0, vLit) * skirt * skirt * (1.0 - core);
  vec3 col = vCol * (1.0 + 0.25 * (1.0 - smoothstep(0.0, vCore, d)));
  // The skirt carries most of its own alpha: a purely additive skirt piles
  // up where several fogged discs crowd together (a far row)
  // until the gaps outshine the cores and every disc reads as a ring.
  outColor = vec4(col * (core + halo), core + 0.9 * halo) * vFade;
}
`;

export const ambienceScene: Scene = (() => {
  let bgProg: GLProgram | null = null;
  let dotProg: GLProgram | null = null;
  let quadVao: WebGLVertexArrayObject | null = null;
  let emptyVao: WebGLVertexArrayObject | null = null;
  let horizonLoc: WebGLUniformLocation | null = null;
  let formALoc: WebGLUniformLocation | null = null;
  let formBLoc: WebGLUniformLocation | null = null;
  let staggerLoc: WebGLUniformLocation | null = null;
  let baseCols = 0;
  let baseRows = 0;
  let pool: RingPool | null = null;
  let choreo: Choreographer | null = null;
  const animPrev = new Float32Array(ANIM_N);
  let lastTime: number | null = null;
  let lastDt = 1 / 60;
  // The ripple clock at Wave speed, accumulated rather than multiplied (see
  // flowClock.ts's createScaledPhase).
  const wavePhase = createScaledPhase();
  const order = createDrawOrder();
  const eye = new Float32Array(3);
  let dimsFor = -1;
  let dims3: number[] = [1, 1, 1];
  let dims4: number[] = [1, 1, 1, 1];
  const bandsBuf = new Float32Array(NUM_BANDS);

  return {
    ...card,

    init(ctx: SceneContext) {
      const { gl } = ctx;
      bgProg = createProgram(gl, BG_FRAG);
      dotProg = createProgram(gl, DOT_FRAG, DOT_VERT);
      horizonLoc = gl.getUniformLocation(bgProg.program, "uHorizon");
      formALoc = gl.getUniformLocation(dotProg.program, "uFormA");
      formBLoc = gl.getUniformLocation(dotProg.program, "uFormB");
      staggerLoc = gl.getUniformLocation(dotProg.program, "uStagger");
      quadVao = createFullscreenQuad(gl);
      // The disc pass has no vertex attributes at all — the quad corner
      // comes from gl_VertexID and the cell from gl_InstanceID — so it draws
      // from an empty VAO rather than the quad's (see file header).
      emptyVao = gl.createVertexArray();
      const dims = gridDimsForQuality(ctx.quality.detail);
      baseCols = dims.cols;
      baseRows = dims.rows;
      pool = createRingPool();
      choreo = createChoreographer();
      animPrev.set(choreo.anim);
      lastTime = null;
      lastDt = 1 / 60;
      wavePhase.reset();
      dimsFor = -1;
    },

    render(ctx, frame, viewport, palette, anim, drives = PASSTHROUGH_DRIVES) {
      if (!bgProg || !dotProg || !quadVao || !emptyVao || !pool || !choreo) return;
      const { gl } = ctx;

      const dt = lastTime === null ? 1 / 60 : Math.max(0, Math.min(0.25, anim.timeSec - lastTime));
      lastTime = anim.timeSec;
      if (dt > 0) lastDt = dt;

      // resolveSceneSetting (not getSceneSetting) for every read below —
      // reading the raw manual value would re-stomp an auto-tuned slider
      // back to manual every frame (see autoTune.ts).
      const densitySpec = settingFor("sheetDensity");
      // A custom value under the slider's low end would leave a bare frame.
      const density = Math.max(densitySpec.min, resolveSceneSetting(ID, densitySpec));
      const cols = Math.max(2, Math.round(baseCols * density));
      const rows = Math.max(2, Math.round(baseRows * density));
      if (cols * rows !== dimsFor) {
        dimsFor = cols * rows;
        dims3 = latticeDims(dimsFor, 3);
        dims4 = latticeDims(dimsFor, 4);
      }

      const fired = drives.fired("kickRing", anim.song.kickOnset, undefined, anim.song.kickPulse);
      if (anim.dropOnset) {
        for (const [delay, strength] of DROP_RINGS) pool.trigger(strength, true, delay);
      } else if (fired) {
        pool.trigger((0.7 + 0.3 * anim.low) * drives.hitSize("kickRing"));
      }
      pool.tick(dt);

      // Last frame's animation state feeds the streaks; then advance.
      animPrev.set(choreo.anim);
      const fa = choreo.formA();
      const fb = choreo.formB();
      const st = choreo.stagger();
      choreo.advance(
        dt,
        anim.barPhase,
        anim.tempoLock,
        {
          range: resolveSceneSetting(ID, settingFor("cameraRange")),
          flip: resolveSceneSetting(ID, settingFor("flip")),
          transitions: resolveSceneSetting(ID, settingFor("transitions")),
        },
        // Level isn't dimmed by the silence gate, so on a microphone a quiet
        // room reads well above nothing; a file or a feed has no gate.
        { drop: anim.dropOnset, silent: anim.gateDimmer < SONG_EDGE_MIN_DIMMER || levelOf(frame) < 0.02 },
      );
      // A journey just moved on to its next leg: last frame's progress
      // belongs to the old leg's forms, and the streak pass would read it
      // against the new ones, so it restarts with the new leg too.
      if (choreo.formA() !== fa || choreo.formB() !== fb || choreo.stagger() !== st) {
        animPrev[ANIM.PROGRESS] = choreo.anim[ANIM.PROGRESS];
      }
      // The ripple clock: the audio-warped flow phase at Wave speed. Kept in
      // the animation array so the streak sees last frame's phase too.
      choreo.anim[ANIM.FLOW] = wavePhase.advance(anim.flowPhase, resolveSceneSetting(ID, settingFor("waveSpeed")));

      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      bgProg.use();
      uploadCommonUniforms(bgProg, ctx, frame, viewport, palette, anim, ID, SETTINGS, bandsBuf, drives);
      const el = choreo.anim[1];
      const dist = choreo.anim[3];
      const below = Math.atan2(dist * Math.sin(el), dist * Math.cos(el) + SHEET_Z);
      // Stood on edge in a flip, the sheet has no far edge for the light to lie behind.
      const level = Math.cos(choreo.anim[11]) * Math.cos(choreo.anim[13]);
      gl.uniform4f(horizonLoc, Math.tan(el - below) * FOCAL_Y, Math.cos(choreo.anim[2]), Math.sin(choreo.anim[2]), level * level);
      drawFullscreenQuad(gl, quadVao);

      // Premultiplied "over": opaque cores union, skirts add (see file header).
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.bindVertexArray(emptyVao);
      dotProg.use();
      uploadCommonUniforms(dotProg, ctx, frame, viewport, palette, anim, ID, SETTINGS, bandsBuf, drives);
      dotProg.setV2("uGridDims", cols, rows);
      eyeOverSheet(choreo.anim, eye);
      dotProg.setV3v("uEye", eye);
      drawOrder(choreo.anim[ANIM.PROGRESS] < 0.5 ? choreo.formA() : choreo.formB(), choreo.anim, eye, cols, rows, dims3, dims4, order);
      dotProg.setV4v("uOrderSides", order.sides);
      dotProg.setV4v("uOrderBack", order.back);
      dotProg.setF("uFarRow", order.farRow);
      dotProg.setV3v("uDims3", dims3);
      dotProg.setV4("uDims4", dims4[0], dims4[1], dims4[2], dims4[3]);
      gl.uniform1i(formALoc, choreo.formA());
      gl.uniform1i(formBLoc, choreo.formB());
      gl.uniform1i(staggerLoc, choreo.stagger());
      dotProg.setFv("uAnim", choreo.anim);
      dotProg.setFv("uAnimPrev", animPrev);
      dotProg.setV4v("uPulse", pool.data);
      dotProg.setI("uRings", pool.count());
      dotProg.setF("uDtNorm", 1 / 60 / Math.max(lastDt, 1 / 240));
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, cols * rows);

      // The gallery renders every scene into one shared context each tick —
      // must not leak blend state or a bound VAO onto the next tile.
      gl.bindVertexArray(null);
      gl.disable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ZERO);
    },

    dispose(ctx: SceneContext) {
      const { gl } = ctx;
      bgProg?.dispose();
      dotProg?.dispose();
      if (quadVao) gl.deleteVertexArray(quadVao);
      if (emptyVao) gl.deleteVertexArray(emptyVao);
      bgProg = null;
      dotProg = null;
      quadVao = null;
      emptyVao = null;
      horizonLoc = null;
      formALoc = null;
      formBLoc = null;
      staggerLoc = null;
      pool = null;
      choreo = null;
      lastTime = null;
      wavePhase.reset();
    },
  };
})();
