import { readdirSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import type { SceneDrives } from "../src/render/drives.ts";
import { filterLook, loadFilters } from "../src/render/filterLook.ts";
import { filterPace, filterShaders, filterSize, NO_HIT, stepFilterHit, strikePoint, type FilterHit } from "../src/render/filterStage.ts";
import { FILTER_SHADERS } from "../src/render/filters/index.ts";
import { getScene, type Scene } from "../src/render/scene.ts";
import { applyLook, decodeLook } from "../src/render/sceneLooks.ts";
import { getSceneSetting, setSceneSetting } from "../src/render/sceneSettings.ts";
import "../src/render/scenes/index.ts";
import { FILTER_AMOUNT_KEY, FILTER_KEY, FILTER_NAMES, FILTER_PUNCH_KEY, FILTER_SIZE_KEY, filterFile, settingsInPlay } from "../src/render/sharedSettings.ts";

const scene = getScene("sky") as Scene;
const specs = scene.settings!;
const spec = (key: string) => specs.find((s) => s.key === key)!;
const set = (key: string, value: number) => setSceneSetting(scene.id, spec(key), value);
const drives = (reading: number) => (): SceneDrives => ({ value: () => reading }) as unknown as SceneDrives;

afterEach(() => {
  for (const key of [FILTER_KEY, FILTER_SIZE_KEY, FILTER_AMOUNT_KEY, FILTER_PUNCH_KEY]) set(key, spec(key).default);
});

describe("every filter", () => {
  it("has a shader with the functions the stage calls", () => {
    expect(Object.keys(FILTER_SHADERS).sort()).toEqual([...FILTER_NAMES].sort());
    for (const name of FILTER_NAMES) {
      const shader = FILTER_SHADERS[name];
      expect(shader.body, name).toMatch(/vec3 filtered\(vec2 \w+\)/);
      if (shader.first) expect(shader.first, name).toMatch(/vec4 first\(vec2 \w+\)/);
      expect(filterShaders(shader).length, name).toBe(shader.first ? 2 : 1);
    }
  });

  it("has a still for its tile, and the plain scene has one", () => {
    expect(readdirSync("src/ui/filterStills").sort()).toEqual(["None", ...FILTER_NAMES].map(filterFile).sort());
  });
});

describe("what a filter answers", () => {
  /** Kicks at these seconds, each a jump to 1 that falls within a quarter of a second, seen at 60 frames a second. */
  const play = (kicks: number[], sec: number): FilterHit[] => {
    const seen: FilterHit[] = [];
    let hit = NO_HIT;
    for (let i = 0; i <= sec * 60; i++) {
      const t = i / 60;
      const last = Math.max(...kicks.filter((k) => k <= t), -9);
      hit = stepFilterHit(hit, Math.exp(-(t - last) * 12), t);
      seen.push(hit);
    }
    return seen;
  };
  const answered = (kicks: number[]) => play(kicks, kicks.at(-1)! + 0.5).at(-1)!.count;

  it("is every kick of a fast house track, but no more than three a second", () => {
    const every = (gap: number) => Array.from({ length: 20 }, (_, i) => 0.5 + i * gap);
    expect(answered(every(60 / 150))).toBe(20);
    const roll = play(every(0.12), 3);
    for (let from = 0; from + 60 < roll.length; from++) expect(roll[from + 60].count - roll[from].count).toBeLessThanOrEqual(3);
  });

  it("never rises on a hit it leaves out", () => {
    const seen = play([0.5, 0.65], 1.2);
    const at = (t: number) => seen[Math.round(t * 60)];
    expect(at(0.65).skipping).toBe(true);
    for (let t = 0.52; t < 1.2; t += 1 / 60) expect(at(t).level).toBeLessThanOrEqual(at(t - 1 / 60).level + 1e-9);
  });

  it("isn't a wobble on the way down", () => {
    const down = stepFilterHit({ level: 0.5, count: 4, at: 0, skipping: false }, 0.55, 2);
    expect(down).toMatchObject({ level: 0.55, count: 4 });
  });

  it("strikes near the middle, and never twice in one spot", () => {
    for (let i = 0; i < 200; i++) {
      const [a, b] = [strikePoint(i), strikePoint(i + 1)];
      for (const v of a) expect(Math.abs(v)).toBeLessThanOrEqual(0.15);
      expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeGreaterThan(0.05);
    }
  });
});

describe("a filter's clock and cells", () => {
  it("stand still in silence and run at full pace on a playing song", () => {
    expect(filterPace(0)).toBe(0);
    expect(filterPace(0.2)).toBe(0);
    expect(filterPace(1)).toBe(1);
  });

  it("keep their share of the picture on an upright phone, and their rows on a wide wall", () => {
    expect(filterSize(1, 16 / 9)).toBe(1);
    expect(filterSize(1, 32 / 9)).toBe(1);
    expect(filterSize(1, 9 / 16)).toBeCloseTo(9 / 16);
  });
});

describe("which filter a scene has", () => {
  it("is none until one is picked, and none at Amount 0", async () => {
    await loadFilters();
    expect(filterLook(scene, drives(1))).toBeNull();
    set(FILTER_KEY, 3);
    set(FILTER_SIZE_KEY, 1.5);
    expect(filterLook(scene, drives(0.4))).toEqual({ name: "Shatter", size: 1.5, amount: 1, punch: 1, reading: 0.4 });
    expect(filterLook(getScene("caustics") as Scene, drives(1))).toBeNull();
    set(FILTER_AMOUNT_KEY, 0);
    expect(filterLook(scene, drives(1))).toBeNull();
  });

  it("doesn't read its wire while none is picked", () => {
    expect(() =>
      filterLook(scene, () => {
        throw new Error("read");
      }),
    ).not.toThrow();
  });

  it("leaves its sliders out of the panel while none is picked", () => {
    const keys = (value: number) => settingsInPlay(specs, (s) => (s.key === FILTER_KEY ? value : 1)).map((s) => s.key);
    expect(keys(2)).toEqual(specs.map((s) => s.key));
    const plain = keys(0);
    expect(plain).toContain(FILTER_KEY);
    for (const key of [FILTER_SIZE_KEY, FILTER_AMOUNT_KEY, FILTER_PUNCH_KEY]) expect(plain).not.toContain(key);
    expect(plain.length).toBe(specs.length - 3);
  });

  it("is none after a share code from before there were filters", () => {
    const code =
      "ZTVDBasMwDP2VoXMoHes2yLEL7DR6KGxnO5EXMccOlpwSSv99ipe1vem9p_f00BkmqB8rCFDDHl1M-ODICyaGClhJ_pl1GqA-Q-tj7t7ihKlYnI-n44jYFSQ52ewxtAj1drN7LrrRoAYDk8wLq6RNmfsPzVjw03XpmFkMaQklb9Z3T50uanpn5iaRk9UlNODBNaakvqpequ0TffcSkLX3dvOyHjuMpl3v30V_EpMlfyvmF--XmfDfnLSPjadV5jGR_Gk7rUPSL18okqNA3Cu4VDDqx3Cwql1-AQ";
    const look = decodeLook(code)!;
    expect(look).toMatchObject({ name: "Before filters", sceneId: "sky", paletteId: "ember" });
    expect(look.manual).toMatchObject({ cloudCover: 1, flowSpeed: 1, finish: 0 });
    set(FILTER_KEY, 5);
    set(FILTER_SIZE_KEY, 2);
    applyLook(look, specs);
    expect(getSceneSetting(scene.id, spec(FILTER_KEY))).toBe(0);
    expect(getSceneSetting(scene.id, spec(FILTER_SIZE_KEY))).toBe(1);
    expect(getSceneSetting(scene.id, spec("cloudCover"))).toBe(1);
  });
});
