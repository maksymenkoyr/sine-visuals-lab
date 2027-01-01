import { describe, it, expect } from "vitest";
import {
  COLOUR,
  CUT,
  CUT_MODE,
  DOLLY_MAX_FACTOR,
  FORM_REBUILD_STEP,
  GROW_CAP,
  HARDEST_PUSH,
  KIND,
  MAX_SHARDS,
  PALETTE,
  PLATE_MAX,
  PRISM_VERTS,
  advanceShards,
  buildCluster,
  cameraBasis,
  cornerOf,
  coverage,
  createRng,
  createShardState,
  cutSource,
  faceOf,
  familyShares,
  packShards,
  pickCut,
  randomCamera,
  roomAspect,
  shardCounts,
  viewCamera,
  type AdvanceOptions,
  type ClusterOptions,
} from "../src/render/scenes/shards/layout.ts";

const FORM: ClusterOptions = { density: 1, spread: 1, blades: 0.55, detail: 1 };
const OPTS: AdvanceOptions = { ...FORM, extend: 1, spin: 1, distance: 1, aspect: 16 / 9, autoDensity: false };
const DT = 1 / 60;
const FIRED = { fired: true, reason: "fired" } as const;
const QUIET = { fired: false, reason: "quiet" } as const;
const REFRACTORY = { fired: false, reason: "refractory" } as const;

describe("shards cluster", () => {
  it("is deterministic in its seed", () => {
    const a = buildCluster(createRng(7), FORM);
    const b = buildCluster(createRng(7), FORM);
    expect(a).toEqual(b);
    const c = buildCluster(createRng(8), FORM);
    expect(c).not.toEqual(a);
  });

  it("has the measured mix at full detail and never exceeds the uniform budget", () => {
    const counts = shardCounts(FORM);
    expect(counts.panels).toBeGreaterThanOrEqual(5);
    expect(counts.blades).toBeGreaterThan(counts.fragments * 0.8);
    for (const density of [0.5, 1, 1.7]) {
      for (const detail of [0.25, 0.4, 0.7, 1]) {
        const shards = buildCluster(createRng(1), { ...FORM, density, detail });
        expect(shards.length).toBeLessThanOrEqual(MAX_SHARDS);
        expect(shards.length).toBeGreaterThan(0);
      }
    }
  });

  it("shrinks with detail and grows with density", () => {
    const hi = shardCounts({ ...FORM, detail: 1 });
    const lo = shardCounts({ ...FORM, detail: 0.25 });
    expect(lo.panels + lo.blades + lo.fragments).toBeLessThan(hi.panels + hi.blades + hi.fragments);
    const dense = shardCounts({ ...FORM, density: 1.7 });
    expect(dense.panels + dense.blades + dense.fragments).toBeGreaterThan(hi.panels + hi.blades + hi.fragments);
  });

  it("puts panels first, largest first, with blades far thinner than long", () => {
    const shards = buildCluster(createRng(3), FORM);
    const panels = shards.filter((s) => s.kind === KIND.PANEL);
    expect(shards.slice(0, panels.length).every((s) => s.kind === KIND.PANEL)).toBe(true);
    for (let i = 1; i < panels.length; i++) expect(panels[i].length).toBeLessThanOrEqual(panels[i - 1].length);
    for (const s of shards.filter((b) => b.kind === KIND.BLADE)) {
      expect(s.length / s.width).toBeGreaterThan(8);
    }
    for (const s of shards) {
      expect(Math.hypot(s.ax, s.ay, s.az)).toBeCloseTo(1, 5);
      expect(Math.hypot(s.nx, s.ny, s.nz)).toBeCloseTo(1, 5);
      expect(Math.abs(s.ax * s.nx + s.ay * s.ny + s.az * s.nz)).toBeLessThan(1e-5);
      expect(s.colour).toBeLessThan(PALETTE.length);
    }
  });

  it("never draws green, whose slot only keeps the palette's indices", () => {
    for (let seed = 0; seed < 100; seed++) {
      for (const s of buildCluster(createRng(seed), FORM)) expect(s.colour).not.toBe(COLOUR.GREEN);
    }
  });
});

