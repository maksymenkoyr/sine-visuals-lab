/**
 * LED Hearts' motion, kept apart from the shader so it can be tested: the
 * endless zoom's layers, the spin clock, a kick's rings of light, the
 * envelopes a kick, a hit and a drop start, the scene's slow travel over a song
 * and its two arrangements.
 *
 * The zoom is a flat zoom out from the centre (every heart's radial speed is
 * the same multiple of its distance, as measured on the reference; see
 * docs/scenes/ledhearts.md). It is drawn as `LAYERS` lattices of hearts, each
 * a factor `exp(LAYER_STEP)` larger than the last. Every layer grows with the
 * shared log-scale `zoomLog`; when a layer reaches the top of the span it
 * wraps back to the smallest size with a new seed, so the field never
 * repeats and never jumps. The fades in layerFade() hide the wrap.
 */

/** Hearts lattices drawn at once. */
export const LAYERS = 4;
/** Log-scale between neighbouring layers. With LAYERS it spans the measured
 *  heart sizes, smallest to the near ones that fade out. */
export const LAYER_STEP = 0.8;
/** A layer's scale, in half-heights per lattice cell, when it wraps in. */
export const MIN_SCALE = 0.07;
/** Log-scale it takes a new layer to fade in. */
const FADE_IN = 0.9;
/** Log-scale over which a near layer fades out, at the top of the span. */
const FADE_OUT = 0.5;
/** Layer seeds wrap at this power of two: noiseHash's integer hash takes
 *  them as a uint, and a repeat after this many wraps is far past notice. */
const SEED_WRAP = 1024;

const SPAN = LAYERS * LAYER_STEP;

export interface Layer {
  /** Half-heights per lattice cell on screen. */
  scale: number;
  /** Picks the layer's hearts; changes each time the layer wraps. */
  seed: number;
  /** 0 → 1 → 0 across the layer's life. */
  fade: number;
  /** 0 while the layer is in its fade-in or middle, rising to 1 as it fades
   *  out near the camera: the shader softens and reddens it by this. */
  near: number;
}

export function layerAt(zoomLog: number, k: number): Layer {
  const total = zoomLog + k * LAYER_STEP;
  const cycle = Math.floor(total / SPAN);
  const l = total - cycle * SPAN;
  const fadeIn = Math.min(1, l / FADE_IN);
  const near = Math.max(0, Math.min(1, (l - (SPAN - FADE_OUT)) / FADE_OUT));
  return {
    scale: MIN_SCALE * Math.exp(l),
    seed: ((k + LAYERS * cycle) % SEED_WRAP + SEED_WRAP) % SEED_WRAP,
    fade: fadeIn * (1 - near),
    near,
  };
}

/** The layer that is farthest right now; the rest follow in index order, each
 *  nearer than the last. The shader needs them so, to draw near over far. */
export function farthestLayer(zoomLog: number): number {
  const step = Math.floor(zoomLog / LAYER_STEP) % LAYERS;
  return (LAYERS - step) % LAYERS;
}

/** A value an event raised that sinks back to 0 with time constant `tauSec`. */
export function decay(v: number, dtSec: number, tauSec: number): number {
  return v * Math.exp(-dtSec / tauSec);
}

/** `v` as it is up to `knee`; past it the rest is squeezed into `room`, so a
 *  strong wire still shows but never runs away. */
export function levelOff(v: number, knee: number, room: number): number {
  return v <= knee ? v : knee + room * (1 - Math.exp((knee - v) / room));
}

/** Rings of light on the wall at once. A ring takes about a third of a second
 *  to cross a 16:9 wall, so this many let each one finish at up to nine hits a
 *  second; the shader pays for every one at each pixel. */
export const RINGS = 3;
/** How fast a ring of light dies away. */
const RING_TAU_SEC = 0.2;

export interface Rings {
  /** Seconds since each ring left the centre. */
  age: Float32Array;
  /** Each ring's light now; 0 is no ring. */
  light: Float32Array;
}

export function createRings(): Rings {
  return { age: new Float32Array(RINGS), light: new Float32Array(RINGS) };
}

export function advanceRings(rings: Rings, dtSec: number): void {
  for (let i = 0; i < RINGS; i++) {
    rings.age[i] += dtSec;
    rings.light[i] = decay(rings.light[i], dtSec, RING_TAU_SEC);
  }
}

/** Starts a ring in the dimmest one's place, unless even that one is brighter:
 *  a weak hit must not put out a ring still on its way. */
export function startRing(rings: Rings, light: number): void {
  let dimmest = 0;
  for (let i = 1; i < RINGS; i++) if (rings.light[i] < rings.light[dimmest]) dimmest = i;
  if (light <= rings.light[dimmest]) return;
  rings.age[dimmest] = 0;
  rings.light[dimmest] = light;
}

/** The spin clock wraps at this many radians. Each heart turns at a whole
 *  multiple of SPIN_RATE_UNIT times the clock (glsl.ts), so the wrap lands
 *  every heart on a full turn and never shows. */
