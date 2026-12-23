import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { NUM_BANDS, type FeatureFrame } from "../src/audio/types.ts";
import { createAnimClock } from "../src/render/animClock.ts";
import { createDriveEngine, type SceneDrives } from "../src/render/drives.ts";
import { getScene, listScenes, type Scene } from "../src/render/scene.ts";
import { setSceneSetting } from "../src/render/sceneSettings.ts";
import "../src/render/scenes/index.ts";
import { sharedSettings, WHOLE_SETTINGS } from "../src/render/sharedSettings.ts";
import { loadWholePicture, wholeLook } from "../src/render/wholePicture.ts";
import { hueTurn, tailKept } from "../src/render/wholePictureStage.ts";

const scene = getScene("sky") as Scene;
const { symmetry, twist } = WHOLE_SETTINGS;
const reading = (value: number) => (): SceneDrives => ({ value: () => value }) as unknown as SceneDrives;

const silent: FeatureFrame = {
  time: 0,
  bands: new Float32Array(NUM_BANDS),
  energy: 0,
  level: 1,
  hats: 0,
  lead: 0,
  onset: false,
  pulseOnset: false,
  bpm: 120,
  onsetPhase: 0,
  engine: null,
  song: null,
};

beforeAll(() => loadWholePicture());
afterEach(() => {
  for (const spec of Object.values(WHOLE_SETTINGS)) setSceneSetting(scene.id, spec, spec.default);
});

describe("where the Whole picture sliders stand", () => {
  it("is nowhere while every slider rests and no wire is plugged in", () => {
    const anim = createAnimClock().advance(1 / 60, silent);
    const drives = createDriveEngine().forScene(scene.id, scene.settings!, anim);
    expect(wholeLook(scene, () => drives)).toBeNull();
  });

  it("is a look once a slider moves", () => {
    setSceneSetting(scene.id, twist, 0.5);
    expect(wholeLook(scene, reading(0))?.twist).toBe(0.5);
  });

  it("is lifted by a wire, never past the slider's end", () => {
    const lifted = wholeLook(scene, reading(1))!;
    for (const [name, spec] of Object.entries(WHOLE_SETTINGS)) {
      const value = lifted[name as keyof typeof WHOLE_SETTINGS];
      expect(value, name).toBeGreaterThan(spec.default);
      expect(value, name).toBeLessThanOrEqual(spec.max);
    }
    setSceneSetting(scene.id, symmetry, symmetry.max);
    expect(wholeLook(scene, reading(5))?.symmetry).toBe(symmetry.max);
  });
});

describe("Trails and Hue drift", () => {
  it("leave the same tail over two short steps as over one long one", () => {
    expect(tailKept(0.7, 16) * tailKept(0.7, 24)).toBeCloseTo(tailKept(0.7, 40), 12);
    expect(tailKept(0, 16)).toBe(0);
  });

  it("turn no colour at 0 and never more than half a turn", () => {
    for (let wallMs = 0; wallMs <= 120_000; wallMs += 500) {
      expect(Math.abs(hueTurn(0, wallMs))).toBe(0);
      expect(Math.abs(hueTurn(1, wallMs))).toBeLessThanOrEqual(Math.PI);
    }
  });
});

describe("a shared setting's key", () => {
  it("is no scene's own", () => {
    for (const s of listScenes()) {
      const keys = (s.settings ?? []).map((spec) => spec.key);
      expect(keys, s.id).toEqual(expect.arrayContaining(sharedSettings({}).map((spec) => spec.key)));
      expect(keys.filter((key, i) => keys.indexOf(key) !== i), s.id).toEqual([]);
    }
  });
});