describe("shards framing", () => {
  const SEEDS = Array.from({ length: 200 }, (_, seed) => seed);
  const lit = (state: ReturnType<typeof createShardState>) =>
    coverage(state).share.reduce((sum, v, i) => sum + (state.shards[i].kind === KIND.BACKDROP ? 0 : v), 0);

  it("lets no plate cover half the frame and leaves no shot nearly empty", () => {
    for (const seed of SEEDS) {
      const state = createShardState(seed, FORM);
      const { share } = coverage(state);
      state.shards.forEach((s, i) => {
        if (s.kind !== KIND.BACKDROP) expect(share[i]).toBeLessThanOrEqual(PLATE_MAX);
      });
      expect(lit(state)).toBeGreaterThan(0.15);
    }
  });

  it("puts all three colour families in nearly every shot, none of them over most of it", () => {
    let missing = 0;
    let lopsided = 0;
    for (const seed of SEEDS) {
      const f = familyShares(createShardState(seed, FORM));
      const all = f[0] + f[1] + f[2];
      if (Math.min(...f) < 0.05 * all) missing++;
      if (Math.max(...f) > 0.65 * all) lopsided++;
      expect(Math.max(...f)).toBeLessThan(0.5);
    }
    expect(missing).toBeLessThanOrEqual(4);
    expect(lopsided).toBeLessThanOrEqual(4);
  });

  /** How near the eye the drawn corners come, at both ends and the middle of the turn. */
  const nearest = (state: ReturnType<typeof createShardState>, distance: number) => {
    const [a, b, c, d] = [0, 1, 2, 3].map(() => new Float32Array(MAX_SHARDS * 4));
    const n = packShards(state.shards, HARDEST_PUSH, a, b, c, d);
    let least = Infinity;
    for (const sway of [-Math.PI / 2, 0, Math.PI / 2]) {
      const eye = cameraBasis(viewCamera({ ...state.camera, sway }, distance));
      for (let i = 0; i < n; i++) {
        if (d[i * 4 + 3] === KIND.BACKDROP) continue;
        const o = i * 4;
        const across = [1, 2, 0].map((k, m) => c[o + k] * b[o + ((m + 2) % 3)] - c[o + ((m + 2) % 3)] * b[o + k]);
        for (const [along, side] of [[-0.5, -0.5], [-0.5, 0.5], [0.5, 0.5 * d[o + 1]]]) {
          const depth = [0, 1, 2].reduce(
            (sum, k) => sum + (a[o + k] + b[o + k] * a[o + 3] * along + across[k] * b[o + 3] * side - eye.pos[k]) * eye.fwd[k],
            0,
          );
          least = Math.min(least, depth);
        }
      }
    }
    return least;
  };

  // 0.6 is a number an old look may hold, below the slider.
  it("keeps the eye out of every plate at the nearest Distance and the hardest Push, at the cut and after a long creep", () => {
    for (const seed of SEEDS) {
      const state = createShardState(seed, FORM);
      expect(nearest(state, 0.6)).toBeGreaterThan(0.29);
      for (let i = 0; i < 40; i++) advanceShards(state, 0.25, QUIET, 1, 0, { ...OPTS, extend: HARDEST_PUSH, distance: 0.6 });
      expect(nearest(state, 0.6)).toBeGreaterThan(0.29);
    }
  });

  it("composes a portrait frame for itself: no sheet over it, all three families", () => {
    let missing = 0;
    for (const seed of SEEDS) {
      const state = createShardState(seed, FORM);
      advanceShards(state, 0, QUIET, 0, 0, { ...OPTS, aspect: 9 / 19.5 });
      const { share } = coverage(state);
      state.shards.forEach((s, i) => {
        if (s.kind !== KIND.BACKDROP) expect(share[i]).toBeLessThanOrEqual(PLATE_MAX);
      });
      const f = familyShares(state, share);
      if (Math.min(...f) < 0.05 * (f[0] + f[1] + f[2])) missing++;
    }
    expect(missing).toBeLessThanOrEqual(6);
  });
});

describe("shards camera", () => {
  it("rolls clockwise and looks at the cluster", () => {
    for (let seed = 0; seed < 20; seed++) {
      const cam = randomCamera(createRng(seed));
      expect(cam.rollRate).toBeLessThan(0);
      const b = cameraBasis(cam);
      // The forward vector points from the eye toward the origin region.
      const toOrigin = [-b.pos[0], -b.pos[1], -b.pos[2]];
      const dot = toOrigin[0] * b.fwd[0] + toOrigin[1] * b.fwd[1] + toOrigin[2] * b.fwd[2];
      expect(dot).toBeGreaterThan(0);
      // Orthonormal basis.
      expect(b.right[0] * b.up[0] + b.right[1] * b.up[1] + b.right[2] * b.up[2]).toBeCloseTo(0, 5);
      expect(b.right[0] * b.fwd[0] + b.right[1] * b.fwd[1] + b.right[2] * b.fwd[2]).toBeCloseTo(0, 5);
      expect(Math.hypot(...b.up)).toBeCloseTo(1, 5);
    }
  });
});

