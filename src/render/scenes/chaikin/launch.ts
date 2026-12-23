// Chaikin Curves' clock: everything about *where the picture is in time*,
// kept free of GL so tests/chaikin.test.ts can drive it with plain numbers.
// index.ts resolves settings and drives into LaunchInput each frame and
// uploads what this returns; seeds.ts lays the seeds out from it.
//
// The lattice's radial coordinate is U = asinh(r / CORE_R) (r in
// half-heights): ln r plus a constant far from the centre, so cells there
// grow in proportion to r, but linear in r inside CORE_R, so near the centre
// cells stop shrinking and a shift of U carries them outward at a steady
// speed rather than freezing them. That is what the reference does: its
// cells near the core are bigger than a pure ln r lattice would make them,
// and they leave the core faster than a pure zoom would carry them
// (docs/scenes/chaikin.md's Measurements).
//
// - **Zoom `z`.** How far the lattice has flown outward, in U. Every seed's
//   screen U is its lattice U plus `z`. It grows without bound; `splitZoom`
//   cuts it into a whole number of lattice rows (wrapped to the hash period)
//   and a fraction, in float64, so the GPU never sees the raw value.
// - **Front.** A seed is alive only once it is past the front; inside it
//   there is one central cell, the dark eye the scene opens with. Births fill
//   in from a ring about twice its radius while the ring closes on the
//   centre — in ln r, `front = FRONT_START − FRONT_RATE·τ`, floored at
//   FRONT_FLOOR; `frontU` is the same front in U, what the shader compares
//   seeds against. `τ` is the launch clock: it starts at 0 when the scene
//   mounts and runs faster the louder the music is.
// - **Relaunch.** A drop eases the front back out toward FRONT_START over
//   RELAUNCH_SEC, swallowing the cells it passes into the central cell, and
//   resets `τ` to match where it stopped, so the intro replays from there.
//   The zoom rides `τ` (zoomIntro), so a full relaunch also slows the zoom
//   and ramps it back up.
// - **Kicks.** Each stamps a band of extra "child" seeds (seeds.ts's
//   childAlive), sends a ring of light outward (ringsNow, kickRing) and throws
//   the zoom forward. This file keeps the last KICK_SLOTS of them as a ring
//   buffer of where the zoom was when each landed, how old it is and how strong.
// - **Eye.** The centre of the zoom wanders off the frame's centre as the zoom
//   goes (eyeAt), so the composition isn't the same ten seconds later.
//
// Where each number comes from is in docs/scenes/chaikin.md's Measurements.

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/** Births start on a ring at this ln r. The central cell reaches about half
 *  way to it, so the hole stays under a third of the frame height. */
export const FRONT_START = Math.log(0.66);
/** How fast the front closes on the centre, in ln r per launch second. */
export const FRONT_RATE = 0.35;
/** The launch clock runs at TAU_FLOOR + TAU_GAIN · the Speed drive: music
 *  closes the hole, silence closes it slowly, and SPEED_REST gives 1. */
const TAU_FLOOR = 0.35;
const TAU_GAIN = 1.3;
/** Where the lattice's U stops following ln r and turns linear in r. */
export const CORE_R = 0.2;
/** The front stops closing here (ln r), so a small dark eye stays at the centre
 *  of the zoom. It also covers the innermost cells, which are narrower in
 *  angle than in radius and draw as splinters. */
export const FRONT_FLOOR = Math.log(0.13);
/** The zoom opens at ZOOM_OPEN of its speed and reaches all of it by
 *  ZOOM_RAMP_END seconds of `τ`. */
export const ZOOM_OPEN = 0.4;
export const ZOOM_RAMP_END = 6;
/** Cruise zoom at Speed 1 with a middling drive reading, U per second. */
export const K_CRUISE = 0.24;
/** k = K_CRUISE · speed · (SPEED_FLOOR + SPEED_GAIN · drive): the floor keeps
 *  the cells drifting in silence. */
export const SPEED_FLOOR = 0.12;
export const SPEED_GAIN = 1.36;
/** The drive reading with nothing plugged in. */
export const SPEED_REST = 0.5;
export const RELAUNCH_SEC = 0.6;
export const KICK_SLOTS = 8;
/** Shortest gap between two kick stamps — a bass roll mustn't fill every
 *  slot in one beat. */
const KICK_MIN_GAP_SEC = 0.15;
/** A kick's children are gone this long after it lands. */
export const KICK_LIFE_SEC = 1.2;
/** The ring of light each kick sends out: it bursts and slows, toward a radius
 *  of RING_REACH (the corner is about 2 away) by RING_TAU_SEC, is RING_WIDTH
 *  wide and fades between two ages. A ring at a steady speed covers more of the
 *  frame the older it is, which reads as movement after the kick, not on it. */
