import type { SongChange } from "../audio/songChange.ts";
import { crossedBeatMultiple, METRONOME_BEATS_PER_BAR } from "./metronome.ts";

/**
 * Autopilot that follows the song, with nothing saved: which scene comes next
 * and when, as a pure state machine. The pads' own Autopilot (setAutopilot.ts)
 * counts bars; this one listens for the song changing (audio/songChange.ts)
 * and keeps the count only as a fallback. app.ts feeds it once per render tick
 * on the device that hears the music and mounts the scene it returns.
 *
 * When, and how:
 * - a drop cuts to a scene near the top of the energy scale;
 * - a breakdown fades slowly into a calm one;
 * - any other new part fades into one as energetic as the song is right now;
 * - after MATCH_MAX_BARS with no change heard, it changes on the next bar line.
 *
 * A new part has to wait until the scene on screen has had MATCH_MIN_BARS. A
 * drop waits for one bar only, since missing it is worse than a short stay, but
 * for DROP_AFTER_DROP_BARS when the scene came with a drop: the bass coming
 * back from a one-bar rest is not a new one. On 13 songs that took the stays
 * under five seconds from 35% to 10%, and four drops in 45 with them. With no
 * music for QUIET_SEC nothing changes, and the count starts over when it
 * returns; a shorter rest is part of the song, often the one before a drop.
 *
 * Which. Every scene has an energy, 0 calm to 1 peak (scene.ts's
 * SceneGallery). It draws one of the MATCH_NEAREST scenes closest to what the
 * moment asks for, never the one on screen, and leaves the scene that just
 * played out of the draw while there are others. The draw for each kind of
 * moment is made ahead (peekMatch), so its code can be loaded and the panel
 * can say what comes next.
 */

export interface MatchScene {
  id: string;
  energy: number;
}

/** What the tick says. `beats`, `tempo` and `intensity` are AnimFrame's
 *  metronomeBeats, metronomeOn and sectionIntensity. */
export interface MatchClock {
  timeSec: number;
  beats: number;
  tempo: boolean;
  playing: boolean;
  intensity: number;
  /** songChange.ts's reading this tick. */
  change: SongChange | null;
}

export type MatchReason = SongChange | "time";

export interface MatchMove {
  sceneId: string;
  why: MatchReason;
  /** Length of the fade in beats; 0 cuts. */
  fadeBeats: number;
}

export const MATCH_MIN_BARS = 8;
export const MATCH_MAX_BARS = 16;
const DROP_MIN_BARS = 1;
const DROP_AFTER_DROP_BARS = 4;
const QUIET_SEC = 2;
/** A bar with no tempo to count it in: 120 bpm, as setAutopilot.ts's. */
const FALLBACK_BEATS_PER_SEC = 2;

export const MATCH_DROP_ENERGY = 0.9;
export const MATCH_BREAKDOWN_ENERGY = 0.2;
const PART_ENERGY_BASE = 0.25;
const PART_ENERGY_PER_INTENSITY = 0.6;
const MATCH_NEAREST = 3;

const FADE_BEATS: Record<MatchReason, number> = { drop: 0, breakdown: 8, part: 4, time: 4 };

/** What a moment is drawn for: a drop, a breakdown, or the song as it stands. */
type Mood = "drop" | "breakdown" | "now";
const MOODS: readonly Mood[] = ["drop", "breakdown", "now"];
const moodOf = (why: MatchReason): Mood => (why === "drop" || why === "breakdown" ? why : "now");

export interface MatchState {
  /** No music for QUIET_SEC: whoever feeds this also resets its songChange.ts. */
  quiet: boolean;
  lastPlayingSec: number;
  /** The clock `start` belongs to; null while nothing is counted. */
  counting: "beats" | "seconds" | null;
  start: number;
  last: number;
  /** What brought the scene on screen; null when it was picked by hand. */
  why: MatchReason | null;
  /** The scene before the one on screen. */
  previous: string | null;
  picks: Record<Mood, string | null>;
}

export function createMatch(): MatchState {
  return { quiet: true, lastPlayingSec: -Infinity, counting: null, start: 0, last: 0, why: null, previous: null, picks: { drop: null, breakdown: null, now: null } };
}

/** A scene was picked by hand, or this was just switched on: the count starts over. */
export function restartMatch(s: MatchState): void {
  s.counting = null;
  s.why = null;
}

