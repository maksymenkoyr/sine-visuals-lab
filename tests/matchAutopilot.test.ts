import { describe, expect, it } from "vitest";
import type { SongChange } from "../src/audio/songChange.ts";
import {
  createMatch,
  MATCH_MAX_BARS,
  MATCH_MIN_BARS,
  peekMatch,
  stepMatch,
  type MatchMove,
  type MatchScene,
  type MatchState,
} from "../src/render/matchAutopilot.ts";

const POOL: MatchScene[] = [
  { id: "still", energy: 0.05 },
  { id: "calm", energy: 0.2 },
  { id: "easy", energy: 0.35 },
  { id: "even", energy: 0.5 },
  { id: "lively", energy: 0.65 },
  { id: "wild", energy: 0.85 },
  { id: "peak", energy: 0.95 },
];
const scene = (id: string): MatchScene => POOL.find((p) => p.id === id)!;
const energy = (id: string): number => scene(id).energy;
const SEC_PER_BEAT = 0.5;

interface Song {
  bars: number;
  /** Changes by the bar they are heard on. */
  changes?: Record<number, SongChange>;
  fullness?: (bar: number) => number;
  playing?: (bar: number) => boolean;
  tempo?: (bar: number) => boolean;
  /** Beats the metronome's count has skipped by then (metronome.ts, barMoved). */
  skipped?: (bar: number) => number;
  /** Scenes put on by hand, by bar. */
  hand?: Record<number, string>;
}

interface Host {
  pool?: MatchScene[];
  on?: string;
  random?: () => number;
  state?: MatchState;
  /** Scenes that won't start: left out of the pool once tried. */
  broken?: string[];
}

/** Plays a song at 60 frames a second and returns every scene change with its bar. */
function play(song: Song, { pool = POOL, on = "even", random = () => 0.5, state = createMatch(), broken = [] }: Host = {}) {
  const tried: string[] = [];
  const moves: Array<MatchMove & { bar: number }> = [];
  const take = <T>(from: Record<number, T> | undefined) => {
    const due = Object.entries(from ?? {}).map(([bar, what]) => ({ bar: Number(bar), what }));
    return (bar: number): T | null => (due.length > 0 && bar >= due[0]!.bar ? due.shift()!.what : null);
  };
  const changeAt = take(song.changes);
  const handAt = take(song.hand);
  for (let i = 0; i / 60 / SEC_PER_BEAT / 4 < song.bars; i++) {
    const timeSec = i / 60;
    const beats = timeSec / SEC_PER_BEAT;
    const bar = beats / 4;
    on = handAt(bar) ?? on;
    const tempo = song.tempo?.(bar) ?? true;
    const move = stepMatch(
      state,
      {
        timeSec,
        beats: tempo ? beats + (song.skipped?.(bar) ?? 0) : 0,
        tempo,
        playing: song.playing?.(bar) ?? true,
        fullness: song.fullness?.(bar) ?? 0.5,
        change: changeAt(bar),
      },
      () => pool.filter((p) => !tried.includes(p.id)),
      scene(on),
      ({ sceneId }) => !broken.includes(sceneId) || (tried.push(sceneId), false),
      random,
    );
    if (move) {
      on = move.sceneId;
      moves.push({ ...move, bar });
    }
  }
  return moves;
}

const barsOf = (moves: Array<{ bar: number }>) => moves.map((m) => Math.round(m.bar));

