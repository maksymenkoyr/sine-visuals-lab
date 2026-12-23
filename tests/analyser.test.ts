// createBandAnalyser (src/audio/analyser.ts): the first step of everything the
// screens get. It folds the browser's FFT bins into the bands. The browser part
// is a fake here that hands back bins the test chose, so what's checked is the
// folding, and that the offline copy the tempo eval runs on
// (tests/tempoEval/bands.ts) still folds the same way.
import { describe, expect, it } from "vitest";
import { ANALYSER_MAX_DB, ANALYSER_MIN_DB, createBandAnalyser } from "../src/audio/analyser.ts";
import { MAX_HZ_CAP, MIN_HZ } from "../src/audio/bandScale.ts";
import { NUM_BANDS } from "../src/audio/types.ts";
import { readBandsDb, readBinsDb } from "./tempoEval/bands.ts";

/** An analyser on a made-up microphone at `sampleRate`. `bins` is what the
 *  browser would have measured, `wired` everything that got connected. The node
 *  starts with the browser's own defaults. */
function setup(sampleRate: number, bins: (i: number) => number) {
  const wired: unknown[][] = [];
  const connect = (from: string) => (to: unknown) => void wired.push([from, to]);
  const node = {
    fftSize: 2048,
    smoothingTimeConstant: 0.8,
    minDecibels: -100,
    maxDecibels: -30,
    get frequencyBinCount() {
      return this.fftSize / 2;
    },
    getFloatFrequencyData: (out: Float32Array) => out.forEach((_, i) => (out[i] = bins(i))),
    connect: connect("analyser"),
  };
  const context = { sampleRate, createAnalyser: () => node, destination: {} };
  const a = createBandAnalyser(context as unknown as AudioContext, { connect: connect("mic") } as unknown as AudioNode);
  return { a, node, wired };
}

// A laptop, a phone, and a headset's microphone over Bluetooth.
const RATES = [48000, 44100, 16000, 8000];

describe("band analyser", () => {
  it.each(RATES)("at %i Hz, each band is the average of the bins between its two edges", (rate) => {
    // Each bin reads its own frequency, so a band's average is the middle of what it covers.
    const hz = rate / 2048;
    const { a } = setup(rate, (i) => i * hz);
    expect(a.binHz).toBeCloseTo(hz);
    const bands = a.readBandsDb();
    for (let b = 0; b < NUM_BANDS; b++) {
      const middle = (a.bandEdgesHz[b]! + a.bandEdgesHz[b + 1]!) / 2;
      expect(Math.abs(bands[b]! - middle), `band ${b}: ${bands[b]} against ${middle}`).toBeLessThanOrEqual(hz);
    }
  });

  it("averages, rather than taking the loudest or the sum", () => {
    const { a } = setup(48000, (i) => (i % 2 ? -20 : -40));
    const top = a.readBandsDb()[NUM_BANDS - 1]!;
    expect(top).toBeCloseTo(-30, 0);
  });

  it("gives a band narrower than one bin the bin it falls in", () => {
    const { a } = setup(48000, (i) => -i);
    const narrow = a.bandEdgesHz.findIndex((e, b) => a.bandEdgesHz[b + 1]! - e < a.binHz);
    expect(narrow).toBe(0);
    expect(a.readBandsDb()[0]).toBe(-Math.round(MIN_HZ / a.binHz));
  });

  it.each(RATES)("at %i Hz, the ladder ends below what the microphone can hear", (rate) => {
    const { a } = setup(rate, () => -50);
    const edges = [...a.bandEdgesHz];
    expect(edges[0]).toBeCloseTo(MIN_HZ);
    expect(edges[NUM_BANDS]).toBeCloseTo(Math.min(MAX_HZ_CAP, rate / 2 - a.binHz), 1);
    expect(edges.every((e, i) => i === 0 || e > edges[i - 1]!)).toBe(true);
    expect([...a.readBandsDb()]).toEqual(Array(NUM_BANDS).fill(-50));
  });

  it("passes silence on as silence", () => {
    const { a } = setup(48000, () => -Infinity);
    expect([...a.readBandsDb()]).toEqual(Array(NUM_BANDS).fill(-Infinity));
  });

  it("turns the browser's own smoothing off and sets the range the meters use", () => {
    const { a, node } = setup(48000, () => -50);
    expect(node.smoothingTimeConstant).toBe(0);
    expect([node.minDecibels, node.maxDecibels]).toEqual([ANALYSER_MIN_DB, ANALYSER_MAX_DB]);
    expect(a.dbRange).toEqual({ min: ANALYSER_MIN_DB, max: ANALYSER_MAX_DB });
  });

  it("hands out the bins behind each reading, in the same array every time", () => {
    let level = -40;
    const { a } = setup(48000, (i) => level - i);
    const bins = a.binsDb;
    for (level of [-40, -10]) {
      a.readBandsDb();
      expect(a.binsDb).toBe(bins);
      expect([bins.length, bins[0], bins[1023]]).toEqual([1024, level, level - 1023]);
    }
  });

  it("only listens: the microphone goes to the analyser, and nothing goes to the speakers", () => {
    const { node, wired } = setup(48000, () => -50);
    expect(wired).toEqual([["mic", node]]);
  });

  it.each(RATES)("at %i Hz, folds like the offline copy the tempo eval uses", (rate) => {
    const seconds = 0.5;
    const song = Float32Array.from({ length: rate * seconds }, (_, i) => {
      const t = i / rate;
      return 0.5 * Math.sin(2 * Math.PI * 55 * t) + 0.2 * Math.sin(2 * Math.PI * 1300 * t * (1 + t)) + 0.05 * Math.sin(i * i);
    });
    const bins = readBinsDb(song, seconds, rate).slice();
    const { a } = setup(rate, (i) => bins[i]!);
    const live = a.readBandsDb();
    const offline = readBandsDb(song, seconds, rate);
    for (let b = 0; b < NUM_BANDS; b++) expect(live[b], `band ${b}`).toBeCloseTo(offline[b]!, 3);
  });
});
