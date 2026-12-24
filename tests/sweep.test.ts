import { describe, it, expect } from "vitest";
import {
  BODIES,
  CLEAR_ABOVE,
  CLEAR_BELOW,
  GIANT,
  GROUNDS,
  HEAD_START,
  MAX_COPIES,
  MAX_STACKS,
  PALETTES,
  ROOM_PALETTE,
  SHAPE_BLEND_SLOPE,
  SHAPE_REACH,
  SHAPES,
  SW,
  bezier,
  bodyKnobs,
  boundarySpeed,
  endScales,
  giantSeed,
  groundColour,
  headOf,
  liftKnob,
  newPathDivisor,
  packFrame,
  progressFor,
  rollPath,
  softTail,
  songPart,
  songReading,
  span,
  stackGeometry,
  stopsOn,
  type FrameState,
  type Knobs,
} from "../src/render/scenes/sweep/stack.ts";
import { SWEEP_FRAG_BODY } from "../src/render/scenes/sweep/glsl.ts";
import { sweepScene } from "../src/render/scenes/sweep/index.ts";
import { KEPT_BY_PIECES, PIECES, REEL_BASE, presetValues } from "../src/render/scenes/sweep/pieces.ts";
import { presetWrites, pressedPreset, type PresetPillsOptions } from "../src/ui/widgets/presetPills.ts";
import { quantize } from "../src/ui/widgets/consoleMath.ts";
import { COMMON_UNIFORMS_GLSL, settingUniformName } from "../src/render/sceneCommon.ts";

const KNOBS: Knobs = {
  shape: 4,
  shapeDrift: 0,
  stretch: 1,
  copies: 40,
  size: 0.17,
  leadSize: 0.2,
  taper: -0.9,
  sweeps: MAX_STACKS,
  travel: 0.85,
  bend: 0.3,
  palette: 1,
  bands: 1.5,
  outline: 0.008,
  outlineStyle: 1,
  soft: 0.4,
};

const frame = (seed: number, over: Partial<FrameState> = {}): FrameState => ({
  roll: rollPath(seed),
  giantRoll: rollPath(giantSeed(seed)),
  head: 0.5,
  giantHead: 0.5,
  phase: 0,
  morph: 0,
  giantMorph: 0,
  ground: GROUNDS.indexOf("Song"),
  part: 0,
  ...over,
});

describe("sweep head motion", () => {
  it("headOf and progressFor invert each other, and the head never reaches the end", () => {
    for (const h of [0, HEAD_START, 0.5, 0.9]) expect(headOf(progressFor(h))).toBeCloseTo(h, 6);
    expect(headOf(1e6)).toBeLessThanOrEqual(1);
    expect(headOf(2)).toBeGreaterThan(headOf(1));
  });

  it("New path's divisor: 0 keeps one path, then each stop doubles the pace", () => {
    expect([0, 0.25, 0.5, 0.75, 1].map(newPathDivisor)).toEqual([0, 8, 4, 2, 1]);
    expect(newPathDivisor(0.05)).toBe(8);
  });
});

describe("sweep span", () => {
  it("a path grows from its start, or both ways from its middle", () => {
    expect(span(0, 0)).toEqual([0, 0]);
    expect(span(0.6, 0)).toEqual([0, 0.6]);
    expect(span(0, 1)).toEqual([0.5, 0.5]);
    const [t, h] = span(0.5, 1);
    expect(t).toBeCloseTo(0.25, 9);
    expect(h).toBeCloseTo(0.75, 9);
  });

  it("Size is the geometric middle of the two end scales; Taper −1 makes the head a quarter of the tail", () => {
    const [a, b] = endScales(0.2, -1);
    expect(Math.sqrt(a * b)).toBeCloseTo(0.2, 9);
    expect(b / a).toBeCloseTo(0.25, 9);
  });
});

