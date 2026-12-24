import { describe, expect, it } from "vitest";
import { createFlashLimit, limitFlashes } from "../src/render/flashLimit.ts";

/** `sec` of a light, frame by frame, through the limiter. */
const through = (light: (t: number) => number, sec = 10, fps = 60) => {
  const st = createFlashLimit();
  const wanted = Array.from({ length: sec * fps }, (_, i) => light(i / fps));
  return { wanted, drawn: wanted.map((w) => limitFlashes(st, 1 / fps, w)), fps };
};

/** A hit every `every` seconds, landing on whole frames, over `climb` frames, gone in a third of a second. */
const hits = (every: number, fps = 60, climb = 1) => (t: number) => {
  const frame = Math.round(t * fps);
  const last = Math.floor((frame + 1e-6) / (every * fps));
  const since = frame - Math.ceil(last * every * fps - 1e-6);
  return since < climb ? (since + 1) / climb : Math.exp(-(since - climb + 1) / fps / 0.1);
};

/** Rises by a seventh after a fall by as much, at the densest second. */
const flashes = ({ drawn, fps }: { drawn: number[]; fps: number }) => {
  const at: number[] = [];
  let [low, high, up] = [drawn[0], drawn[0], false];
  drawn.forEach((v, i) => {
    if (up) {
      high = Math.max(high, v);
      if (high - v > 1 / 7) [up, low] = [false, v];
    } else {
      low = Math.min(low, v);
      if (v - low > 1 / 7) {
        [up, high] = [true, v];
        at.push(i / fps);
      }
    }
  });
  return Math.max(0, ...at.map((t) => at.filter((o) => o >= t && o < t + 0.98).length));
};

describe("limitFlashes", () => {
  it("leaves a steady beat as it is, up to three hits a second, at any frame rate", () => {
    for (const fps of [30, 60, 144]) {
      for (let bpm = 60; bpm <= 180; bpm += 3) {
        const { wanted, drawn } = through(hits(60 / bpm, fps), 10, fps);
        expect(drawn, `${bpm} BPM at ${fps} fps`).toEqual(wanted);
      }
    }
  });

  it("never lets more than three through in a second, however close the hits stand and however long they climb", () => {
    for (let every = 0.06; every < 0.34; every += 0.01) {
      for (const climb of [1, 3]) expect(flashes(through(hits(every, 60, climb))), `a hit every ${every.toFixed(2)} s`).toBeLessThanOrEqual(3);
    }
    expect(flashes(through(hits(0.2)))).toBe(3);
  });

  it("counts a fast swell like a hit, and leaves a slow one alone", () => {
    const swell = (hz: number) => (t: number) => 0.45 - 0.45 * Math.cos(2 * Math.PI * hz * t);
    expect(flashes(through(swell(5)))).toBeLessThanOrEqual(3);
    const slow = through(swell(1.5));
    expect(slow.drawn).toEqual(slow.wanted);
  });

  it("passes a hit that climbs over five frames whole", () => {
    const { wanted, drawn } = through(hits(0.5, 60, 5));
    expect(drawn).toEqual(wanted);
  });

  it("never holds a strong hit back for one weak one", () => {
    const { wanted, drawn } = through((t) => (t < 1 ? 0 : t < 1.2 ? 0.2 * Math.exp(-(t - 1) / 0.1) : Math.exp(-(t - 1.2) / 0.1)), 3);
    expect(drawn).toEqual(wanted);
  });

  it("brings a level up after a second when it comes as the fourth flash", () => {
    const { drawn } = through((t) => (t < 0.6 ? hits(0.2)(t) : 0.8), 3);
    expect(drawn[60]).toBeLessThan(0.3);
    expect(drawn[97]).toBe(0.8);
  });

  it("lets no hit up half way, off its beat", () => {
    const { wanted, drawn } = through(hits(0.13));
    drawn.forEach((v, i) => {
      if (i && v > drawn[i - 1] + 0.15) expect(wanted[i], `frame ${i}`).toBe(1);
    });
  });
});
