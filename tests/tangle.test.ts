import { describe, it, expect } from "vitest";
import {
  SIDE_BY_PRESET,
  pickSlot,
  cameraRotation,
  createGlide,
  startGlide,
  glideStep,
  createTintFade,
  nextTint,
  tintNow,
  fadeToWhite,
  OUTER_SIDE_BY_PRESET,
  createPluck,
  pluckAngle,
  pluckHit,
  pluckStep,
  TINT_PAIRS,
} from "../src/render/scenes/tangle/core.ts";

describe("tangle pickSlot", () => {
  const times = [1.0, 1.016, 1.033, 1.05, -Infinity, -Infinity, -Infinity];

  it("reads the frame just drawn when there is no delay", () => {
    expect(pickSlot(times, 3, 1.05, 0)).toBe(3);
  });

  it("reads the frame closest to the delayed moment", () => {
    expect(pickSlot(times, 3, 1.05, 0.017)).toBe(2);
    expect(pickSlot(times, 3, 1.05, 0.034)).toBe(1);
  });

  it("never reads a slot that was never written", () => {
    expect(pickSlot(times, 3, 1.05, 10)).toBe(0);
  });

  it("falls back to the frame just drawn on a fresh start", () => {
    const fresh = [5, -Infinity, -Infinity];
    expect(pickSlot(fresh, 0, 5, 0.05)).toBe(0);
  });
});

describe("tangle glide", () => {
  // A point that stays put between steps, pulled home by each step's blend.
  function travel(amount: number, steps: number): number[] {
    const g = createGlide();
    startGlide(g, amount, steps);
    let x = 0;
    const path: number[] = [];
    for (let i = 0; i < steps + 2; i++) {
      x += glideStep(g) * (1 - x);
      path.push(x);
    }
    return path;
  }

  it("moves a still point the whole amount in equal shares", () => {
    const path = travel(0.6, 4);
    for (let k = 0; k < 4; k++) expect(path[k]).toBeCloseTo((0.6 * (k + 1)) / 4, 10);
    expect(path[5]).toBeCloseTo(0.6, 10);
  });

  it("lands exactly home on a full pull", () => {
    const path = travel(1, 6);
    expect(path[5]).toBeCloseTo(1, 12);
  });

  it("is spent once its steps are taken", () => {
    const g = createGlide();
    expect(glideStep(g)).toBe(0);
    startGlide(g, 0.3, 2);
    glideStep(g);
    glideStep(g);
    expect(glideStep(g)).toBe(0);
  });

  it("keeps what is left of a stronger pull when a weaker one starts", () => {
    const g = createGlide();
    startGlide(g, 1, 4);
    glideStep(g);
    startGlide(g, 0.2, 4);
    expect(g.amount).toBeCloseTo(0.75, 10);
  });
});

describe("tangle cameraRotation", () => {
  it("is a rotation: orthonormal columns, determinant 1", () => {
    const m = cameraRotation(0.7, 0.35);
    const col = (i: number) => [m[i * 3], m[i * 3 + 1], m[i * 3 + 2]];
    const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    // A Float32Array: good to about 1e-7.
    for (let i = 0; i < 3; i++) {
      expect(dot(col(i), col(i))).toBeCloseTo(1, 6);
      for (let j = i + 1; j < 3; j++) expect(dot(col(i), col(j))).toBeCloseTo(0, 6);
    }
    const [a, b, c] = [col(0), col(1), col(2)];
    const det = a[0] * (b[1] * c[2] - b[2] * c[1]) - b[0] * (a[1] * c[2] - a[2] * c[1]) + c[0] * (a[1] * b[2] - a[2] * b[1]);
    expect(det).toBeCloseTo(1, 6);
  });

  it("is the identity at rest", () => {
    const m = cameraRotation(0, 0);
    [1, 0, 0, 0, 1, 0, 0, 0, 1].forEach((v, i) => expect(m[i]).toBeCloseTo(v, 10));
  });
});

describe("tangle sides", () => {
  it("are even, so a row past a pole lands exactly half a turn round", () => {
    for (const side of [...Object.values(SIDE_BY_PRESET), ...Object.values(OUTER_SIDE_BY_PRESET)]) expect(side % 2).toBe(0);
  });
});

describe("tangle pluck", () => {
  function swing(dt: number): number[] {
    const p = createPluck();
    pluckHit(p, 0.5, [0.6, 0, 0.8]);
    const path: number[] = [];
    for (let t = 0; t < 2; t += dt) {
      pluckStep(p, dt);
      path.push(pluckAngle(p));
    }
    return path;
  }

  it("swings out to about its reach and comes to rest", () => {
    const path = swing(1 / 60);
    expect(Math.max(...path)).toBeGreaterThan(0.42);
    expect(Math.max(...path)).toBeLessThan(0.58);
    expect(Math.abs(path[path.length - 1])).toBeLessThan(0.005);
  });

  it("stays bounded across a stalled frame", () => {
    for (const x of swing(0.25)) expect(Math.abs(x)).toBeLessThan(0.6);
  });

  it("does not move the ball at the instant a second hit lands", () => {
    const p = createPluck();
    pluckHit(p, 0.9, [0, 1, 0]);
    pluckStep(p, 0.1);
    const wrung = [...p.at];
    expect(wrung[4]).toBeGreaterThan(0.5);
    pluckHit(p, 0.9, [1, 0, 0]);
    expect([...p.at]).toEqual(wrung);
    pluckStep(p, 0.08);
    expect(p.at[0]).toBeGreaterThan(0.5);
  });

  it("stays bounded under ten full hits a second", () => {
    const p = createPluck();
    for (let k = 1; k < 200; k++) {
      const y = 1 - 2 * ((k * 0.618034) % 1);
      const flat = Math.sqrt(1 - y * y);
      pluckHit(p, 0.9, [flat * Math.cos(k * 2.4), y, flat * Math.sin(k * 2.4)]);
      pluckStep(p, 0.1);
      expect(Math.max(...p.at.map(Math.abs))).toBeLessThan(1.5);
    }
  });
});

describe("tangle colours", () => {
  it("are colourless at Colour 0, with the far threads darker", () => {
    const { near, far } = fadeToWhite(TINT_PAIRS[0], 0);
    expect(new Set(near).size).toBe(1);
    expect(new Set(far).size).toBe(1);
    expect(far[0]).toBeLessThan(near[0]);
  });

  it("run from one pair to the next", () => {
    const f = createTintFade();
    expect(tintNow(f)).toEqual(TINT_PAIRS[0]);
    nextTint(f);
    expect(tintNow(f)).toEqual(TINT_PAIRS[0]);
    f.since = 10;
    tintNow(f).near.forEach((v, i) => expect(v).toBeCloseTo(TINT_PAIRS[1].near[i], 10));
  });

  it("stay where they are when a drop lands inside a fade", () => {
    const f = createTintFade();
    nextTint(f);
    f.since = 0.5;
    const shown = tintNow(f);
    nextTint(f);
    expect(tintNow(f)).toEqual(shown);
  });
});
