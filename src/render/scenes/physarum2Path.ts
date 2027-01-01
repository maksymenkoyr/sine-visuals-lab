// What Physarum 2 does by itself over a song, and how the music lights it: the
// slow path between arrangements, the lit region with its dark surround, the
// light on the lines and the rings a hit sends through them. Pure JS state that
// physarum2.ts steps once a frame and packs into uniforms; COMPOSITE_FRAG there
// draws the region and the rings.
//
// The path exists because no signal changes much within half a minute
// (docs/scene-factory.md, "Where light and change come from"). It runs on the
// beat while a tempo is held, on plain time while none is, and almost stops in
// silence. Slow change says how far it reaches; its wire only leans on it, a part
// of a round ahead or behind.
import { clamp01, lerp } from "./physarum2Strains.ts";

const TURN = Math.PI * 2;

function smooth(a: number, b: number, x: number): number {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}

/** One round of the path, in beats and, without a tempo, in seconds. */
const PATH_BEATS = 104;
const PATH_SEC = 56;
/** The pace left in silence. */
const PATH_QUIET = 0.12;
/** What the wire reads when unplugged: no lean. */
export const PATH_LEAN_REST = 0.5;
/** How far the wire at its ends puts the path ahead or behind, in rounds, and
 *  the seconds that takes by e: a hit wired here must not jerk the view. */
const PATH_LEAN = 0.16;
const PATH_LEAN_SEC = 2.5;

export interface PathInputs {
  bpm: number;
  /** How sure the beat clock is, 0..1. */
  lock: number;
  loud: number;
}

/** The tempo within one doubling: a tracker that hears a song at half speed
 *  would halve the pace. */
function foldBpm(bpm: number): number {
  let b = bpm;
  while (b < 80) b *= 2;
  while (b >= 160) b /= 2;
  return b;
}

const awake = (loud: number): number => lerp(PATH_QUIET, 1, smooth(0.03, 0.2, loud));

/** The path's place, in rounds, `dtSec` later. */
export function advancePath(at: number, dtSec: number, s: PathInputs): number {
  const pace = s.lock > 0.5 && s.bpm > 0 ? foldBpm(s.bpm) / 60 / PATH_BEATS : 1 / PATH_SEC;
  return at + Math.max(0, dtSec) * pace * awake(s.loud);
}

/** The lean, in rounds to add to the path's place, `dtSec` later: `reading` is
 *  the wire's, 0..1. It slows down with the path, or the view would sweep to
 *  Section's 0 when a song stops. */
export function advanceLean(lean: number, dtSec: number, reading: number, loud: number): number {
  const to = (clamp01(reading) - PATH_LEAN_REST) * 2 * PATH_LEAN;
  return to + (lean - to) * Math.exp((-Math.max(0, dtSec) * awake(loud)) / PATH_LEAN_SEC);
}

/** How much of the path's pace and of the lean a Slow change of `reach` lets
 *  through: none at 0, where the picture stands, and all from a tenth up. */
export const travelShare = (reach: number): number => clamp01(reach / 0.1);

/** What the combed end of the path takes off Wander: a difference and not a
 *  share, or the slider would do nothing there. */
const COMB_WANDER = 0.68;
/** How far Line scale travels to either side of its slider, in octaves. */
const SCALE_OCTAVES = 0.85;
/** Line scale's own ends (the card): the travel stays inside them. */
const SCALE_ENDS = [0.2, 1.5] as const;

/** What the net grows by at `at`: Wander and Line scale, out of step so their
 *  four pairings all come up. `reach` 0 gives both sliders back. */
export function pathNet(at: number, reach: number, wander: number, scale: number): { wander: number; scale: number } {
  const comb = 0.5 - 0.5 * Math.cos(TURN * at);
  const size = Math.sin(TURN * (at * 0.77 + 0.3));
  const wide = scale * 2 ** (reach * SCALE_OCTAVES * size);
  return {
    wander: Math.max(0, wander - reach * comb * COMB_WANDER),
    scale: reach === 0 ? scale : Math.min(Math.max(wide, Math.min(scale, SCALE_ENDS[0])), Math.max(scale, SCALE_ENDS[1])),
  };
}

