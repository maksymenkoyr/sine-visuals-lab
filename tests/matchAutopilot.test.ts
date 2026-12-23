import { describe, expect, it } from "vitest";
import type { SongChange } from "../src/audio/songChange.ts";
import {
  createMatch,
  MATCH_MAX_BARS,
  MATCH_MIN_BARS,
  peekMatch,
  restartMatch,
  stepMatch,
  type MatchMove,
  type MatchScene,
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
const energy = (id: string) => POOL.find((p) => p.id === id)!.energy;
const SEC_PER_BEAT = 0.5;

interface Song {
  bars: number;
  /** Changes by the bar they are heard on. */
  changes?: Record<number, SongChange>;
  intensity?: (bar: number) => number;
  playing?: (bar: number) => boolean;
  tempo?: (bar: number) => boolean;
}

/** Plays a song at 60 frames a second and returns every scene change with its bar. */
function play(song: Song, { pool = POOL, on = "even", random = (() => 0.5) as () => number, state = createMatch() } = {}) {
  const moves: Array<MatchMove & { bar: number }> = [];
  const due = Object.entries(song.changes ?? {}).map(([bar, change]) => ({ bar: Number(bar), change }));
  for (let i = 0; i / 60 / SEC_PER_BEAT / 4 < song.bars; i++) {
    const timeSec = i / 60;
    const beats = timeSec / SEC_PER_BEAT;
    const bar = beats / 4;
    const heard = due.length > 0 && bar >= due[0]!.bar ? due.shift()!.change : null;
    const tempo = song.tempo?.(bar) ?? true;
    const move = stepMatch(
      state,
      { timeSec, beats: tempo ? beats : 0, tempo, playing: song.playing?.(bar) ?? true, intensity: song.intensity?.(bar) ?? 0.5, change: heard },
      pool,
      on,
      random,
    );
    if (move) {
      on = move.sceneId;
      moves.push({ ...move, bar });
    }
  }
  return moves;
}

describe("autopilot that follows the song", () => {
  it("cuts high on a drop, fades slowly into a calm scene on a breakdown", () => {
    const moves = play({ bars: 40, changes: { 8: "drop", 24: "breakdown", 32: "drop" } });
    expect(moves.map((m) => [m.why, m.bar, m.fadeBeats])).toEqual([["drop", 8, 0], ["breakdown", 24, 8], ["drop", 32, 0]]);
    expect(moves.map((m) => energy(m.sceneId) >= 0.6)).toEqual([true, false, true]);
    expect(energy(moves[1]!.sceneId)).toBeLessThanOrEqual(0.35);
  });

  it("meets any other new part with a scene as energetic as the song", () => {
    const at = (intensity: number) => play({ bars: 10, changes: { 9: "part" }, intensity: () => intensity })[0]!;
    expect([at(0).why, at(0).fadeBeats]).toEqual(["part", 4]);
    expect(energy(at(0).sceneId)).toBeLessThan(energy(at(1).sceneId));
  });

  it("changes by itself on a bar line when the song doesn't for a while", () => {
    const moves = play({ bars: 3 * MATCH_MAX_BARS + 2 });
    expect(moves.map((m) => [m.why, Math.round(m.bar)])).toEqual([1, 2, 3].map((k) => ["time", k * MATCH_MAX_BARS]));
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
    const moves = play({ bars: 16, changes: { 4: "drop", 6: "drop", 9: "drop" } });
    expect(moves.map((m) => Math.round(m.bar))).toEqual([4, 9]);
  });

  it("changes nothing in a quiet room, and starts counting again when the music does", () => {
    expect(play({ bars: 80, playing: () => false, changes: { 20: "drop" } })).toEqual([]);
    const paused = play({ bars: 60, playing: (bar) => bar < 10 || bar >= 20 });
    expect(Math.round(paused[0]!.bar)).toBe(20 + MATCH_MAX_BARS);
  });

  it("keeps counting through a rest before the drop", () => {
    const moves = play({ bars: 14, playing: (bar) => bar < 9 || bar >= 9.5, changes: { 9.6: "drop" } });
    expect(moves.map((m) => m.why)).toEqual(["drop"]);
  });

  it("counts in seconds without a tempo, and keeps the count when one is found", () => {
    expect(play({ bars: MATCH_MAX_BARS + 1, tempo: () => false }).map((m) => Math.round(m.bar))).toEqual([MATCH_MAX_BARS]);
    expect(play({ bars: MATCH_MAX_BARS + 1, tempo: (bar) => bar >= 7 }).map((m) => Math.round(m.bar))).toEqual([MATCH_MAX_BARS]);
  });

  it("never shows the scene on screen again, nor the one before it while there are others", () => {
    let seed = 1;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const shown = ["even", ...play({ bars: 60 * MATCH_MAX_BARS }, { random }).map((m) => m.sceneId)];
    expect(shown.length).toBeGreaterThan(50);
    shown.forEach((id, i) => expect([shown[i - 1], shown[i - 2]]).not.toContain(id));
    const two = play({ bars: 3 * MATCH_MAX_BARS + 1 }, { pool: POOL.slice(3, 5) }).map((m) => m.sceneId);
    expect(two).toEqual(["lively", "even", "lively"]);
  });

  it("does nothing with no other scene to show", () => {
    expect(play({ bars: 40, changes: { 8: "drop" } }, { pool: [POOL[3]!] })).toEqual([]);
    expect(peekMatch(createMatch(), 0.5, [POOL[3]!], "even")).toBeNull();
  });

  it("says ahead what each moment would bring, and keeps its word", () => {
    const state = createMatch();
    let n = 0;
    const random = () => [0.1, 0.9, 0.4, 0.7][n++ % 4]!;
    const ahead = peekMatch(state, 0.5, POOL, "even", random)!;
    expect(ahead.inBars).toBe(MATCH_MAX_BARS);
    expect(peekMatch(state, 0.5, POOL, "even", random)).toEqual(ahead);
    expect(play({ bars: 9, changes: { 8: "drop" } }, { state, random })[0]!.sceneId).toBe(ahead.drop);
  });

  it("starts the count over when a scene is picked by hand", () => {
    const state = createMatch();
    play({ bars: 7 }, { state });
    expect(peekMatch(state, 0.5, POOL, "even")!.inBars).toBe(MATCH_MAX_BARS - 6);
    restartMatch(state);
    expect(peekMatch(state, 0.5, POOL, "even")!.inBars).toBe(MATCH_MAX_BARS);
  });
});
