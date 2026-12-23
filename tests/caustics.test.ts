import { describe, it, expect } from "vitest";
import {
  advanceDensityFlow,
  advanceFlash,
  advanceLoudSwell,
  advancePump,
  brightnessGain,
  causticDensityScale,
  causticsScene,
  createDensityFlowState,
  createFlashState,
  createLoudSwellState,
  createPumpState,
  FLASH_GAP_SEC,
  FRAG,
  DENSITY_GLIDE_SEC,
  DENSITY_TOP,
  densityTargetFor,
  driftFlows,
  driftRatePerSec,
  focusSharp,
  musicLight,
  fogFloorCut,
  fogRestingSharp,
  sparkleBrightGain,
  sparkleDensityExponent,
  sparkleGrainFreq,
  sparkleSpreadRange,
  type DriftInputs,
} from "../src/render/scenes/caustics.ts";
import { NOISE_PERIOD, wrapFlow } from "../src/render/noiseHash.ts";

// Baseline: everything off. driftLevel and pumpVel are additive terms (see
// driftRatePerSec's own comment) rather than multipliers pivoting around a
// neutral point, so — unlike the old loudSwell=0.5 "neutral" default this
// replaced — 0 is the right "nothing happening" default for levelValue too.
function base(overrides: Partial<DriftInputs> = {}): DriftInputs {
  return {
    drift: 0,
    driftLevel: 0,
    levelValue: 0,
    pumpVel: 0,
    ...overrides,
  };
}

describe("caustics drift rate", () => {
  it("drift=0.5 with silence and nothing else contributing reproduces the scene's original speed (1.0/sec, matching flowClock's base rate)", () => {
    // This is the regression test: the old DRIFT_BASE_RATE (0.15) doubled up
    // with a 0.15 already baked into the shader's flow term, so the old
    // default (drift=1) actually ran at ~0.15/sec — 6.7x too slow. At the
    // fixed rate, half of the 0-1 slider (0.5) should land exactly on 1.0.
    expect(driftRatePerSec(base({ drift: 0.5 }))).toBeCloseTo(1.0, 10);
  });

  it("drift=1 with silence and nothing else contributing is exactly double the original speed", () => {
    expect(driftRatePerSec(base({ drift: 1 }))).toBeCloseTo(2.0, 10);
  });

  it("drift=0 freezes the base wander term", () => {
    // Speed boost and Speed pump are additive terms, not multipliers on the base
    // (see the two tests right below), so this only pins the *base* term's
    // own dependence on drift — with driftLevel/pumpVel left at 0 too, the
    // whole rate is 0.
    expect(driftRatePerSec(base({ drift: 0 }))).toBe(0);
  });

  it("Speed boost and Speed pump both still move the rate with Drift speed parked at 0 — the whole point of being additive rather than multiplicative", () => {
    expect(driftRatePerSec(base({ drift: 0, driftLevel: 1, levelValue: 1, pumpVel: 2 }))).toBeCloseTo(3.0 + 2, 10);
  });

  it("Speed boost at 0 contributes nothing even with levelValue maxed", () => {
    const withoutBoost = driftRatePerSec(base({ drift: 0.5 }));
    const boostZeroLevelMaxed = driftRatePerSec(base({ drift: 0.5, levelValue: 1 }));
    expect(boostZeroLevelMaxed).toBeCloseTo(withoutBoost, 10);
  });

  it("Speed boost adds LEVEL_GAIN (3.0) at driftLevel=1 with levelValue=1, and nothing at levelValue=0", () => {
    expect(driftRatePerSec(base({ drift: 0, driftLevel: 1, levelValue: 1 }))).toBeCloseTo(3.0, 10);
    expect(driftRatePerSec(base({ drift: 0, driftLevel: 1, levelValue: 0 }))).toBe(0);
  });

  it("every term maxed at once (base 2, level 3, pump capped at PUMP_VEL_CAP=8) sums to 13 — comfortably under DRIFT_RATE_MAX, which is now a generous backstop rather than a value the additive design tries to reach", () => {
    const rate = driftRatePerSec(
      base({
        drift: 1,
        driftLevel: 1,
        levelValue: 1,
        pumpVel: 8,
      }),
    );
    expect(rate).toBeCloseTo(13, 10);
  });

  it("still clamps to DRIFT_RATE_MAX (20) if pumpVel is ever larger than advancePump's own cap would allow", () => {
    const rate = driftRatePerSec(
      base({
        drift: 1,
        driftLevel: 1,
        levelValue: 1,
        pumpVel: 1000,
      }),
    );
    expect(rate).toBe(20);
  });

  it("never produces NaN or a negative rate across a broad random sweep", () => {
    for (let i = 0; i < 500; i++) {
      const s: DriftInputs = {
        drift: Math.random(),
        driftLevel: Math.random(),
        levelValue: Math.random(),
        pumpVel: Math.random() * 10,
      };
      const rate = driftRatePerSec(s);
      expect(Number.isFinite(rate)).toBe(true);
      expect(rate).toBeGreaterThanOrEqual(0);
      expect(rate).toBeLessThanOrEqual(20);
    }
  });
});