const RING_REACH = 2.5;
const RING_TAU_SEC = 0.2;
export const RING_WIDTH = 0.38;
const RING_FADE_LO = 0.16;
const RING_FADE_HI = 0.52;
/** As many rings as KICK_MIN_GAP_SEC lets live at once. */
export const RING_SLOTS = 4;
/** How long the eye's flare after a kick lasts. */
const FLARE_SEC = 0.13;
/** Each kick also throws the zoom forward: this much U at full strength and
 *  Speed 1, in about LUNGE_SEC. */
const LUNGE = 0.2;
const LUNGE_SEC = 0.05;
const LUNGE_SPEED_MAX = 2;
/** The trail a dot leaves toward the eye: this many seconds of flight, at most
 *  TRAIL_MAX of its radius (about a cell, as far as glsl.ts searches). */
const TRAIL_SEC = 0.2;
const TRAIL_MAX = 0.14;
/** The eye wanders off the centre as the zoom goes: how far across and down
 *  (half-heights; eyeAt narrows the first on a portrait screen), and radians per U of zoom. */
const WANDER = [0.42, 0.2] as const;
const WANDER_RATE = [0.7, 1.13] as const;
/** Lattice rows wrap at this period for the hash (a power of two — seeds.ts
 *  masks the row index with ROW_PERIOD − 1). */
export const ROW_PERIOD = 65536;

export interface LaunchState {
  /** Zoom, in lattice U. float64; see splitZoom. */
  z: number;
  /** Launch clock, seconds since the (virtual) start of the intro. */
  tau: number;
  /** Relaunch ease: from/to front (ln r) and elapsed time; `relT < 0` = none. */
  relFrom: number;
  relTo: number;
  relT: number;
  kickZ: Float64Array;
  kickAge: Float32Array;
  kickAmp: Float32Array;
  kickNext: number;
  lastKickSec: number;
  /** Length of the dots' trails, as a share of their radius. */
  trail: number;
}

export function createLaunchState(): LaunchState {
  return {
    z: 0,
    tau: 0,
    relFrom: 0,
    relTo: 0,
    relT: -1,
    kickZ: new Float64Array(KICK_SLOTS),
    kickAge: new Float32Array(KICK_SLOTS).fill(KICK_LIFE_SEC),
    kickAmp: new Float32Array(KICK_SLOTS),
    kickNext: 0,
    lastKickSec: -1e9,
    trail: 0,
  };
}

/** The lattice coordinate of radius r. */
export function latticeU(r: number): number {
  return Math.asinh(r / CORE_R);
}

/** The front (ln r) at launch time `tau`, floored. */
export function frontAt(tau: number): number {
  return Math.max(FRONT_START - FRONT_RATE * tau, FRONT_FLOOR);
}

/** 0 → 1 as the launch clock passes the zoom ramp. */
export function zoomIntro(tau: number): number {
  return ZOOM_OPEN + (1 - ZOOM_OPEN) * smoothstep(0, ZOOM_RAMP_END, tau);
}

/** How far the light round the eye flares for the kick just landed, 0..1. */
export function kickFlare(s: Pick<LaunchState, "kickAge" | "kickAmp">): number {
  let f = 0;
  for (let i = 0; i < KICK_SLOTS; i++) f = Math.max(f, s.kickAmp[i] * Math.exp(-s.kickAge[i] / FLARE_SEC));
  return f;
}

/** The rings now crossing the frame: their radii, and their strengths with the
 *  fade in them (0 = no ring). */
export interface Rings {
  r: Float32Array;
  amp: Float32Array;
}

export const createRings = (): Rings => ({ r: new Float32Array(RING_SLOTS), amp: new Float32Array(RING_SLOTS) });

export function ringsNow(s: Pick<LaunchState, "kickAge" | "kickAmp">, out: Rings): Rings {
  out.amp.fill(0);
  let n = 0;
  for (let i = 0; i < KICK_SLOTS && n < RING_SLOTS; i++) {
    const age = s.kickAge[i];
    if (s.kickAmp[i] <= 0 || age >= RING_FADE_HI) continue;
    out.r[n] = RING_REACH * (1 - Math.exp(-age / RING_TAU_SEC));
    out.amp[n] = s.kickAmp[i] * (1 - smoothstep(RING_FADE_LO, RING_FADE_HI, age));
    n++;
  }
  return out;
}

/** The strongest ring at radius `r`, 0..1. glsl.ts's `kickRing` is the same
 *  formula: the cells it lights are the ones this pushes. */
export function kickRing(rings: Rings, r: number): number {
  let ring = 0;
  for (let i = 0; i < RING_SLOTS; i++) {
    if (rings.amp[i] <= 0) continue;
    const x = (r - rings.r[i]) / RING_WIDTH;
    ring = Math.max(ring, rings.amp[i] * Math.exp(-x * x));
  }
  return ring;
}

