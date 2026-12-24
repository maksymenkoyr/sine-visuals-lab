// The scene check's measures and rules (tools/sceneCheckLib.mjs) on made-up
// pictures with a known fault each: an empty frame, a scene that ignores the
// kick, a slider that does nothing past its middle. What a real scene draws
// needs a GPU, so that half is run by hand (tools/scene-check.mjs).

import { describe, expect, it } from "vitest";
import {
  CELL_BYTES,
  changeOver,
  compareRuns,
  controlsNow,
  controlVerdicts,
  doubles,
  effectOf,
  energyOf,
  isPlugged,
  GRID,
  lookDistance,
  lookNoise,
  lookOf,
  measureRun,
  miniOf,
  pickWindow,
  sceneVerdict,
  settleOf,
  songIds,
  strongWireFault,
  sweepValues,
  usedShare,
  wireWindow,
} from "../tools/sceneCheckLib.mjs";
import { hammer } from "../tools/scene-check/feedFormat.mjs";

const HZ = 20;
/** Middle grey-blue in the colour bytes: OKLab a and b at zero. */
const NEUTRAL = 128;

/** One sample: `light(x, y)` in 0..1 over the frame, colour neutral. */
function frame(light: (x: number, y: number) => number): Uint8Array {
  const px = new Uint8Array(GRID.w * GRID.h * CELL_BYTES);
  let i = 0;
  for (let y = 0; y < GRID.h; y++) {
    for (let x = 0; x < GRID.w; x++, i += CELL_BYTES) {
      const l = Math.round(255 * Math.min(1, Math.max(0, light(x / GRID.w, y / GRID.h))));
      px[i] = l;
      px[i + 1] = NEUTRAL;
      px[i + 2] = NEUTRAL;
      px[i + 4] = l;
      px[i + 5] = l;
      px[i + 6] = l > 247 ? 255 : 0;
      px[i + 7] = l < 9 ? 255 : 0;
    }
  }
  return px;
}
const run = (sec: number, light: (t: number, x: number, y: number) => number) =>
  Array.from({ length: Math.round(sec * HZ) }, (_, i) => frame((x, y) => light(i / HZ, x, y)));

/** One still picture: blue lines two cells wide every eight rows, and between
 *  them, lit just as much, red where `red(x, y)` says so. */
function twoColours(red: (x: number, y: number) => boolean): Uint8Array[] {
  const px = frame(() => 0.1);
  for (let y = 0; y < GRID.h; y++)
    for (let x = 0; x < GRID.w; x++) {
      const blue = y % 8 < 2;
      if (!blue && !red(x, y)) continue;
      const i = (y * GRID.w + x) * CELL_BYTES;
      px[i] = px[i + 4] = 150;
      px[i + 1] = blue ? NEUTRAL : 190;
      px[i + 2] = blue ? 70 : 160;
    }
  return [px, px];
}

const stripes = (t: number, x: number) => 0.4 + 0.3 * Math.sin(x * 30 + t * 2);
const KICKS = [0.5, 1, 1.5];