// advanceLoudSwell is what makes Speed boost's driver gain-independent: it
// calibrates FeatureFrame.level against its own recently observed range
// rather than reading it absolutely, so the dial behaves the same on a quiet
// room and a loud one. The gain-invariance property below is the one that
// makes a legacy wire sender (protocol.ts defaults level to 0.5) and silence
// degrade safely to neutral instead of pinning loud or quiet. Rate-only since
// the swell channel (loudSwellDrive → uLoudSwell) was deleted — this feeds
// driftRatePerSec's levelValue, never the aperture or floor.
describe("caustics loudness calibration (advanceLoudSwell)", () => {
  const settle = (level: number, ticks = 3000, dt = 1 / 60): number => {
    const st = createLoudSwellState();
    let out = 0.5;
    for (let i = 0; i < ticks; i++) out = advanceLoudSwell(st, dt, level);
    return out;
  };

  it("any constant level settles at neutral (0.5), regardless of its absolute value", () => {
    for (const level of [0, 0.1, 0.5, 0.85, 1]) {
      expect(settle(level)).toBeCloseTo(0.5, 1);
    }
  });

  it("a square wave alternating between two levels converges toward the extremes (0 at the low value, 1 at the high one)", () => {
    const st = createLoudSwellState();
    const dt = 1 / 60;
    let out = 0.5;
    for (let cycle = 0; cycle < 200; cycle++) {
      const level = cycle % 2 === 0 ? 0.1 : 0.9;
      for (let i = 0; i < 30; i++) out = advanceLoudSwell(st, dt, level);
    }
    // Last half-cycle was the high value (0.9) — should read as loud.
    expect(out).toBeGreaterThan(0.7);
  });

  it("a long quiet passage following a loud one stays low, not drifting back toward neutral within a few seconds — the property distinguishing this from sectionIntensity.ts's faster phrase-length contraction", () => {
    const st = createLoudSwellState();
    const dt = 1 / 60;
    // Calibrate against real dynamics: alternate loud/quiet for a while.
    for (let cycle = 0; cycle < 100; cycle++) {
      const level = cycle % 2 === 0 ? 0.15 : 0.9;
      for (let i = 0; i < 30; i++) advanceLoudSwell(st, dt, level);
    }
    // Now a sustained quiet passage — well under sectionIntensity's ~12s
    // ceiling-relax time constant, to show this hasn't already forgotten.
    let out = 0.5;
    for (let i = 0; i < 10 * 60; i++) out = advanceLoudSwell(st, dt, 0.15);
    expect(out).toBeLessThan(0.3);
  });

  it("stays within [0,1] and finite for any level in [0,1] and any non-negative dt, including dt=0", () => {
    const st = createLoudSwellState();
    for (let i = 0; i < 1000; i++) {
      const out = advanceLoudSwell(st, Math.random() < 0.05 ? 0 : Math.random() / 30, Math.random());
      expect(Number.isFinite(out)).toBe(true);
      expect(out).toBeGreaterThanOrEqual(0);
      expect(out).toBeLessThanOrEqual(1);
    }
  });

  it("clamps out-of-range level input instead of propagating it", () => {
    const st = createLoudSwellState();
    expect(Number.isFinite(advanceLoudSwell(st, 1 / 60, -0.5))).toBe(true);
    expect(Number.isFinite(advanceLoudSwell(st, 1 / 60, 1.5))).toBe(true);
  });

  it("the first call seeds calibration from that sample and returns neutral, rather than reporting a false full range", () => {
    const st = createLoudSwellState();
    expect(advanceLoudSwell(st, 1 / 60, 0.9)).toBeCloseTo(0.5, 10);
  });
});

