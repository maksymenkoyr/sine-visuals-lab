import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Scene } from "../src/render/scene.ts";
import type { SceneSetting } from "../src/render/sceneSettings.ts";

// Loading a look that draws the picture already on screen must leave the desk's
// list empty and the output matching, though it writes the whole scene out.

const row = (key: string, more: Partial<SceneSetting> = {}): SceneSetting => ({ key, label: key, min: 0, max: 1, step: 0.01, default: 0.5, ...more });
const SETTINGS: SceneSetting[] = [
  row("mode", { step: 1, default: 0, options: ["Prism", "Mandala"], variant: true }),
  row("glow", { drive: { default: "feature.onset" } }),
  row("size", { variantDefaults: { Mandala: 0.8 } }),
  row("speed", { auto: { density: 0.5 } }),
];

async function fresh() {
  vi.resetModules();
  const m = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    key: (i: number) => [...m.keys()][i] ?? null,
    get length() {
      return m.size;
    },
  });
  const { registerScene } = await import("../src/render/scene.ts");
  for (const id of ["one", "two"]) registerScene({ id, name: id, settings: SETTINGS } as unknown as Scene);
  const [looks, settings, drives, custom, diff, { drawnEntry }, { captureSyncedStorage }] = await Promise.all([
    import("../src/render/sceneLooks.ts"),
    import("../src/render/sceneSettings.ts"),
    import("../src/render/driveStore.ts"),
    import("../src/render/customValues.ts"),
    import("../src/net/lookDiff.ts"),
    import("../src/render/drawnEntry.ts"),
    import("../src/net/syncedStores.ts"),
  ]);
  const onScreen = (scene = "one") => ({ scene, palette: "neon", storage: captureSyncedStorage(localStorage), params: { sens: 1, exp: 1, smoothing: 1 } });
  const changes = (live: ReturnType<typeof onScreen>) => {
    const next = onScreen(live.scene);
    const rows = diff.diffLooks(next, live, drawnEntry);
    expect(diff.pictureKey(next, drawnEntry) === diff.pictureKey(live, drawnEntry)).toBe(rows.length === 0);
    return rows.map((r) => r.id);
  };
  return { ...looks, ...settings, ...drives, ...custom, onScreen, changes };
}

describe("what a loaded look changes", () => {
  let app: Awaited<ReturnType<typeof fresh>>;
  beforeEach(async () => {
    app = await fresh();
  });

  it("nothing, when it is the picture on screen", () => {
    const live = app.onScreen();
    app.applyLook(app.captureLook("same", "one", SETTINGS), SETTINGS);
    expect(app.onScreen().storage).not.toEqual(live.storage);
    expect(app.changes(live)).toEqual([]);
  });

  it("nothing, when it is another scene's", () => {
    const live = app.onScreen();
    app.applyLook({ name: "other", sceneId: "two", manual: { glow: 0.9, size: 0.1 } }, SETTINGS);
    expect(app.changes(live)).toEqual([]);
  });

  it("only the settings that end up different, with Auto where the setting has one", () => {
    const live = app.onScreen();
    app.applyLook({ name: "bright", sceneId: "one", manual: { mode: 0, glow: 0.9 } }, SETTINGS);
    expect(app.changes(live)).toEqual(["e:vibe.sceneAuto|one@Prism|speed", "e:vibe.sceneSettings|one@Prism|glow"]);
  });

  it("reads a default by the variant it is stored under", () => {
    app.setSceneSetting("one", SETTINGS[0], 1);
    const live = app.onScreen();
    app.setSceneSetting("one", SETTINGS[2], 0.8);
    expect(app.changes(live)).toEqual([]);
    app.setSceneSetting("one", SETTINGS[2], 0.5);
    expect(app.changes(live)).toEqual(["e:vibe.sceneSettings|one@Mandala|size"]);
  });

  it("a value past its slider's end, but not the stretched slider it leaves behind", () => {
    const live = app.onScreen();
    app.stretchSlider("one", "glow", 1.5);
    expect(app.changes(live)).toEqual([]);
    app.setCustomValue("one", "glow", 1.5);
    expect(app.changes(live)).toEqual(["e:vibe.customValues|one|glow"]);
  });

  it("a wire, until it is reset", () => {
    const live = app.onScreen();
    app.setDriveLineStrength("one", SETTINGS[1], 0.4);
    expect(app.changes(live)).toEqual(["e:vibe.drives|one@Prism|glow"]);
    app.resetDriveLineStrength("one", SETTINGS[1]);
    expect(app.changes(live)).toEqual([]);
  });
});
