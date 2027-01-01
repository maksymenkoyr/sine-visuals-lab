import { describe, expect, it } from "vitest";
import {
  FREE_QUICK_RELOADS,
  QUICK_RELOAD_MS,
  RELOAD_BACKOFF_BASE_MS,
  RELOAD_BACKOFF_MAX_MS,
  autoReloadDelayMs,
} from "../src/render/reloadFuse.ts";

function memoryStorage(): Pick<Storage, "getItem" | "setItem" | "removeItem"> {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
}

const quick = QUICK_RELOAD_MS / 10;

describe("autoReloadDelayMs", () => {
  it("reloads at once while a page lives past QUICK_RELOAD_MS, however often", () => {
    const store = memoryStorage();
    for (let i = 0; i < 20; i++) expect(autoReloadDelayMs(QUICK_RELOAD_MS, store)).toBe(0);
  });

  it("lets FREE_QUICK_RELOADS quick reloads through, then backs off up to the cap", () => {
    const store = memoryStorage();
    for (let i = 0; i < FREE_QUICK_RELOADS; i++) expect(autoReloadDelayMs(quick, store)).toBe(0);
    expect(autoReloadDelayMs(quick, store)).toBe(RELOAD_BACKOFF_BASE_MS);
    expect(autoReloadDelayMs(quick, store)).toBe(2 * RELOAD_BACKOFF_BASE_MS);
    for (let i = 0; i < 20; i++) autoReloadDelayMs(quick, store);
    expect(autoReloadDelayMs(quick, store)).toBe(RELOAD_BACKOFF_MAX_MS);
  });

  it("starts over once a page outlives QUICK_RELOAD_MS", () => {
    const store = memoryStorage();
    for (let i = 0; i < FREE_QUICK_RELOADS + 2; i++) autoReloadDelayMs(quick, store);
    expect(autoReloadDelayMs(QUICK_RELOAD_MS, store)).toBe(0);
    expect(autoReloadDelayMs(quick, store)).toBe(0);
  });

  it("reloads at once with unreadable or blocked storage", () => {
    const store = memoryStorage();
    store.setItem("svl.quickReloads", "garbage");
    expect(autoReloadDelayMs(quick, store)).toBe(0);
    const blocked = {
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => {},
      removeItem: () => {},
    };
    expect(autoReloadDelayMs(quick, blocked)).toBe(0);
  });
});