// advancePump is the "push acceleration in a car" half of the user's own
// request: each push accelerates a velocity that then coasts back down to
// whatever Drift/Speed boost are already contributing, rather than tracking
// its input directly the way Speed boost does.
describe("caustics pump (advancePump)", () => {
  it("amount=0 never accelerates vel, regardless of input", () => {
    const st = createPumpState();
    for (let i = 0; i < 200; i++) advancePump(st, 1 / 60, Math.random(), 0);
    expect(st.vel).toBe(0);
  });

  it("one hit's whole decaying envelope at amount=1 raises vel to a peak well short of PUMP_ACCEL/BEAT_PULSE_DECAY_PER_SEC's naive 1.0 estimate — the release term (PUMP_RELEASE_SEC) is already draining vel during the rise, not just after it", () => {
    // A back-of-envelope sizing (PUMP_ACCEL / BEAT_PULSE_DECAY_PER_SEC = 1.0,
    // the file's own DRIFT_RATE_MAX-area comment) ignores that release keeps
    // acting throughout the rise, not only once the hit has passed — solving
    // the exact ODE (v' + v/PUMP_RELEASE_SEC = PUMP_ACCEL*e^-6t) puts the true
    // peak at about 0.76, which this pins directly against the real
    // discretized function rather than the approximation.
    const st = createPumpState();
    const dt = 1 / 60;
    let peak = 0;
    for (let i = 0; i < 60; i++) {
      const t = i * dt;
      advancePump(st, dt, Math.exp(-6 * t), 1); // BEAT_PULSE_DECAY_PER_SEC's own decay shape (animClock.ts)
      if (st.vel > peak) peak = st.vel;
    }
    expect(peak).toBeGreaterThan(0.7);
    expect(peak).toBeLessThan(0.9);
  });

  it("once the input stops, vel decays to under 10% of its peak within about 3.5s (PUMP_RELEASE_SEC's own tau)", () => {
    const st = createPumpState();
    const dt = 1 / 60;
    let peak = 0;
    for (let i = 0; i < 60; i++) {
      const t = i * dt;
      advancePump(st, dt, Math.exp(-6 * t), 1);
      if (st.vel > peak) peak = st.vel;
    }
    for (let i = 0; i < 3.5 * 60; i++) advancePump(st, dt, 0, 1);
    expect(st.vel).toBeLessThan(peak * 0.1);
  });

  it("a constant full-height input settles at PUMP_VEL_CAP (8) rather than climbing without bound", () => {
    const st = createPumpState();
    const dt = 1 / 60;
    for (let i = 0; i < 60 * 10; i++) advancePump(st, dt, 1, 1); // 10s, well past settling
    expect(st.vel).toBeCloseTo(8, 5);
  });

  it("is monotonically non-decreasing in amount at a fixed sustained input", () => {
    const dt = 1 / 60;
    let prevVel = -Infinity;
    for (let amount = 0; amount <= 1; amount += 0.1) {
      const st = createPumpState();
      for (let i = 0; i < 60; i++) advancePump(st, dt, 1, amount);
      expect(st.vel).toBeGreaterThanOrEqual(prevVel - 1e-9);
      prevVel = st.vel;
    }
  });

  it("never produces NaN or a value outside [0, PUMP_VEL_CAP] across a broad random sweep", () => {
    const st = createPumpState();
    for (let i = 0; i < 500; i++) {
      advancePump(st, Math.random() * (1 / 30), Math.random(), Math.random());
      expect(Number.isFinite(st.vel)).toBe(true);
      expect(st.vel).toBeGreaterThanOrEqual(0);
      expect(st.vel).toBeLessThanOrEqual(8);
    }
  });
});

