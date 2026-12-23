// songChange.ts on made-up spectra: what it must call, and what it must leave
// alone. How it does on real songs is measured outside the repo (#863).
import { describe, expect, it } from "vitest";
import { createSongChange, type SongChange } from "../src/audio/songChange.ts";
import { NUM_BANDS } from "../src/audio/types.ts";

const BEAT = 0.5;
const BASS = 5;

/** A spectrum from its bass, middle and top in dB. */
const sound = (bass: number, mid: number, top: number) =>
  Float32Array.from({ length: NUM_BANDS }, (_, b) => (b < BASS ? bass : b < 14 ? mid : top));

const GROOVE = sound(-20, -30, -40);
const NO_BASS = sound(-65, -32, -42);
const BRIGHT = sound(-20, -18, -22);

/** Plays [beats, spectrum] sections and returns every change with the beat it was called on. */
function hear(sections: ReadonlyArray<readonly [number, Float32Array | ((beat: number) => Float32Array)]>, fps = 60, beatSec = BEAT) {
  const d = createSongChange();
  const calls: Array<[SongChange, number]> = [];
  let from = 0;
  let frame = 0;
  for (const [beats, what] of sections) {
    for (; frame / fps / beatSec < from + beats; frame++) {
      const beat = frame / fps / beatSec;
      const change = d.update(typeof what === "function" ? what(beat) : what, 1 / fps, beatSec);
      if (change) calls.push([change, beat]);
    }
    from += beats;
  }
  return calls;
}

describe("song change", () => {
  it("calls a drop within a beat of the bass coming back", () => {
    const calls = hear([[32, NO_BASS], [32, GROOVE]]);
    expect(calls.map(([c]) => c)).toEqual(["drop"]);
    expect(calls[0]![1]).toBeGreaterThan(32);
    expect(calls[0]![1]).toBeLessThanOrEqual(33.2);
  });

  it("calls a breakdown within a bar or so of the bass leaving", () => {
    const calls = hear([[32, GROOVE], [32, sound(-65, -42, -52)]]);
    expect(calls.map(([c]) => c)).toEqual(["breakdown"]);
    expect(calls[0]![1] - 32).toBeLessThanOrEqual(5);
  });

  it("calls a new part when the rest of the sound moves and the bass stays", () => {
    const calls = hear([[32, GROOVE], [32, BRIGHT]]);
    expect(calls.map(([c]) => c)).toEqual(["part"]);
    expect(calls[0]![1] - 32).toBeLessThanOrEqual(5);
  });

  it("follows a whole song, one call per change", () => {
    const calls = hear([[32, NO_BASS], [64, GROOVE], [32, sound(-65, -45, -55)], [64, BRIGHT]]);
    expect(calls.map(([c]) => c)).toEqual(["drop", "breakdown", "drop"]);
  });

  it("says nothing in a steady groove, kicks and all", () => {
    const kicks = (beat: number) => sound(beat % 1 < 0.3 ? -12 : -34, beat % 1 < 0.1 ? -26 : -32, beat % 0.5 < 0.1 ? -30 : -46);
    expect(hear([[256, kicks]])).toEqual([]);
  });

  it("lets a fill of a beat or two pass", () => {
    expect(hear([[64, GROOVE], [1, NO_BASS], [63, GROOVE], [2, sound(-20, -24, -32)], [64, GROOVE]])).toEqual([]);
  });

  it("says nothing in a quiet room", () => {
    const room = (beat: number) => sound(-88 + 4 * Math.sin(beat * 7), -90, -92);
    expect(hear([[64, room]])).toEqual([]);
  });

  it("reads how full the song is off its bass, whatever the volume", () => {
    for (const quieter of [0, 25]) {
      const at = (s: Float32Array) => s.map((db) => db - quieter);
      const d = createSongChange();
      const after = (beats: number, s: Float32Array) => {
        for (let i = 0; i < beats * BEAT * 60; i++) d.update(at(s), 1 / 60, BEAT);
        return d.fullness;
      };
      expect(d.fullness).toBe(1);
      expect(after(32, GROOVE)).toBeCloseTo(1, 1);
      expect(after(16, NO_BASS)).toBe(0);
      expect(after(16, sound(-30, -30, -40))).toBeCloseTo(0.6, 0);
      expect(after(16, GROOVE)).toBeCloseTo(1, 1);
      d.reset();
      expect(d.fullness).toBe(1);
    }
  });

  it("starts over after a reset", () => {
    const d = createSongChange();
    for (let i = 0; i < 60 * 20; i++) d.update(NO_BASS, 1 / 60, BEAT);
    d.reset();
    const calls: SongChange[] = [];
    for (let i = 0; i < 60 * 20; i++) {
      const c = d.update(GROOVE, 1 / 60, BEAT);
      if (c) calls.push(c);
    }
    expect(calls).toEqual([]);
  });

  it.each([
    [30, 0.5],
    [144, 0.5],
    [60, 0.34],
    [60, 1.05],
  ])("hears the same song at %i frames a second and %f s a beat", (fps, beatSec) => {
    const calls = hear([[32, NO_BASS], [64, GROOVE], [32, sound(-65, -45, -55)], [32, GROOVE]], fps, beatSec);
    expect(calls.map(([c]) => c)).toEqual(["drop", "breakdown", "drop"]);
    expect(calls[0]![1]).toBeLessThanOrEqual(33.4);
  });
});
