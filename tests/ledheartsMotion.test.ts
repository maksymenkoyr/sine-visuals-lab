// LED Hearts' endless zoom (src/render/scenes/ledhearts/motion.ts's header):
// the layers grow together, wrap back to the smallest size unseen and with a
// new seed, the spin clock's wrap never shows on a heart, a hit never puts out
// a brighter ring of light, a strong wire levels off, a heart's light ends
// inside what its lookup reads (glsl.ts), the field travels with the music and
// without a jump, and one arrangement gives way to the other layer by layer.

import { describe, it, expect } from "vitest";
import { A_MAX, BEAT_SWELL, HEART_REACH, LOOKUP_REACH, RING_FILL, RING_HEART, RING_LEAST, RING_MORE } from "../src/render/scenes/ledhearts/glsl.ts";
import {
  advanceCarry,
  advanceLayout,
  advanceRings,
  advanceTravel,
  changeLayout,
  createCarry,
  createLayout,
  createRings,
  createTravel,
  denseOf,
  farthestLayer,
  growOf,
  KICKS_GONE_SEC,
  LAYER_STEP,
  layerAt,
  LAYERS,
  layoutIsOver,
  levelOff,
  MIN_SCALE,
  nearOf,
  pointOf,
  RINGED,
  RINGS,
  SCATTER,
  SPIN_RATE_UNIT,
  startRing,
  wrapSpin,
} from "../src/render/scenes/ledhearts/motion.ts";
import { createSectionIntensity } from "../src/render/sectionIntensity.ts";

describe("LED Hearts zoom layers", () => {
  it("never pops: every layer's fade moves only a little per small step, across wraps too", () => {
    const step = 0.001;
    for (let k = 0; k < LAYERS; k++) {
      let prev = layerAt(0, k);
      for (let z = step; z < 3 * LAYERS * LAYER_STEP; z += step) {
        const cur = layerAt(z, k);
        expect(Math.abs(cur.fade - prev.fade)).toBeLessThan(0.01);
        prev = cur;
      }
    }
  });

  it("changes a layer's seed when it wraps, and only then", () => {
    const span = LAYERS * LAYER_STEP;
    const a = layerAt(span - 0.01, 0);
    const b = layerAt(span + 0.01, 0);
    expect(b.seed).not.toBe(a.seed);
    expect(b.scale).toBeLessThan(a.scale);
    expect(layerAt(0.2, 0).seed).toBe(layerAt(0.3, 0).seed);
  });

  it("keeps the layers a step apart in scale and inside the span", () => {
    for (const z of [0, 0.4, 1.7, 123.45, -5]) {
      const scales = Array.from({ length: LAYERS }, (_, k) => layerAt(z, k).scale).sort((x, y) => x - y);
      for (const s of scales) {
        expect(s).toBeGreaterThanOrEqual(MIN_SCALE * 0.999);
        expect(s).toBeLessThan(MIN_SCALE * Math.exp(LAYERS * LAYER_STEP));
      }
      for (let i = 1; i < LAYERS; i++) expect(Math.log(scales[i] / scales[i - 1])).toBeCloseTo(LAYER_STEP, 6);
    }
  });

  it("names the farthest layer, with the rest nearer in index order", () => {
    for (const z of [0, 0.4, 1.7, 2.9, 123.45]) {
      const far = farthestLayer(z);
      const scales = Array.from({ length: LAYERS }, (_, k) => layerAt(z, (far + k) % LAYERS).scale);
      for (let i = 1; i < LAYERS; i++) expect(scales[i]).toBeGreaterThan(scales[i - 1]);
    }
  });

  it("keeps seeds in the hash's range for any zoom", () => {
    for (const z of [-1e4, -3, 0, 7, 1e6]) {
      for (let k = 0; k < LAYERS; k++) {
        const { seed } = layerAt(z, k);
        expect(Number.isInteger(seed)).toBe(true);
        expect(seed).toBeGreaterThanOrEqual(0);
        expect(seed).toBeLessThan(1024);
      }
    }
  });
});

describe("LED Hearts spin clock", () => {
  it("wraps where every heart's turn is whole", () => {
    for (const phase of [0.3, 17.2, 400.9, 1e5 + 0.25]) {
      for (let m = 1; m <= 4; m++) {
        const rate = m * SPIN_RATE_UNIT;
        expect(Math.cos(wrapSpin(phase) * rate)).toBeCloseTo(Math.cos(phase * rate), 6);
      }
    }
  });
});

