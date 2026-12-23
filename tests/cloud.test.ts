import { describe, expect, it } from "vitest";
import {
  advanceChurn,
  advanceHeart,
  advanceWaves,
  BOIL_RATE,
  boilDepths,
  CHURN_LEN,
  CHURN_PATHS,
  churnOffsets,
  createWaves,
  FBM_OCTAVES,
  heartAt,
  WAVE_SLOTS,
} from "../src/render/scenes/cloud.ts";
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

  it("gives a new hit the oldest slot and caps its size", () => {
    const w = createWaves();
    for (let i = 0; i < WAVE_SLOTS; i++) advanceWaves(w, 0.1, 1);
    expect([...w.strength].every((s) => s > 0)).toBe(true);
    const oldest = w.age.indexOf(Math.max(...w.age));
    advanceWaves(w, 0.1, 50);
    expect(w.age[oldest]).toBe(0);
    expect(w.strength[oldest]).toBe(4);
  });
});
