import { describe, expect, it } from "vitest";
import {
  advanceChurn,
  advanceHeart,
  advanceWaves,
  BOIL_RATE,
  boilDepths,
  CHURN_LEN,
  CHURN_PATHS,
  CHURN_RATE_MAX,
  churnOffsets,
  createWaves,
  FBM_OCTAVES,
  HEART_RATE_MAX,
  heartAt,
  WAVE_GAP_SEC,
  WAVE_SLOTS,
} from "../src/render/scenes/cloud.ts";
import { card } from "../src/render/scenes/cloud.card.ts";
import { NOISE_PERIOD } from "../src/render/noiseHash.ts";

describe("cloud churn", () => {
  it("keeps every offset inside its path's radius however long the page runs", () => {
    for (const ph of [0, 1.5, 1e3, 1e6, 3.7e8]) {
      const out = churnOffsets(ph);
      expect(out.length).toBe(CHURN_LEN);
      CHURN_PATHS.forEach(({ radius }, s) => {
        expect(Math.abs(out[s * 2])).toBeLessThanOrEqual(radius + 1e-6);
        expect(Math.abs(out[s * 2 + 1])).toBeLessThanOrEqual(radius + 1e-6);
      });
    }
  });

  it("moves the offsets only a little per frame, even after hours", () => {
    for (const start of [0, 3.6e4]) {
      const a = churnOffsets(start);
      const b = churnOffsets(start + 1 / 60);
      for (let i = 0; i < CHURN_LEN; i++) expect(Math.abs(b[i] - a[i])).toBeLessThan(0.02);
    }
  });

  it("ignores a hidden tab's long step and a backward or broken one", () => {
    expect(advanceChurn(5, 30, 1)).toBeLessThan(5.5);
    expect(advanceChurn(5, -1, 1)).toBe(5);
    expect(advanceChurn(5, Number.NaN, 1)).toBe(5);
    expect(advanceChurn(5, 0.1, Number.NaN)).toBe(5);
    expect(advanceChurn(5, 0.1, -2)).toBe(5);
    expect(advanceChurn(5, 0.1, 2)).toBeCloseTo(5.2);
  });

  it("caps the pace only for a wire stronger than a full reading at the sliders' tops", () => {
    const top = (key: string) => card.settings!.find((s) => s.key === key)!.max;
    expect(top("churn") * (1 + top("surge"))).toBeLessThanOrEqual(CHURN_RATE_MAX);
    expect(advanceChurn(0, 0.1, 27.5)).toBeCloseTo(CHURN_RATE_MAX * 0.1);
    expect(advanceChurn(0, 0.1, 27.5, HEART_RATE_MAX)).toBeCloseTo(HEART_RATE_MAX * 0.1);
  });
});

describe("cloud boil", () => {
  it("keeps every octave's depth inside the lattice period after hours", () => {
    for (const ph of [0, 10, 3.6e4, 3.6e6]) {
      const d = boilDepths(ph);
      expect(d.length).toBe(FBM_OCTAVES);
      for (const z of d) {
        expect(z).toBeGreaterThanOrEqual(0);
        expect(z).toBeLessThan(NOISE_PERIOD);
      }
    }
  });

  it("matches the unwrapped depth modulo the period, so the wrap never shows", () => {
    const ph = 3.6e4 + 0.37;
    const d = boilDepths(ph);
    const raw = ph * BOIL_RATE;
    const diff = ((d[0] - raw) % NOISE_PERIOD + NOISE_PERIOD) % NOISE_PERIOD;
    expect(Math.min(diff, NOISE_PERIOD - diff)).toBeLessThan(1e-3);
  });
});

describe("cloud light", () => {
  it("keeps the heart inside the frame however long the page runs", () => {
    for (const ph of [0, 12, 1e3, 1e6, 3.7e8]) {
      const [x, y] = heartAt(ph);
      expect(Math.abs(x)).toBeLessThan(0.5);
      expect(Math.abs(y)).toBeLessThan(0.5);
    }
  });

  it("swells the heart smoothly and never past its cap, whatever the wire sends", () => {
    expect(advanceHeart(0, 1 / 60, 1)).toBeLessThan(0.05);
    let level = 0;
    for (let i = 0; i < 1000; i++) level = advanceHeart(level, 0.1, 40);
    expect(level).toBeCloseTo(1.5);
    expect(advanceHeart(0, 0.1, -3)).toBe(0);
  });

  it("draws no wave until a hit, then sends one out while it fades", () => {
    const w = createWaves();
    advanceWaves(w, 1 / 60, 0);
    expect(Math.max(...w.strength)).toBe(0);
    advanceWaves(w, 1 / 60, 1);
    const i = w.strength.indexOf(Math.max(...w.strength));
    expect(w.radius[i]).toBe(0);
    expect(w.strength[i]).toBe(1);
    advanceWaves(w, 0.2, 0);
    expect(w.radius[i]).toBeGreaterThan(0);
    expect(w.strength[i]).toBeLessThan(1);
  });

  it("moves the heart too little to drag a wave sideways while it is bright", () => {
    const wide = 16 / 9;
    for (let ph = 0; ph < 90; ph += 0.5) {
      const a = [...heartAt(ph)];
      const b = heartAt(ph + 0.45 * HEART_RATE_MAX);
      expect(Math.hypot((b[0] - a[0]) * wide, b[1] - a[1])).toBeLessThan(0.1);
    }
  });

  it("draws no wave brighter than a full hit, and joins a hit that comes at once", () => {
    const w = createWaves();
    advanceWaves(w, 1 / 60, 0.4);
    advanceWaves(w, WAVE_GAP_SEC / 2, 50);
    expect([...w.strength].filter((s) => s > 0).length).toBe(1);
    expect(Math.max(...w.size)).toBe(1);
  });

  it("never drops a wave that still shows, however fast the hits come", () => {
    for (const gap of [1 / 60, 0.1, 0.15, 0.175, 0.3]) {
      const w = createWaves();
      let since = 0;
      for (let t = 0; t < 6; t += 1 / 60) {
        const before = [...w.strength];
        since += 1 / 60;
        const hit = since >= gap;
        if (hit) since = 0;
        advanceWaves(w, 1 / 60, hit ? 1 : 0);
        for (let i = 0; i < WAVE_SLOTS; i++) if (w.age[i] === 0) expect(before[i]).toBeLessThan(0.1);
      }
    }
  });
});