describe("sweep paths", () => {
  it("a seed always rolls the same path", () => {
    expect(rollPath(42)).toEqual(rollPath(42));
    expect(rollPath(42)).not.toEqual(rollPath(43));
  });

  it("a rolled aim moves the path's end toward the centre or away from it, and Travel is its length", () => {
    const rolled = rollPath(7);
    const roll = { ...rolled, lead: { ...rolled.lead, centre: [0, 0] as const } };
    const ends = (aim: number) => {
      const { p } = stackGeometry({ ...roll, aim }, { ...KNOBS, bend: 0 }, 0);
      return { start: Math.hypot(...p[0]), end: Math.hypot(...p[3]), length: Math.hypot(p[3][0] - p[0][0], p[3][1] - p[0][1]) };
    };
    expect(ends(-0.6).end).toBeLessThan(ends(0).end);
    expect(ends(0.6).start).toBeLessThan(ends(0).start);
    expect(ends(0.6).length).toBeCloseTo(KNOBS.travel, 9);
  });

  it("the rolls use every aim, and a few seeds spread from the middle", () => {
    const rolls = Array.from({ length: 200 }, (_, i) => rollPath(i));
    expect(new Set(rolls.map((r) => r.aim)).size).toBe(3);
    const spreading = rolls.filter((r) => r.spread === 1).length;
    expect(spreading).toBeGreaterThan(20);
    expect(spreading).toBeLessThan(60);
  });

  it("each body's box holds every copy of its span", () => {
    for (let seed = 1; seed < 20; seed++) {
      const state = frame(seed, { head: 0.7, giantHead: 0.6 });
      const out = packFrame(state, KNOBS);
      expect(out.length).toBe(SW.LEN * 4);
      expect(out[SW.GROUND * 4 + 3]).toBe(MAX_STACKS);
      for (let j = 0; j < MAX_STACKS; j++) {
        const k = bodyKnobs(KNOBS, j);
        const g = stackGeometry(j === GIANT ? state.giantRoll : state.roll, k, j);
        const box = out.slice((SW.BOX0 + j) * 4, (SW.BOX0 + j) * 4 + 4);
        const st = SW.STACK0 + j * 4 + 3;
        const [uTail, uHead] = [out[st * 4]!, out[st * 4 + 1]!];
        const [a, b] = endScales(k.size, k.taper);
        for (let i = 0; i <= 50; i++) {
          const s = uTail + ((uHead - uTail) * i) / 50;
          const [x, y] = bezier(g.p, s);
          const r = a * Math.pow(b / a, s) * SHAPE_REACH;
          expect(x - r).toBeGreaterThanOrEqual(box[0]! - 1e-6);
          expect(y - r).toBeGreaterThanOrEqual(box[1]! - 1e-6);
          expect(x + r).toBeLessThanOrEqual(box[2]! + 1e-6);
          expect(y + r).toBeLessThanOrEqual(box[3]! + 1e-6);
        }
      }
    }
  });

  it("the slots don't overlap", () => {
    expect(SW.BOX0).toBe(SW.STACK0 + 4 * MAX_STACKS);
    expect(SW.LEN).toBe(SW.BOX0 + MAX_STACKS);
  });

  it("a kick swells the lead alone, two bodies are a matched pair, more are of clearly different sizes", () => {
    const sizes = (k: Knobs) => BODIES.map((_, j) => bodyKnobs(k, j).size);
    const [lead, partner, giant, small] = sizes({ ...KNOBS, leadSize: 0.3 });
    expect(lead).toBe(0.3);
    expect([partner, giant, small]).toEqual(sizes(KNOBS).slice(1));
    expect(bodyKnobs({ ...KNOBS, sweeps: 2 }, 1).size).toBe(KNOBS.size);
    expect(giant! / KNOBS.size).toBeGreaterThan(2);
    expect(small).toBeLessThan(partner!);
    expect(bodyKnobs({ ...KNOBS, copies: MAX_COPIES }, 0).copies).toBe(MAX_COPIES);
  });

  it("Shape drift and Morph: the picked shape plus Morph's phase, wrapped round SHAPES, drifting from where the span starts", () => {
    const at = (k: Partial<Knobs>, morph: number) => [...packFrame(frame(3, { morph }), { ...KNOBS, ...k }).slice(SW.SHAPE * 4, SW.SHAPE * 4 + 3)];
    expect(at({ shape: 2 }, 0)).toEqual([2, 2, 0]);
    expect(at({ shape: SHAPES.length - 1 }, 2.5)[0]).toBeCloseTo(1.5, 9);
    expect(at({ shapeDrift: 0.5 }, 0)[2]).toBeCloseTo(0.5 * SHAPES.length, 9);
    const roll = { ...rollPath(3), spread: 1 };
    expect(packFrame(frame(3, { roll }), KNOBS)[SW.PAL * 4 + 3]).toBeCloseTo(0.5, 9);
  });

  it("the copy skip's bound covers a drifting shape, and is unchanged without drift", () => {
    const g = stackGeometry(rollPath(5), KNOBS, 0);
    const still = boundarySpeed(g, 0, 0.8, KNOBS);
    expect(boundarySpeed(g, 0, 0.8, { ...KNOBS, shapeDrift: 0 })).toBe(still);
    const drifting = boundarySpeed(g, 0, 0.8, { ...KNOBS, shapeDrift: 1 });
    // The two shapes' fields differ by up to the reach, blended at up to
    // SHAPE_BLEND_SLOPE times the drift rate (a smoothstep's steepest slope).
    const smallest = Math.min(...endScales(KNOBS.size, KNOBS.taper));
    expect(drifting - still).toBeGreaterThanOrEqual(SHAPE_BLEND_SLOPE * SHAPES.length * smallest * SHAPE_REACH);
  });

  it("the Room choice sets the shader's room flag", () => {
    const flag = (palette: number) => packFrame(frame(3), { ...KNOBS, palette })[SW.LOOK2 * 4 + 2];
    expect(flag(1)).toBe(0);
    expect(flag(ROOM_PALETTE)).toBe(1);
  });

  it("Soft tail blurs and fades at every step, and reaches the head only near its top", () => {
    for (let v = 0; v < 0.6; v += 0.05) {
      expect(softTail(v + 0.05).blur).toBeGreaterThan(softTail(v).blur);
      expect(softTail(v + 0.05).fade).toBeGreaterThan(softTail(v).fade);
    }
    expect(softTail(0)).toEqual({ blur: 0, fade: 0, headBlur: 0 });
    expect(softTail(0.7).headBlur).toBe(0);
    expect(softTail(1).headBlur).toBeGreaterThan(0.5);
  });
});

