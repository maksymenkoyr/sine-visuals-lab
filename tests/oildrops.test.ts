// Oil Drops' population (src/render/scenes/oildrops/drops.ts) under node:
// the radius distribution, contact without merging, inner drops staying
// inside their hosts, drops leaving and re-entering, the Drops and Size
// settings acting at once, pours, a kick's ring, and the two drive formulas'
// identity with nothing plugged in.
import { describe, expect, it } from "vitest";
import {
  bodyRadius,
  CONTACT_OVERLAP,
  COUNT_MIN,
  COUNT_SPAN,
  createDropSim,
  createRng,
  DRIFT_SPEED,
  dropCount,
  driftSpeed,
  eddyVelocity,
  MAX_DROPS,
  packDrops,
  NEST_ROOM,
  packRings,
  POUR_STAY,
  DROP_FLOATS,
  R_MAX,
  R_MIN,
  RING_COUNT,
  RING_PAINT_MAX,
  RADIUS_QUANTILES,
  radiusAtShare,
  sizedRadius,
  stepDrops,
  type StepParams,
  shoveFactor,
} from "../src/render/scenes/oildrops/drops.ts";
import { boilDepths, glitterAmount, GLITTER_REST, paintDrifts, warpDrifts } from "../src/render/scenes/oildrops/index.ts";
import { NOISE_PERIOD } from "../src/render/noiseHash.ts";

const ASPECT = 9 / 16;

function params(over: Partial<StepParams> = {}): StepParams {
  return { aspect: ASPECT, count: 80, size: 1, paint: 0, speed: DRIFT_SPEED * 0.3, shove: 0, pour: 0, ...over };
}

function run(sim: ReturnType<typeof createDropSim>, p: StepParams, frames: number, dt = 1 / 60) {
  for (let i = 0; i < frames; i++) stepDrops(sim, dt, p);
}

type AnyDrop = ReturnType<typeof createDropSim>["drops"][number];

/** Overlap of two drops as a share of the smaller radius; negative when apart. */
function overlapShare(a: AnyDrop, b: AnyDrop): number {
  const ra = bodyRadius(a);
  const rb = bodyRadius(b);
  const d = Math.hypot(a.x - b.x, a.y - b.y);
  return (ra + rb - d) / Math.min(ra, rb);
}

const counted = (sim: ReturnType<typeof createDropSim>) => sim.drops.filter((d) => d.host < 0 && !d.poured && !d.leaving).length;

describe("oil drops: radii", () => {
  it("reproduce the measured quantiles", () => {
    for (const [share, r] of RADIUS_QUANTILES) expect(radiusAtShare(share)).toBeCloseTo(r, 9);
    const rng = createRng(7);
    const rs: number[] = [];
    for (let i = 0; i < 20000; i++) rs.push(sizedRadius(radiusAtShare(rng()), 1));
    rs.sort((a, b) => a - b);
    for (const r of rs) {
      expect(r).toBeGreaterThanOrEqual(R_MIN);
      expect(r).toBeLessThanOrEqual(R_MAX);
    }
    const median = rs[rs.length >> 1];
    expect(median).toBeGreaterThan(radiusAtShare(0.5) * 0.93);
    expect(median).toBeLessThan(radiusAtShare(0.5) * 1.07);
    const p90 = rs[Math.floor(rs.length * 0.9)];
    expect(p90).toBeGreaterThan(radiusAtShare(0.9) * 0.9);
    expect(p90).toBeLessThan(radiusAtShare(0.9) * 1.1);
  });

  it("scale with Size, up to the cap", () => {
    expect(sizedRadius(0.02, 1.5)).toBeCloseTo(0.03, 12);
    expect(sizedRadius(0.02, 1.5, 0.025)).toBe(0.025);
    // The card's largest Size still grows the largest drop.
    expect(sizedRadius(radiusAtShare(1), 1.5)).toBeLessThan(R_MAX);
  });

  it("map the Drops setting to a population", () => {
    expect(dropCount(0)).toBe(COUNT_MIN);
    expect(dropCount(1)).toBe(COUNT_MIN + COUNT_SPAN);
    expect(dropCount(0.5)).toBeGreaterThan(60);
    expect(dropCount(0.5)).toBeLessThan(110);
  });
});

