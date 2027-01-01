// The pop-out's private localStorage (src/net/outputStorage.ts), and the one
// thing it depends on: being in place before any store module reads
// localStorage. Too late, or not at all, and nothing looks broken; the pop-out
// just follows the main window's live settings, so Cue stops holding them back.
// The TV and a phone controller rest on the same thing with their own modules
// (src/net/roomStorage.ts, tests/roomStorage.test.ts), so they are held to it here.
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const KEY = "vibe.sceneMaster";
const LIVE = "1.7";

/** What the device has saved, as every page of the site finds it. */
function savedStorage() {
  const map = new Map([[KEY, LIVE]]);
  return {
    map,
    get length() {
      return map.size;
    },
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}

describe("a page's stand-in for localStorage", () => {
  const own = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  let real: ReturnType<typeof savedStorage>;

  beforeEach(() => {
    real = savedStorage();
    Object.defineProperty(globalThis, "localStorage", { value: real, configurable: true });
    // As in a page, where `window` is the global object: replacing
    // window.localStorage also replaces the bare `localStorage` a store reads.
    vi.stubGlobal("window", globalThis);
    vi.stubGlobal("location", { search: "?role=controller" });
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    if (own) Object.defineProperty(globalThis, "localStorage", own);
    else Reflect.deleteProperty(globalThis, "localStorage");
    vi.resetModules();
  });

  it("takes the place of window.localStorage and starts empty, on the pop-out", async () => {
    const { outputStorage } = await import("../src/net/outputStorage.ts");
    expect(window.localStorage).toBe(outputStorage);
    expect(outputStorage.length).toBe(0);
    expect(outputStorage.getItem(KEY)).toBeNull();
  });

  it("reads and writes in memory and leaves the saved settings alone, on the pop-out", async () => {
    const { outputStorage: s } = await import("../src/net/outputStorage.ts");
    s.setItem(KEY, "0.4");
    s.setItem("vibe.palette", 3 as unknown as string);
    expect([s.length, s.key(0), s.key(1), s.key(2)]).toEqual([2, KEY, "vibe.palette", null]);
    expect([s.getItem(KEY), s.getItem("vibe.palette")]).toEqual(["0.4", "3"]);
    s.removeItem(KEY);
    expect(s.getItem(KEY)).toBeNull();
    s.clear();
    expect(s.length).toBe(0);
    expect([...real.map]).toEqual([[KEY, LIVE]]);
  });

  it("is not there for a page that installs none", async () => {
    const store = await import("../src/render/sceneSettings.ts");
    expect(store.getSceneMaster()).toBe(Number(LIVE));
    store.setSceneMaster(0.4);
    expect(real.map.get(KEY)).toBe("0.4");
  });

  it.each([
    ["the pop-out", () => import("../src/net/outputStorage.ts"), null],
    ["a TV", () => import("../src/net/tvStorageBoot.ts"), null],
    ["a phone controller", () => import("../src/net/controllerStorageBoot.ts"), Number(LIVE)],
  ])("is what a store loaded after it reads and writes, on %s", async (_page, install, startsAt) => {
    await install();
    const store = await import("../src/render/sceneSettings.ts");
    expect(store.getSceneMaster()).toBe(startsAt ?? store.SCENE_MASTER_DEFAULT);
    store.setSceneMaster(0.4);
    expect(store.getSceneMaster()).toBe(0.4);
    expect([...real.map]).toEqual([[KEY, LIVE]]);
  });
});

describe("the module that swaps a page's storage", () => {
  it.each([
    ["src/output.ts", "./net/outputStorage.ts"],
    ["src/tv.ts", "./net/tvStorageBoot.ts"],
    ["src/app.ts", "./net/controllerStorageBoot.ts"],
  ])("is the first import of %s", (page, boot) => {
    // Up to the first quote of either kind, so a statement above it can't be skipped.
    expect(/^(?:import|export)\b[^"']*["']([^"']+)["']/m.exec(readFileSync(page, "utf8"))?.[1]).toBe(boot);
  });
});
