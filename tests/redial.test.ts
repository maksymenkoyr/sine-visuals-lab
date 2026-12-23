import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { RECONNECT_MAX_MS } from "../src/net/reconnect.ts";
import { Redial } from "../src/net/redial.ts";

const HOUR = 3_600_000;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(Date.parse("2026-12-22T22:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
});

/** A connection whose every dial is refused at once, counting dials and questions. */
function refusedConnection(offUntil: () => Promise<number | null>) {
  const seen = { dials: 0, asked: 0, off: [] as number[] };
  const redial = new Redial({
    dial: () => {
      seen.dials++;
      redial.schedule(false);
    },
    offUntil: () => {
      seen.asked++;
      return offUntil();
    },
    onOff: (until) => seen.off.push(until),
  });
  return { redial, seen };
}

it("a used-up day: one question, no dial until it is over, then one", async () => {
  const until = Date.parse("2026-12-23T00:00:00Z");
  const { redial, seen } = refusedConnection(async () => (Date.now() < until ? until : until + 24 * HOUR));
  redial.schedule(false);
  await vi.advanceTimersByTimeAsync(2 * HOUR - 1000);
  expect(seen).toEqual({ dials: 0, asked: 1, off: [until] });
  await vi.advanceTimersByTimeAsync(HOUR);
  expect(seen).toEqual({ dials: 1, asked: 2, off: [until, until + 24 * HOUR] });
});

it("an ordinary outage keeps the backoff, with a question a minute at most", async () => {
  const { redial, seen } = refusedConnection(async () => null);
  redial.schedule(false);
  await vi.advanceTimersByTimeAsync(10 * 60_000);
  expect(seen.dials).toBeGreaterThan((10 * 60_000) / (RECONNECT_MAX_MS * 1.2) - 1);
  expect(seen.asked).toBeLessThanOrEqual(11);
  expect(seen.off).toEqual([]);
});

it("a drop of a socket that had opened asks nothing", async () => {
  const asked = vi.fn(async () => null);
  const dial = vi.fn();
  new Redial({ dial, offUntil: asked, onOff: () => undefined }).schedule(true);
  await vi.advanceTimersByTimeAsync(RECONNECT_MAX_MS);
  expect(dial).toHaveBeenCalledTimes(1);
  expect(asked).not.toHaveBeenCalled();
});

it("stop calls off the wait, the question and the day's end", async () => {
  const until = Date.now() + HOUR;
  for (const stopAfterMs of [0, 1000]) {
    const { redial, seen } = refusedConnection(() => new Promise((ok) => setTimeout(() => ok(until), 500)));
    redial.schedule(false);
    await vi.advanceTimersByTimeAsync(stopAfterMs);
    redial.stop();
    await vi.advanceTimersByTimeAsync(2 * HOUR);
    expect(seen.dials).toBe(0);
  }
});
