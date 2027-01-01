import { describe, expect, it } from "vitest";
import { advanceInkLight, advanceInkRings, advanceLean, advancePath, brightnessLight, createInkLight, createInkRings, HITS_GONE_SEC, lineAlone, litRegion, loudLight, PATH_LEAN_REST, pathNet, RING_COUNT, travelShare } from "../src/render/scenes/physarum2Path.ts";
import { physarum2Scene } from "../src/render/scenes/physarum2.ts";

const song = { bpm: 120, lock: 1, loud: 0.7 };
const spec = (key: string) => physarum2Scene.settings!.find((s) => s.key === key)!;

describe("the slow path", () => {
  it("runs on the beat while a tempo is held, on time without one, and almost stops in silence", () => {
    const pace = (s: Partial<typeof song>) => advancePath(0, 1, { ...song, ...s });
    expect(pace({ bpm: 150 })).toBeCloseTo(pace({ bpm: 100 }) * 1.5, 9);
    expect(pace({ bpm: 60 })).toBeCloseTo(pace({ bpm: 120 }), 9);
    expect(pace({ bpm: 150, lock: 0 })).toBe(pace({ bpm: 0, lock: 0 }));
    expect(pace({ loud: 0 })).toBeLessThan(pace({}) * 0.2);
    expect(pace({ loud: 0 })).toBeGreaterThan(0);
  });

  it("only leans on its wire: not at all unplugged, under a quarter round at full, and never in a jump", () => {
    expect(advanceLean(0, 1, PATH_LEAN_REST, 0.7)).toBe(0);
    expect(advanceLean(0, 100, 1, 0.7)).toBeLessThan(0.25);
    expect(advanceLean(0, 100, 0, 0.7)).toBeCloseTo(-advanceLean(0, 100, 1, 0.7), 9);
    expect(advanceLean(0, 1 / 60, 1, 0.7)).toBeLessThan(0.002);
  });

  it("doesn't sweep the view when a song stops and its wire falls to 0", () => {
    const lean = advanceLean(0, 100, 1, 0.7);
    expect(lean - advanceLean(lean, 5, 0, 0)).toBeLessThan(0.35 * (lean - advanceLean(lean, 5, 0, 0.7)));
  });

  it("at Slow change 0 gives the sliders back and one lit place", () => {
    for (let at = 0; at < 4; at += 0.1) {
      expect(pathNet(at, 0, 0.7, 0.5)).toEqual({ wander: 0.7, scale: 0.5 });
      const r = litRegion(at, 0, 16 / 9);
      expect(Math.hypot(r[4]! - r[0]!, r[5]! - r[1]!)).toBeLessThan(r[2]!);
    }
  });

  it("stands still at Slow change 0, and runs at its whole pace from a tenth up", () => {
    expect(travelShare(0)).toBe(0);
    expect(travelShare(0.05)).toBeCloseTo(0.5, 9);
    expect(travelShare(0.1)).toBe(1);
    expect(travelShare(2)).toBe(1);
  });

  it("stays inside the ranges the net lives in, at the defaults and at both ends of the sliders", () => {
    const { min, max } = spec("scale");
    for (const scale of [min, spec("scale").default, max]) {
      for (let at = 0; at < 8; at += 0.05) {
        const net = pathNet(at, 1, 0.7, scale);
        expect(net.scale).toBeGreaterThanOrEqual(min);
        expect(net.scale).toBeLessThanOrEqual(max);
        expect(net.wander).toBeGreaterThanOrEqual(0);
        expect(net.wander).toBeLessThanOrEqual(0.7);
      }
    }
  });

  it("keeps the middle of each lit disc on screen, on wide and tall frames", () => {
    for (const aspect of [21 / 9, 16 / 9, 1, 9 / 19.5]) {
      for (let at = 0; at < 8; at += 0.05) {
        const r = litRegion(at, 1, aspect);
        expect(litRegion(at, 2, aspect)).toEqual(r); // a typed value past the slider's end
        for (const i of [0, 4]) {
          expect(Math.abs(r[i]!), `x at ${aspect}`).toBeLessThan(aspect / 2);
          expect(Math.abs(r[i + 1]!)).toBeLessThan(0.5);
        }
      }
    }
  });
});

