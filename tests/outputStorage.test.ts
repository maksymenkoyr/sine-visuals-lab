// The pop-out's private localStorage (src/net/outputStorage.ts), and the one
// thing it depends on: being in place before any store module reads
// localStorage. Too late, or not at all, and nothing looks broken; the pop-out
// just follows the main window's live settings, so Cue stops holding them back.
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const KEY = "vibe.sceneMaster";
const LIVE = "1.7";

function mainWindowStorage() {
  const map = new Map([[KEY, LIVE]]);
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}

describe("the pop-out's storage", () => {
  const own = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  let real: ReturnType<typeof mainWindowStorage>;

  beforeEach(() => {
    real = mainWindowStorage();
    Object.defineProperty(globalThis, "localStorage", { value: real, configurable: true });
    // As in a page, where `window` is the global object: replacing
    // window.localStorage also replaces the bare `localStorage` a store reads.
    vi.stubGlobal("window", globalThis);
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    if (own) Object.defineProperty(globalThis, "localStorage", own);
    else Reflect.deleteProperty(globalThis, "localStorage");
    vi.resetModules();
  });

  it("takes the place of window.localStorage and starts empty", async () => {
    const { outputStorage } = await import("../src/net/outputStorage.ts");
    expect(window.localStorage).toBe(outputStorage);
    expect(outputStorage.length).toBe(0);
    expect(outputStorage.getItem(KEY)).toBeNull();
  });

  it("reads and writes in memory, and leaves the main window's storage alone", async () => {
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

  it("hides the live settings from a store that loads after it, and the store's changes from them", async () => {
    const mainWindow = await import("../src/render/sceneSettings.ts");
    expect(mainWindow.getSceneMaster()).toBe(Number(LIVE));

    vi.resetModules();
    await import("../src/net/outputStorage.ts");
    const popOut = await import("../src/render/sceneSettings.ts");
    expect(popOut.getSceneMaster()).toBe(popOut.SCENE_MASTER_DEFAULT);
    popOut.setSceneMaster(0.4);
    expect(real.map.get(KEY)).toBe(LIVE);
  });
});

describe("the module that swaps a page's storage", () => {
  it.each([
    ["src/output.ts", "./net/outputStorage.ts"],
    ["src/tv.ts", "./net/tvStorageBoot.ts"],
    ["src/app.ts", "./net/controllerStorageBoot.ts"],
  ])("is the first import of %s", (page, boot) => {
    expect(/^import\b[^"]*"([^"]+)"/m.exec(readFileSync(page, "utf8"))?.[1]).toBe(boot);
  });
});