export const SPIN_RATE_UNIT = 0.5;
const SPIN_WRAP = (2 * Math.PI) / SPIN_RATE_UNIT;

export function wrapSpin(phase: number): number {
  return phase - Math.floor(phase / SPIN_WRAP) * SPIN_WRAP;
}

/** Beats a round of each slow path takes. Out of step, so a song never comes
 *  back to the same picture on the same side. */
const NEAR_BEATS = 96;
const POINT_BEATS = 60;
/** Beats a second the paths move by while no tempo is held. */
const FREE_BEATS = 1.8;
/** Tempo lock past which a beat or a bar can be counted. */
const LOCK_HELD = 0.35;
/** Loudness past which the music counts as playing, and how fast the paths
 *  start and stop. */
export const PLAYING_LEVEL = 0.12;
const PACE_TAU_SEC = 0.8;
/** How far a break draws the field to its deep end, and how gradually. Section
 *  sinks by itself within a minute of steady music, so a break is how far it falls
 *  below where it has just stood: up to BREAK_FROM is none, BREAK_FULL more is all. */
const BREAK_LEAN = 0.6;
const LEAN_TAU_SEC = 2.5;
const STOOD_TAU_SEC = 5;
const BREAK_FROM = 0.2;
const BREAK_FULL = 0.4;
/** How far the point the zoom comes out of wanders, as a share of the half-frame. */
const POINT_REACH = [0.24, 0.2] as const;

export interface Travel {
  /** Beats travelled. It stands still without music. */
  beats: number;
  /** 0 standing still, 1 moving with the music. */
  pace: number;
  /** Where Section has just stood. */
  stood: number;
  lean: number;
}

export function createTravel(): Travel {
  return { beats: 0, pace: 0, stood: 0, lean: 0 };
}

export function advanceTravel(st: Travel, dtSec: number, music: { bpm: number; lock: number; level: number; section: number }): void {
  const playing = Math.min(1, Math.max(0, music.level) / PLAYING_LEVEL);
  st.pace += (playing - st.pace) * (1 - Math.exp(-dtSec / PACE_TAU_SEC));
  const held = music.lock > LOCK_HELD && music.bpm > 0;
  const moved = dtSec * st.pace;
  st.beats += moved * (held ? music.bpm / 60 : FREE_BEATS);
  st.stood += (music.section - st.stood) * (1 - Math.exp(-moved / STOOD_TAU_SEC));
  const lean = BREAK_LEAN * Math.min(1, Math.max(0, st.stood - music.section - BREAK_FROM) / BREAK_FULL);
  st.lean += (lean - st.lean) * (1 - Math.exp(-moved / LEAN_TAU_SEC));
}

/** Where the field stands: 1 is a few giant hearts close by, 0 the reference's
 *  field, -1 a deep field of many small ones. Opens near. */
export function nearOf(st: Travel): number {
  const s = 1.25 * Math.cos((2 * Math.PI * st.beats) / NEAR_BEATS);
  // Eased into its ends, where it stays a while.
  const held = s / Math.sqrt(1 + 0.5 * s * s);
  return Math.max(-1, Math.min(1, held - st.lean));
}

/** The point the zoom comes out of, in half-frames from the middle. */
export function pointOf(st: Travel): [number, number] {
  const a = (2 * Math.PI * st.beats) / POINT_BEATS;
  return [-POINT_REACH[0] * Math.cos(a), POINT_REACH[1] * Math.sin(0.62 * a + 0.5)];
}

/** How much bigger, in log-scale, the hearts are at the near end, and smaller at the
 *  deep end: any smaller and the farthest are single LEDs. */
const NEAR_GROW = 0.5;
const DEEP_SHRINK = 0.06;

export function growOf(near: number): number {
  return near > 0 ? NEAR_GROW * near * near * (2 - near) : -DEEP_SHRINK * near * near * (2 + near);
}

/** The most places in a lattice that hold a heart: any fuller and they read as rows. */
const DENSE_MAX = 0.75;

/** Where in the depth (0 far to 1 near) the deep end is fullest: hearts still large
 *  enough to read. Any farther and the wall fills with specks. */
const FLOCK_AT = 0.42;
const FLOCK_WIDTH = 0.3;

/** The share of a layer's places that hold a heart, for `share` at the reference's
 *  field and the layer's own nearness `depth` (0 to 1). The near end thins the far
 *  layers for giants, the deep end adds a flock and leaves the giants, or the eye
 *  has nowhere to land. */
export function denseOf(share: number, near: number, depth: number): number {
  const off = (depth - FLOCK_AT) / FLOCK_WIDTH;
  const deep = 0.85 * Math.exp(-off * off) + 0.1 * depth;
  return Math.min(DENSE_MAX, share * Math.exp(near > 0 ? near * (-0.15 + 0.6 * depth) : -near * deep));
}