describe("LED Hearts kick rings", () => {
  it("lets a ring finish its way when another kick comes", () => {
    const rings = createRings();
    startRing(rings, 1);
    advanceRings(rings, 0.15);
    const [age, light] = [rings.age[0], rings.light[0]];
    startRing(rings, 1);
    expect(rings.age[0]).toBe(age);
    expect(rings.light[0]).toBe(light);
    expect([...rings.light].filter((l) => l > 0)).toHaveLength(2);
  });

  it("drops the dimmest ring when all are out, and never for a weaker hit", () => {
    const rings = createRings();
    for (let i = 0; i < RINGS; i++) {
      startRing(rings, 1);
      advanceRings(rings, 0.1);
    }
    const before = [...rings.light];
    startRing(rings, Math.min(...before) / 2);
    expect([...rings.light]).toEqual(before);
    startRing(rings, 1);
    expect(rings.light[0]).toBe(1);
    expect([...rings.light].slice(1)).toEqual(before.slice(1));
  });
});

describe("LED Hearts strong wires", () => {
  it("leaves a reading alone up to the knee, then levels off without turning back", () => {
    for (const v of [0, 0.4, 1]) expect(levelOff(v, 1, 0.5)).toBe(v);
    let prev = 1;
    for (let v = 1.1; v < 6; v += 0.1) {
      const cur = levelOff(v, 1, 0.5);
      expect(cur).toBeGreaterThan(prev);
      expect(cur).toBeLessThan(1.5);
      prev = cur;
    }
  });
});

describe("LED Hearts lattice lookup", () => {
  it("fits the biggest heart, swollen by a kick, inside the reach the 2×2 lookup sees, with room for its glow to fade", () => {
    expect(HEART_REACH * A_MAX * (1 + BEAT_SWELL)).toBeLessThan(LOOKUP_REACH - 0.15);
  });

  it("keeps a ring heart, swollen by a kick, inside its two places", () => {
    for (let n = RING_LEAST; n <= RING_LEAST + RING_MORE; n++) {
      const step = (2 * Math.PI) / n;
      const reach = HEART_REACH * Math.min(RING_HEART, RING_FILL * step) * (1 + BEAT_SWELL);
      expect(reach).toBeLessThan(0.8 * Math.sin(step));
    }
  });
});

describe("LED Hearts travel over a song", () => {
  const song = { bpm: 174, lock: 1, level: 1, section: 1 };
  const DT = 1 / 60;

  it("reaches both ends, never faster than an eye can follow", () => {
    const st = createTravel();
    for (let i = 0; i < 60; i++) advanceTravel(st, DT, song);
    let [least, most] = [1, -1];
    let near = nearOf(st);
    let point = pointOf(st);
    for (let i = 0; i < 60 * 60; i++) {
      advanceTravel(st, DT, song);
      const now = nearOf(st);
      const at = pointOf(st);
      expect(Math.abs(growOf(now) - growOf(near))).toBeLessThan(0.004);
      expect(Math.hypot(at[0] - point[0], at[1] - point[1])).toBeLessThan(0.004);
      [least, most, near, point] = [Math.min(least, now), Math.max(most, now), now, at];
    }
    expect(most).toBeGreaterThan(0.9);
    expect(least).toBeLessThan(-0.9);
  });

  it("goes on without a tempo and stands still in silence", () => {
    const st = createTravel();
    for (let i = 0; i < 600; i++) advanceTravel(st, DT, { ...song, lock: 0 });
    const played = st.beats;
    expect(played).toBeGreaterThan(10);
    for (let i = 0; i < 600; i++) advanceTravel(st, DT, { ...song, level: 0 });
    const stopped = st.beats;
    for (let i = 0; i < 600; i++) advanceTravel(st, DT, { ...song, level: 0 });
    expect(st.beats).toBeCloseTo(stopped, 3);
  });

  it("keeps both ends through a long song at one loudness, and a break still draws it deeper", () => {
    const st = createTravel();
    const section = createSectionIntensity();
    const play = (sec: number, level: number) => {
      let [least, most, lean] = [1, -1, 0];
      for (let i = 0; i < sec * 60; i++) {
        section.advance(DT, level);
        advanceTravel(st, DT, { bpm: 128, lock: 1, level, section: section.intensity });
        [least, most, lean] = [Math.min(least, nearOf(st)), Math.max(most, nearOf(st)), Math.max(lean, st.lean)];
      }
      return { least, most, lean };
    };
    play(120, 0.7);
    expect(section.intensity).toBeLessThan(0.1); // or this test proves nothing
    const steady = play(90, 0.7);
    expect(steady.most).toBeGreaterThan(0.9);
    expect(steady.least).toBeLessThan(-0.9);
    for (let i = 0; i < 20; i++) play(1, 0.7 + 0.1 * Math.sin(i));
    play(8, 0.3);
    play(12, 0.8);
    expect(play(8, 0.3).lean).toBeGreaterThan(0.25);
  });

  it("holds the field where it is when the music stops", () => {
    const st = createTravel();
    for (let i = 0; i < 300; i++) advanceTravel(st, DT, song);
    const near = nearOf(st);
    for (let i = 0; i < 600; i++) advanceTravel(st, DT, { ...song, level: 0, section: Math.max(0, 1 - i / 120) });
    expect(Math.abs(nearOf(st) - near)).toBeLessThan(0.15);
  });

  it("holds the Hearts slider's share in the middle, giants at one end and a readable flock at the other", () => {
    expect(denseOf(0.2, 0, 0.1)).toBe(0.2);
    expect(denseOf(0.2, 0, 0.9)).toBe(0.2);
    expect(denseOf(0.2, 1, 0.9)).toBeGreaterThan(0.25);
    expect(denseOf(0.2, 1, 0.1)).toBeLessThan(0.2);
    expect(denseOf(0.2, -1, 0.45)).toBeGreaterThan(0.4);
    expect(denseOf(0.2, -1, 0.95)).toBeLessThan(0.3);
  });
});

