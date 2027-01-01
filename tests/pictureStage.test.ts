import { describe, expect, it } from "vitest";
import { glowLevels, glowSizes } from "../src/render/pictureStage.ts";
import { QUALITY_PRESET_ORDER, qualitySettings } from "../src/render/quality.ts";
import { listScenes, type Scene } from "../src/render/scene.ts";
import "../src/render/scenes/index.ts";
import { FINISH_KEY, sharedSettings } from "../src/render/sharedSettings.ts";

describe("the glow's sizes", () => {
  it("halves from level to level and keeps the canvas's shape", () => {
    const sizes = glowSizes(1920, 1080, 5);
    expect(sizes[0]).toEqual([480, 270]);
    for (let i = 1; i < sizes.length; i++) {
      expect(sizes[i][0] * 2).toBeCloseTo(sizes[i - 1][0], -1);
      expect(sizes[i][0] / sizes[i][1]).toBeCloseTo(1920 / 1080, 0);
    }
  });

  it("always has one level, and no level too small to blur", () => {
    expect(glowSizes(3, 2, 5)).toEqual([[1, 1]]);
    for (const [w, h] of glowSizes(200, 40, 6).slice(1)) expect(Math.min(w, h)).toBeGreaterThanOrEqual(4);
  });
});

describe("the finish on each quality preset", () => {
  it("leaves the lowest preset out and is never cut short on the others", () => {
    const [lowest, ...rest] = QUALITY_PRESET_ORDER.map((p) => glowLevels(qualitySettings(p).bloomPasses));
    expect(lowest).toBe(0);
    for (const n of rest) expect(n).toBeGreaterThan(1);
  });
});

describe("the shared settings", () => {
  it("are on every scene once, after its own", () => {
    for (const scene of listScenes()) {
      const at = (scene.settings ?? []).findIndex((s) => s.shared);
      const shared = (scene.settings ?? []).slice(at);
      expect(shared.map((s) => s.key), scene.id).toEqual(sharedSettings(scene as Scene).map((s) => s.key));
      expect(shared.every((s) => s.shared), scene.id).toBe(true);
    }
  });

  it("rest at 0, the untouched picture, unless the card says otherwise", () => {
    expect(sharedSettings({}).find((s) => s.key === FINISH_KEY)?.default).toBe(0);
    expect(sharedSettings({ finish: 0.4 }).find((s) => s.key === FINISH_KEY)?.default).toBe(0.4);
  });
});
