import { afterEach, describe, expect, it, vi } from "vitest";
import { lateModule, loadLateModules } from "../src/lateModule.ts";

afterEach(() => vi.restoreAllMocks());

describe("a late module", () => {
  it("is null until it has arrived, and asked for once however often it is needed", async () => {
    const fetchIt = vi.fn(async () => ({ answer: 42 }));
    const late = lateModule("The answer", fetchIt);
    expect(late.now()).toBeNull();
    expect(late.now()).toBeNull();
    await late.load();
    expect(late.now()?.answer).toBe(42);
    expect(fetchIt).toHaveBeenCalledTimes(1);
  });

  it("that fails stays away with one warning and never rejects", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetchIt = vi.fn(() => Promise.reject(new Error("offline")));
    const late = lateModule("The answer", fetchIt);
    await late.load();
    await late.load();
    expect(late.now()).toBeNull();
    expect(fetchIt).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("is fetched with all others of its page", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const some = [lateModule("One", async () => 1), lateModule("Two", async () => 2)];
    await loadLateModules();
    expect(some.map((late) => late.now())).toEqual([1, 2]);
  });
});
