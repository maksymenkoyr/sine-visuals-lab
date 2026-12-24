import { describe, it, expect } from "vitest";
import {
  createSwarm,
  stepSwarm,
  scatterPhases,
  SCATTER_MAX_SHARE,
  rescatter,
  collapseTrap,
  collectEdges,
  swarmMetrics,
  createRng,
  EDGE_STRIDE,
  EDGES_PER_PARTICLE,
  freeCount,
  project,
  trapForEllipse,
  DEFAULT_SWARM_PARAMS,
  crowdColour,
} from "../src/render/scenes/swarm/swarmSim.ts";
import { gatheredBody } from "../src/render/scenes/swarm/index.ts";

const DT = 1 / 60;
const N = 128;

function run(seed: number, seconds: number, breathWave = 0.5) {
  const s = createSwarm(N, seed);
  for (let i = 0; i < Math.round(seconds / DT); i++) stepSwarm(s, DEFAULT_SWARM_PARAMS, DT, breathWave, 1);
  return s;
}

describe("swarm sim", () => {
  it("is deterministic for one seed", () => {
    const a = run(7, 200 * DT);
    const b = run(7, 200 * DT);
    expect(Array.from(a.x)).toEqual(Array.from(b.x));
    expect(Array.from(a.theta)).toEqual(Array.from(b.theta));
    const c = run(8, 200 * DT);
    expect(Array.from(c.x)).not.toEqual(Array.from(a.x));
  });

  it("keeps total momentum with the trap off (equal and opposite pair forces)", () => {
    const s = createSwarm(N, 3);
    const p = { ...DEFAULT_SWARM_PARAMS, trap: 0, drag: 0 };
    for (let i = 0; i < 300; i++) stepSwarm(s, p, DT, 0.5, 1);
    let px = 0;
    let py = 0;
    let speed = 0;
    for (let i = 0; i < N; i++) {
      px += s.vx[i];
      py += s.vy[i];
      speed += Math.hypot(s.vx[i], s.vy[i]);
    }
    expect(speed).toBeGreaterThan(1); // it did move
    expect(Math.hypot(px, py)).toBeLessThan(1e-6 * speed + 1e-6);
  });

  it("settles into a locked core inside a rim, and the core contracts on the beat", () => {
    const s = run(1, 25, 0.5);
    const m = swarmMetrics(s);
    expect(m.lockedShare).toBeGreaterThan(0.55);
    expect(m.lockedShare).toBeLessThan(0.95);
    expect(m.r90).toBeGreaterThan(120);
    expect(m.r90).toBeLessThan(190);
    // Hold the beat wave high for two seconds: the attraction rises and the
    // locked core pulls in while the rim (set by repulsion) stays put.
    for (let i = 0; i < 120; i++) stepSwarm(s, DEFAULT_SWARM_PARAMS, DT, 1, 1);
    const hi = swarmMetrics(s);
    expect(hi.coreR90).toBeLessThan(hi.r90 - 30);
  });

  it("a hit flings a share of the particles half to a whole turn out of step, and leaves the rest", () => {
    const s = run(2, 25, 0.5);
    const before = Array.from(s.theta);
    scatterPhases(s, 1, createRng(5));
    let moved = 0;
    for (let i = 0; i < N; i++) {
      const d = Math.abs(Math.atan2(Math.sin(s.theta[i] - before[i]), Math.cos(s.theta[i] - before[i])));
      if (d === 0) continue;
      moved++;
      expect(d).toBeGreaterThanOrEqual(Math.PI * 0.5 - 1e-9);
    }
    expect(moved / N).toBeGreaterThan(SCATTER_MAX_SHARE * 0.4);
    expect(moved / N).toBeLessThan(SCATTER_MAX_SHARE * 2);
  });

  it("a drop throws the net further the larger its amount, and 0 leaves it alone", () => {
    const sizeAfter = (amount: number) => {
      const s = run(4, 15);
      rescatter(s, amount, createRng(9), 400);
      for (let i = 0; i < 40; i++) stepSwarm(s, DEFAULT_SWARM_PARAMS, DT, 0.5, 0.04);
      return swarmMetrics(s).r90;
    };
    const none = sizeAfter(0);
    const half = sizeAfter(0.5);
    expect(half).toBeGreaterThan(none + 20);
    expect(sizeAfter(1)).toBeGreaterThan(half + 20);
  });

  it("free particles stay outside the body, and a hit leaves them alone", () => {
    const [trapX, trapY] = trapForEllipse(DEFAULT_SWARM_PARAMS, 166, 166);
    const [freeTrapX, freeTrapY] = trapForEllipse(DEFAULT_SWARM_PARAMS, 480, 265);
    const p = { ...DEFAULT_SWARM_PARAMS, trapX, trapY, freeTrapX, freeTrapY, freeShare: 0.2 };
    const free = freeCount(N, p.freeShare);
    const s = createSwarm(N, 5, 480);
    for (let i = 0; i < 20 / DT; i++) stepSwarm(s, p, DT, 0.5, 1);
    const mean = (from: number, to: number) => {
      let sum = 0;
      for (let i = from; i < to; i++) sum += Math.hypot(s.x[i], s.y[i]);
      return sum / (to - from);
    };
    expect(mean(0, free)).toBeGreaterThan(1.5 * mean(free, N));
    const before = Array.from(s.theta.subarray(0, free));
    scatterPhases(s, 1, createRng(5), free);
    expect(Array.from(s.theta.subarray(0, free))).toEqual(before);
  });

  it("the drawn net fits the edge buffer with the most particles and the longest reach", () => {
    const n = 640;
    const out = new Float32Array(EDGE_STRIDE * n * EDGES_PER_PARTICLE);
    const s = createSwarm(n, 1);
    for (let i = 0; i < 120; i++) {
      stepSwarm(s, DEFAULT_SWARM_PARAMS, DT, 0.5, 1);
      if (i % 40 === 39) {
        project(s, 0.4);
        expect(collectEdges(s, 180, out)).toBeLessThan(n * EDGES_PER_PARTICLE);
      }
    }
  });

  it("the collapse ramp eases from the floor to 1", () => {
    expect(collapseTrap(0, 10)).toBeCloseTo(0.04, 6);
    expect(collapseTrap(10, 10)).toBeCloseTo(1, 6);
    expect(collapseTrap(99, 10)).toBe(1);
    expect(collapseTrap(5, 10)).toBeGreaterThan(0.04);
    expect(collapseTrap(5, 10)).toBeLessThan(1);
  });

  it("colours a crowd without a jump: only a heart far past the ramp's dense end is white", () => {
    const colours = Array.from({ length: 200 }, (_, n) => crowdColour(n));
    colours.slice(1).forEach((c, i) => {
      expect(c).toBeLessThanOrEqual(colours[i]);
      expect(colours[i] - c).toBeLessThan(0.03);
    });
    expect(colours[0]).toBe(1);
    expect(colours[199]).toBe(0);
    expect(colours[60]).toBeGreaterThan(0.1);
  });

  it("the lines' reach doesn't repaint the net, and a packed one is white at any reach", () => {
    const s = createSwarm(N, 1);
    for (let i = 0; i < N; i++) {
      s.x[i] *= 0.1;
      s.y[i] *= 0.1;
    }
    project(s);
    const colours = [0, 63, 117, 180, 300].map((reach) => {
      const c = new Float64Array(N);
      collectEdges(s, reach, new Float32Array(EDGE_STRIDE * N * EDGES_PER_PARTICLE), c);
      return Array.from(c);
    });
    for (const c of colours) expect(c).toEqual(colours[0]);
    expect(Math.max(...colours[0])).toBe(0);
  });

  it("the gathered body is smaller than the open net at any Sync, and fits a portrait frame", () => {
    for (const openX of [136, 166, 525]) {
      for (const sync of [0, 0.3, 0.6, 1.3, 1.8, 3]) {
        const [x, y] = gatheredBody(sync, openX);
        expect(x).toBeGreaterThan(50);
        expect(x).toBeLessThan(0.75 * openX);
        // The open net's half-height, whatever the frame's shape.
        expect(y).toBeLessThan(289);
      }
    }
    expect(gatheredBody(1.3, 525)).toEqual([166, 166]);
  });

  it("collects edges inside reach with colour coordinates in 0..1, capped by the buffer", () => {
    const s = run(6, 5);
    project(s);
    const big = new Float32Array(EDGE_STRIDE * 20000);
    const m = collectEdges(s, 150, big);
    expect(m).toBeGreaterThan(100);
    for (let e = 0; e < m; e++) {
      const b = e * EDGE_STRIDE;
      expect(Math.hypot(big[b + 2] - big[b], big[b + 3] - big[b + 1])).toBeLessThan(150 * 1.5 + 1e-3);
      expect(big[b + 4]).toBeGreaterThanOrEqual(0);
      expect(big[b + 4]).toBeLessThanOrEqual(1);
      expect(big[b + 6]).toBeGreaterThan(0);
      expect(big[b + 6]).toBeLessThanOrEqual(1);
    }
    expect(collectEdges(s, 150, new Float32Array(EDGE_STRIDE * 10))).toBe(10);
  });
});