describe("autopilot that follows the song", () => {
  it("answers a drop with a high scene and a breakdown with a calm one, as each is heard", () => {
    const moves = play({ bars: 40, changes: { 8: "drop", 24: "breakdown", 32: "drop" } });
    expect(moves.map((m) => [m.why, m.bar])).toEqual([["drop", 8], ["breakdown", 24], ["drop", 32]]);
    expect(energy(moves[0]!.sceneId)).toBeGreaterThanOrEqual(0.65);
    expect(energy(moves[1]!.sceneId)).toBeLessThanOrEqual(0.35);
    expect(energy(moves[2]!.sceneId)).toBeGreaterThanOrEqual(0.65);
  });

  it("meets any other new part with a scene as energetic as the song", () => {
    const at = (fullness: number) => play({ bars: 10, changes: { 9: "part" }, fullness: () => fullness })[0]!;
    expect(at(0).why).toBe("part");
    expect(energy(at(0).sceneId)).toBeLessThan(energy(at(1).sceneId));
  });

  it("changes by itself on a bar line when the song doesn't for a while", () => {
    const moves = play({ bars: 3 * MATCH_MAX_BARS + 2 });
    expect(moves.map((m) => m.why)).toEqual(["time", "time", "time"]);
    expect(barsOf(moves)).toEqual([1, 2, 3].map((k) => k * MATCH_MAX_BARS));
  });

  it("lets a new part wait its turn, but a drop only a bar", () => {
    const early = MATCH_MIN_BARS - 2;
    expect(play({ bars: early + 1, changes: { [early]: "part" } })).toEqual([]);
    expect(play({ bars: early + 1, changes: { [early]: "breakdown" } })).toEqual([]);
    expect(play({ bars: 4, changes: { 0.5: "drop" } })).toEqual([]);
    expect(play({ bars: 4, changes: { 2: "drop" } })).toHaveLength(1);
    expect(play({ bars: 13, changes: { 9: "part", 11: "drop" } }).map((m) => m.why)).toEqual(["part", "drop"]);
  });

  it("takes the bass coming back from a short rest as the same drop", () => {
    expect(barsOf(play({ bars: 16, changes: { 4: "drop", 6: "drop", 9: "drop" } }))).toEqual([4, 9]);
  });

  it("changes nothing in a quiet room, and starts counting again when the music does", () => {
    expect(play({ bars: 80, playing: () => false, changes: { 20: "drop" } })).toEqual([]);
    const paused = play({ bars: 60, playing: (bar) => bar < 10 || bar >= 20 });
    expect(barsOf(paused)[0]).toBe(20 + MATCH_MAX_BARS);
  });

  it("keeps counting through a rest before the drop", () => {
    const moves = play({ bars: 14, playing: (bar) => bar < 9 || bar >= 9.5, changes: { 9.6: "drop" } });
    expect(moves.map((m) => m.why)).toEqual(["drop"]);
  });

  it("counts in seconds without a tempo, and keeps the count when one is found", () => {
    expect(barsOf(play({ bars: MATCH_MAX_BARS + 1, tempo: () => false }))).toEqual([MATCH_MAX_BARS]);
    expect(barsOf(play({ bars: MATCH_MAX_BARS + 1, tempo: (bar) => bar >= 7 }))).toEqual([MATCH_MAX_BARS]);
  });

  it("doesn't take the metronome moving onto another first beat for time that went by", () => {
    const skipped = (bar: number) => 3 * Math.floor(bar / 2);
    const [byItself] = play({ bars: 40, skipped });
    expect(Math.abs(byItself!.bar - MATCH_MAX_BARS)).toBeLessThanOrEqual(1);
    const drops = play({ bars: 9, changes: { 3: "drop", 6: "drop", 8: "drop" }, skipped });
    expect(drops.map((m) => Math.round(m.bar))).toEqual([3, 8]);
  });

  it("leaves a scene picked by hand alone for a while, even on a drop", () => {
    const soon = 10 + MATCH_MIN_BARS - 1;
    expect(play({ bars: soon + 1, hand: { 10: "calm" }, changes: { [soon]: "drop" } })).toEqual([]);
    const later = play({ bars: 40, hand: { 10: "calm" }, changes: { [soon + 2]: "drop" } });
    expect(barsOf(later)[0]).toBe(soon + 2);
    expect(barsOf(play({ bars: 40, hand: { 10: "calm" } }))[0]).toBe(10 + MATCH_MAX_BARS);
  });

  it("never shows the scene on screen again, nor the one before it while another fits", () => {
    let seed = 1;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const shown = ["even", ...play({ bars: 60 * MATCH_MAX_BARS }, { random }).map((m) => m.sceneId)];
    expect(shown.length).toBeGreaterThan(50);
    shown.forEach((id, i) => expect([shown[i - 1], shown[i - 2]]).not.toContain(id));
    const two = play({ bars: 3 * MATCH_MAX_BARS + 1 }, { pool: POOL.slice(3, 5) }).map((m) => m.sceneId);
    expect(two).toEqual(["lively", "even", "lively"]);
  });

  it("goes back to the one scene that fits rather than to one that doesn't", () => {
    const few = [scene("still"), scene("lively"), scene("wild"), scene("peak")];
    const moves = play(
      { bars: 50, changes: { 8: "breakdown", 16: "drop", 32: "breakdown", 40: "drop" } },
      { pool: few, on: "peak" },
    );
    expect(moves.map((m) => m.why)).toEqual(["breakdown", "drop", "breakdown", "drop"]);
    expect(moves[0]!.sceneId).toBe("still");
    expect(moves[2]!.sceneId).toBe("still");
    expect(energy(moves[1]!.sceneId)).toBeGreaterThan(0.6);
  });

  it("stays on a scene that suits the moment far better than any other", () => {
    const few = [scene("still"), scene("lively"), scene("wild")];
    const moves = play({ bars: 40, changes: { 10: "breakdown" } }, { pool: few, on: "still" });
    expect(moves.map((m) => m.why)).toEqual(["time"]);
    expect(barsOf(moves)).toEqual([10 + MATCH_MAX_BARS]);
  });

  it("draws another when its pick won't start, so the moment isn't missed", () => {
    const drops = { bars: 14, changes: { 8: "drop", 12.5: "drop" } } as const;
    const moves = play(drops, { broken: ["wild", "peak"] });
    expect(moves.map((m) => [m.why, m.bar])).toEqual([["drop", 8], ["drop", 12.5]]);
    expect(moves.map((m) => m.sceneId)).not.toContain("wild");
  });

  it("goes on as before when nothing it draws will start", () => {
    const state = createMatch();
    const broken = POOL.filter((p) => p.id !== "even").map((p) => p.id);
    expect(play({ bars: 9, changes: { 8: "drop" } }, { state, broken: broken.slice(-3) })).toEqual([]);
    expect(state.on).toBe("even");
    expect(peekMatch(state, 0.5, POOL, scene("even"))!.inBars).toBe(MATCH_MAX_BARS - 8);
  });

  it("does nothing with no other scene to show", () => {
    expect(play({ bars: 40, changes: { 8: "drop" } }, { pool: [scene("even")] })).toEqual([]);
    expect(peekMatch(createMatch(), 0.5, [scene("even")], scene("even"))).toBeNull();
  });

  it("says ahead what each moment would bring, and keeps its word", () => {
    const state = createMatch();
    let n = 0;
    const random = () => [0.1, 0.9, 0.4, 0.7][n++ % 4]!;
    const ahead = peekMatch(state, 0.5, POOL, scene("even"), random)!;
    expect(ahead.inBars).toBe(MATCH_MAX_BARS);
    expect(peekMatch(state, 0.5, POOL, scene("even"), random)).toEqual(ahead);
    expect(play({ bars: 9, changes: { 8: "drop" } }, { state, random })[0]!.sceneId).toBe(ahead.drop);
  });

  it("says how long until it changes by itself, and that a fitting scene would stay", () => {
    const state = createMatch();
    play({ bars: 7 }, { state, on: "still" });
    expect(peekMatch(state, 0.5, POOL, scene("still"))!.inBars).toBe(MATCH_MAX_BARS - 6);
    const few = [scene("still"), scene("wild"), scene("peak")];
    expect(peekMatch(createMatch(), 0.5, few, scene("still"))!.breakdown).toBeNull();
    expect(peekMatch(createMatch(), 0.5, few, scene("still"))!.drop).not.toBeNull();
  });
});