describe("measuring one run", () => {
  it("counts the part of the frame that holds something", () => {
    expect(usedShare(frame(() => 0.1))).toBe(0);
    expect(usedShare(frame((x) => (x < 0.25 ? 0.8 : 0.1)))).toBeCloseTo(0.25, 1);
    expect(usedShare(frame((x) => stripes(0, x)))).toBeGreaterThan(0.95);
  });

  it("tells a scene that jumps on the kick from one that doesn't", () => {
    const pulse = (t: number) => {
      const since = Math.min(...KICKS.map((k) => (t >= k - 0.03 ? t - k + 0.03 : 9)));
      return Math.exp(-since * 9);
    };
    const jumps = measureRun(run(2, (t, x) => stripes(t, x) + 0.3 * pulse(t)), { hz: HZ, kicks: KICKS });
    const ignores = measureRun(run(2, stripes), { hz: HZ, kicks: KICKS });
    expect(jumps.kick).toBeGreaterThan(1.5);
    expect(jumps.kickLift).toBeGreaterThan(0.05);
    expect(ignores.kick).toBeCloseTo(1, 1);
  });

  it("finds black, frozen and flashing stretches", () => {
    const black = measureRun(run(1.5, (t) => (t > 0.5 ? 0 : 0.4)), { hz: HZ });
    expect(black.blackSec).toBeCloseTo(1, 0);
    const still = measureRun(run(1, (_, x) => stripes(0, x)), { hz: HZ });
    expect(still.stillSec).toBeGreaterThan(0.8);
    const strobe = measureRun(run(1, (t) => (Math.floor(t * 10) % 2 ? 0.9 : 0.2)), { hz: HZ });
    expect(strobe.flashesPerSec).toBeGreaterThan(4);
    const breathing = measureRun(run(2, (t) => 0.5 + 0.2 * Math.sin(t * 3)), { hz: HZ });
    expect(breathing.flashesPerSec).toBeLessThan(3);
  });

  it("counts a flash by the part of the frame that takes part in it", () => {
    const flashes = (f: (t: number, x: number) => number) => measureRun(run(2, f), { hz: HZ }).flashesPerSec;
    const strobeUpTo = (edge: number) => flashes((t, x) => (x < edge && Math.floor(t * 8) % 2 ? 0.9 : 0.2));
    expect(strobeUpTo(0.3)).toBeGreaterThan(3); // hardly moves the frame's mean
    expect(strobeUpTo(0.1)).toBe(0);
    expect(flashes((t) => (Math.floor(t * 6) % 2 ? 0.9 : 0.2))).toBe(3); // an even three a second, which is allowed
    expect(flashes((t, x) => 0.5 + 0.4 * Math.sin(x * 60 + t * 25))).toBe(0); // texture running past
    const flares = (t: number, x: number) => 0.2 + 0.7 * Math.exp((-(t % 0.25)) / (0.05 + 0.1 * x)); // each spot fades at its own pace
    expect(flashes(flares)).toBeGreaterThan(3);
  });
});

describe("a song played with faster kicks", () => {
  it("swaps the song's kicks for its own and keeps the off-beats", () => {
    const at = (sec: number, hits: { kick?: number; snare?: number; hat?: number }) => {
      const engine = { kick: 0, snare: 0, hat: 0, ...hits, surge: Math.max(0, ...Object.values(hits)), low: 0 };
      const any = engine.surge > 0;
      return hammer({ onset: any, pulseOnset: any, bands: new Float32Array(24), song: { kick: engine.kick > 0 }, engine }, sec, 0.3);
    };
    expect(at(0.3, {})).toMatchObject({ onset: true, song: { kick: true }, engine: { kick: 2 } });
    expect(at(0.4, { kick: 1 })).toMatchObject({ onset: false, song: { kick: false }, engine: { kick: 0, surge: 0 } });
    expect(at(0.4, { snare: 1 })).toMatchObject({ onset: true, pulseOnset: true, engine: { kick: 0, snare: 1, surge: 1 } });
    expect(at(0.4, { kick: 1.8, hat: 0.4 })).toMatchObject({ onset: true, song: { kick: false }, engine: { kick: 0, hat: 0.4, surge: 0.4 } });
  });
});

