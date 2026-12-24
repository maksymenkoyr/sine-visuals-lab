/**
 * Ember's clocks and burners, kept out of the GL code so they can be
 * tested: the swell that takes the fire from a low glow to a full screen and
 * back, the kick lift that throws it upward, and the row of burners along
 * the bottom that feed the fluid sim its dye and its upward push.
 *
 * The swell's shape is measured, not designed: `SWELL_SHAPE` is the
 * reference loop's mean frame brightness in even steps across its period
 * (the `/ref` bundle `vg2cB1EeJpo`, folded on its loop length; the numbers
 * are in docs/scenes/ember.md's Measurements), rescaled to 0..1. The
 * reference is silent and loops on a timer, so the period here is ours: a
 * whole number of bars at the tempo the beat clock holds, falling back to
 * that many bars at `REST_BPM` with no tempo, where it spans the
 * reference's own period.
 */

/** Mean brightness across one loop of the reference, darkest = 0, brightest = 1. */
export const SWELL_SHAPE = [0.23, 0, 0.1, 0.41, 0.7, 0.86, 0.85, 0.83, 0.93, 1, 0.9, 0.7, 0.69, 0.78, 0.77, 0.61] as const;

/** The tempo the swell keeps with no tempo held. */
export const REST_BPM = 120;
const BEATS_PER_BAR = 4;
/** How many bars one swell takes: at REST_BPM, the reference's own loop. */
export const SWELL_BARS = 4;

/** How long a kick's lift takes to arrive, and how long it takes to fall back. */
const LIFT_ATTACK_SEC = 0.06;
const LIFT_FALL_SEC = 0.55;
/** The same for the flash at the fuel: short enough to be over before the
 *  next beat at any dance tempo. */
const FLASH_ATTACK_SEC = 0.03;
const FLASH_FALL_SEC = 0.22;

/** The most the swell bends its own rate to meet the bar line. */
const STEER_MAX = 0.25;
/** How fast it closes a gap, per second. */
const STEER_PER_SEC = 0.5;
/** Where SWELL_SHAPE is lowest: that lands on a downbeat, and the surge climbs from it. */
const SWELL_LOW = 1 / SWELL_SHAPE.length;
/** How long the push at the start of a bar takes to arrive. */
const BAR_ATTACK_SEC = 0.08;

/** The swell at phase `c` (wraps), interpolated smoothly between the measured steps. */
export function swellAt(c: number): number {
  const n = SWELL_SHAPE.length;
  const x = (c - Math.floor(c)) * n;
  const i = Math.floor(x) % n;
  const f = x - Math.floor(x);
  const s = f * f * (3 - 2 * f);
  return SWELL_SHAPE[i] + (SWELL_SHAPE[(i + 1) % n] - SWELL_SHAPE[i]) * s;
}

/** Swell cycles per second: `bars` bars at the held tempo, eased toward the
 *  rest tempo as the lock fades, so losing the beat never jumps the phase. */
export function swellRate(bars: number, tempoBpm: number, tempoLock: number): number {
  const lock = tempoBpm > 0 ? Math.min(1, Math.max(0, tempoLock)) : 0;
  const bpm = REST_BPM + (tempoBpm - REST_BPM) * lock;
  return bpm / 60 / (BEATS_PER_BAR * Math.max(1, bars));
}

/** The swell's phase a frame later: free-running at swellRate, bent toward the
 *  bar line by up to STEER_MAX while a beat is held, so it settles on the
 *  downbeat without ever jumping or running back. */
export function advanceSwell(phase: number, dtSec: number, beats: number, tempoBpm: number, tempoLock: number): number {
  const rate = swellRate(SWELL_BARS, tempoBpm, tempoLock);
  const lock = tempoBpm > 0 ? Math.min(1, Math.max(0, tempoLock)) : 0;
  const to = beats / (BEATS_PER_BAR * SWELL_BARS) + SWELL_LOW;
  const gap = to - phase - Math.round(to - phase);
  const bend = Math.min(STEER_MAX * rate, Math.max(-STEER_MAX * rate, gap * STEER_PER_SEC)) * lock;
  const next = phase + Math.max(0, dtSec) * (rate + bend);
  return next - Math.floor(next);
}