// The sparkle sub-params (see the sparkleBright..sparkleSustain entries in
// SETTINGS) replaced five constants that used to be hardcoded directly on
// FRAG's sparkle line. This
// is what makes that change a visual no-op: every sub-param's own default
// (0.5, or 0 for sustain) must map to the exact old constant it replaced, so
// nothing changes on screen until someone actually drags a slider.
describe("caustics sparkle sub-param mapping", () => {
  it("density's default (0.5) reproduces the old fixed pow() exponent of 8.0", () => {
    expect(sparkleDensityExponent(0.5)).toBeCloseTo(8.0, 10);
  });

  it("density's extremes span the old exponent's sparse/dense range", () => {
    expect(sparkleDensityExponent(0)).toBeCloseTo(13.0, 10);
    expect(sparkleDensityExponent(1)).toBeCloseTo(3.0, 10);
  });

  it("grain's default (0.5) lands at 53.0 — the finest end (SPARKLE_GRAIN_FREQ_LO) was raised from the old fixed 60.0 to 90.0 so the dial can reach finer glints, which moves the default off the old 38.0 too", () => {
    expect(sparkleGrainFreq(0.5)).toBeCloseTo(53.0, 10);
  });

  it("grain's extremes span the widened finest/coarsest range", () => {
    expect(sparkleGrainFreq(0)).toBeCloseTo(90.0, 10);
    expect(sparkleGrainFreq(1)).toBeCloseTo(16.0, 10);
  });

  it("spread's default (0.5) reproduces the old fixed crest-gate smoothstep(0.15, 0.6, acc)", () => {
    const { lo, hi } = sparkleSpreadRange(0.5);
    expect(lo).toBeCloseTo(0.15, 10);
    expect(hi).toBeCloseTo(0.6, 10);
  });

  it("spread's edges stay ordered (lo < hi) across its whole range", () => {
    for (let s = 0; s <= 1; s += 0.1) {
      const { lo, hi } = sparkleSpreadRange(s);
      expect(lo).toBeLessThan(hi);
    }
  });

  it("brightness's default (0.5) reproduces the old fixed 1.5x gain", () => {
    expect(sparkleBrightGain(0.5)).toBeCloseTo(1.5, 10);
  });

  it("brightness spans 0 (hard off) to 3.0 (double the old gain) across its range", () => {
    expect(sparkleBrightGain(0)).toBeCloseTo(0, 10);
    expect(sparkleBrightGain(1)).toBeCloseTo(3.0, 10);
  });
});

// focusSharp is the single function this scene's git history keeps breaking
// one invariant of at a time (see the FOCUS_SNAP_RATIO comment): a fixed
// ceiling that made every focus setting snap to the same peak (so the
// slider stopped moving the actual swing), or a floor that scaled together
// with the peak (so the slider read as "merely thinner lines", not more
// pulse). The pulse itself was reversed when the slider was renamed Fog
// pulse (a beat now hazes *down* toward Fog's soft end, the reciprocal of
// the old Focus snap's multiply), but these invariants are the same three,
// stated for the new direction.
describe("caustics Fog pulse / fog", () => {
  it("uFocus = 0 means no pulse at all, at any beatPulse", () => {
    for (const fog of [0, 0.4, 1]) {
      const rest = focusSharp(fog, 0, 0);
      for (const beatPulse of [0.3, 0.7, 1]) {
        expect(focusSharp(fog, 0, beatPulse)).toBeCloseTo(rest, 10);
      }
    }
  });

  it("the resting look (beatPulse = 0) never depends on uFocus", () => {
    for (const fog of [0, 0.4, 1]) {
      const rest = focusSharp(fog, 0, 0);
      for (const focus of [0.25, 0.5, 0.75, 1]) {
        expect(focusSharp(fog, focus, 0)).toBeCloseTo(rest, 10);
      }
    }
  });

  it("sharp is non-increasing in uFocus at any fixed fog/beatPulse (more pulse = more haze)", () => {
    for (const fog of [0, 0.4, 0.7, 1]) {
      for (const beatPulse of [0, 0.3, 0.7, 1]) {
        let prev = focusSharp(fog, 0, beatPulse);
        for (let focus = 0.1; focus <= 1; focus += 0.1) {
          const s = focusSharp(fog, focus, beatPulse);
          expect(s).toBeLessThanOrEqual(prev + 1e-9);
          prev = s;
        }
      }
    }
  });

  it("a full beat at the defaults hazes by the scene's original swing (~1.91x softer), without collapsing to pure fog", () => {
    const rest = focusSharp(0.4, 0.7, 0);
    const pulsed = focusSharp(0.4, 0.7, 1);
    expect(rest).toBeGreaterThan(8);
    expect(rest / pulsed).toBeCloseTo(1.91, 1);
    expect(pulsed).toBeGreaterThan(4);
  });

  it("never exceeds the resting sharpness, and never reaches zero, regardless of inputs", () => {
    for (let i = 0; i < 200; i++) {
      const fog = Math.random();
      const s = focusSharp(fog, Math.random(), Math.random());
      expect(s).toBeLessThanOrEqual(fogRestingSharp(fog) + 1e-9);
      expect(s).toBeGreaterThan(0);
    }
  });

  it("fog's default (0.4) reproduces the scene's old fixed resting floor/cut closely", () => {
    expect(fogRestingSharp(0.4)).toBeCloseTo(9.2, 5);
    expect(fogFloorCut(0.4)).toBeCloseTo(0.08, 1);
  });

  it("fog reaches past what focus alone could ever produce at rest, and past today's floor cut", () => {
    expect(fogRestingSharp(1)).toBeLessThan(4);
    expect(fogFloorCut(1)).toBe(0);
  });
});

