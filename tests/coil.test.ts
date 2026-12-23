import { describe, it, expect } from "vitest";
import { buildSceneFrag, stripePeriod } from "../src/render/scenes/coil/glsl.ts";
import {
  createCoilState,
  stepCoil,
  rollShape,
  createRng,
  coilPaletteRGB,
  coilTargetSize,
  newShapeDivisor,
  shapeReach,
  sizeCeiling,
  COIL_RAMP,
  L_BIG,
  L_REST,
  L_SMALL,
  STREAM_PERIOD,
  RESET_DURATION_SEC,
  type CoilInputs,
} from "../src/render/scenes/coil/coilMotion.ts";

const DT = 1 / 60;

const QUIET: CoilInputs = {
  dt: DT,
  flowRatePerSec: 0.5,
  twistAmount: 1,
  level: 1,
  pushFired: false,
  pushAmount: 0,
  breatheFired: false,
  breatheDrop: Math.log(1.5),
  newShapeFired: false,
  spinRateDegPerSec: 10,
};

describe("coil motion — flow", () => {
  it("the bands stream at the given rate and wind the stack by the rolled twist", () => {
    let state = createCoilState(1);
    for (let i = 0; i < 60; i++) state = stepCoil(state, QUIET);
    // 60 steps at 1/60s and rate 0.5 e-folds/s == 0.5 e-folds.
    expect(state.bands * STREAM_PERIOD).toBeCloseTo(0.5, 2);
    expect(state.wound).toBeCloseTo(0.5 * state.shape.twist, 2);
  });

  it("with Twist at 0, neither the stream nor a push turns the figure", () => {
    let state = createCoilState(1);
    for (let i = 0; i < 60; i++) state = stepCoil(state, { ...QUIET, twistAmount: 0, pushFired: i === 5, pushAmount: 1 });
    expect(state.wound).toBe(0);
  });

  it("moving Twist only changes the winding from then on", () => {
    let state = createCoilState(1);
    for (let i = 0; i < 600; i++) state = stepCoil(state, QUIET);
    const before = state.wound;
    state = stepCoil(state, { ...QUIET, twistAmount: 0.2 });
    expect(Math.abs(state.wound - before)).toBeLessThan(0.01);
  });

  it("a push swells and surges over several frames, then is gone", () => {
    let state = createCoilState(2);
    let still = createCoilState(2);
    state = stepCoil(state, { ...QUIET, pushFired: true, pushAmount: 0.6 });
    still = stepCoil(still, QUIET);
    const firstFrame = state.bands - still.bands;
    let peak = state.push;
    for (let i = 0; i < 90; i++) {
      state = stepCoil(state, QUIET);
      still = stepCoil(still, QUIET);
      peak = Math.max(peak, state.push);
    }
    expect(peak).toBeGreaterThan(0.35);
    expect(peak).toBeLessThanOrEqual(0.6);
    expect(state.push).toBeLessThan(0.01);
    const total = state.bands - still.bands;
    expect(total * STREAM_PERIOD).toBeGreaterThan(0.15);
    expect(firstFrame).toBeLessThan(total * 0.2);
    expect(state.pushAge).toBeCloseTo(1.5, 2);
  });

  it("spin accumulates continuously, including during a reset", () => {
    let state = createCoilState(3);
    state = stepCoil(state, { ...QUIET, newShapeFired: true });
    expect(state.resetting).toBe(true);
    const spinBefore = state.spinDeg;
    state = stepCoil(state, QUIET);
    expect(state.spinDeg).toBeCloseTo(spinBefore + QUIET.spinRateDegPerSec * DT, 5);
  });
});

