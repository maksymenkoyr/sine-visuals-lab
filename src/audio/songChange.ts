import { NUM_BANDS } from "./types.ts";

/**
 * Hears where a song changes, as it plays: a drop, a breakdown or another new
 * part. For what should change once per part of a song rather than once per
 * beat (render/matchAutopilot.ts).
 *
 * It compares the last few beats' spectrum with the 16 beats before them, in
 * plain dB from the live analyser (analyser.ts's readBandsDb), so no level
 * that adapts to the song or to a visitor's setting is in between.
 *
 * - **Drop:** the bass is back. Over the last beat it stands DROP_RISE_DB above
 *   the 16 beats before, and near the loudest it has been lately.
 * - **Breakdown:** the whole spectrum has moved, and the bass fell.
 * - **Part:** the whole spectrum has moved some other way.
 *
 * `fullness` says how full the song is in between: its bass over the last bar
 * against the loudest it has been lately. On the same songs it told a loud bar
 * from a quiet one 86 to 91% of the time; animClock.ts's sectionIntensity, the
 * scenes' own reading of it, did no better than a guess.
 *
 * Measured on 13 full songs (86 to 176 bpm) with a known beat grid, against
 * changes found with the whole file in hand; the numbers are in #863. The Drop
 * signal the scenes use (render/animClock.ts's dropOnset) missed most of the
 * same drops, which is why this doesn't build on it.
 */
export type SongChange = "drop" | "breakdown" | "part";

/** The history is kept in slots this long. */
const SLOT_SEC = 0.05;
/** What the last beats are compared with. */
const BEFORE_BEATS = 16;
/** A drop is heard over the last beat, so it is at most about one beat late. */
const DROP_BEATS = 1;
/** Another change needs a whole bar, or every drum fill would be one. */
const PART_BEATS = 4;
/** The lowest bands: up to about 140 Hz, the kick and the bass. */
const BASS_BANDS = 5;
const DROP_RISE_DB = 12;
/** A drop's bass is within this of the loudest bass lately, so a bass line easing in after a quiet verse isn't one. */
const DROP_NEAR_BEST_DB = 6;
/** How fast "the loudest lately" fades, dB per second. */
const BEST_FADE_DB = 1 / 3;
/** Mean move over all bands that makes a new part. */
const PART_MOVE_DB = 6;
/** The spectrum has to settle to this share of PART_MOVE_DB before the next part counts. */
const PART_REARM = 0.8;
/** A new part whose bass fell by this is a breakdown. */
const BREAKDOWN_FALL_DB = 8;
/** Bass this far under the loudest lately is an empty part of the song. */
const FULLNESS_RANGE_DB = 20;
/** Quieter than this is the room, not the song. */
const FLOOR_DB = -85;
/** Nothing is called before this many beats have been heard: there is nothing to compare with. */
const MIN_BEATS = 12;
/** The slowest tempo the history has room for; slower ones are heard over fewer beats. */
const SLOWEST_BEAT_SEC = 1.1;
/** A beat with no tempo to take it from. */
const NO_TEMPO_BEAT_SEC = 0.5;

const SLOTS = Math.ceil(((BEFORE_BEATS + PART_BEATS) * SLOWEST_BEAT_SEC) / SLOT_SEC);

export interface SongChangeDetector {
  /** 0 a part with no bass, 1 the loudest bass lately; 1 before it can tell. */
  readonly fullness: number;
  /** One frame of the live analyser's bands. Returns the change heard on this
   *  frame, or null. `beatSec` is the length of a beat, 0
   *  when no tempo is known. */
  update(bandsDb: ArrayLike<number>, dtSec: number, beatSec: number): SongChange | null;
  /** Forget the song: the music stopped, or another one is starting. */
  reset(): void;
}

