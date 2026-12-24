import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runAt, serverOffText, serverOffUntil, usedUpUntil } from "../src/net/allowance.ts";

const MIN = 60_000;
const at = (iso: string) => Date.parse(iso);
const USED_UP_PAGE = '<!DOCTYPE html><title>Worker exceeded its limit</title><h2 class="cf-subheadline">Error 1027</h2>';
const usedUp = (date?: string) => new Response(USED_UP_PAGE, { status: 429, headers: { "content-type": "text/html", ...(date ? { date } : {}) } });

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(at("2026-12-22T22:43:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("usedUpUntil", () => {
  it("a used-up day lasts until 00:00 UTC", async () => {
    expect(await usedUpUntil(usedUp())).toBe(at("2026-12-23T00:00:00Z"));
  });

  it("other refusals are not the end of the day: this app's own limits, Cloudflare's rate limit, a fault, a healthy room", async () => {
    const others = [
      new Response("too many connections, slow down", { status: 429, headers: { "Retry-After": "60" } }),
      new Response("<title>Access denied</title>Error 1015", { status: 429 }),
      new Response("Error 1027", { status: 500 }),
      new Response("expected websocket", { status: 426 }),
    ];
    for (const res of others) expect(await usedUpUntil(res)).toBeNull();
  });

  it("goes by the server's clock, so a device running ahead doesn't wait a day too long", async () => {
    vi.setSystemTime(at("2026-12-23T01:10:00Z"));
    expect(await usedUpUntil(usedUp("Tue, 22 Dec 2026 23:55:00 GMT"))).toBe(at("2026-12-23T01:15:00Z"));
  });

  it("a refusal just after midnight is still yesterday's, so it asks again soon", async () => {
    vi.setSystemTime(at("2026-12-23T00:00:20Z"));
    const until = (await usedUpUntil(usedUp()))!;
    expect(until - Date.now()).toBeGreaterThan(0);
    expect(until - Date.now()).toBeLessThanOrEqual(10 * MIN);
  });
});

describe("serverOffUntil", () => {
  it("asks the room's own address once", async () => {
    const fetchFn = vi.fn(async () => usedUp());
    vi.stubGlobal("fetch", fetchFn);
    expect(await serverOffUntil("https://www.example.com", "ABCD")).toBe(at("2026-12-23T00:00:00Z"));
    expect(fetchFn.mock.calls).toHaveLength(1);
    expect((fetchFn.mock.calls as unknown[][])[0]![0]).toBe("https://www.example.com/api/room/ABCD/ws");
  });

  it("a lost network isn't a used-up day, nor is a server that never answers", async () => {
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("Failed to fetch")));
    expect(await serverOffUntil("https://www.example.com", "ABCD")).toBeNull();
    vi.stubGlobal(
      "fetch",
      (_: string, { signal }: { signal: AbortSignal }) => new Promise((_ok, fail) => signal.addEventListener("abort", () => fail(new Error("aborted")))),
    );
    const asked = serverOffUntil("https://www.example.com", "ABCD");
    await vi.advanceTimersByTimeAsync(MIN);
    expect(await asked).toBeNull();
  });
});

describe("runAt", () => {
  it("runs once, after the time", async () => {
    const fn = vi.fn();
    runAt(Date.now() + 10 * MIN, fn);
    await vi.advanceTimersByTimeAsync(9 * MIN);
    expect(fn).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(60 * MIN);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("runs soon after a device wakes that slept through it", async () => {
    const fn = vi.fn();
    runAt(Date.now() + 8 * 60 * MIN, fn);
    // Asleep: the clock moved on, the timers didn't.
    vi.setSystemTime(Date.now() + 9 * 60 * MIN);
    await vi.advanceTimersByTimeAsync(MIN / 2);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("can be called off", async () => {
    const fn = vi.fn();
    runAt(Date.now() + MIN, fn)();
    await vi.advanceTimersByTimeAsync(5 * MIN);
    expect(fn).not.toHaveBeenCalled();
  });
});

it("the line says when, in this device's own time", () => {
  const until = at("2026-12-23T00:00:00Z");
  expect(serverOffText(until)).toContain(new Date(until).toLocaleTimeString([], { timeStyle: "short" }));
});