describe("shards cuts", () => {
  it("picks mostly whole-cluster cuts, then camera jumps, then recolours", () => {
    const rng = createRng(11);
    const counts = [0, 0, 0];
    for (let i = 0; i < 2000; i++) counts[pickCut(rng)]++;
    expect(counts[CUT.CLUSTER]).toBeGreaterThan(counts[CUT.CAMERA]);
    expect(counts[CUT.CAMERA]).toBeGreaterThan(counts[CUT.RECOLOUR]);
    expect(counts[CUT.RECOLOUR]).toBeGreaterThan(0);
  });

  it("cutSource maps each Cut mode to what it actually listens to", () => {
    expect(cutSource(CUT_MODE.BEAT)).toBe("beat");
    expect(cutSource(CUT_MODE.BASS)).toBe("bass");
    expect(cutSource(CUT_MODE.BARS)).toBe("bar");
  });

  it("applies one cut per fired hit, and at most a recolour on a same-beat (held/refractory) one", () => {
    const state = createShardState(5, FORM);
    let arranged = 0;
    for (let i = 0; i < 100; i++) {
      const cut = advanceShards(state, DT, i % 2 ? REFRACTORY : FIRED, 0.5, 0.5, OPTS);
      if (i % 2) expect([null, CUT.RECOLOUR]).toContain(cut);
      else expect(cut).not.toBeNull();
      if (cut === CUT.CLUSTER || cut === CUT.CAMERA) arranged++;
    }
    expect(state.cuts[0] + state.cuts[1]).toBe(arranged);
    expect(arranged).toBeGreaterThan(30);
  });

  it("a same-beat hit may still land a recolour, at its own odds", () => {
    // Find a seed whose very next roll (inside the held/refractory branch)
    // is a recolour, without needing an arranging cut first.
    for (let seed = 0; seed < 200; seed++) {
      const state = createShardState(seed, FORM);
      const positions = state.shards.map((s) => [s.x, s.y, s.z, s.length]);
      const applied = advanceShards(state, DT, REFRACTORY, 0, 0, OPTS);
      if (applied === null) continue;
      expect(applied).toBe(CUT.RECOLOUR);
      expect(state.shards.map((s) => [s.x, s.y, s.z, s.length])).toEqual(positions);
      expect(state.cuts[CUT.RECOLOUR]).toBe(1);
      return;
    }
    throw new Error("no seed produced a recolour on a held/refractory hit");
  });

  it("recolours in place without moving anything", () => {
    // Find a seed whose first pick is a recolour.
    for (let seed = 0; seed < 200; seed++) {
      const state = createShardState(seed, FORM);
      const positions = state.shards.map((s) => [s.x, s.y, s.z, s.length]);
      const cam = { ...state.camera };
      const applied = advanceShards(state, DT, FIRED, 0, 0, OPTS);
      if (applied !== CUT.RECOLOUR) continue;
      expect(state.shards.map((s) => [s.x, s.y, s.z, s.length])).toEqual(positions);
      expect(state.camera.yaw).toBe(cam.yaw);
      expect(state.cuts[CUT.RECOLOUR]).toBe(1);
      return;
    }
    throw new Error("no seed produced a recolour first");
  });

  it("nothing cuts on a quiet tick — no free-run", () => {
    const state = createShardState(9, FORM);
    for (let i = 0; i < 300; i++) expect(advanceShards(state, DT, QUIET, 0, 0, OPTS)).toBeNull();
    expect(state.cuts).toEqual([0, 0, 0]);
  });

  it("throws the plates out on a kick and eases them back", () => {
    const state = createShardState(2, FORM);
    advanceShards(state, DT, QUIET, 1, 0.5, OPTS);
    expect(state.push).toBe(1);
    const warm = state.warmth;
    expect(warm).toBeGreaterThan(0);
    for (let i = 0; i < 60; i++) advanceShards(state, DT, QUIET, 0, 0.5, OPTS);
    expect(state.push).toBeLessThan(0.05);
    // The light goes slower than the throw.
    expect(state.warmth).toBeGreaterThan(state.push);
  });

  it("creeps the plates out only while kicks land", () => {
    const quiet = createShardState(2, FORM);
    const kicked = createShardState(2, FORM);
    for (let i = 0; i < 30; i++) {
      advanceShards(quiet, DT, QUIET, 0, 0.5, OPTS);
      advanceShards(kicked, DT, QUIET, 1, 0.5, OPTS);
    }
    quiet.shards.forEach((s) => expect(s.grow).toBe(0));
    kicked.shards.forEach((s) => {
      if (s.kind === KIND.BACKDROP) expect(s.grow).toBe(0);
      else expect(s.grow).toBeCloseTo(s.extend * 30 * DT, 5);
    });
  });

  it("turns the view with the loudness, clockwise, and nearly rests in silence", () => {
    const turned = (level: number) => {
      const state = createShardState(2, FORM);
      const { roll, dist } = state.camera;
      for (let i = 0; i < 60; i++) advanceShards(state, DT, QUIET, 0, level, OPTS);
      return { roll: roll - state.camera.roll, sway: state.camera.sway, recede: state.camera.dist - dist };
    };
    const silent = turned(0);
    const loud = turned(1);
    expect(silent.roll).toBeGreaterThan(0);
    expect(silent.sway).toBeGreaterThan(0);
    expect(silent.recede).toBe(0);
    expect(loud.roll).toBeGreaterThan(silent.roll * 5);
    expect(loud.sway).toBeGreaterThan(silent.sway * 5);
    expect(loud.recede).toBeGreaterThan(0);
  });

  it("stops drifting in a long cut-free stretch: growth and recede are capped", () => {
    const state = createShardState(6, FORM);
    const cam0 = state.camera.dist0;
    expect(state.camera.dist).toBe(cam0);
    for (let i = 0; i < 36000; i++) advanceShards(state, DT, QUIET, 1, 1, { ...OPTS, extend: 2 });
    expect(state.camera.dist).toBeCloseTo(cam0 * DOLLY_MAX_FACTOR, 6);
    for (const sh of state.shards) expect(sh.grow).toBeLessThanOrEqual(GROW_CAP[sh.kind]);
    expect(state.shards.some((sh) => sh.grow === GROW_CAP[sh.kind] && sh.grow > 0)).toBe(true);
  });

  it("does not wear a cluster down over many camera jumps", () => {
    const state = createShardState(3, FORM);
    // No time passes, so the shot stays as it was composed.
    for (let i = 0; i < 200; i++) advanceShards(state, 0, FIRED, 0, 0, OPTS);
    expect(state.cuts[CUT.CAMERA]).toBeGreaterThan(20);
    const pieces = () => state.shards.map((s) => [s.length, s.width, s.x, s.y, s.z, s.ax, s.nx]);
    const before = pieces();
    // Composing the same viewpoint again gives the same pieces.
    advanceShards(state, 0, QUIET, 0, 0, { ...OPTS, aspect: 0.5 });
    expect(pieces()).not.toEqual(before);
    advanceShards(state, 0, QUIET, 0, 0, OPTS);
    expect(pieces()).toEqual(before);
  });

  it("does not creep closer while Density is dragged down and back", () => {
    const state = createShardState(4, FORM);
    const { rolled } = state.camera;
    for (let i = 0; i < 30; i++) advanceShards(state, DT, QUIET, 0, 1, { ...OPTS, density: i % 2 ? 0.5 : 1.7 });
    expect(state.camera.rolled).toBe(rolled);
    expect(state.camera.dist0).toBeLessThanOrEqual(rolled);
    // The last cluster stands where it would if it had been the first one here.
    const { dist0 } = state.camera;
    advanceShards(state, 0, QUIET, 0, 0, { ...OPTS, density: 0.5, aspect: 0.5 });
    advanceShards(state, 0, QUIET, 0, 0, { ...OPTS, density: 0.5 });
    expect(state.camera.dist0).toBe(dist0);
  });

  it("turns no faster for a wire that reads past 1", () => {
    const turned = (level: number) => {
      const state = createShardState(2, FORM);
      for (let i = 0; i < 60; i++) advanceShards(state, DT, QUIET, 0, level, OPTS);
      return state.camera;
    };
    expect(turned(4)).toEqual(turned(1));
  });

  it("rebuilds in place when a Form slider is dragged, not when auto-tune creeps", () => {
    const state = createShardState(4, FORM);
    const n0 = state.shards.length;
    const before = state.shards.map((s) => ({ ...s, grow: 0 }));
    // Auto-tune drift of a fraction of a step: the cluster stays put.
    advanceShards(state, DT, QUIET, 0, 0, { ...OPTS, density: 1 + FORM_REBUILD_STEP * 0.5 });
    expect(state.shards.map((s) => ({ ...s, grow: 0 }))).toEqual(before);
    // On Auto it stays put however far the song has moved it.
    advanceShards(state, DT, QUIET, 0, 0, { ...OPTS, density: 1.3, autoDensity: true });
    expect(state.shards.map((s) => ({ ...s, grow: 0 }))).toEqual(before);
    // A real drag rebuilds at once, without counting as a cut.
    advanceShards(state, DT, QUIET, 0, 0, { ...OPTS, density: 1.7 });
    expect(state.shards.length).toBeGreaterThan(n0);
    expect(state.cuts).toEqual([0, 0, 0]);
  });

  it("keeps the backdrop behind the cluster, square to the camera", () => {
    for (let seed = 0; seed < 60; seed++) {
      const state = createShardState(seed, FORM);
      const b = state.shards.find((s) => s.kind === KIND.BACKDROP);
      if (!b) continue;
      const cam = cameraBasis(state.camera).pos;
      const toCam = cam.map((c) => c / Math.hypot(...cam));
      // Behind the origin as seen from the camera, facing it.
      expect(b.x * toCam[0] + b.y * toCam[1] + b.z * toCam[2]).toBeLessThan(-1);
      expect(b.nx * toCam[0] + b.ny * toCam[1] + b.nz * toCam[2]).toBeCloseTo(1, 5);
      expect(Math.abs(b.ax * b.nx + b.ay * b.ny + b.az * b.nz)).toBeLessThan(1e-5);
      return;
    }
    throw new Error("no seed produced a backdrop");
  });
});