describe("caustics caustic density", () => {
  it("the dial's middle (0.5) resolves half the old fixed noise-sampling frequency", () => {
    expect(causticDensityScale(0.5)).toBeCloseTo(0.5, 10);
  });

  it("the endpoints span roughly a 0.17x..1.5x range, monotone across it", () => {
    expect(causticDensityScale(0)).toBeCloseTo(0.165, 2);
    expect(causticDensityScale(1)).toBeCloseTo(1.516, 2);
    let prev = causticDensityScale(0);
    for (let d = 0.1; d <= 1; d += 0.1) {
      const s = causticDensityScale(d);
      expect(s).toBeGreaterThan(prev);
      prev = s;
    }
  });

  // drives.ts's header's "Nothing plugged in" paragraph: an unplugged jack
  // (drive 0) leaves exactly the slider, never the coarsest cells; and #453:
  // Density reach 0 holds the slider at any reading.
  it("densityTargetFor is the slider at drive 0 or reach 0, rises with both, and stays in 0..DENSITY_TOP", () => {
    for (const slider of [0, 0.25, 0.35, DENSITY_TOP]) {
      for (const reach of [0, 0.15, 0.5, 1]) {
        expect(densityTargetFor(slider, reach, 0)).toBeCloseTo(slider, 10);
        let prev = densityTargetFor(slider, reach, 0);
        for (const drive of [0.25, 0.5, 1, 2]) {
          const t = densityTargetFor(slider, reach, drive);
          expect(t).toBeGreaterThanOrEqual(prev);
          expect(t).toBeLessThanOrEqual(DENSITY_TOP);
          if (reach === 0) expect(t).toBeCloseTo(slider, 10);
          prev = t;
        }
      }
      expect(densityTargetFor(slider, 0.5, 1)).toBeGreaterThanOrEqual(densityTargetFor(slider, 0.15, 1));
    }
    expect(densityTargetFor(0.35, 0.15, NaN)).toBeCloseTo(0.35, 10);
    // A look saved while the slider still ran to 1 draws as it did.
    for (const drive of [0, 1, 4]) expect(densityTargetFor(0.9, 1, drive)).toBeCloseTo(0.9, 10);
  });

  it("the Caustic density slider ends where the reach does", () => {
    expect(causticsScene.settings!.find((s) => s.key === "causticDensity")!.max).toBe(DENSITY_TOP);
  });
});

