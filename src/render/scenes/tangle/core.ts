// Pure helpers for Tangle (index.ts), kept free of GL so tests/tangle.test.ts
// can run them under node: the sims' texture sides per quality preset, the
// colours of the near and far threads, which frame of the history a delayed
// colour channel reads, the pull home, the kick's spring and the camera's
// rotation.
import type { QualityPreset } from "../../quality.ts";

/** Side of the position texture per quality preset. The noise is laid out
 *  in uv, so the shapes keep their size at every side; a smaller side only
 *  draws each line from fewer duplicate segments. */
export const SIDE_BY_PRESET: Record<QualityPreset, number> = { high: 256, mid: 192, low: 128, floor: 96 };

/** The same for the outer tangle, which is dim, wide-stroked and needs less. */
export const OUTER_SIDE_BY_PRESET: Record<QualityPreset, number> = { high: 128, mid: 96, low: 64, floor: 64 };

export type Rgb = readonly [number, number, number];
/** Light multipliers for the near and the far threads. The far one is also
 *  darker, which is what sets the two halves of the ball apart. */
export interface TintPair {
  near: Rgb;
  far: Rgb;
}

/** The colours a drop steps through; the scene opens on the first. */
export const TINT_PAIRS: readonly TintPair[] = [
  { near: [1.4, 0.8, 0.34], far: [0.07, 0.19, 0.45] }, // amber, deep blue
  { near: [1.5, 0.42, 0.55], far: [0.03, 0.28, 0.32] }, // rose, teal
  { near: [0.55, 1.3, 0.9], far: [0.24, 0.12, 0.46] }, // mint, violet
];
/** The far threads with Colour at 0: dim, no hue. */
const FAR_WHITE = 0.35;

/** The near or far tint `t` of the way from pair `a` to pair `b`, with
 *  `colour` 0 = white light, 1 = the full tint. */
export function mixTint(half: keyof TintPair, a: number, b: number, t: number, colour: number): Rgb {
  const n = TINT_PAIRS.length;
  const from = TINT_PAIRS[a % n][half];
  const to = TINT_PAIRS[b % n][half];
  const white = half === "near" ? 1 : FAR_WHITE;
  const at = (i: 0 | 1 | 2): number => white + (from[i] + (to[i] - from[i]) * t - white) * colour;
  return [at(0), at(1), at(2)];
}

/** The history slot whose frame time lies closest to `now - delaySec`, among
 *  the slots written so far (a slot never written holds -Infinity). Falls
 *  back to `head` — the frame just drawn — when nothing older exists, so a
 *  fresh start shows white lines rather than black ones. */
export function pickSlot(times: ArrayLike<number>, head: number, now: number, delaySec: number): number {
  if (delaySec <= 0) return head;
  const target = now - delaySec;
  let best = head;
  let bestErr = Math.abs(times[head] - target);
  for (let i = 0; i < times.length; i++) {
    const t = times[i];
    if (!Number.isFinite(t)) continue;
    const err = Math.abs(t - target);
    if (err < bestErr) {
      best = i;
      bestErr = err;
    }
  }
  return best;
}

/** A pull home toward the sphere spread over several warp steps. `amount`
 *  is the share of the way home the positions should travel in all (1 =
 *  all the way), `steps` how many steps it takes. Each step's blend is
 *  amount / (steps − k·amount), which moves a still point by equal shares of
 *  the start-to-home distance and lands it exactly home on the last step
 *  when amount is 1. */
export interface Glide {
  amount: number;
  steps: number;
  taken: number;
}

export function createGlide(): Glide {
  return { amount: 0, steps: 1, taken: 1 };
}

/** Starts a pull, keeping whatever is left of a stronger one in flight. */
export function startGlide(g: Glide, amount: number, steps: number): void {
  const left = g.taken < g.steps ? g.amount * (1 - g.taken / g.steps) : 0;
  g.amount = Math.min(1, Math.max(amount, left));
  g.steps = Math.max(1, Math.round(steps));
  g.taken = 0;
}

/** This step's blend toward home (0 once the glide is spent), advancing it. */
export function glideStep(g: Glide): number {
  if (g.taken >= g.steps || g.amount <= 0) return 0;
  const b = g.amount / (g.steps - g.taken * g.amount);
  g.taken++;
  return Math.min(1, b);
}

/** How far the ball is wrung by kicks: a spring that a kick strikes and that
 *  swings a little past its rest. */
export interface Pluck {
  at: number;
  speed: number;
}

/** The spring's swings a second, and how fast they die (1 = no swing back). */
const PLUCK_HZ = 2.2;
const PLUCK_DAMPING = 0.6;

/** Lets the spring swing for `dt` seconds, in steps short enough to be stable
 *  after a stalled frame. */
export function pluckStep(p: Pluck, dt: number): void {
  const w = 2 * Math.PI * PLUCK_HZ;
  const n = Math.max(1, Math.ceil(dt * 120));
  const h = dt / n;
  for (let i = 0; i < n; i++) {
    p.speed += (-w * w * p.at - 2 * PLUCK_DAMPING * w * p.speed) * h;
    p.at += p.speed * h;
  }
}

/** Strikes the spring so that from rest it swings out to about `reach`. */
export function pluckHit(p: Pluck, reach: number): void {
  // Peak of an impulse on a spring damped this much: speed / w × 0.5.
  p.speed = Math.max(p.speed, (reach * 2 * Math.PI * PLUCK_HZ) / 0.5);
}

/** World-to-view rotation for a camera circling the centre at `yaw` about
 *  the vertical and tilted by `pitch` — column-major, ready for
 *  uniformMatrix3fv. The view looks down -z from +z. */
export function cameraRotation(yaw: number, pitch: number, out: Float32Array = new Float32Array(9)): Float32Array {
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  // R = Rx(pitch) · Ry(yaw); rows of R, written as columns.
  const r00 = cy;
  const r01 = 0;
  const r02 = -sy;
  const r10 = sp * sy;
  const r11 = cp;
  const r12 = sp * cy;
  const r20 = cp * sy;
  const r21 = -sp;
  const r22 = cp * cy;
  out[0] = r00;
  out[1] = r10;
  out[2] = r20;
  out[3] = r01;
  out[4] = r11;
  out[5] = r21;
  out[6] = r02;
  out[7] = r12;
  out[8] = r22;
  return out;
}
