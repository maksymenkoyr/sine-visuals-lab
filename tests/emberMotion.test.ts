// Ember's swell, kick lift and splats (src/render/scenes/ember/motion.ts's
// header): the swell follows the measured shape and never jumps, its period
// is whole bars at the held tempo and settles on the bar line, a kick's lift
// arrives over its attack and falls back to rest, a long frame never buys the
// sim more steps, and the burners and
// stirrers stay where the sim can use them.

import { describe, it, expect } from "vitest";
import { BURNERS, REST_BPM, STIRRERS, SWELL_BARS, SWELL_SHAPE, advanceFlash, advanceLift, advanceSwell, barSurge, burnerAt, createLiftState, planSteps, stirrerAt, swellAt, swellRate } from "../src/render/scenes/ember/motion.ts";

describe("Ember swell", () => {
  it("passes through every measured step and wraps without a jump", () => {
    SWELL_SHAPE.forEach((v, i) => expect(swellAt(i / SWELL_SHAPE.length)).toBeCloseTo(v, 9));
    expect(swellAt(1 - 1e-9)).toBeCloseTo(swellAt(0), 6);
    expect(swellAt(2.25)).toBeCloseTo(swellAt(0.25), 9);
    let worst = 0;
    for (let i = 0; i < 1000; i++) worst = Math.max(worst, Math.abs(swellAt((i + 1) / 1000) - swellAt(i / 1000)));
    expect(worst).toBeLessThan(0.02);
  });

  it("spans the bars at the held tempo, and the rest tempo with no lock", () => {
    expect(swellRate(4, 140, 1)).toBeCloseTo(140 / 60 / 16, 9);
    expect(swellRate(4, 140, 0)).toBeCloseTo(REST_BPM / 60 / 16, 9);
    expect(swellRate(4, 0, 1)).toBeCloseTo(REST_BPM / 60 / 16, 9);
    expect(swellRate(8, 140, 1)).toBeCloseTo(swellRate(4, 140, 1) / 2, 9);
  });
});

describe("Ember swell on the bar line", () => {
  const DT = 1 / 60;
  const BPM = 128;
  const SPAN = 4 * SWELL_BARS;
  const gapTo = (phase: number, beats: number) => {
    const d = beats / SPAN + 1 / SWELL_SHAPE.length - phase;
    return Math.abs(d - Math.round(d));
  };

  it("settles so that its lowest point falls on a downbeat, never jumping or running back", () => {
    for (const start of [0, 0.3, 0.55, 0.9]) {
      let phase = start;
      let beats = 0;
      const rate = swellRate(SWELL_BARS, BPM, 1);
      for (let i = 0; i < 60 * 60; i++) {
        beats += (BPM / 60) * DT;
        const next = advanceSwell(phase, DT, beats, BPM, 1);
        const moved = (next - phase + 1) % 1;
        expect(moved).toBeGreaterThan(0.7 * rate * DT);
        expect(moved).toBeLessThan(1.3 * rate * DT);
        phase = next;
      }
      expect(gapTo(phase, beats)).toBeLessThan(0.01);
    }
  });

  it("free-runs with no lock", () => {
    expect(advanceSwell(0.2, DT, 7, BPM, 0)).toBeCloseTo(0.2 + DT * swellRate(SWELL_BARS, BPM, 0), 9);
  });

  it("surges at the start of a held bar only", () => {
    expect(barSurge(0.05, BPM, 1)).toBeGreaterThan(0.7);
    expect(barSurge(0, BPM, 1)).toBe(0);
    expect(barSurge(0.95, BPM, 1)).toBeLessThan(0.05);
    expect(barSurge(0.05, BPM, 0)).toBe(0);
    expect(barSurge(0.05, 0, 1)).toBe(0);
  });
});

describe("Ember kick lift", () => {
  it("climbs to the kick over the attack, then falls back to rest", () => {
    const s = createLiftState();
    expect(advanceLift(s, 1 / 60, 1)).toBeLessThan(0.5);
    let peak = 0;
    for (let i = 0; i < 30; i++) peak = Math.max(peak, advanceLift(s, 1 / 60, 0));
    expect(peak).toBeGreaterThan(0.6);
    expect(peak).toBeLessThanOrEqual(1);
    for (let i = 0; i < 600; i++) advanceLift(s, 1 / 60, 0);
    expect(s.level).toBeLessThan(1e-3);
  });

  it("flashes at once and is over before the next beat", () => {
    const s = createLiftState();
    let peak = advanceFlash(s, 1 / 60, 1);
    for (let i = 0; i < 5; i++) peak = Math.max(peak, advanceFlash(s, 1 / 60, 0));
    expect(peak).toBeGreaterThan(0.6);
    for (let i = 0; i < 24; i++) advanceFlash(s, 1 / 60, 0);
    expect(s.level).toBeLessThan(0.2);
  });

  it("stays at rest with no kicks", () => {
    const s = createLiftState();
    for (let i = 0; i < 100; i++) advanceLift(s, 1 / 60, 0);
    expect(s.level).toBe(0);
  });
});

describe("Ember sim steps", () => {
  it("covers the whole frame at 60 a second, up to the fastest rise", () => {
    for (const pace of [0.5, 1.3, 1.95, 2.4, 3.75]) {
      const { steps, dt } = planSteps(1 / 60, pace);
      expect(steps * dt).toBeCloseTo(pace / 60, 9);
      expect(steps).toBe(pace > 2 ? 2 : 1);
    }
  });

  it("never takes more steps because the frames are long", () => {
    for (const pace of [0, 0.5, 1.3, 1.95, 3.75, 15]) {
      const atSixty = planSteps(1 / 60, pace).steps;
      for (const dt of [1 / 50, 1 / 30, 1 / 15, 0.25]) {
        const plan = planSteps(dt, pace);
        expect(plan.steps).toBeLessThanOrEqual(atSixty);
        expect(plan.dt).toBeLessThanOrEqual(1 / 30);
      }
    }
  });

  it("stands still at pace 0", () => {
    expect(planSteps(1 / 60, 0).dt).toBe(0);
  });
});

describe("Ember burners and stirrers", () => {
  it("keeps every burner on screen, in its own place along the bottom", () => {
    for (let t = 0; t < 600; t += 0.7) {
      let prev = -Infinity;
      for (let i = 0; i < BURNERS; i++) {
        const b = burnerAt(i, t);
        expect(b.x).toBeGreaterThan(0);
        expect(b.x).toBeLessThan(1);
        expect(b.x).toBeGreaterThan(prev);
        expect(b.flare).toBeGreaterThanOrEqual(0.4);
        expect(Math.abs(b.sway)).toBeLessThanOrEqual(1);
        prev = b.x;
      }
    }
  });

  it("keeps every stirrer inside the frame with a unit push", () => {
    for (let t = 0; t < 600; t += 0.7) {
      for (let i = 0; i < STIRRERS; i++) {
        const s = stirrerAt(i, t);
        expect(s.x).toBeGreaterThan(0);
        expect(s.x).toBeLessThan(1);
        expect(s.y).toBeGreaterThan(0);
        expect(s.y).toBeLessThan(1);
        expect(Math.hypot(s.dx, s.dy)).toBeCloseTo(1, 9);
      }
    }
  });
});