const energyFor = (mood: Mood, intensity: number): number =>
  mood === "drop" ? MATCH_DROP_ENERGY
  : mood === "breakdown" ? MATCH_BREAKDOWN_ENERGY
  : PART_ENERGY_BASE + PART_ENERGY_PER_INTENSITY * intensity;

/** The scenes a moment may draw from, nearest first. */
function nearest(pool: readonly MatchScene[], on: string, previous: string | null, energy: number): string[] {
  let from = pool.filter((p) => p.id !== on);
  if (from.length > 1) from = from.filter((p) => p.id !== previous);
  return from
    .sort((a, b) => Math.abs(a.energy - energy) - Math.abs(b.energy - energy))
    .slice(0, MATCH_NEAREST)
    .map((p) => p.id);
}

/** The pick for `mood`, kept while it is still one the moment would draw. */
function pick(s: MatchState, mood: Mood, pool: readonly MatchScene[], on: string, intensity: number, random: () => number): string | null {
  const from = nearest(pool, on, s.previous, energyFor(mood, intensity));
  const kept = s.picks[mood];
  if (kept !== null && from.includes(kept)) return kept;
  s.picks[mood] = from.length === 0 ? null : from[Math.min(from.length - 1, Math.floor(random() * from.length))]!;
  return s.picks[mood];
}

/** Beats since the count began, starting it when the clock is a new one. */
function beatsIn(s: MatchState, clock: MatchClock): number {
  const counting = clock.tempo ? "beats" : "seconds";
  const at = clock.tempo ? clock.beats : clock.timeSec * FALLBACK_BEATS_PER_SEC;
  if (s.counting === null) {
    s.counting = counting;
    s.start = at;
  } else if (s.counting !== counting || at < s.last || at > s.last + MATCH_MIN_BARS * METRONOME_BEATS_PER_BAR) {
    // The tempo came or went, or its count jumped: carry the beats already counted over.
    s.start = at - (s.last - s.start);
    s.counting = counting;
  }
  s.last = at;
  return at - s.start;
}

/** The scene to change to now, or null. `on` is the scene on screen. */
export function stepMatch(
  s: MatchState,
  clock: MatchClock,
  pool: readonly MatchScene[],
  on: string,
  random: () => number = Math.random,
): MatchMove | null {
  if (clock.playing) s.lastPlayingSec = clock.timeSec;
  s.quiet = clock.timeSec - s.lastPlayingSec > QUIET_SEC;
  if (s.quiet) {
    s.counting = null;
    return null;
  }
  const lastAt = s.last;
  const bars = beatsIn(s, clock) / METRONOME_BEATS_PER_BAR;
  let why: MatchReason | null = null;
  if (clock.change === "drop") {
    if (bars >= (s.why === "drop" ? DROP_AFTER_DROP_BARS : DROP_MIN_BARS)) why = "drop";
  } else if (clock.change !== null) {
    if (bars >= MATCH_MIN_BARS) why = clock.change;
  }
  // Half a bar early, so it takes the bar line nearest to the limit.
  if (why === null && bars >= MATCH_MAX_BARS - 0.5 && crossedBeatMultiple(lastAt, s.last, METRONOME_BEATS_PER_BAR)) why = "time";
  if (why === null) return null;
  const sceneId = pick(s, moodOf(why), pool, on, clock.intensity, random);
  if (sceneId === null) return null;
  s.previous = on;
  s.why = why;
  s.start = s.last;
  s.picks = { drop: null, breakdown: null, now: null };
  return { sceneId, why, fadeBeats: FADE_BEATS[why] };
}

export interface MatchAhead {
  /** The scene each kind of moment would bring. */
  drop: string;
  breakdown: string;
  now: string;
  /** Bars until it changes by itself, if the song doesn't change first. */
  inBars: number;
}

/** What comes next, drawing it now if it isn't yet, for stepMatch to keep. Null with nothing to change to. */
export function peekMatch(
  s: MatchState,
  intensity: number,
  pool: readonly MatchScene[],
  on: string,
  random: () => number = Math.random,
): MatchAhead | null {
  const [drop, breakdown, now] = MOODS.map((m) => pick(s, m, pool, on, intensity, random));
  if (!drop || !breakdown || !now) return null;
  const counted = s.counting === null ? 0 : (s.last - s.start) / METRONOME_BEATS_PER_BAR;
  return { drop, breakdown, now, inBars: Math.max(0, Math.ceil(MATCH_MAX_BARS - counted)) };
}
