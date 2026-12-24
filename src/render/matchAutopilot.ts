import type { SongChange } from "../audio/songChange.ts";
import { crossedBeatMultiple, METRONOME_BEATS_PER_BAR } from "./metronome.ts";

/**
 * Autopilot with nothing saved: which scene comes next and when, following the
 * song, as a pure state machine. The pads' own Autopilot (setAutopilot.ts)
 * counts bars; this one listens for the song changing (audio/songChange.ts)
 * and keeps the count only as a fallback. app.ts feeds it once per render tick
 * on the device that hears the music and shows the scene it is handed, with
 * sceneTransition.ts's songTransition: a cut on a drop, a fade otherwise. One
 * that won't start is left out and another drawn, so the moment isn't missed.
 *
 * When. A drop, a breakdown or another new part changes the scene, and after
 * MATCH_MAX_BARS with none heard the next bar line does. Only a drop comes
 * sooner than MATCH_MIN_BARS after the last change: missing it is worse than a
 * short stay, so it waits for DROP_MIN_BARS, or DROP_AFTER_DROP_BARS when a
 * drop brought the scene on screen, since the bass coming back from a short
 * rest is not a new one. (On 13 songs that took the stays under five seconds
 * from 35% to 10%, for four of the 45 drops.) A scene picked by hand keeps the
 * full MATCH_MIN_BARS, drop or not. With no music for QUIET_SEC nothing
 * changes and the count starts over when it returns; a shorter rest is part of
 * the song, often the one before a drop.
 *
 * Which. Every scene has an energy, 0 calm to 1 peak (scene.ts's SceneCard),
 * and every moment asks for one: a drop for a high one, a breakdown for a low
 * one, any other for one that follows how full the song is. It draws among
 * the MATCH_NEAREST scenes closest to that, none of them more than MATCH_NEAR
 * further from it than the closest; never the scene on screen, nor the one
 * before it when another fits as well. When the scene on screen fits a drop or
 * a breakdown better than any other by more than MATCH_NEAR, it stays and its
 * count starts over.
 *
 * Ahead. The draw for each kind of moment is made before it comes (peekMatch),
 * so the panel can say what's next, and stepMatch keeps it.
 */

export interface MatchScene {
  id: string;
  energy: number;
}

/** What the tick says. `beats` and `tempo` are AnimFrame's metronomeBeats and
 *  metronomeOn. */
export interface MatchClock {
  timeSec: number;
  beats: number;
  tempo: boolean;
  playing: boolean;
  /** songChange.ts's `fullness`. */
  fullness: number;
  /** What songChange.ts heard since the last step. */
  change: SongChange | null;
}

export type MatchReason = SongChange | "time";

export interface MatchMove {
  sceneId: string;
  why: MatchReason;
}

export const MATCH_MIN_BARS = 8;
export const MATCH_MAX_BARS = 16;
const DROP_MIN_BARS = 1;
const DROP_AFTER_DROP_BARS = 4;
const QUIET_SEC = 2;
/** A bar with no tempo to count it in: 120 bpm, as setAutopilot.ts's. */
const FALLBACK_BEATS_PER_SEC = 2;

const MATCH_DROP_ENERGY = 0.9;
const MATCH_BREAKDOWN_ENERGY = 0.2;
const PART_ENERGY_BASE = 0.25;
const PART_ENERGY_PER_FULLNESS = 0.6;
const MATCH_NEAREST = 3;
const MATCH_NEAR = 0.25;
/** Each scene that won't start costs a shader compile, seen as a stall. */
const SHOW_TRIES = 3;

/** What a moment is drawn for: a drop, a breakdown, or the song as it stands. */
type Mood = "drop" | "breakdown" | "now";
const moodOf = (why: MatchReason): Mood => (why === "drop" || why === "breakdown" ? why : "now");
const NO_PICKS: Readonly<Record<Mood, string | null>> = { drop: null, breakdown: null, now: null };

export interface MatchState {
  /** No music for QUIET_SEC: whoever feeds this also resets its songChange.ts. */
  quiet: boolean;
  lastPlayingSec: number;
  /** Beats that went by with this scene on screen. */
  counted: number;
  /** The clock `last` was read off; null while nothing is counted. */
  counting: "beats" | "seconds" | null;
  last: number;
  /** The scene on screen, what brought it (null: it was there when this was
   *  switched on) and the one before it. */
  on: string | null;
  why: MatchReason | "hand" | null;
  previous: string | null;
  picks: Record<Mood, string | null>;
}

export function createMatch(): MatchState {
  return {
    quiet: true,
    lastPlayingSec: -Infinity,
    counted: 0,
    counting: null,
    last: 0,
    on: null,
    why: null,
    previous: null,
    picks: { ...NO_PICKS },
  };
}

const energyFor = (mood: Mood, fullness: number): number =>
  mood === "drop" ? MATCH_DROP_ENERGY
  : mood === "breakdown" ? MATCH_BREAKDOWN_ENERGY
  : PART_ENERGY_BASE + PART_ENERGY_PER_FULLNESS * fullness;