/** The push at the start of each bar, 0..1; none without a held beat. */
export function barSurge(barPhase: number, tempoBpm: number, tempoLock: number): number {
  if (tempoBpm <= 0) return 0;
  const barSec = (60 * BEATS_PER_BAR) / tempoBpm;
  return Math.min(1, Math.max(0, tempoLock)) * Math.min(1, (barPhase * barSec) / BAR_ATTACK_SEC) * Math.exp(-4 * barPhase);
}

/** The longest sim step; a slow frame is clamped so the solver stays stable. */
const SIM_DT_MAX = 1 / 30;
/** Sim steps a frame may take to keep up with a fast rise. */
const MAX_STEPS = 2;

/** The sim steps for a frame of `dtSec` at `pace` sim seconds a second. The
 *  second step is granted by the pace alone, never by a long frame: a device
 *  that can't hold 60 frames a second would only fall further behind, so there
 *  the fire slows down instead. */
export function planSteps(dtSec: number, pace: number): { steps: number; dt: number } {
  const simSec = Math.max(0, dtSec * pace);
  const perStep = (sec: number) => Math.ceil(sec / SIM_DT_MAX - 1e-9);
  const steps = Math.min(MAX_STEPS, Math.max(1, Math.min(perStep(pace / 60), perStep(simSec))));
  return { steps, dt: Math.min(SIM_DT_MAX, simSec / steps) };
}

export interface LiftState {
  /** What the kicks asked for, falling back to 0. */
  target: number;
  /** What the shader gets: `target`, reached over the attack time. */
  level: number;
}

export function createLiftState(): LiftState {
  return { target: 0, level: 0 };
}

/** One frame: a kick of `size` (0 for none) raises the target, which falls
 *  away; the shown level chases it, so a kick throws the fire, never snaps it. */
export function advanceLift(s: LiftState, dtSec: number, size: number): number {
  return advanceEnvelope(s, dtSec, size, LIFT_ATTACK_SEC, LIFT_FALL_SEC);
}

/** The same kick as light at the fuel, there and gone before the fluid answers. */
export function advanceFlash(s: LiftState, dtSec: number, size: number): number {
  return advanceEnvelope(s, dtSec, size, FLASH_ATTACK_SEC, FLASH_FALL_SEC);
}

function advanceEnvelope(s: LiftState, dtSec: number, size: number, attackSec: number, fallSec: number): number {
  const dt = Math.max(0, dtSec);
  s.target = Math.max(s.target * Math.exp(-dt / fallSec), size);
  s.level += (s.target - s.level) * (1 - Math.exp(-dt / attackSec));
  return s.level;
}

/** How many burners sit along the bottom edge — one fluid-sim splat each. */
export const BURNERS = 8;

export interface Burner {
  /** Sim uv, 0..1 across and up. */
  x: number;
  y: number;
  /** -1..1: how hard this burner pushes right now, before any scaling. */
  sway: number;
  /** 0.4..1: this burner's share of the push and the dye. */
  flare: number;
}

/** Burner `i` at time `t`: an even row along the bottom, each one wandering
 *  less than half its spacing so neighbours never cross, flaring and swaying
 *  on its own slow, unrelated periods, so the plumes never rise in step. */
export function burnerAt(i: number, t: number): Burner {
  const k = i + 1;
  const spacing = 1 / BURNERS;
  const wander = 0.4 * spacing * Math.sin(t * (0.11 + 0.023 * k) + 2.1 * k);
  return {
    x: (i + 0.5) * spacing + wander,
    y: 0.02,
    sway: Math.sin(t * (0.19 + 0.031 * k) + 1.3 * k),
    flare: 0.7 + 0.3 * Math.sin(t * (0.27 + 0.041 * k) + 0.7 * k),
  };
}

/** How many stirrers wander through the body: force-only splats, no dye. */
export const STIRRERS = 3;

export interface Stirrer {
  x: number;
  y: number;
  /** Unit direction of the push. */
  dx: number;
  dy: number;
}

/** Stirrer `i` at time `t`: drifting through the middle of the fire on its
 *  own slow loop, its push turning steadily, so the body keeps folding over
 *  even where no plume has reached yet. */
export function stirrerAt(i: number, t: number): Stirrer {
  const k = i + 1;
  const a = t * (0.23 + 0.05 * k) + 2.4 * k;
  return {
    x: 0.5 + 0.38 * Math.sin(t * (0.07 + 0.017 * k) + 1.9 * k),
    y: 0.38 + 0.16 * Math.sin(t * (0.09 + 0.021 * k) + 0.8 * k),
    dx: Math.cos(a),
    dy: Math.sin(a),
  };
}