describe("comparing two runs", () => {
  it("sees nothing between a run and itself", () => {
    const a = run(2, stripes);
    expect(compareRuns(a, a)).toEqual({ share: 0, peak: 0, step: 0, stepPeak: 0 });
    expect(lookDistance(lookOf(a, { hz: HZ }), lookOf(a, { hz: HZ })).distance).toBe(0);
  });

  it("counts a change that lasts a moment by its strongest moments", () => {
    const a = run(3, stripes);
    const b = run(3, (t, x) => stripes(t, x) + (t % 0.5 < 0.1 && x < 0.5 ? 0.3 : 0));
    const c = compareRuns(a, b);
    expect(c.share).toBeLessThan(0.2);
    expect(c.peak).toBeGreaterThan(0.4);
  });

  it("knows the same look in another place, which laid-over frames don't", () => {
    const spots = (seed: number) => (t: number, x: number, y: number) =>
      0.4 + 0.3 * Math.sin((x + seed) * 40 + t) * Math.sin((y + seed * 0.7) * 25);
    const looks = [0, 0.11, 0.23].map((s) => lookOf(run(1, spots(s)), { hz: HZ }));
    const noise = lookNoise(looks);
    expect(compareRuns(run(1, spots(0)), run(1, spots(0.11))).peak).toBeGreaterThan(0.5);
    expect(lookDistance(looks[0], lookOf(run(1, spots(0.05)), { hz: HZ }), noise).distance).toBeLessThan(1);
    const brighter = lookOf(run(1, (t, x, y) => spots(0)(t, x, y) + 0.2), { hz: HZ });
    expect(lookDistance(looks[0], brighter, noise).distance).toBeGreaterThan(3);
  });

  it("tells one colour's lines from as much of it in dots, among another colour's lines", () => {
    const look = (red: (x: number, y: number) => boolean) => lookOf(twoColours(red), { hz: HZ });
    const inLines = (from: number) => look((_, y) => (y + from) % 16 >= 11 && (y + from) % 16 < 13);
    const lines = inLines(0);
    const dots = look((x, y) => y % 16 >= 11 && y % 16 < 15 && x % 8 < 4);
    const noise = lookNoise([lines, inLines(1)]);
    const change = lookDistance(lines, dots, noise);
    expect(change.moved.some((m: string) => m.startsWith("-lines"))).toBe(true);
    expect(lookDistance(lines, inLines(1), noise).distance).toBe(0);
  });

  it("leaves shapes to the laid-over frames where a scene repeats exactly", () => {
    const lines = lookOf(twoColours((_, y) => y % 16 === 12), { hz: HZ });
    const dots = lookOf(twoColours((x, y) => y % 16 >= 11 && x % 8 < 4), { hz: HZ });
    expect(lookDistance(lines, dots).moved.some((m: string) => /lines|fine/.test(m))).toBe(false);
  });

  it("keeps the shape of a colour that comes and goes with the beat", () => {
    const [on] = twoColours((_, y) => y % 16 === 12 || y % 16 === 13);
    const [off] = twoColours(() => false);
    const seldom = lookOf([on, off, off, on, off], { hz: 5 });
    const often = lookOf([on, off, on, off, on], { hz: 5 });
    const change = lookDistance(seldom, often, seldom.map(() => 0));
    expect(change.moved.some((m: string) => /lines|fine/.test(m))).toBe(false);
  });

  it("makes nothing of a shape whose hue the seeds never had", () => {
    const without = lookOf(twoColours(() => false), { hz: HZ });
    const lines = lookOf(twoColours((_, y) => y % 16 >= 11 && y % 16 < 13), { hz: HZ });
    const dots = lookOf(twoColours((x, y) => y % 16 >= 11 && y % 16 < 15 && x % 8 < 4), { hz: HZ });
    const change = lookDistance(lines, dots, lookNoise([without, without]));
    expect(change.moved.some((m: string) => /lines|fine/.test(m))).toBe(false);
  });

  it("asks a hue nobody can see for no shape", () => {
    const speck = lookOf(twoColours((x, y) => y === 12 && x < 9), { hz: HZ });
    const other = lookOf(twoColours((x, y) => x === 12 && y < 9), { hz: HZ });
    expect(lookDistance(speck, other, speck.map(() => 0)).distance).toBeLessThan(1.6);
  });
});

describe("change over a song", () => {
  const lookAt = (light: (x: number, y: number) => number) => lookOf([frame(light), frame(light)], { hz: 2 });
  // Fine stripes: coarse ones carry light from one side to the other as they move.
  const same = [0, 1, 2, 3].map((t) => lookAt((x) => 0.4 + 0.3 * Math.sin(x * 200 + t * 2)));

  it("tells a scene that ends up as another picture from one that only moves", () => {
    const another = lookAt((x, y) => (Math.hypot(x - 0.5, y - 0.5) < 0.2 ? 0.9 : 0.05));
    expect(changeOver(same, 2)).toBeLessThan(1);
    expect(changeOver([...same.slice(0, 2), another, another], 2)).toBeGreaterThan(4);
  });

  it("compares only moments far enough apart", () => {
    const flash = lookAt(() => 0.95);
    expect(changeOver([same[0], flash, same[1]], 2)).toBeLessThan(1);
  });
});