describe("sweep ground", () => {
  const luma = (c: readonly number[]) => 0.299 * c[0]! + 0.587 * c[1]! + 0.114 * c[2]!;

  it("follows the song's part, and a reading wobbling on a line doesn't flip it", () => {
    expect([0.1, 0.5, 0.9].map((r) => songPart(r, 0))).toEqual([0, 1, 2]);
    expect(songPart(0.66, 2)).toBe(2);
    expect(songPart(0.5, 2)).toBe(1);
    expect(songPart(0, 2)).toBe(0);
  });

  it("steady music with a beat reads as the middling part however long it lasts, a break without one as quiet", () => {
    expect(songPart(songReading(0, 1), 2)).toBe(1);
    expect(songPart(songReading(0, 0), 2)).toBe(0);
    expect(songPart(songReading(0.9, 1), 1)).toBe(2);
  });

  it("no stop sinks into a deep ground, and none jumps while the ground glides", () => {
    const near = (a: number, b: number) => (a < b ? CLEAR_BELOW : CLEAR_ABOVE) - 1e-6;
    PALETTES.forEach((p, i) => {
      for (const [kind, part] of [["Ink", 0], ["Song", 0], ["Song", 1], ["Song", 2]] as const) {
        const g = luma(groundColour(i, GROUNDS.indexOf(kind), part));
        for (const s of stopsOn(i, GROUNDS.indexOf(kind), part).map(luma)) expect(Math.abs(s - g), `${p.name} on ${kind} ${part}`).toBeGreaterThan(near(s, g));
      }
      for (let part = 0; part < 2; part += 0.02) {
        const [a, b] = [part, part + 0.02].map((at) => stopsOn(i, GROUNDS.indexOf("Song"), at).map(luma));
        a!.forEach((l, n) => expect(Math.abs(l - b![n]!), p.name).toBeLessThan(0.02));
      }
    });
  });

  it("Paper is the reel's ground; Ink and Song stay deep on every palette", () => {
    PALETTES.forEach((p, i) => {
      expect(luma(groundColour(i, GROUNDS.indexOf("Paper"), 0)), p.name).toBeGreaterThan(0.7);
      expect(luma(groundColour(i, GROUNDS.indexOf("Ink"), 0)), p.name).toBeLessThan(0.3);
      for (const part of [0, 0.5, 1, 1.5, 2]) expect(luma(groundColour(i, GROUNDS.indexOf("Song"), part)), p.name).toBeLessThan(0.5);
    });
  });
});