describe("the light on the lines", () => {
  it("rises with a hit in one frame and is down to a tenth of a beat's light within half a second", () => {
    const st = createInkLight();
    advanceInkLight(st, 1 / 60, 0.5, 1, 0.6);
    expect(st.beat).toBe(1);
    for (let i = 0; i < 30; i++) advanceInkLight(st, 1 / 60, 0.5, 0, 0.6);
    expect(st.beat).toBeLessThan(0.1);
  });

  it("answers every hit of an ordinary beat, and never flashes more than three times a second", () => {
    const flashes = (every: number) => {
      const st = createInkLight();
      let [count, low, before, since] = [0, 0, 0, Number.POSITIVE_INFINITY];
      for (let i = 0; i < 1200; i++) {
        since = Math.floor(i / (every * 60)) !== Math.floor((i - 1) / (every * 60)) ? 0 : since + 1 / 60;
        advanceInkLight(st, 1 / 60, 0.7, Math.exp(-since / 0.15), 0.6);
        low = Math.min(low, st.beat);
        if (st.beat > before + 0.1 && st.beat > low + 0.15) {
          count++;
          low = st.beat;
        }
        before = st.beat;
      }
      return count / 20;
    };
    expect(flashes(0.5)).toBeCloseTo(2, 1);
    expect(flashes(0.36)).toBeGreaterThan(2.6);
    for (let every = 0.08; every < 0.34; every += 0.01) expect(flashes(every), `a hit every ${every.toFixed(2)} s`).toBeLessThanOrEqual(3);
  });

  // Ten seconds of a song at `loud`, a hit every half second or none.
  const after = (loud: number, hits: boolean, flash: number) => {
    const st = createInkLight();
    for (let i = 0; i < 600; i++) advanceInkLight(st, 1 / 60, loud, hits && i % 30 === 0 ? 1 : 0, flash);
    return st;
  };

  it("dims in silence and is full for a loud song, with hits and without", () => {
    for (const hits of [true, false]) {
      expect(loudLight(after(0, hits, 0.6))).toBeLessThan(0.85);
      expect(loudLight(after(1, hits, 0.6))).toBeCloseTo(1, 6);
    }
  });

  it("goes back to loudness with no hits, Beat flash at 0 or its wire out, so the net never stays dim", () => {
    const carried = after(0.9, true, spec("flash").default);
    expect(lineAlone(carried)).toBeLessThan(0.01);
    for (const st of [after(0.9, false, spec("flash").default), after(0.9, true, 0)]) {
      expect(lineAlone(st)).toBeGreaterThan(0.7);
      expect(loudLight(st)).toBeLessThan(loudLight(carried)); // it has further to fall, so loudness shows
    }
    // Between two hits of a slow song it stays the hits'.
    const slow = after(0.9, true, 0.6);
    for (let t = 0; t < 1.5; t += 1 / 60) advanceInkLight(slow, 1 / 60, 0.9, 0, 0.6);
    expect(1.5).toBeLessThan(HITS_GONE_SEC);
    expect(lineAlone(slow)).toBeLessThan(0.01);
  });

  it("leaves a part of the light to loudness when the hits are soft", () => {
    const lit = (size: number) => {
      const st = createInkLight();
      for (let t = 0; t < 10; t += 1 / 60) advanceInkLight(st, 1 / 60, 0.9, size * Math.exp(-(t % 0.5) / 0.15), 0.6);
      return lineAlone(st);
    };
    expect(lit(1)).toBeLessThan(0.01);
    expect(lit(0.75)).toBeLessThan(0.03);
    expect(lit(0.3)).toBeGreaterThan(0.5);
    expect(lit(0.5)).toBeGreaterThan(lit(0.65));
  });

  it("Brightness dims below its default and changes nothing above it", () => {
    expect(brightnessLight(spec("glow").default)).toBe(1);
    expect(brightnessLight(spec("glow").max)).toBe(1);
    expect(brightnessLight(spec("glow").min)).toBeLessThan(0.4);
  });

  it("starts one ring a hit, in a lit place, running outward and fading", () => {
    const st = createInkRings();
    const region = litRegion(0.3, 1, 16 / 9);
    const first = Array.from(advanceInkRings(st, 1 / 60, 1, region));
    expect(st.count).toBe(1);
    expect(first.slice(0, 2)).toEqual([region[0], region[1]]);
    const later = advanceInkRings(st, 0.1, 0.8, region);
    expect(st.count).toBe(1);
    expect(later[2]!).toBeGreaterThan(first[2]!);
    expect(later[3]!).toBeLessThan(first[3]!);
    expect(later.length).toBe(RING_COUNT * 4);
  });
});
