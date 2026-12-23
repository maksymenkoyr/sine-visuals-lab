// LED Hearts' endless zoom (src/render/scenes/ledhearts/motion.ts's header):
// the layers grow together, wrap back to the smallest size unseen and with a
// new seed, the spin clock's wrap never shows on a heart, and a heart's light
// ends inside the cells its lattice lookup reads (glsl.ts).

import { describe, it, expect } from "vitest";
import { A_MAX, BEAT_SWELL, HEART_REACH, LOOKUP_REACH } from "../src/render/scenes/ledhearts/glsl.ts";
import { LAYER_STEP, LAYERS, MIN_SCALE, SPIN_RATE_UNIT, farthestLayer, layerAt, wrapSpin } from "../src/render/scenes/ledhearts/motion.ts";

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

describe("LED Hearts lattice lookup", () => {
  it("fits the biggest heart, swollen by a kick, inside the reach the 2×2 lookup sees, with room for its glow to fade", () => {
    expect(HEART_REACH * A_MAX * (1 + BEAT_SWELL)).toBeLessThan(LOOKUP_REACH - 0.15);
  });
});