/** Fills `out` with the lit region's two soft discs at `at`: x, y from the middle
 *  of the frame and a radius, in room heights, then 0. They lie on one another as
 *  one wide region and part into two small ones; `aspect` keeps both inside a
 *  narrow frame. */
export function litRegion(at: number, travel: number, aspect: number, out: Float32Array = new Float32Array(8)): Float32Array {
  const reach = clamp01(travel); // a typed value may go past the slider's end
  const split = reach * smooth(0.25, 0.75, 0.5 - 0.5 * Math.cos(TURN * (at * 1.3 + 0.05)));
  const wideness = Math.min(1.78, Math.max(0.4, aspect));
  const fit = Math.min(1, wideness / 1.6);
  const roam = lerp(0.3, 1.15, reach);
  const x = roam * 0.31 * wideness * Math.sin(TURN * (at * 1.8 + 0.48));
  const y = roam * 0.23 * Math.cos(TURN * (at * 0.85 + 0.3));
  const lean = 0.7 * Math.sin(TURN * at * 0.9);
  const apart = lerp(0.18, 0.58, split) * fit;
  const dx = Math.cos(lean) * apart;
  const dy = Math.sin(lean) * apart * 0.6;
  const pull = lerp(0.8, 0.36, split); // two regions use the room themselves
  out[0] = x * pull - dx;
  out[1] = y * pull - dy;
  out[2] = lerp(0.6, 0.38, split) * Math.max(fit, 0.7);
  out[4] = x * pull + dx;
  out[5] = y * pull + dy;
  out[6] = lerp(0.5, 0.32, split) * Math.max(fit, 0.7);
  return out;
}

/** The light left in silence, while hits land and without them: loudness then has
 *  the light to itself, and a net that only a hit could light would stay dim. */
const LOUD_REST = 0.75;
const LOUD_REST_ALONE = 0.62;
/** The most loudness lights a line by when no hit does, on top of LINE_REST
 *  (COMPOSITE_FRAG in physarum2.ts). */
const LINE_ALONE = 0.76;
/** Above 1 keeps a verse dim and saves the light for the loud part. */
const LOUD_CURVE = 2.5;
/** Seconds the loudness part takes to rise and to fall: any slower and it stands
 *  still, because loudness eased over seconds hardly moves. */
const LOUD_RISE_SEC = 0.05;
const LOUD_FALL_SEC = 0.3;
const BEAT_FALL_SEC = 0.18;
/** Seconds without a hit until loudness has the light: longer than the gap between
 *  two hits of a slow song. */
export const HITS_GONE_SEC = 2.5;
/** A reading under this is a hit's tail, not a hit. */
const HIT_READS = 0.12;
/** The Beat flash from which hits carry all of the light: its default. */
const FLASH_CARRIES = 0.6;
/** The light of a hit from which they do. Softer ones leave a part to loudness, or
 *  a song of soft hits would be darker than one without any. */
const HIT_CARRIES = 0.5;
const SHARE_RISE_SEC = 0.4;
const SHARE_FALL_SEC = 1.5;
/** Two flashes closer than this, in seconds, and the light stays up for FLASH_HELD
 *  instead of dipping a third time: much of the frame flashing more than three times
 *  a second can trigger seizures, and any hit lights the lines, not only a kick. */
const FLASH_PAIR_SEC = 0.335;
const FLASH_HELD_SEC = 0.6;
/** How far a hit has to lift the light to be a flash. */
const FLASH_LIFT = 0.2;

export interface InkLight {
  loud: number;
  beat: number;
  /** Seconds since the last flash. */
  flashed: number;
  /** Seconds the light still stays up. */
  held: number;
  /** Seconds since a hit was last read. */
  since: number;
  /** The light of the strongest hit lately. */
  size: number;
  /** How much of the light the hits carry, 0 to 1: none with Beat flash at 0, its
   *  wire out or a song without hits. */
  share: number;
}

export function createInkLight(): InkLight {
  return { loud: 0, beat: 0, flashed: Number.POSITIVE_INFINITY, held: 0, since: Number.POSITIVE_INFINITY, size: 0, share: 0 };
}