describe("LED Hearts light without kicks", () => {
  /** The kicks' share of the light after `sec` seconds with one every `gap`. */
  const share = (gap: number, sec: number, amount = 1, st = createCarry()): number => {
    for (let i = 1, next = 0; i <= sec * 60; i++) {
      const landed = i / 60 >= next;
      if (landed) next += gap;
      advanceCarry(st, 1 / 60, landed ? 1 : 0, amount);
    }
    return st.share;
  };

  it("is the kicks' while they come, however slow the song, and the level's when they stop", () => {
    expect(share(0.5, 8)).toBeGreaterThan(0.99);
    expect(share(KICKS_GONE_SEC - 0.4, 12)).toBeGreaterThan(0.95);
    expect(share(Infinity, 8, 1, { since: 0, share: 1 })).toBeLessThan(0.05);
    expect(share(0.5, 8, 0)).toBe(0); // Kick at 0
  });

  it("flares with every kick up to dance tempos, and never more than three times a second", () => {
    const flares = (gap: number): number => {
      const st = createCarry();
      let n = 0;
      for (let i = 1, next = 0; i <= 600; i++) {
        const landed = i / 60 >= next;
        if (landed) next += gap;
        if (advanceCarry(st, 1 / 60, landed ? 1 : 0, 1)) n++;
      }
      return n;
    };
    expect(flares(60 / 128)).toBe(22);
    expect(flares(60 / 175)).toBe(30);
    for (const gap of [0.05, 0.15, 60 / 215, 60 / 190]) expect(flares(gap)).toBeLessThanOrEqual(30);
  });

  it("lets a strong kick light the wall right after a weak one, and weak ones leave the level its light", () => {
    const st = createCarry();
    expect(advanceCarry(st, 1 / 60, 0.1, 1)).toBe(true);
    expect(advanceCarry(st, 0.15, 1, 1)).toBe(true);
    expect(advanceCarry(st, 0.15, 1, 1)).toBe(false);
    const weak = createCarry();
    for (let i = 0; i < 600; i++) advanceCarry(weak, 1 / 60, i % 30 ? 0 : 0.1, 1);
    expect(weak.share).toBe(0);
  });
});

describe("LED Hearts layouts", () => {
  const DT = 1 / 60;

  it("changes layer by layer, never all dark, and survives a second change halfway", () => {
    for (const backAt of [Infinity, 40]) {
      const st = createLayout(SCATTER);
      changeLayout(st, RINGED, 2);
      for (let i = 0; i < 180; i++) {
        if (i === backAt) changeLayout(st, SCATTER, 2);
        const [gain, form] = [[...st.gain], [...st.form]];
        advanceLayout(st, DT);
        st.gain.forEach((g, k) => {
          expect(Math.abs(g - gain[k])).toBeLessThan(0.06);
          if (st.form[k] !== form[k]) expect(g).toBe(0);
        });
        expect(Math.max(...st.gain)).toBeGreaterThan(0.3);
      }
      expect([...st.form]).toEqual(Array(LAYERS).fill(st.target));
      expect([...st.gain]).toEqual(Array(LAYERS).fill(1));
    }
  });

  /** Seconds until Song changes the arrangement, with a bar every two. */
  const endsAfter = (o: { playing?: boolean; lock?: number; dropAt?: number }): number => {
    const st = createLayout(SCATTER);
    for (let i = 1; i < 60 * 60; i++) {
      const t = i * DT;
      const drop = o.dropAt !== undefined && Math.abs(t - o.dropAt) < DT / 2;
      if (layoutIsOver(st, DT, { playing: o.playing ?? true, barPhase: (t / 2) % 1, lock: o.lock ?? 1, drop })) return t;
    }
    return Infinity;
  };

  it("takes turns by bars, by time without a tempo, on a drop, and not in silence", () => {
    expect(endsAfter({})).toBeCloseTo(16, 1);
    expect(endsAfter({ lock: 0 })).toBeCloseTo(16, 1);
    expect(endsAfter({ dropAt: 8 })).toBeCloseTo(8, 1);
    expect(endsAfter({ dropAt: 3 })).toBeCloseTo(16, 1);
    expect(endsAfter({ playing: false })).toBe(Infinity);
  });
});