export interface LaunchInput {
  timeSec: number;
  dtSec: number;
  /** Speed setting (0 freezes the zoom). */
  speed: number;
  /** Speed's drive reading. */
  speedDrive: number;
  /** A drop fired this frame: how far back toward FRONT_START the front
   *  goes, as a share of the radius, 0..1; 0 or null = none. */
  relaunch: number | null;
  /** A kick fired this frame: how strong its band of children is, 0..1;
   *  0 or null = none. */
  kick: number | null;
}

export interface LaunchOutput {
  /** The front, ln r. */
  front: number;
  /** The front in lattice U — what the shader compares seeds against. */
  frontU: number;
  /** This frame's zoom rate, U per second. */
  k: number;
}

/** Advances the clock by one frame, mutating `s`. */
export function stepLaunch(s: LaunchState, inp: LaunchInput): LaunchOutput {
  const dt = Math.max(0, inp.dtSec);
  let front: number;
  if (s.relT >= 0) {
    s.relT += dt;
    const w = smoothstep(0, RELAUNCH_SEC, s.relT);
    front = s.relFrom + (s.relTo - s.relFrom) * w;
    if (s.relT >= RELAUNCH_SEC) s.relT = -1;
    s.tau = (FRONT_START - front) / FRONT_RATE;
  } else {
    s.tau += dt * (TAU_FLOOR + TAU_GAIN * Math.max(0, inp.speedDrive));
    front = frontAt(s.tau);
  }

  if (inp.relaunch && inp.relaunch > 0 && s.relT < 0) {
    s.relFrom = front;
    // Linear in radius, not in ln r, or the low half of the slider would open
    // a hole too small to see.
    const r = Math.exp(front);
    s.relTo = Math.log(r + (Math.exp(FRONT_START) - r) * Math.min(1, inp.relaunch));
    s.relT = 0;
  }

  const k = K_CRUISE * Math.max(0, inp.speed) * (SPEED_FLOOR + SPEED_GAIN * Math.max(0, inp.speedDrive)) * zoomIntro(s.tau);
  let dz = k * dt;
  const lunge = LUNGE * Math.min(LUNGE_SPEED_MAX, Math.max(0, inp.speed));
  for (let i = 0; i < KICK_SLOTS; i++) {
    if (s.kickAmp[i] <= 0) continue;
    const t = s.kickAge[i] / LUNGE_SEC;
    dz += lunge * s.kickAmp[i] * (Math.exp(-t) - Math.exp(-t - dt / LUNGE_SEC));
  }
  s.z += dz;
  if (dt > 0) s.trail = Math.max(s.trail * Math.exp(-dt / TRAIL_SEC), Math.min(TRAIL_MAX, (dz / dt) * TRAIL_SEC));

  for (let i = 0; i < KICK_SLOTS; i++) {
    // Compared before the store: the Float32Array rounds KICK_LIFE_SEC down.
    const age = s.kickAge[i] + dt;
    if (age >= KICK_LIFE_SEC) s.kickAmp[i] = 0;
    s.kickAge[i] = Math.min(KICK_LIFE_SEC, age);
  }
  // timeSec starts again near 0 when the audio source changes, hence the abs.
  if (inp.kick && inp.kick > 0 && Math.abs(inp.timeSec - s.lastKickSec) >= KICK_MIN_GAP_SEC) {
    const i = s.kickNext;
    s.kickZ[i] = s.z;
    s.kickAge[i] = 0;
    s.kickAmp[i] = Math.min(1, inp.kick);
    s.kickNext = (i + 1) % KICK_SLOTS;
    s.lastKickSec = inp.timeSec;
  }

  return { front, frontU: latticeU(Math.exp(front)), k };
}

/** Where the eye is, in half-heights from the centre of a room `aspect` wide. */
export function eyeAt(z: number, aspect: number): [number, number] {
  return [WANDER[0] * Math.min(1, aspect) * Math.sin(WANDER_RATE[0] * z), WANDER[1] * Math.sin(WANDER_RATE[1] * z)];
}

/** The zoom cut into lattice rows for the GPU: `row` is the whole number of
 *  rows wrapped to ROW_PERIOD (exact in fp32), `frac` the remainder in
 *  [0, 1). Computed in float64 so a session of any length keeps sub-pixel
 *  motion. */
export function splitZoom(z: number, delta: number): { row: number; frac: number } {
  const rows = z / delta;
  const whole = Math.floor(rows);
  let frac = rows - whole;
  if (Math.fround(frac) >= 1) frac = 0;
  const row = whole - Math.floor(whole / ROW_PERIOD) * ROW_PERIOD;
  return { row, frac };
}

/** Each kick slot's zoom distance since it landed (small, so fp32-safe). */
export function kickDeltaZ(s: LaunchState, out: Float32Array): Float32Array {
  for (let i = 0; i < KICK_SLOTS; i++) out[i] = s.kickAmp[i] > 0 ? s.z - s.kickZ[i] : 0;
  return out;
}