describe("a scene's verdict", () => {
  const good = {
    used: 0.8, light: 0.4, lightLow: 0.2, lightHigh: 0.5, dark: 0.1, clip: 0, chroma: 0.1, detail: 0.1, far: 5, motion: 6, kick: 1.4, kickLift: 0.1,
    follows: 0.5, blackSec: 0, whiteSec: 0, stillSec: 0, flashesPerSec: 1,
  };
  const quiet = { ...good, motion: 1 };

  it("passes on the middle song and names each fault", () => {
    expect(sceneVerdict({ songs: [good, good, { ...good, used: 0.2 }], quiet }).pass).toBe(true);
    const faults = (m: object, q = quiet) => sceneVerdict({ songs: [{ ...good, ...m }], quiet: q }).faults.join();
    expect(faults({ used: 0.3 })).toContain("uses 30%");
    expect(faults({ kick: 1.05 })).toContain("kick adds 5%");
    expect(faults({ blackSec: 3 })).toContain("black for 3.0 s");
    expect(faults({}, { ...quiet, motion: 5 })).toContain("1.2 times as much");
  });

  it("holds a scene that is calm on purpose to the loudness instead of the kick", () => {
    expect(sceneVerdict({ songs: [{ ...good, kick: 1 }], quiet, calm: true }).pass).toBe(true);
    expect(sceneVerdict({ songs: [{ ...good, kick: 1, follows: 0 }], quiet, calm: true }).pass).toBe(false);
  });

  it("gives a calm scene a low energy and a busy one a high one", () => {
    const of = (motion: number, light: number) => energyOf({ motion, light });
    expect(of(0.1, 0)).toBe(0);
    expect(of(40, 1)).toBe(1);
    expect(of(1, 0.3)).toBeGreaterThan(of(0.5, 0.3));
    expect(of(1, 0.6)).toBeGreaterThan(of(1, 0.3));
    expect(sceneVerdict({ songs: [good], quiet }).numbers.energy).toBe(of(good.motion, good.light));
  });

  it("fails a scene that flashes, with a song or only with faster kicks than any song here", () => {
    const flashes = (n: number) => ({ ...good, flashesPerSec: n });
    expect(sceneVerdict({ songs: [flashes(5)], quiet }).faults.join()).toContain("5 times a second; past");
    expect(sceneVerdict({ songs: [good], quiet, fast: flashes(4) }).faults.join()).toContain("4 times a second when kicks come every 0.3 s");
    expect(sceneVerdict({ songs: [good], quiet, fast: flashes(3) }).pass).toBe(true);
  });

  it("notes a light and a look that hardly change, without failing the scene for them", () => {
    expect(sceneVerdict({ songs: [good], quiet, later: 5 }).notes).toEqual([]);
    const flat = sceneVerdict({ songs: [{ ...good, lightLow: 0.4, lightHigh: 0.42 }], quiet, later: 1 });
    expect(flat.pass).toBe(true);
    expect(flat.notes.join()).toMatch(/light swings less.*more alike ten seconds later/);
    expect(sceneVerdict({ songs: [good], quiet }).notes).toEqual([]);
  });
});