describe("sweep settings", () => {
  it("a wire never pulls a value back, and lifts a small one by no more than its share", () => {
    expect(liftKnob(1.2, 0.8, 1, 0.35)).toBe(1.2);
    expect(liftKnob(0.2, 1, 1, 0.5)).toBeCloseTo(0.6, 9);
    expect(liftKnob(0.2, 1, 4, 0.5)).toBeCloseTo(0.6, 9);
    expect(liftKnob(0.1, 1, 1, 0.5, 0.4)).toBeCloseTo(0.14, 9);
    expect(liftKnob(0.9, 1, 1, 0.5, 0.4)).toBeCloseTo(0.95, 9);
  });

  it("a typed Size of 0 still packs numbers", () => {
    expect([...packFrame(frame(3), { ...KNOBS, size: 0, leadSize: 0 })].every(Number.isFinite)).toBe(true);
  });

  it("the Master's Scale stops the motion, and leaves the path and what is drawn alone", () => {
    const spec = (key: string) => sweepScene.settings!.find((s) => s.key === key)!;
    for (const key of ["speed", "colourFlow", "morph"]) expect(spec(key).min, key).toBe(0);
    for (const key of ["path", "sweeps", "newPath"]) expect(spec(key).masterScale, key).toBe(false);
  });

  it("the palettes are valid and the enum offers each plus Room", () => {
    for (const p of PALETTES) for (const hex of [...p.stops, p.ground, ...p.grounds, p.ink, p.accent]) expect(hex).toMatch(/^#[0-9a-f]{6}$/);
    const palette = sweepScene.settings!.find((s) => s.key === "palette")!;
    expect(palette.options).toEqual([...PALETTES.map((p) => p.name), "Room"]);
  });

  it("only the settings with a natural signal start on a wire; every other jack starts unplugged", () => {
    const wired = new Set(["size", "travel", "speed", "colourFlow", "morph", "newPath"]);
    for (const s of sweepScene.settings!) {
      if (!s.drive) continue;
      const def = s.drive.default;
      const empty = typeof def === "object" && "mix" in def && def.sources.length === 0;
      expect(empty, s.key).toBe(!wired.has(s.key));
    }
  });

  it("no setting's uniform collides with a common one (a `bands` key once redefined uBands)", () => {
    const common = new Set([...COMMON_UNIFORMS_GLSL.matchAll(/uniform\s+\w+\s+(\w+)/g)].map((m) => m[1]));
    for (const s of sweepScene.settings!) {
      const u = settingUniformName(s.key);
      for (const name of [u, `${u}Drive`, `${u}Custom`]) expect(common.has(name), name).toBe(false);
    }
  });

  it("the shader's slot defines come from the SW table", () => {
    for (const [k, v] of Object.entries(SW)) expect(SWEEP_FRAG_BODY).toContain(`#define SW_${k} ${v}`);
  });
});

describe("sweep presets (the reel's pieces)", () => {
  const settings = sweepScene.settings!;
  const presets = (sweepScene.panel![0]!.options as PresetPillsOptions).presets;

  it("the Presets row comes first in the card, one pill per piece", () => {
    expect(sweepScene.panel![0]!.widget).toBe("presetPills");
    expect(presets.map((p) => p.name)).toEqual(PIECES.map((p) => p.name));
    expect(new Set(PIECES.map((p) => p.name)).size).toBe(PIECES.length);
    expect(new Set(PIECES.map((p) => p.path)).size).toBe(PIECES.length);
  });

  it("every piece names real knobs, in range and on their steps", () => {
    for (const piece of PIECES) {
      for (const [key, v] of Object.entries({ ...REEL_BASE, ...piece.values })) {
        const spec = settings.find((s) => s.key === key);
        expect(spec, `${piece.name}.${key}`).toBeDefined();
        expect(quantize(v, spec!), `${piece.name}.${key}`).toBe(v);
      }
    }
  });

  it("a piece sets every setting but the kept ones: its own knobs and path, the rest from REEL_BASE", () => {
    for (const piece of PIECES) {
      const values = presetValues(piece, settings);
      for (const s of settings) {
        if (KEPT_BY_PIECES.includes(s.key)) expect(values[s.key], s.key).toBeUndefined();
        else expect(values[s.key], s.key).toBe(s.key === "path" ? piece.path : (piece.values[s.key] ?? REEL_BASE[s.key]));
      }
    }
  });

  it("REEL_BASE pins every setting a press writes, so a new default never moves a piece", () => {
    const written = settings.map((s) => s.key).filter((k) => !KEPT_BY_PIECES.includes(k) && k !== "path");
    expect(Object.keys(REEL_BASE).sort()).toEqual(written.sort());
  });

  it("a press writes only what differs, and its pill then reads as pressed", () => {
    const store = new Map(settings.map((s) => [s.key, s.default]));
    const get = (s: { key: string }): number => store.get(s.key)!;
    expect(pressedPreset(presets, settings, get)).toBe(-1);
    const rings = presets.findIndex((p) => p.name === "Rings");
    const writes = presetWrites(presets[rings]!, settings, get);
    expect(writes.length).toBeGreaterThan(0);
    for (const [spec, v] of writes) store.set(spec.key, v);
    expect(pressedPreset(presets, settings, get)).toBe(rings);
    expect(presetWrites(presets[rings]!, settings, get)).toEqual([]);
    store.set("size", store.get("size")! + 0.1);
    expect(pressedPreset(presets, settings, get)).toBe(-1);
  });
});