describe("driftFlows keeps every shader-side offset bounded (mobile precision seams)", () => {
  // Regression guard for the tiled/dashed rendering on phones: the raw drift
  // phase used to reach the shader and be multiplied into every noise
  // coordinate, so the hash's inputs grew without bound. Now each offset is
  // reduced into [0, NOISE_PERIOD) in float64 before upload, and the shader's
  // integer hash is periodic in exactly that period, so the wrap is
  // invisible and the GPU never sees a large float.
  const HUGE_PHASE = 1e9; // hours at the drift-rate cap, and then some

  it("stays in [0, NOISE_PERIOD) for every entry, at any phase", () => {
    // The phase arrives already density-scaled (advanceDensityFlow), so
    // cover the density range by pre-multiplying, as a constant density
    // would accumulate.
    for (const phase of [0, 1, 123.456, -50, 1e4, HUGE_PHASE, -HUGE_PHASE]) {
      for (const densScale of [causticDensityScale(0), causticDensityScale(0.5), causticDensityScale(1)]) {
        const flows = driftFlows(phase, phase * densScale);
        expect(flows.length).toBeGreaterThan(0);
        for (const v of flows) {
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThan(NOISE_PERIOD);
        }
      }
    }
  });

  it("is congruent to the unwrapped offset — a wrap is a whole number of periods", () => {
    // Forward warp x/y entries are phase * FLOW_X / FLOW_Y; check them
    // against an independently computed modulo at a phase where fp32 would
    // have long since lost sub-cell resolution. densScale = 1 (density 0.5)
    // is the identity, so the phase passed in is the unscaled HUGE_PHASE.
    const flows = driftFlows(HUGE_PHASE, HUGE_PHASE);
    const fx = HUGE_PHASE * 0.15;
    const fy = -HUGE_PHASE * 0.09;
    const mod = (x: number) => ((x % NOISE_PERIOD) + NOISE_PERIOD) % NOISE_PERIOD;
    expect(flows[0]).toBeCloseTo(mod(fx), 3);
    expect(flows[1]).toBeCloseTo(mod(fy), 3);
    // Backward warp is the negated flow, wrapped — never just -flow.
    expect(flows[2]).toBeCloseTo(mod(-fx), 3);
    expect(flows[3]).toBeCloseTo(mod(-fy), 3);
  });

  it("advances continuously across a wrap, so the field never jumps", () => {
    // Step the phase by a small delta straddling a wrap boundary of the
    // forward-x entry: the wrapped value must move by exactly delta * FLOW_X
    // modulo the period, i.e. either +delta*0.15 or that minus the period.
    const period = NOISE_PERIOD / 0.15; // phase units per wrap of flows[0]
    const delta = 0.01;
    const before = driftFlows(period * 3 - delta / 2, 0)[0];
    const after = driftFlows(period * 3 + delta / 2, 0)[0];
    const step = wrapFlow(after - before);
    // Tolerance: the upload buffer is a Float32Array, so a value just under
    // the period carries fp32 rounding — still orders of magnitude below a
    // pixel's worth of noise coordinate, which is the whole point.
    expect(step).toBeCloseTo(delta * 0.15, 4);
  });

  it("reuses the caller's buffer, so the per-frame upload allocates nothing", () => {
    const buf = driftFlows(1, 1);
    expect(driftFlows(2, 2, buf)).toBe(buf);
  });
});

