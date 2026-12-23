import { describe, expect, it } from "vitest";
import { getDriveSetting, setDriveSetting } from "../src/render/driveStore.ts";
import { PALETTES } from "../src/render/palette.ts";
import { applyRoll, rollLook, type Roll } from "../src/render/randomLook.ts";
import { listScenes, type Scene } from "../src/render/scene.ts";
import type { SceneSetting } from "../src/render/sceneSettings.ts";
import "../src/render/scenes/index.ts";
import { isWholeSetting } from "../src/render/sharedSettings.ts";

const SEEDS = 200;
const PALETTE_IDS = PALETTES.slice(1).map((p) => p.id);

const isAuto = (s: SceneSetting): boolean => s.auto !== undefined || s.macro !== undefined;
const roll = (scene: Scene, seed: number): Roll =>
  rollLook({ specs: scene.settings!, seed, isAuto, defaultOf: (s) => s.default, paletteIds: PALETTE_IDS });

/** What is wrong with one rolled value, or null. */
function fault(spec: SceneSetting, value: number): string | null {
  if (spec.random === false || spec.variant || spec.advanced || spec.dev || spec.item || isAuto(spec)) return "is left alone";
  // A default is the scene's own to choose: some sit between two steps.
  if (value === spec.default) return null;
  if (value < spec.min || value > spec.max) return "is off the slider";
  const steps = (value - spec.min) / spec.step;
  if (Math.abs(steps - Math.round(steps)) > 1e-6) return "is between two steps";
  if (spec.type === "boolean") return spec.default && !value ? "is switched off" : null;
  if (spec.type === "enum") return null;
  const off = 0.1 * (spec.max - spec.min);
  const [lo, hi] = spec.random || [Math.min(spec.default, spec.min + off), Math.max(spec.default, spec.max - off)];
  return value < lo - spec.step || value > hi + spec.step ? "is outside its range" : null;
}

describe("a roll", () => {
  it("is the same for the same seed", () => {
    for (const scene of listScenes()) expect(roll(scene, 7), scene.id).toEqual(roll(scene, 7));
  });

  it("keeps to what it may touch, on every scene", () => {
    const faults = new Set<string>();
    for (const scene of listScenes()) {
      const byKey = new Map(scene.settings!.map((s) => [s.key, s]));
      for (let seed = 1; seed <= SEEDS; seed++) {
        const { values, paletteId } = roll(scene, seed);
        let moved = 0;
        for (const [key, value] of Object.entries(values)) {
          const spec = byKey.get(key)!;
          const why = fault(spec, value);
          if (why) faults.add(`${scene.id}.${key} ${why}: ${value}`);
          if (isWholeSetting(spec) && value !== spec.default) moved++;
        }
        if (moved > 2) faults.add(`${scene.id} seed ${seed} moved ${moved} Whole picture sliders`);
        if (!paletteId || !PALETTE_IDS.includes(paletteId)) faults.add(`${scene.id} seed ${seed} picked palette ${paletteId}`);
      }
    }
    expect([...faults]).toEqual([]);
  });

  it("takes the room's palette wherever a scene can, or the scene's own", () => {
    const taken = new Set<string>();
    for (const scene of listScenes()) {
      for (const spec of scene.settings!) {
        const room = spec.type === "boolean" ? (spec.label.startsWith("Room ") ? 1 : -1) : (spec.options ?? []).indexOf("Room");
        if (room < 0) continue;
        for (let seed = 1; seed <= SEEDS; seed++) {
          const value = roll(scene, seed).values[spec.key];
          if (value === undefined) continue;
          expect([room, spec.default], scene.id).toContain(value);
          if (value === room) taken.add(scene.id);
        }
      }
    }
    expect(taken).not.toEqual(new Set());
  });

  it("leaves every wire as it was", () => {
    for (const scene of listScenes()) {
      const wired = scene.settings!.filter((s) => s.drive);
      for (const spec of wired) setDriveSetting(scene.id, spec, { mix: "add", sources: [{ choice: "anim.mid", weight: 1 }] });
      const before = wired.map((spec) => getDriveSetting(scene.id, spec));
      applyRoll(scene.id, scene.settings!, roll(scene, 1));
      expect(
        wired.map((spec) => getDriveSetting(scene.id, spec)),
        scene.id,
      ).toEqual(before);
    }
  });
});