/** The scenes a moment draws from; none when the one on screen should stay. */
function fitting(pool: readonly MatchScene[], on: MatchScene, previous: string | null, mood: Mood, fullness: number): string[] {
  const wanted = energyFor(mood, fullness);
  const off = (p: MatchScene): number => Math.abs(p.energy - wanted);
  const others = pool.filter((p) => p.id !== on.id).sort((a, b) => off(a) - off(b));
  if (others.length === 0) return [];
  const best = off(others[0]!);
  if (mood !== "now" && off(on) + MATCH_NEAR < best) return [];
  const near = others.filter((p) => off(p) <= best + MATCH_NEAR).map((p) => p.id);
  const fresh = near.filter((id) => id !== previous);
  return (fresh.length > 0 ? fresh : near).slice(0, MATCH_NEAREST);
}

/** The pick for `mood`, kept while it is still one the moment would draw. */
function pick(s: MatchState, mood: Mood, pool: readonly MatchScene[], on: MatchScene, fullness: number, random: () => number): string | null {
  const from = fitting(pool, on, s.previous, mood, fullness);
  const kept = s.picks[mood];
  if (kept !== null && from.includes(kept)) return kept;
  s.picks[mood] = from.length === 0 ? null : from[Math.min(from.length - 1, Math.floor(random() * from.length))]!;
  return s.picks[mood];
}

/** Someone else changed the scene, or this is the first look at it. */
function noteScene(s: MatchState, on: string): void {
  if (s.on === on) return;
  s.why = s.on === null ? null : "hand";
  s.previous = s.on;
  s.on = on;
  s.counting = null;
  s.picks = { ...NO_PICKS };
}

/** Adds the beats since the last step. The metronome also skips whole beats,
 *  to land on another first beat of the bar (metronome.ts): those are no time
 *  that went by, so only a step's fraction of a beat counts. */
function countBeats(s: MatchState, clock: MatchClock): void {
  const counting = clock.tempo ? "beats" : "seconds";
  const at = clock.tempo ? clock.beats : clock.timeSec * FALLBACK_BEATS_PER_SEC;
  if (s.counting === null) s.counted = 0;
  else if (s.counting === counting && at > s.last) s.counted += (at - s.last) % 1;
  s.counting = counting;
  s.last = at;
}

/** Changes the scene when one is due: `show` puts it on and says whether it
 *  did, and `pool`, asked only then, leaves out from then on what it couldn't.
 *  `on` is the scene on screen. Returns the change made. */
export function stepMatch(
  s: MatchState,
  clock: MatchClock,
  pool: () => readonly MatchScene[],
  on: MatchScene,
  show: (move: MatchMove) => boolean,
  random: () => number = Math.random,
): MatchMove | null {
  noteScene(s, on.id);
  if (clock.playing) s.lastPlayingSec = clock.timeSec;
  s.quiet = clock.timeSec - s.lastPlayingSec > QUIET_SEC;
  if (s.quiet) {
    s.counting = null;
    return null;
  }
  const lastAt = s.last;
  countBeats(s, clock);
  const bars = s.counted / METRONOME_BEATS_PER_BAR;
  const dropBars = s.why === "hand" ? MATCH_MIN_BARS : s.why === "drop" ? DROP_AFTER_DROP_BARS : DROP_MIN_BARS;
  let why: MatchReason | null = null;
  if (clock.change !== null && bars >= (clock.change === "drop" ? dropBars : MATCH_MIN_BARS)) why = clock.change;
  // Half a bar early, so it takes the bar line nearest to the limit.
  if (why === null && bars >= MATCH_MAX_BARS - 0.5 && crossedBeatMultiple(lastAt, s.last, METRONOME_BEATS_PER_BAR)) why = "time";
  if (why === null) return null;
  for (let tries = 0; tries < SHOW_TRIES; tries++) {
    const scenes = pool();
    const sceneId = pick(s, moodOf(why), scenes, on, clock.fullness, random);
    if (sceneId === null && scenes.every((p) => p.id === on.id)) return null;
    if (sceneId !== null && !show({ sceneId, why })) continue;
    s.why = why;
    s.counted = 0;
    s.picks = { ...NO_PICKS };
    if (sceneId === null) return null;
    s.previous = on.id;
    s.on = sceneId;
    return { sceneId, why };
  }
  return null;
}

export interface MatchAhead {
  /** The scene each kind of moment would bring; null when the one on screen would stay. */
  drop: string | null;
  breakdown: string | null;
  now: string;
  /** Bars until it changes by itself, if the song doesn't change first. */
  inBars: number;
}

/** What comes next, drawing it now if it isn't yet, for stepMatch to keep. Null with nothing to change to. */
export function peekMatch(
  s: MatchState,
  fullness: number,
  pool: readonly MatchScene[],
  on: MatchScene,
  random: () => number = Math.random,
): MatchAhead | null {
  noteScene(s, on.id);
  const now = pick(s, "now", pool, on, fullness, random);
  if (now === null) return null;
  const counted = s.counting === null ? 0 : s.counted / METRONOME_BEATS_PER_BAR;
  return {
    drop: pick(s, "drop", pool, on, fullness, random),
    breakdown: pick(s, "breakdown", pool, on, fullness, random),
    now,
    inBars: Math.max(0, Math.ceil(MATCH_MAX_BARS - counted)),
  };
}