describe("oil drops: the population", () => {
  it("fills the frame to the target and keeps it there", () => {
    const sim = createDropSim(1);
    const p = params({ count: 80 });
    run(sim, p, 1);
    expect(sim.drops.length).toBeGreaterThanOrEqual(80);
    // The fill places every sampled radius; only the inner drops overshoot.
    expect(sim.drops.length).toBeLessThanOrEqual(80 * 1.4);
    run(sim, p, 600);
    expect(counted(sim)).toBeGreaterThan(70);
    expect(counted(sim)).toBeLessThanOrEqual(80);
    expect(sim.drops.length).toBeLessThanOrEqual(MAX_DROPS);
  });

  it("never lets free drops merge: contact stays at the allowed overlap", () => {
    const sim = createDropSim(2);
    const p = params({ count: 200, speed: DRIFT_SPEED });
    run(sim, p, 900);
    const free = sim.drops.filter((d) => d.host < 0 && d.grow >= 1);
    let worst = -Infinity;
    for (let i = 0; i < free.length; i++) for (let j = i + 1; j < free.length; j++) worst = Math.max(worst, overlapShare(free[i], free[j]));
    expect(worst).toBeLessThan(CONTACT_OVERLAP + 0.3);
  });

  it("keeps every inner drop inside its host", () => {
    const sim = createDropSim(4);
    const p = params({ count: 150 });
    run(sim, p, 400);
    stepDrops(sim, 1 / 60, { ...p, shove: 2 });
    run(sim, p, 100);
    const inner = sim.drops.filter((d) => d.host >= 0);
    expect(inner.length).toBeGreaterThan(0);
    for (const d of inner) {
      const h = sim.drops[d.host];
      expect(h.host).toBe(-1);
      expect(Math.hypot(d.x - h.x, d.y - h.y) + bodyRadius(d)).toBeLessThanOrEqual(bodyRadius(h) + 1e-9);
    }
  });

  it("drops the drops that leave and lets new ones in from the inflow side", () => {
    const sim = createDropSim(5);
    const p = params({ count: 80, speed: DRIFT_SPEED * 2 });
    run(sim, p, 3000, 1 / 30);
    for (const d of sim.drops) {
      expect(d.x).toBeGreaterThan(-0.3);
      expect(d.x).toBeLessThan(1.3);
      expect(d.y).toBeGreaterThan(-0.3);
      expect(d.y).toBeLessThan(ASPECT + 0.3);
    }
    expect(sim.drops.length).toBeGreaterThan(40);
  });

  it("stands still at zero speed and with no jolt", () => {
    const sim = createDropSim(6);
    const p = params({ count: 60, speed: 0 });
    run(sim, p, 120);
    const before = sim.drops.filter((d) => d.host < 0).map((d) => [d.x, d.y]);
    run(sim, p, 60);
    const after = sim.drops.filter((d) => d.host < 0);
    expect(after.length).toBe(before.length);
    after.forEach((d, i) => {
      expect(Math.hypot(d.x - before[i][0], d.y - before[i][1])).toBeLessThan(1e-3);
    });
  });

  it("acts on Drops at once, both ways", () => {
    const sim = createDropSim(12);
    run(sim, params({ count: 60 }), 30);
    run(sim, params({ count: 160 }), 120);
    expect(counted(sim)).toBeGreaterThan(140);
    run(sim, params({ count: 60 }), 60);
    expect(counted(sim)).toBeLessThanOrEqual(60);
    expect(sim.drops.filter((d) => d.leaving)).toHaveLength(0);
  });

  it("acts on Size at once, inner drops keeping their share", () => {
    const sim = createDropSim(13);
    run(sim, params({ count: 40, speed: 0 }), 60);
    const big = sim.drops.filter((d) => d.r > 0.02 && d.r < 0.08);
    const before = big.map((d) => d.r);
    run(sim, params({ count: 40, speed: 0, size: 1.5 }), 120);
    big.forEach((d, i) => expect(d.r / before[i]).toBeGreaterThan(1.4));
    for (const d of sim.drops) if (d.host >= 0) expect(d.r).toBeCloseTo(sim.drops[d.host].r * d.base, 9);
  });

  it("a kick pushes the drops away from where it started, small ones most, and they come back", () => {
    expect(shoveFactor(0.003)).toBeGreaterThan(shoveFactor(0.05));
    const sim = createDropSim(8);
    const p = params({ count: 60, speed: 0 });
    run(sim, p, 120);
    const drops = [...sim.drops];
    const before = drops.map((d) => [d.x, d.y]);
    stepDrops(sim, 1 / 60, { ...p, shove: 1 });
    expect(sim.rings).toHaveLength(1);
    const { x, y } = sim.rings[0];
    const source = sim.lastSource;
    let outward = 0;
    let hit = 0;
    const peak = drops.map(() => 0);
    for (let f = 0; f < 60; f++) {
      stepDrops(sim, 1 / 60, p);
      drops.forEach((d, i) => {
        peak[i] = Math.max(peak[i], Math.hypot(d.jx, d.jy));
        if (f !== 12 || d.host >= 0 || d === source) return;
        const push = d.jx * (d.x - x) + d.jy * (d.y - y);
        if (push === 0) return;
        hit++;
        if (push > 0) outward++;
      });
    }
    expect(hit).toBeGreaterThan(20);
    expect(outward).toBe(hit);
    expect(Math.max(...peak)).toBeGreaterThan(0.03);
    run(sim, p, 120);
    expect(sim.rings).toHaveLength(0);
    // Only contact on the way may leave a drop somewhere else.
    const off = drops.filter((d) => d.host < 0).map((d) => Math.hypot(d.x - before[drops.indexOf(d)][0], d.y - before[drops.indexOf(d)][1]));
    off.sort((a, b) => a - b);
    expect(off[off.length >> 1]).toBeLessThan(0.005);
  });

  it("keeps the middle of the frame filled through a minute of kicks", () => {
    const sim = createDropSim(14);
    const p = params({ count: 80, speed: DRIFT_SPEED * 0.3 * 7 });
    const middle = () => sim.drops.filter((d) => d.host < 0 && Math.abs(d.x - 0.5) < 0.2).length;
    let least = Infinity;
    for (let f = 0; f < 3600; f++) {
      stepDrops(sim, 1 / 60, { ...p, shove: f % 30 === 0 ? 1 : 0 });
      if (f > 600 && f % 60 === 0) least = Math.min(least, middle());
    }
    expect(least).toBeGreaterThan(12);
  });

  it("never holds more rings than the shader takes", () => {
    const sim = createDropSim(15);
    const p = params({ count: 60 });
    run(sim, p, 10);
    for (let i = 0; i < 12; i++) stepDrops(sim, 1 / 60, { ...p, shove: 2, pour: 1 });
    expect(sim.rings).toHaveLength(RING_COUNT);
    const out = new Float32Array(RING_COUNT * 4);
    packRings(sim, out);
    expect(out[3]).toBeGreaterThan(0);
  });

  it("pours a cluster that grows in and never overfills the buffer", () => {
    const sim = createDropSim(9);
    const p = params({ count: 60, speed: 0 });
    run(sim, p, 30);
    const n0 = sim.drops.length;
    stepDrops(sim, 1 / 60, { ...p, pour: 1 });
    expect(sim.drops.length).toBeGreaterThan(n0 + 4);
    const poured = sim.drops.filter((d) => d.grow < 1);
    expect(poured.length).toBeGreaterThan(4);
    run(sim, p, 120);
    expect(sim.drops.every((d) => d.grow === 1)).toBe(true);
    for (let i = 0; i < 80; i++) stepDrops(sim, 1 / 60, { ...p, pour: 2 });
    expect(sim.drops.length).toBeLessThanOrEqual(MAX_DROPS);
  });

  it("lets poured drops go again, after a while and as the slider goes down", () => {
    const poured = (sim: ReturnType<typeof createDropSim>) => sim.drops.filter((d) => d.poured && !d.leaving).length;
    const sim = createDropSim(16);
    const p = params({ count: 60, speed: 0 });
    run(sim, p, 30);
    stepDrops(sim, 1 / 60, { ...p, pour: 1 });
    expect(poured(sim)).toBe(12);
    run(sim, p, 60 * 23);
    expect(sim.drops.some((d) => d.poured)).toBe(false);
    stepDrops(sim, 1 / 60, { ...p, pour: 1 });
    run(sim, { ...p, count: 40 }, 1);
    expect(poured(sim)).toBe(0);
  });

  it("keeps room for inner and poured drops with Drops at its top, however strong the pours", () => {
    const sim = createDropSim(17);
    const p = params({ count: COUNT_MIN + COUNT_SPAN, size: 1.25, speed: 0 });
    run(sim, p, 240);
    expect(counted(sim)).toBe(COUNT_MIN + COUNT_SPAN);
    for (let f = 0; f < 600; f++) {
      const before = sim.drops.length;
      const pour = f % 30 === 0;
      stepDrops(sim, 1 / 60, { ...p, pour: pour ? 8 : 0 });
      if (pour && f === 0) expect(sim.drops.length).toBeGreaterThanOrEqual(before + 20);
      expect(sim.drops.length).toBeLessThanOrEqual(MAX_DROPS);
      expect(sim.drops.filter((d) => d.poured && !d.leaving).length).toBeLessThanOrEqual(POUR_STAY);
      expect(sim.drops.filter((d) => d.host >= 0).length).toBeLessThanOrEqual(NEST_ROOM);
    }
  });

  it("shrinks a drop from the size it has when it is told to leave", () => {
    const sim = createDropSim(18);
    run(sim, params({ count: 40, speed: 0 }), 30);
    run(sim, params({ count: 120, speed: 0 }), 20);
    const before = new Map(sim.drops.map((d) => [d, bodyRadius(d) / d.r]));
    run(sim, params({ count: 40, speed: 0 }), 2);
    const leaving = sim.drops.filter((d) => d.leaving);
    expect(leaving.length).toBeGreaterThan(40);
    for (const d of leaving) expect(Math.abs(bodyRadius(d) / d.r - before.get(d)!)).toBeLessThan(0.2);
  });

  it("a ring doesn't jolt what appears behind its front", () => {
    const sim = createDropSim(19);
    const p = params({ count: 40, speed: 0 });
    run(sim, p, 60);
    stepDrops(sim, 1 / 60, { ...p, shove: 1 });
    run(sim, p, 24);
    const old = new Set(sim.drops);
    run(sim, params({ count: 100, speed: 0 }), 10);
    const late = sim.drops.filter((d) => !old.has(d) && d.host < 0);
    expect(late.length).toBeGreaterThan(10);
    for (const d of late) expect(d.hit).toBe(0);
    const other = createDropSim(20);
    run(other, p, 60);
    stepDrops(other, 1 / 60, { ...p, pour: 1 });
    run(other, p, 5);
    for (const d of other.drops) if (d.poured) expect(d.hit).toBe(0);
  });

  it("holds a ring in the paint below the strength that folds it, a single kick unchanged", () => {
    const strength = (shove: number) => {
      const sim = createDropSim(21);
      run(sim, params(), 5);
      stepDrops(sim, 1e-6, params({ shove }));
      const out = new Float32Array(RING_COUNT * 4);
      packRings(sim, out);
      return out[3];
    };
    expect(strength(1)).toBeCloseTo(1, 4);
    expect(strength(2)).toBeGreaterThan(strength(1));
    expect(strength(8)).toBeLessThanOrEqual(RING_PAINT_MAX);
  });

  it("packs biggest first, host before inner drop, within the buffer", () => {
    const sim = createDropSim(10);
    const p = params({ count: 200 });
    run(sim, p, 60);
    const out = new Float32Array(MAX_DROPS * DROP_FLOATS);
    const order: number[] = [];
    const n = packDrops(sim, out, order);
    expect(n).toBe(sim.drops.length);
    for (let i = 1; i < n; i++) expect(out[i * DROP_FLOATS + 2]).toBeLessThanOrEqual(out[(i - 1) * DROP_FLOATS + 2] + 1e-9);
    const pos = new Map(order.map((idx, slot) => [idx, slot]));
    for (let i = 0; i < sim.drops.length; i++) {
      const d = sim.drops[i];
      if (d.host >= 0) expect(pos.get(d.host)!).toBeLessThan(pos.get(i)!);
    }
  });

  it("re-deals families when the Paint option changes", () => {
    const sim = createDropSim(11);
    run(sim, params({ paint: 0 }), 10);
    expect(sim.drops.every((d) => d.family <= 2)).toBe(true);
    run(sim, params({ paint: 1 }), 1);
    expect(sim.drops.every((d) => d.family >= 2)).toBe(true);
  });
});