// Dragging Caustic density used to teleport the whole drift field: the
// offsets were the entire accumulated phase times whatever density was live
// that frame. advanceDensityFlow scales only each tick's own step, and
// glides the density itself — see its doc comment.
describe("caustic density glide (advanceDensityFlow)", () => {
  it("the first tick snaps straight to the target — no glide-in when the scene first mounts", () => {
    const st = createDensityFlowState();
    expect(st.live).toBeNull();
    advanceDensityFlow(st, 1 / 60, 0.8, 0);
    expect(st.live).toBeCloseTo(0.8, 10);
  });

  it("a step change covers ~63% (1 - 1/e) of the gap after DENSITY_GLIDE_SEC of small steady ticks, monotonically and without overshoot", () => {
    const st = createDensityFlowState();
    const dt = 1 / 60;
    advanceDensityFlow(st, dt, 0.35, 0); // seed live at the starting density (first tick snaps)
    let prev = st.live!;
    const totalTicks = Math.round(DENSITY_GLIDE_SEC / dt);
    for (let i = 0; i < totalTicks; i++) {
      advanceDensityFlow(st, dt, 0.9, 0);
      expect(st.live!).toBeGreaterThanOrEqual(prev - 1e-9); // monotone
      expect(st.live!).toBeLessThanOrEqual(0.9 + 1e-9); // never overshoots the target
      prev = st.live!;
    }
    const expected = 0.35 + (0.9 - 0.35) * (1 - Math.exp(-1));
    expect(st.live!).toBeCloseTo(expected, 3);
  });

  it("converges to the target over a long run", () => {
    const st = createDensityFlowState();
    advanceDensityFlow(st, 1 / 60, 0.1, 0);
    for (let i = 0; i < 60 * 10; i++) advanceDensityFlow(st, 1 / 60, 0.95, 0);
    expect(st.live!).toBeCloseTo(0.95, 4);
  });

  it("an abrupt density change after a long run moves every drift offset by only one tick's worth, never a jump", () => {
    const st = createDensityFlowState();
    advanceDensityFlow(st, 1 / 60, 0.35, 0); // seed live at the starting density
    // Stand in for a scene that's been drifting for a very long time —
    // exactly the case that made the old bug worse the longer a session ran.
    st.phase = 1e6;
    st.scaledPhase = 1e6;
    const before = driftFlows(st.phase, st.scaledPhase);

    // The slider jumps 0.35 -> 0.9 in a single, ordinary tick.
    const phaseStep = 1 / 60;
    advanceDensityFlow(st, 1 / 60, 0.9, phaseStep);
    const after = driftFlows(st.phase, st.scaledPhase);

    for (let i = 0; i < before.length; i++) {
      // Circular distance on the wrapped [0, NOISE_PERIOD) ring — a naive
      // difference would read a legitimate small step as huge whenever it
      // happens to straddle the wrap.
      const d = wrapFlow(after[i] - before[i]);
      const circDist = Math.min(d, NOISE_PERIOD - d);
      expect(circDist).toBeLessThan(0.1); // well under a noise unit
    }
  });

  it("with phaseStep 0 (Drift speed at 0), a density change moves no flow entry at all", () => {
    const st = createDensityFlowState();
    advanceDensityFlow(st, 1 / 60, 0.35, 0);
    st.phase = 12345.6789;
    st.scaledPhase = 12345.6789;
    const before = driftFlows(st.phase, st.scaledPhase);

    advanceDensityFlow(st, 1 / 60, 0.9, 0); // no phase advance at all this tick
    const after = driftFlows(st.phase, st.scaledPhase);

    for (let i = 0; i < before.length; i++) {
      expect(after[i]).toBe(before[i]);
    }
  });
});

describe("caustic density adds filaments without zooming (#454)", () => {
  // Density scales the ridge noise's frequency only. The warp and glint
  // offsets keep the plain phase, so two densities that have run for the
  // same time differ in the ridge entries alone.
  it("a constant density scales the ridge drift but leaves the warp and glint drift alone", () => {
    const ticks = 600;
    const dense = createDensityFlowState();
    const sparse = createDensityFlowState();
    for (let i = 0; i < ticks; i++) {
      advanceDensityFlow(dense, 1 / 60, 0.9, 0.02);
      advanceDensityFlow(sparse, 1 / 60, 0.1, 0.02);
    }
    expect(dense.phase).toBeCloseTo(sparse.phase, 10);
    expect(dense.scaledPhase / sparse.scaledPhase).toBeCloseTo(causticDensityScale(0.9) / causticDensityScale(0.1), 6);
    const a = driftFlows(dense.phase, dense.scaledPhase);
    const b = driftFlows(sparse.phase, sparse.scaledPhase);
    for (const i of [0, 1, 2, 3, a.length - 1]) expect(a[i]).toBe(b[i]);
    expect(a[4]).not.toBe(b[4]);
  });
});

