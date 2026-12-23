import { readdirSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { GROUP_TUNING } from "../src/render/bandEnergy.ts";
import { customReach, fitCustom } from "../src/render/customValues.ts";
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
  /** The kick wire's own fall, and one much faster. */
  const FALLS = [GROUP_TUNING.low.pulseDecayRate, 12];
  /** What a filter sees of a wire over `sec` seconds, at 60 frames each. */
  const watch = (wire: (t: number) => number, sec: number): FilterHit[] => {
    const seen: FilterHit[] = [];
    let hit = NO_HIT;
    for (let i = 0; i <= sec * 60; i++) seen.push((hit = stepFilterHit(hit, wire(i / 60), i / 60)));
    return seen;
  };
  /** Twenty kicks from half a second on, `gap` seconds apart, each a jump to 1. */
  const kicks = (gap: number, fall: number) => {
    const wire = (t: number) => {
      const last = Math.min(19, Math.floor((t - 0.5) / gap + 1e-6));
      return last < 0 ? 0 : Math.exp(-(t - 0.5 - last * gap) * fall);
    };
    return watch(wire, 0.5 + 20 * gap);
  };

  it.each(FALLS)("is every kick up to a fast house track's 150 a minute (falling at %s)", (fall) => {
    for (const bpm of [100, 128, 150]) expect(kicks(60 / bpm, fall).at(-1)!.count, `${bpm}`).toBe(20);
  });

  it.each(FALLS)("goes on at any tempo, and never more than three times a second (falling at %s)", (fall) => {
    for (const bpm of [160, 174, 200, 300, 500]) {
      const seen = kicks(60 / bpm, fall);
      const sec = 20 * (60 / bpm);
      expect(seen.at(-1)!.count / sec, `${bpm}`).toBeGreaterThan(1.25);
      for (let i = 60; i < seen.length; i++) expect(seen[i].count - seen[i - 60].count, `${bpm}`).toBeLessThanOrEqual(3);
      // A ring that stood still would hang in the picture, one that ran back would light it twice.
      for (let i = 1; i < seen.length; i++) {
        if (seen[i - 1].left > 0 && seen[i].left < 1) expect(seen[i].left, `${bpm}`).toBeLessThan(seen[i - 1].left);
      }
    }
  });

  it("is one hit when the wire takes a few frames to climb, and as hard as where it gets to", () => {
    const climb = [0, 0.15, 0.15, 0.35, 0.35, 0.7, 0.7, 1, 1, 0.94, 0.94, 0.88];
    const seen = watch((t) => climb[Math.min(climb.length - 1, Math.round(t * 60))], 1);
    expect(seen[8]).toMatchObject({ count: 1, left: 1, force: 1 });
    expect(seen.at(-1)!.count).toBe(1);
    expect(seen.at(-1)!.left).toBeLessThan(0.5);
  });

  it("runs out under a wire that stays up", () => {
    const seen = watch((t) => (t < 0.5 ? 0 : 0.8), 4);
    expect(seen.at(-1)!.count).toBe(1);
    expect(seen.at(-1)!.left).toBeLessThan(0.05);
  });

  it("isn't a wobble on the way down", () => {
    const wobble = [0.6, 0.55, 0.5, 0.55, 0.5, 0.45, 0.5, 0.44];
    expect(watch((t) => wobble[Math.min(7, Math.floor(t * 4))], 3).at(-1)!.count).toBe(1);
  });

  it("strikes near the middle, and never twice in one spot", () => {
    for (let i = 0; i < 200; i++) {
      const [a, b] = [strikePoint(i), strikePoint(i + 1)];
      for (const v of a) expect(Math.abs(v)).toBeLessThanOrEqual(0.06);
      expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeGreaterThan(0.02);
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

  it("stops a typed number at its sliders' ends, on the dev server too", () => {
    for (const key of [FILTER_SIZE_KEY, FILTER_AMOUNT_KEY, FILTER_PUNCH_KEY]) {
      expect(customReach(spec(key), true), key).toBeNull();
      expect(fitCustom(spec(key), -1, true), key).toBeNull();
      set(key, -1);
      expect(getSceneSetting(scene.id, spec(key)), key).toBe(spec(key).min);
      set(key, 9);
      expect(getSceneSetting(scene.id, spec(key)), key).toBe(spec(key).max);
    }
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