describe("a control's verdict", () => {
  const spec = { key: "k", label: "K", min: 0, max: 1, step: 0.01, default: 0.5 };
  const base = { used: 1, blackSec: 0, whiteSec: 0, clip: 0, stillSec: 0, flashesPerSec: 0 };
  /** A control whose picture at value v is `shape(v)`, a number: two values
   *  differ by as much of the frame as their numbers do. */
  const judge = (s: typeof spec, shape: (v: number) => number, ctx = {}, metrics: (v: number) => object = () => base) => {
    const cmp = (a: number, b: number) => {
      const d = Math.abs(shape(a) - shape(b));
      return { peak: Math.min(1, d), share: d, step: d / 4, distance: d * 8 };
    };
    const rows = sweepValues(s).map((r) => ({ ...r, metrics: metrics(r.v), fromDefault: cmp(s.default, r.v) }));
    return controlVerdicts(s, rows, (i, j) => cmp(rows[i].v, rows[j].v), { base, chaotic: false, ...ctx });
  };
  const faults = (v: { verdicts: { fault: string }[] }) => v.verdicts.map((x) => x.fault);

  it("has nothing to say about a slider that works evenly", () => {
    expect(faults(judge(spec, (v) => v * 0.9))).toEqual([]);
  });

  it("finds a slider that does nothing, barely shows, or stops halfway", () => {
    expect(faults(judge(spec, () => 0))).toEqual(["dead"]);
    expect(faults(judge(spec, (v) => v * 0.05))).toContain("faint");
    const half = judge(spec, (v) => Math.min(v, 0.4));
    expect(half.verdicts.find((v: { fault: string }) => v.fault === "dead stretch")?.text).toContain("to 1, 50% of the slider");
  });

  it("doesn't call a clock dead because its two ends look the same", () => {
    expect(faults(judge(spec, (v) => 0.5 * Math.sin(v * Math.PI)))).toEqual([]);
  });

  it("finds a slider whose change is all in one place, and one that stops early", () => {
    expect(faults(judge(spec, (v) => 0.9 / (1 + Math.exp(-(v - 0.4) * 60))))).toContain("steep");
    expect(faults(judge(spec, (v) => v * 0.3))).toContain("stops early");
  });

  it("finds an end that breaks the picture", () => {
    const white = judge(spec, (v) => v, {}, (v) => (v > 0.9 && v <= 1 ? { ...base, whiteSec: 5, windowSec: 5 } : base));
    expect(white.verdicts.find((v: { fault: string }) => v.fault === "breaks")?.text).toBe("at 1 it goes white");
  });

  it("finds a picture that two strong wires break", () => {
    const plain = { ...base, lightLow: 0.28 };
    expect(strongWireFault({ ...plain, lightLow: 0.14 }, plain)).toBe("goes dark on the hits");
    expect(strongWireFault({ ...plain, clip: 0.5 }, plain)).toBe("blows out 50% of the picture");
    expect(strongWireFault({ ...plain, lightLow: 0.25 }, plain)).toBe(null);
    expect(strongWireFault({ ...plain, lightLow: 0.011 }, { ...plain, lightLow: 0.02 })).toBe(null);
    expect(strongWireFault(null, plain)).toBe("fails to draw");
  });

  it("finds options that look the same", () => {
    const choice = { ...spec, type: "enum", options: ["A", "B", "C"], min: 0, max: 2, step: 1, default: 0 };
    const v = judge(choice, (o) => (o === 2 ? 1 : 0));
    expect(v.verdicts.map((x: { text: string }) => x.text)).toEqual(["A and B look the same"]);
  });

  it("goes by the look, not the overlay, in a chaotic scene", () => {
    const cmp = { peak: 0.95, share: 0.9, step: 0.2, distance: 0.1 };
    expect(effectOf(cmp, { used: 1 })).toBeGreaterThan(0.9);
    expect(effectOf(cmp, { used: 1, chaotic: true })).toBeLessThan(0.006);
  });
});