export function createSongChange(): SongChangeDetector {
  const slots = new Float32Array(SLOTS * NUM_BANDS);
  let filled = 0;
  let head = 0;
  const sum = new Float64Array(NUM_BANDS);
  let sumFrames = 0;
  let sumSec = 0;
  let best = -Infinity;
  let bassUp = false;
  let moved = false;
  /** Slots left in which the spectrum's move still belongs to the last drop. */
  let dropSlots = 0;
  let fullness = 1;
  const now = new Float64Array(NUM_BANDS);
  const before = new Float64Array(NUM_BANDS);

  /** Averages `count` slots into `into`, skipping the newest `skip`. */
  function average(into: Float64Array, skip: number, count: number): void {
    into.fill(0);
    for (let k = 0; k < count; k++) {
      const at = ((head - 1 - skip - k + 2 * SLOTS) % SLOTS) * NUM_BANDS;
      for (let b = 0; b < NUM_BANDS; b++) into[b] += slots[at + b];
    }
    for (let b = 0; b < NUM_BANDS; b++) into[b] /= count;
  }

  /** The last `beats` into `now`, the 16 before them (or as many as there are) into `before`. */
  function compare(beats: number, beatSec: number): void {
    const n = Math.max(1, Math.round((beats * beatSec) / SLOT_SEC));
    average(now, 0, Math.min(n, filled - 1));
    average(before, n, Math.max(1, Math.min(Math.round((BEFORE_BEATS * beatSec) / SLOT_SEC), filled - n)));
  }

  const mean = (v: Float64Array, bands: number) => {
    let s = 0;
    for (let b = 0; b < bands; b++) s += v[b];
    return s / bands;
  };

  function step(beatSec: number): SongChange | null {
    const beat = beatSec > 0 ? Math.min(beatSec, SLOWEST_BEAT_SEC) : NO_TEMPO_BEAT_SEC;
    if (filled * SLOT_SEC < MIN_BEATS * beat) return null;

    compare(DROP_BEATS, beat);
    const bass = mean(now, BASS_BANDS);
    best = Math.max(bass, best - BEST_FADE_DB * SLOT_SEC);
    const up =
      bass - mean(before, BASS_BANDS) >= DROP_RISE_DB &&
      bass >= best - DROP_NEAR_BEST_DB &&
      mean(now, NUM_BANDS) >= mean(before, NUM_BANDS);
    const drop = up && !bassUp;
    bassUp = up;

    compare(PART_BEATS, beat);
    fullness = Math.min(1, Math.max(0, 1 + (mean(now, BASS_BANDS) - best) / FULLNESS_RANGE_DB));
    let move = 0;
    for (let b = 0; b < NUM_BANDS; b++) move += Math.abs(now[b] - before[b]);
    move /= NUM_BANDS;
    if (drop) dropSlots = Math.round((PART_BEATS * beat) / SLOT_SEC);
    else if (dropSlots > 0) dropSlots--;
    const part = !moved && dropSlots === 0 && move >= PART_MOVE_DB;
    moved = dropSlots > 0 || part || (moved && move >= PART_MOVE_DB * PART_REARM);

    if (drop) return "drop";
    if (!part) return null;
    return mean(now, BASS_BANDS) - mean(before, BASS_BANDS) <= -BREAKDOWN_FALL_DB ? "breakdown" : "part";
  }

  return {
    get fullness() {
      return fullness;
    },
    update(bandsDb, dtSec, beatSec) {
      for (let b = 0; b < NUM_BANDS; b++) sum[b] += Math.max(FLOOR_DB, bandsDb[b]);
      sumFrames++;
      sumSec += dtSec;
      if (sumSec < SLOT_SEC) return null;
      for (let b = 0; b < NUM_BANDS; b++) slots[head * NUM_BANDS + b] = sum[b] / sumFrames;
      head = (head + 1) % SLOTS;
      filled = Math.min(SLOTS, filled + 1);
      sum.fill(0);
      sumFrames = 0;
      sumSec = Math.min(sumSec - SLOT_SEC, SLOT_SEC);
      return step(beatSec);
    },
    reset() {
      filled = 0;
      head = 0;
      sum.fill(0);
      sumFrames = 0;
      sumSec = 0;
      best = -Infinity;
      bassUp = false;
      moved = false;
      dropSlots = 0;
      fullness = 1;
    },
  };
}