describe("shards prism indexing", () => {
  it("covers two caps and three sides with 24 vertices", () => {
    const faces = new Set<number>();
    for (let v = 0; v < PRISM_VERTS; v++) {
      const f = faceOf(v);
      faces.add(f);
      const { corner, side } = cornerOf(v);
      expect(corner).toBeGreaterThanOrEqual(0);
      expect(corner).toBeLessThan(3);
      expect(Math.abs(side)).toBe(1);
      if (f === 0) expect(side).toBe(1);
      if (f === 1) expect(side).toBe(-1);
    }
    expect([...faces].sort()).toEqual([0, 1, 2, 3, 4]);
    // Each side quad uses exactly its two edge corners, both sides.
    for (let k = 0; k < 3; k++) {
      const seen = new Set<string>();
      for (let s = 0; s < 6; s++) {
        const { corner, side } = cornerOf(6 + k * 6 + s);
        expect([k, (k + 1) % 3]).toContain(corner);
        seen.add(`${corner}:${side}`);
      }
      expect(seen.size).toBe(4);
    }
  });

  it("packs the creep as a tip that moves outward from a fixed base, and a push as a throw of the whole plate", () => {
    const state = createShardState(6, FORM);
    const [a, b, c, d] = [0, 1, 2, 3].map(() => new Float32Array(MAX_SHARDS * 4));
    const s = state.shards[0];
    const base = () => (a[0] - s.x) * s.ax + (a[1] - s.y) * s.ay + (a[2] - s.z) * s.az - a[3] * 0.5;
    expect(packShards(state.shards, 0, a, b, c, d)).toBe(state.shards.length);
    const base0 = base();
    expect(a[3]).toBeCloseTo(s.length, 5);
    s.grow = 0.2;
    packShards(state.shards, 0, a, b, c, d);
    expect(a[3]).toBeCloseTo(s.length * 1.2, 5);
    expect(base()).toBeCloseTo(base0, 5);
    packShards(state.shards, 1, a, b, c, d);
    expect(a[3]).toBeGreaterThan(s.length * 1.2);
    expect(base()).toBeGreaterThan(base0);
  });
});

describe("roomAspect", () => {
  it("is the buffer's own aspect for the full viewport", () => {
    expect(roomAspect(1920, 1080, { w: 1, h: 1 })).toBeCloseTo(1920 / 1080, 9);
  });

  it("is the whole room's aspect for a slice: two side-by-side halves are twice as wide", () => {
    expect(roomAspect(1920, 1080, { w: 0.5, h: 1 })).toBeCloseTo((2 * 1920) / 1080, 9);
    // And two stacked halves are half as wide.
    expect(roomAspect(1920, 1080, { w: 1, h: 0.5 })).toBeCloseTo(1920 / (2 * 1080), 9);
  });
});