describe("coil motion — reset", () => {
  it("lands at L_SMALL in about RESET_DURATION_SEC and stays uninterruptible", () => {
    let state = createCoilState(4);
    // Let L climb for a while so the reset has real distance to cover.
    for (let i = 0; i < 240; i++) state = stepCoil(state, QUIET);
    expect(state.L).toBeGreaterThan(L_SMALL + 0.2);

    state = stepCoil(state, { ...QUIET, newShapeFired: true });
    expect(state.resetting).toBe(true);
    const shapeAtStart = state.shape;

    const steps = Math.round(RESET_DURATION_SEC / DT);
    for (let i = 0; i < steps - 1; i++) {
      // A second new-shape edge and a breathe edge both arrive mid-reset —
      // neither should do anything (uninterruptible morph, breathe ignored).
      state = stepCoil(state, { ...QUIET, newShapeFired: true, breatheFired: true });
    }
    expect(state.resetting).toBe(true);
    expect(state.shape).not.toBe(shapeAtStart); // still actively morphing

    // Finish the window.
    for (let i = 0; i < 30; i++) {
      state = stepCoil(state, QUIET);
      if (!state.resetting) break;
    }
    expect(state.resetting).toBe(false);
    expect(state.L).toBeCloseTo(L_SMALL, 5);
  });

  it("a breathe edge is ignored while a reset is running", () => {
    let state = createCoilState(5);
    for (let i = 0; i < 120; i++) state = stepCoil(state, QUIET);
    state = stepCoil(state, { ...QUIET, newShapeFired: true });
    const targetAtStart = state.Ltarget;
    state = stepCoil(state, { ...QUIET, breatheFired: true });
    expect(state.Ltarget).toBe(targetAtStart);
  });

  it("breathe drops Ltarget when not resetting", () => {
    let state = createCoilState(6);
    for (let i = 0; i < 600; i++) state = stepCoil(state, QUIET);
    const before = state.Ltarget;
    state = stepCoil(state, { ...QUIET, breatheFired: true });
    expect(state.Ltarget).toBeCloseTo(before - QUIET.breatheDrop, 5);
  });

  it("a breathe never falls below the reset size", () => {
    let state = createCoilState(6);
    state = stepCoil(state, { ...QUIET, breatheFired: true, breatheDrop: 5 });
    expect(state.Ltarget).toBe(L_SMALL);
  });

  it("full music grows it to L_BIG and no further; silence settles it to L_REST without a jump", () => {
    let state = createCoilState(7);
    for (let i = 0; i < 1000; i++) {
      state = stepCoil(state, QUIET);
      expect(state.Ltarget).toBeLessThanOrEqual(L_BIG + 1e-9);
    }
    expect(state.L).toBeCloseTo(L_BIG, 3);
    let maxDelta = 0;
    for (let i = 0; i < 1000; i++) {
      const before = state.L;
      state = stepCoil(state, { ...QUIET, level: 0 });
      maxDelta = Math.max(maxDelta, Math.abs(state.L - before));
    }
    expect(state.L).toBeCloseTo(L_REST, 2);
    expect(maxDelta).toBeLessThan(0.01);
    expect(sizeCeiling(0)).toBe(L_REST);
  });

  it("the morph never jumps: max per-frame L delta stays small through the whole reset", () => {
    let state = createCoilState(8);
    for (let i = 0; i < 300; i++) state = stepCoil(state, QUIET);
    state = stepCoil(state, { ...QUIET, newShapeFired: true });
    let maxDelta = 0;
    let prevL = state.L;
    let prevVerm = state.shape.verm;
    let maxVermDelta = 0;
    const steps = Math.round(RESET_DURATION_SEC / DT) + 5;
    for (let i = 0; i < steps; i++) {
      state = stepCoil(state, QUIET);
      maxDelta = Math.max(maxDelta, Math.abs(state.L - prevL));
      maxVermDelta = Math.max(maxVermDelta, Math.abs(state.shape.verm - prevVerm));
      prevL = state.L;
      prevVerm = state.shape.verm;
      if (!state.resetting) break;
    }
    // A jump bug would move the whole ~2 e-fold span (or the whole verm
    // range) in a single frame; a smooth morph at 60fps over ~0.8s moves a
    // small fraction of that per step.
    expect(maxDelta).toBeLessThan(0.3);
    expect(maxVermDelta).toBeLessThan(0.2);
  });
});

describe("coil motion — rolled shape ranges", () => {
  it("every rolled field stays within the rolled ranges over many rolls", () => {
    const rng = createRng(42);
    for (let i = 0; i < 500; i++) {
      const s = rollShape(rng);
      expect(s.verm).toBeGreaterThanOrEqual(0);
      expect(s.verm).toBeLessThanOrEqual(0.55);
      expect(s.lobeA).toBeGreaterThanOrEqual(0.5);
      expect(s.lobeA).toBeLessThanOrEqual(1);
      expect(s.lobeB).toBeGreaterThanOrEqual(0.25);
      expect(s.lobeB).toBeLessThanOrEqual(0.7);
      expect(s.wobble).toBeGreaterThanOrEqual(-0.3);
      expect(s.wobble).toBeLessThanOrEqual(0.3);
      expect(s.twist).toBeGreaterThanOrEqual(-2.2);
      expect(s.twist).toBeLessThanOrEqual(2.2);
      expect(Math.abs(s.twist)).toBeGreaterThanOrEqual(0.8);
      expect(s.baseAngle).toBeGreaterThanOrEqual(0);
      expect(s.baseAngle).toBeLessThan(Math.PI * 2);
      expect([0, 1]).toContain(s.armsBlend);
    }
  });

  it("shapeReach is the farthest point of the silhouette", () => {
    const plain = { baseAngle: 0.7, verm: 0.3, lobeA: 0.8, lobeB: 0.4, wobble: 0, twist: 1, armsBlend: 0 };
    expect(shapeReach(plain)).toBeCloseTo(1.1, 2);
    expect(shapeReach({ ...plain, armsBlend: 1 })).toBeCloseTo(1.1, 2);
    expect(shapeReach({ ...plain, wobble: 0.2 })).toBeGreaterThan(0.9);
    expect(shapeReach({ ...plain, wobble: 0.2 })).toBeLessThanOrEqual(1.1 * 1.2 + 1e-9);
  });

  it("is deterministic for a fixed seed", () => {
    const a = rollShape(createRng(99));
    const b = rollShape(createRng(99));
    expect(a).toEqual(b);
  });
});