describe("planning the runs", () => {
  it("tries a slider over its range, at its default and past its ends", () => {
    const values = sweepValues({ min: 0.5, max: 2, step: 0.05, default: 1 });
    expect(values[0]).toEqual({ v: 0.25, kind: "past" });
    expect(values.at(-1)).toEqual({ v: 2.75, kind: "past" });
    expect(values.filter((r) => r.kind === "default")).toEqual([{ v: 1, kind: "default" }]);
    expect(values.filter((r) => r.kind !== "past").map((r) => r.v)).toEqual([0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]);
  });

  it("never tries a slider below zero when zero is its end", () => {
    expect(sweepValues({ min: 0, max: 1, step: 0.01, default: 0 }).every((r) => r.v >= 0)).toBe(true);
  });

  it("tries every option of a choice", () => {
    expect(sweepValues({ type: "enum", options: ["A", "B", "C"], min: 0, max: 2, step: 1, default: 1 }).map((r) => r.v)).toEqual([0, 1, 2]);
  });

  it("tries a wired control where its signal moves", () => {
    const still = Array.from({ length: 120 }, () => [0.1, 0.1]);
    const drop = still.map((b, i) => (i === 70 ? [0.1, 1] : b));
    const shared = { feed: "a", from: 30 };
    expect(wireWindow({ a: drop, b: still }, { feed: "a", from: 34 }, 5)).toBe(null);
    const far = wireWindow({ a: still, b: drop }, shared, 5) as { feed: string; from: number };
    expect(far.feed).toBe("b");
    expect(35 - far.from).toBeGreaterThan(0.4);
    expect(35 - far.from).toBeLessThan(3);
    expect(wireWindow({ a: still, b: still }, shared, 5)).toBe("asleep");
    expect(wireWindow({ a: still.map(() => [0, 0]) }, shared, 5)).toBe("unread");
  });

  it("asks nothing of a jack nobody plugged in", () => {
    expect(isPlugged({ drive: { default: "anim.low" } })).toBe(true);
    expect(isPlugged({ drive: { default: { mix: "add", sources: [{ choice: "anim.low" }] } } })).toBe(true);
    expect(isPlugged({ drive: { default: { mix: "add", sources: [] } } })).toBe(false);
    expect(isPlugged({})).toBe(false);
  });

  it("picks the stretch of a song where the loudness moves", () => {
    const loud = Array.from({ length: 120 }, (_, i) => (i >= 80 && i < 90 && i % 2 ? 0.9 : 0.5));
    const at = pickWindow({ frames: 3600, loud, kicks: [] }, 5, 60);
    expect(at).toBeGreaterThanOrEqual(39);
    expect(at).toBeLessThanOrEqual(41);
  });

  it("waits for a scene that grows, not for one that keeps moving", () => {
    const look = (v: number) => [["a", v], ["b", v], ["c", v]] as [string, number][];
    expect(settleOf([0, 9, 14, 15, 15.4, 15.8].map(look), 2)).toBe(4);
    expect(settleOf([0, 3, 6, 9, 12, 15].map(look), 2)).toBe(1);
  });
});

it("keeps results in step with the controls a scene has now", () => {
  const last = [{ key: "old", n: 1 }, { key: "same", n: 1 }, { key: "redone", n: 1 }];
  const fresh = [{ key: "redone", n: 2 }, { key: "new", n: 2 }];
  expect(controlsNow(["new", "same", "redone"], fresh, last)).toEqual([{ key: "new", n: 2 }, { key: "same", n: 1 }, { key: "redone", n: 2 }]);
  expect(controlsNow(["new", "unmeasured"], fresh)).toEqual([{ key: "new", n: 2 }]);
});

it("names two songs of one tempo apart", () => {
  expect(songIds([120.2, 174, 119.8, 120])).toEqual(["song-120", "song-174", "song-120-2", "song-120-3"]);
});

it("pairs controls that do the same thing", () => {
  const mini = (l: number) => miniOf(run(1, (_, x) => 0.2 + l * x), HZ);
  const base = mini(0);
  const a = { key: "a", minis: [0, 0.2, 0.4].map(mini), strongest: 2 };
  const b = { key: "b", minis: [0, 0.19, 0.41].map(mini), strongest: 2 };
  const c = { key: "c", minis: [0, 1].map((v) => miniOf(run(1, (_, x) => 0.2 + v * 0.4 * (1 - x)), HZ)), strongest: 1 };
  const pairs = doubles([a, b, c], base);
  expect(pairs).toHaveLength(1);
  expect([pairs[0].a, pairs[0].b]).toEqual(["a", "b"]);
});