/** A kick's light falls by e in this long. */
export const LIGHT_TAU_SEC = 0.3;

/** Seconds without a kick until the level takes the light back: longer than the
 *  gap between two kicks of a slow song. */
export const KICKS_GONE_SEC = 2.5;
/** Seconds between two kicks' lights at least: much of the frame flashing more
 *  than three times a second can trigger seizures, and hard techno has more kicks
 *  than that. A little under a third, or a steady 175 BPM would lose some to the
 *  rounding of frames. */
const LIGHT_GAP_SEC = 0.33;
/** A kick smaller than this lights the wall by its size, but holds back none after
 *  it and takes no light from the level. */
const KICK_COUNTS = 0.3;
const CARRY_RISE_SEC = 0.4;
const CARRY_FALL_SEC = 1.5;

export interface Carry {
  /** Seconds since a kick last lit the wall. */
  since: number;
  /** How much of the light the kicks carry, 0 to 1. While they do, the wall is
   *  dim between two of them; without any it must not stay so. */
  share: number;
}

export function createCarry(): Carry {
  return { since: Number.POSITIVE_INFINITY, share: 0 };
}

/** `kick` is the size of one landing in this frame, 0 for none, and `amount` the
 *  Kick setting: at 0 no kick lights anything. Returns whether this one may light
 *  the wall. */
export function advanceCarry(st: Carry, dtSec: number, kick: number, amount: number): boolean {
  st.since += dtSec;
  const small = kick < KICK_COUNTS;
  const lights = kick > 0 && (small || st.since >= LIGHT_GAP_SEC);
  if (lights && !small) st.since = 0;
  const to = st.since < KICKS_GONE_SEC ? Math.min(1, Math.max(0, amount)) : 0;
  st.share += (to - st.share) * (1 - Math.exp(-dtSec / (to > st.share ? CARRY_RISE_SEC : CARRY_FALL_SEC)));
  return lights;
}

/** The two arrangements. Rings run to the point the zoom comes out of. */
export const SCATTER = 0;
export const RINGED = 1;
/** Bars an arrangement lasts on Song, seconds without a tempo, and the most
 *  seconds when the bars are slow. */
const LAYOUT_BARS = 8;
const LAYOUT_FREE_SEC = 16;
const LAYOUT_MOST_SEC = 24;
/** A drop changes it at once, but never this soon after a change. */
const LAYOUT_HOLD_SEC = 6;
/** Layers change one after another, farthest first, each dark for a moment only,
 *  so the wall is never empty. */
const LAYER_WAIT_SEC = 0.2;
const LAYER_OUT_SEC = 0.3;
const LAYER_IN_SEC = 0.4;

export interface Layout {
  /** What each layer shows, by layerAt()'s index, and how much of its light it has. */
  form: Float32Array;
  gain: Float32Array;
  wait: Float32Array;
  target: number;
  sec: number;
  bars: number;
  lastBar: number;
}

export function createLayout(target: number): Layout {
  return {
    form: new Float32Array(LAYERS).fill(target),
    gain: new Float32Array(LAYERS).fill(1),
    wait: new Float32Array(LAYERS),
    target,
    sec: 0,
    bars: 0,
    lastBar: 0,
  };
}

/** An arrangement's turn on Song starts now. */
export function startTurn(st: Layout): void {
  st.sec = 0;
  st.bars = 0;
}

/** `far` is farthestLayer() now. */
export function changeLayout(st: Layout, target: number, far: number): void {
  if (target === st.target) return;
  st.target = target;
  startTurn(st);
  for (let k = 0; k < LAYERS; k++) st.wait[(far + k) % LAYERS] = k * LAYER_WAIT_SEC;
}

/** Whether Song changes the arrangement now. Nothing counts in silence. */
export function layoutIsOver(st: Layout, dtSec: number, music: { playing: boolean; barPhase: number; lock: number; drop: boolean }): boolean {
  const newBar = music.barPhase < st.lastBar - 0.5;
  st.lastBar = music.barPhase;
  if (!music.playing) return false;
  st.sec += dtSec;
  const held = music.lock > LOCK_HELD;
  if (held && newBar) st.bars++;
  if (music.drop && st.sec >= LAYOUT_HOLD_SEC) return true;
  return held ? st.bars >= LAYOUT_BARS || st.sec >= LAYOUT_MOST_SEC : st.sec >= LAYOUT_FREE_SEC;
}

export function advanceLayout(st: Layout, dtSec: number): void {
  for (let i = 0; i < LAYERS; i++) {
    if (st.form[i] === st.target) {
      st.gain[i] = Math.min(1, st.gain[i] + dtSec / LAYER_IN_SEC);
      continue;
    }
    st.wait[i] -= dtSec;
    if (st.wait[i] > 0) continue;
    st.gain[i] = Math.max(0, st.gain[i] - dtSec / LAYER_OUT_SEC);
    if (st.gain[i] === 0) st.form[i] = st.target;
  }
}