describe("oil drops: the flow", () => {
  it("eddies run at about the drift speed", () => {
    const out: [number, number] = [0, 0];
    const speeds: number[] = [];
    for (let i = 0; i < 2000; i++) {
      eddyVelocity((i * 0.618) % 1, ((i * 0.377) % 1) * ASPECT, 12.3, out);
      speeds.push(Math.hypot(out[0], out[1]));
    }
    speeds.sort((a, b) => a - b);
    const median = speeds[speeds.length >> 1];
    expect(median).toBeGreaterThan(0.4);
    expect(median).toBeLessThan(2.5);
  });

  it("gives the slider alone the pace with nothing plugged in", () => {
    expect(driftSpeed(0.3, 0)).toBeCloseTo(DRIFT_SPEED * 0.3, 12);
    expect(driftSpeed(0.3, 1)).toBeGreaterThan(driftSpeed(0.3, 0) * 10);
    // Two sources at double weight read 4.
    expect(driftSpeed(0.3, 4)).toBeGreaterThan(driftSpeed(0.3, 1));
    expect(driftSpeed(0.3, 4)).toBeLessThan(driftSpeed(0.3, 1) * 2);
    expect(glitterAmount(1, 0)).toBe(GLITTER_REST);
    expect(glitterAmount(1, 1)).toBeGreaterThan(GLITTER_REST);
  });

  it("slides the paint with the drops, not against them", () => {
    // The noise is read at p + drift: a feature moves with the sheet when the
    // drift falls as the sheet moves on.
    const d = paintDrifts(0.01, 0);
    expect(d[0]).toBeGreaterThan(NOISE_PERIOD - 1);
    expect(warpDrifts(0.01, 0)[0]).toBeGreaterThan(NOISE_PERIOD - 1);
  });

  it("wraps the paint's slide and boil inside the lattice period", () => {
    for (const x of [0, 3.7, 86_400 * 3]) {
      for (const v of [...paintDrifts(x, -x), ...warpDrifts(x, -x)]) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThan(NOISE_PERIOD);
      }
      for (const v of boilDepths(x)) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThan(NOISE_PERIOD);
      }
    }
  });
});
