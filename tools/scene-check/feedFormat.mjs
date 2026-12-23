// The layout of a recorded feed, shared by the node side that writes it
// (feeds.ts) and the page that plays it back (shell.mjs): one row of floats per
// frame, in FIELDS' order. Bump FEED_VERSION when the fields or the chain that
// fills them change, and the feeds are made again on the next run.

export const FEED_VERSION = 1;
export const FEED_FPS = 60;
const BANDS = 24;

/** FeatureFrame's own numbers and flags, besides its bands. */
export const FRAME_FIELDS = ["energy", "level", "hats", "lead", "onset", "pulseOnset", "gateOff", "bpm", "onsetPhase"];
/** EngineReading's numbers and flags. `surgeKind` is a word, so it stays out
 *  and plays back as a kick. */
export const ENGINE_FIELDS = [
  "low", "mid", "high", "kick", "snare", "hat", "hitLevel", "surge", "blocked", "music",
  "confidence", "beatTime", "downbeatTime", "downbeatConfidence", "updates",
];
/** SongFrame's numbers and flags. */
export const SONG_FIELDS = [
  "kick", "clap", "hat", "chord", "clapLevel", "hatLevel", "chordLevel", "keys", "loudness", "dropLevel", "playing",
];
export const FIELDS = [
  ...Array.from({ length: BANDS }, (_, i) => `band.${i}`),
  ...FRAME_FIELDS,
  ...ENGINE_FIELDS.map((k) => `engine.${k}`),
  ...SONG_FIELDS.map((k) => `song.${k}`),
];

const FRAME_FLAGS = new Set(["onset", "pulseOnset", "gateOff"]);
const ENGINE_FLAGS = new Set(["blocked", "music"]);
const SONG_FLAGS = new Set(["kick", "clap", "hat", "chord"]);

/** Row `i` of a feed as the FeatureFrame the app would have drawn from, `time`
 *  seconds into the run. Beat times are on the feed's own clock, so they are
 *  moved by the same amount as the frame. */
export function frameAt(data, i, time) {
  const o = i * FIELDS.length;
  const shift = time - i / FEED_FPS;
  let p = o + BANDS;
  const frame = { time, bands: data.slice(o, o + BANDS), engine: {}, song: {} };
  for (const k of FRAME_FIELDS) {
    const v = data[p++];
    frame[k] = FRAME_FLAGS.has(k) ? v > 0 : v;
  }
  for (const k of ENGINE_FIELDS) {
    const v = data[p++];
    frame.engine[k] = ENGINE_FLAGS.has(k) ? v > 0 : v;
  }
  for (const k of SONG_FIELDS) {
    const v = data[p++];
    frame.song[k] = SONG_FLAGS.has(k) ? v > 0 : v;
  }
  frame.engine.surgeKind = "kick";
  if (Number.isFinite(frame.engine.beatTime)) frame.engine.beatTime += shift;
  if (Number.isFinite(frame.engine.downbeatTime)) frame.engine.downbeatTime += shift;
  return frame;
}