describe("Beat flash's light (advanceFlash)", () => {
  const DT = 1 / 60;
  // Ten seconds of hits `every` seconds apart, each fading like a hit's pulse.
  const flashes = (every: number) => {
    const st = createFlashState();
    let count = 0;
    let before = 0;
    let since = Number.POSITIVE_INFINITY;
    for (let i = 0; i < 600; i++) {
      since += DT;
      if (Math.floor((i * DT) / every) !== Math.floor(((i - 1) * DT) / every)) since = 0;
      const light = advanceFlash(st, DT, Math.exp(-since / 0.12));
      if (light - before > 0.3) count++;
      before = light;
    }
    return count / 10;
  };

  it("answers every hit of an ordinary song and never flashes more than three times a second", () => {
    expect(flashes(0.5)).toBeCloseTo(2, 1);
    for (const every of [0.34, 0.3, 0.25, 0.2, 0.15, 0.1]) {
      expect(flashes(every), `a hit every ${every} s`).toBeLessThanOrEqual(3);
      expect(flashes(every), `a hit every ${every} s`).toBeGreaterThan(1.5);
    }
  });

  it("passes a level as it is, and catches up with one that jumped within the gap", () => {
    const st = createFlashState();
    for (let i = 0; i < 120; i++) {
      const level = 0.5 + 0.4 * Math.sin(i * DT * 4);
      expect(advanceFlash(st, DT, level)).toBe(level);
    }
    advanceFlash(st, DT, 0);
    advanceFlash(st, FLASH_GAP_SEC, 0.8);
    advanceFlash(st, DT, 0);
    expect(advanceFlash(st, DT, 0.8)).toBeLessThan(0.1);
    for (let i = 0; i < 60; i++) advanceFlash(st, DT, 0.8);
    expect(advanceFlash(st, DT, 0.8)).toBe(0.8);
  });
});

describe("caustics level glow (brightnessGain, #449)", () => {
  const levelGlowSpec = () => causticsScene.settings!.find((s) => s.key === "levelGlow")!;

  it("with Level glow at 0 the loudness reading no longer moves the brightness", () => {
    expect(brightnessGain(0, 0.64, 0, 0, 0)).toBeCloseTo(0.35, 10);
    expect(brightnessGain(0, 1.0, 0, 0, 0)).toBeCloseTo(0.35, 10);
  });

  it("the default reproduces the old fixed loudness brightening, spelled out as the old literal formula", () => {
    const spec = levelGlowSpec();
    expect(brightnessGain(spec.default, 0.64, 0, 0, 0)).toBeCloseTo(0.35 + Math.pow(0.64, 1.5) * 0.7, 6);
    expect(brightnessGain(spec.default, 0.3, 0.75, 0.5, 0.2)).toBeCloseTo(
      0.35 + Math.pow(0.3, 1.5) * 0.7 + 0.75 * 0.5 * 1.5 + 0.2 * 0.8,
      6,
    );
  });

  it("the drive defaults to Level, the number uEnergy carries", () => {
    expect(levelGlowSpec().drive?.default).toBe("anim.energy");
  });

  it("the glow scales with its slider as a multiply, not a lift", () => {
    const full = brightnessGain(1, 0.64, 0, 0, 0) - 0.35;
    const half = brightnessGain(0.5, 0.64, 0, 0, 0) - 0.35;
    expect(full).toBeCloseTo(2 * half, 10);
  });

  it("a negative loudness reading contributes nothing, matching FRAG's max(…, 0.0) before pow", () => {
    expect(brightnessGain(1, -0.5, 0, 0, 0)).toBeCloseTo(0.35, 10);
  });

  it("the music's light favours a filament's core over the water between, and never the resting base", () => {
    expect(musicLight(1)).toBeGreaterThan(1);
    expect(musicLight(0)).toBeLessThan(1);
    expect(brightnessGain(0.5, 0.6, 0.5, 1, 0, musicLight(1))).toBeGreaterThan(brightnessGain(0.5, 0.6, 0.5, 1, 0, musicLight(0)));
    expect(brightnessGain(0, 1, 0, 1, 0, musicLight(1))).toBeCloseTo(0.35, 10);
    expect(FRAG).toContain(`mix(${musicLight(0).toFixed(2)}, ${musicLight(1).toFixed(2)}, line)`);
  });

  it("FRAG's brightness line is the one brightnessGain mirrors: level glow through its drive, no raw uEnergy", () => {
    expect(FRAG).toContain("uLevelGlow * 1.40 * pow(max(levelGlowDrive(uEnergy), 0.0), 1.50)");
    expect(FRAG).toContain("float brightMul = rest + musicLight * level;");
    expect(FRAG).not.toContain("pow(uEnergy");
  });
});

describe("caustics Beat ripple Rings start (Random spot)", () => {
  it("FRAG picks the centre or spot branch on uRingOrigin and samples the spot profile texture", () => {
    expect(FRAG).toContain("if (uRingOrigin < 0.5) {");
    expect(FRAG).toContain("textureLod(uRippleSpotTex,");
  });
});