/** The light Brightness gives by itself: all of it from its default up, where
 *  the exposure takes over, and a dim net at its lowest. */
export function brightnessLight(glow: number): number {
  return lerp(0.3, 1, clamp01((glow - 0.1) / (0.35 - 0.1)));
}

/** Steps the light by one frame: `loud` and `hit` are the readings of
 *  Brightness's and Beat flash's wires, `flash` is Beat flash itself. */
export function advanceInkLight(st: InkLight, dtSec: number, loud: number, hit: number, flash: number): void {
  const dt = Math.max(0, dtSec);
  const to = clamp01(loud);
  st.loud = to + (st.loud - to) * Math.exp(-dt / (to > st.loud ? LOUD_RISE_SEC : LOUD_FALL_SEC));
  const h = clamp01(hit);
  const light = h * h; // a pulse's own long tail would keep the lines lit until the next hit
  st.flashed += dt;
  st.held -= dt;
  const kept = st.held > 0 ? st.beat : st.beat * Math.exp(-dt / BEAT_FALL_SEC);
  if (light > kept + FLASH_LIFT) {
    if (st.flashed < FLASH_PAIR_SEC) st.held = FLASH_HELD_SEC;
    st.flashed = 0;
  }
  st.beat = Math.max(light, kept);
  st.since = h > HIT_READS ? 0 : st.since + dt;
  st.size = Math.max(light, st.size * Math.exp(-dt / HITS_GONE_SEC));
  const share = st.since < HITS_GONE_SEC ? clamp01(flash / FLASH_CARRIES) * clamp01(st.size / HIT_CARRIES) : 0;
  st.share = share + (st.share - share) * Math.exp(-dt / (share > st.share ? SHARE_RISE_SEC : SHARE_FALL_SEC));
}

/** The loudness part of the light, up to 1. */
export function loudLight(st: InkLight): number {
  return lerp(lerp(LOUD_REST_ALONE, LOUD_REST, st.share), 1, clamp01(st.loud) ** LOUD_CURVE);
}

/** What the lines get while no hit lights them. */
export function lineAlone(st: InkLight): number {
  return LINE_ALONE * (1 - st.share);
}

export const RING_COUNT = 3;
/** A ring's speed in room heights a second, and the seconds it fades by e. */
const RING_SPEED = 1.3;
const RING_FADE_SEC = 0.28;
/** A hit sooner than this after the last one starts no ring. */
const RING_GAP_SEC = 0.2;
/** How far the reading has to climb in one frame to be a hit. */
const RING_CLIMB = 0.12;

export interface InkRings {
  rings: { x: number; y: number; age: number; size: number }[];
  count: number;
  last: number;
}

export function createInkRings(): InkRings {
  return { rings: Array.from({ length: RING_COUNT }, () => ({ x: 0, y: 0, age: 1e3, size: 0 })), count: 0, last: 0 };
}

/** Ages the rings, starts one when `hit` climbs, and fills `out` with each one's
 *  x, y, radius and strength. They start on the two discs of `region` in turn:
 *  the lit place is where people look. */
export function advanceInkRings(st: InkRings, dtSec: number, hit: number, region: Float32Array, out: Float32Array = new Float32Array(RING_COUNT * 4)): Float32Array {
  for (const r of st.rings) r.age += Math.max(0, dtSec);
  const newest = st.rings[(st.count + RING_COUNT - 1) % RING_COUNT]!;
  if (hit - st.last > RING_CLIMB && newest.age > RING_GAP_SEC) {
    const r = st.rings[st.count % RING_COUNT]!;
    const disc = (st.count % 2) * 4;
    r.x = region[disc]!;
    r.y = region[disc + 1]!;
    r.age = 0;
    r.size = clamp01(hit);
    st.count++;
  }
  st.last = hit;
  st.rings.forEach((r, i) => {
    out[i * 4] = r.x;
    out[i * 4 + 1] = r.y;
    out[i * 4 + 2] = RING_SPEED * r.age;
    out[i * 4 + 3] = r.size * Math.exp(-r.age / RING_FADE_SEC);
  });
  return out;
}