describe("coil palette ramp", () => {
  it("has a sharp red edge at phase 0", () => {
    const red = coilPaletteRGB(0);
    expect(red[0]).toBeGreaterThan(0.6); // red channel dominant
    expect(red[1]).toBeLessThan(0.3);
    // Just before wrap (phase -> 1) it should be near white, not red —
    // i.e. the edge at 0 is sharp (a discontinuity), not a gradient peak.
    const justBefore = coilPaletteRGB(0.999);
    expect(justBefore[0]).toBeGreaterThan(0.85);
    expect(justBefore[1]).toBeGreaterThan(0.85);
    expect(justBefore[2]).toBeGreaterThan(0.85);
  });

  it("has a sharp blue edge at phase 0.5", () => {
    const blue = coilPaletteRGB(0.5);
    expect(blue[2]).toBeGreaterThan(0.6); // blue channel dominant
    expect(blue[0]).toBeLessThan(0.5);
    const justBefore = coilPaletteRGB(0.499);
    expect(justBefore[0]).toBeGreaterThan(0.85);
    expect(justBefore[1]).toBeGreaterThan(0.85);
    expect(justBefore[2]).toBeGreaterThan(0.85);
  });

  it("wraps", () => {
    expect(coilPaletteRGB(1)).toEqual(coilPaletteRGB(0));
    expect(coilPaletteRGB(1.5)).toEqual(coilPaletteRGB(0.5));
  });

  it("is the table the shader is generated from: every colour and breakpoint appears in glsl.ts's output", () => {
    const frag = buildSceneFrag([], "");
    for (const name of ["red", "pink", "blue", "lilac", "white"] as const) {
      expect(frag).toContain(`vec3 ${name} = vec3(${COIL_RAMP[name].map((x) => x.toFixed(3)).join(", ")});`);
    }
    for (const stop of COIL_RAMP.stops) expect(frag).toContain(`u < ${stop.toFixed(2)}`);
    // The generated ramp keeps its flat-run / mix structure.
    expect(frag).toContain("return mix(red, pink,");
    expect(frag).toContain("return mix(lilac, white,");
  });
});

describe("coilTargetSize", () => {
  const aspect = (r: { w: number; h: number }) => r.w / r.h;

  it("keeps the canvas aspect when the long side hits the cap", () => {
    for (const [bw, bh] of [
      [1920, 1080],
      [2560, 1440],
      [3024, 1890],
      [1080, 1920],
    ]) {
      const r = coilTargetSize(bw, bh, 1, 1400);
      expect(Math.max(r.w, r.h)).toBeLessThanOrEqual(1400);
      expect(aspect(r)).toBeCloseTo(bw / bh, 2);
    }
    expect(coilTargetSize(1920, 1080, 1, 1400)).toEqual({ w: 1400, h: 788 });
  });

  it("leaves a canvas under the cap at its quality scale", () => {
    expect(coilTargetSize(1280, 720, 1, 1400)).toEqual({ w: 1280, h: 720 });
    expect(coilTargetSize(1280, 720, 0.5, 1400)).toEqual({ w: 640, h: 360 });
  });
});

describe("stripePeriod", () => {
  it("stays finite and positive for a custom Stripes of 0 or less", () => {
    for (const stripes of [0, -1]) {
      expect(stripePeriod(stripes)).toBeGreaterThan(0);
      expect(stripePeriod(stripes)).toBeLessThan(10);
    }
  });
});

describe("newShapeDivisor", () => {
  it("doubles the resets with each step, and 0 is never", () => {
    expect([0, 1, 2, 3].map(newShapeDivisor)).toEqual([0, 4, 2, 1]);
  });
});
