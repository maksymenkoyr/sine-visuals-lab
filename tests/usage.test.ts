import { describe, expect, it, vi } from "vitest";
import { createRateLimiter } from "../server/rateLimit.ts";
import {
  USAGE_MAX_BODY_BYTES,
  deviceClass,
  isBotUserAgent,
  parseUsageEvent,
  recordUsageBeacon,
  usageDataPoint,
  type UsageSink,
  visitFrom,
} from "../server/usage.ts";

describe("parseUsageEvent", () => {
  it("accepts a well-formed event", () => {
    expect(parseUsageEvent({ e: "start", s: "mesh", src: "mic", me: 0 })).toEqual({ e: "start", s: "mesh", src: "mic", me: 0 });
  });

  it("tells a song file from the other sources, and takes no name with it", () => {
    expect(parseUsageEvent({ e: "start", s: "mesh", src: "file", me: 0, name: "My song" })).toEqual({ e: "start", s: "mesh", src: "file", me: 0 });
  });

  it("accepts a change of source within a scene", () => {
    expect(parseUsageEvent({ e: "source", s: "mesh", src: "file", me: 0 })).toEqual({ e: "source", s: "mesh", src: "file", me: 0 });
  });

  it("drops unknown kinds, sources and me values", () => {
    expect(parseUsageEvent({ e: "load", s: "mesh", src: "mic", me: 0 })).toBeNull();
    expect(parseUsageEvent({ e: "start", s: "mesh", src: "synthetic", me: 0 })).toBeNull();
    expect(parseUsageEvent({ e: "start", s: "mesh", src: "mic", me: true })).toBeNull();
  });

  it("drops scene ids that aren't plain slugs", () => {
    expect(parseUsageEvent({ e: "scene", s: "<script>", src: "mic", me: 0 })).toBeNull();
    expect(parseUsageEvent({ e: "scene", s: "x".repeat(41), src: "mic", me: 0 })).toBeNull();
    expect(parseUsageEvent({ e: "scene", s: "", src: "mic", me: 0 })).toBeNull();
  });

  it("drops non-objects", () => {
    expect(parseUsageEvent(null)).toBeNull();
    expect(parseUsageEvent("start")).toBeNull();
  });
});

describe("user agents", () => {
  it("treats crawlers, headless browsers and a missing UA as bots", () => {
    expect(isBotUserAgent("Mozilla/5.0 (compatible; Googlebot/2.1)")).toBe(true);
    expect(isBotUserAgent("Mozilla/5.0 HeadlessChrome/140.0")).toBe(true);
    expect(isBotUserAgent("")).toBe(true);
    expect(isBotUserAgent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/140.0 Safari/537.36")).toBe(false);
  });

  it("classes phones as mobile", () => {
    expect(deviceClass("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) Mobile/15E148")).toBe("mobile");
    expect(deviceClass("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0")).toBe("desktop");
  });
});

it("keeps the blob order tools/usage.mjs queries by", () => {
  const point = usageDataPoint({ e: "start", s: "mesh", src: "display", me: 1 }, "PT", "Mozilla/5.0 (Windows NT 10.0)");
  expect(point.blobs).toEqual(["start", "mesh", "display", "me", "PT", "desktop", ""]);
  const tagged = usageDataPoint({ e: "start", s: "mesh", src: "mic", me: 0, from: "ai" }, "PT", "Mozilla/5.0 (Windows NT 10.0)");
  expect(tagged.blobs[6]).toBe("ai");
});

describe("where a visit came from", () => {
  it("accepts only the listed words, and none from a tab loaded before the field", () => {
    expect(parseUsageEvent({ e: "start", s: "mesh", src: "mic", me: 0, from: "search" })).toEqual({ e: "start", s: "mesh", src: "mic", me: 0, from: "search" });
    expect(parseUsageEvent({ e: "start", s: "mesh", src: "mic", me: 0 })).not.toHaveProperty("from");
    expect(parseUsageEvent({ e: "start", s: "mesh", src: "mic", me: 0, from: "https://www.google.com/" })).toBeNull();
  });

  it("buckets referrers by host", () => {
    expect(visitFrom("", null)).toBe("direct");
    expect(visitFrom("https://www.google.com/", null)).toBe("search");
    expect(visitFrom("https://www.google.co.uk/", null)).toBe("search");
    expect(visitFrom("https://gemini.google.com/", null)).toBe("ai");
    expect(visitFrom("https://www.perplexity.ai/", null)).toBe("ai");
    expect(visitFrom("https://l.instagram.com/", null)).toBe("social");
    expect(visitFrom("https://www.sinevisualslab.com/scenes/caustics/", null)).toBe("site");
    expect(visitFrom("https://news.ycombinator.com/", null)).toBe("other");
    expect(visitFrom("not a url", null)).toBe("other");
  });

  it("lets a utm_source tag win, as a host or a bare name", () => {
    expect(visitFrom("", "chatgpt.com")).toBe("ai");
    expect(visitFrom("https://www.google.com/", "chatgpt")).toBe("ai");
    expect(visitFrom("", "perplexity")).toBe("ai");
    expect(visitFrom("", "instagram")).toBe("social");
    expect(visitFrom("", "newsletter")).toBe("other");
  });
});

describe("recordUsageBeacon", () => {
  const CHROME = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/140.0 Safari/537.36";
  const EVENT = JSON.stringify({ e: "start", s: "mesh", src: "mic", me: 0 });

  function beacon(body: string, ip = "203.0.113.7", ua = CHROME): Request {
    return new Request("https://example.test/api/usage", {
      method: "POST",
      body,
      headers: { "CF-Connecting-IP": ip, "User-Agent": ua, "Content-Type": "application/json" },
    });
  }

  function sink(): UsageSink & { points: unknown[] } {
    const points: unknown[] = [];
    return { points, writeDataPoint: (p) => points.push(p) };
  }

  const roomy = () => createRateLimiter({ limit: 100, windowMs: 60_000 });

  it("writes a normal event", async () => {
    const out = sink();
    await recordUsageBeacon(beacon(EVENT), out, roomy(), "DE");
    expect(out.points).toEqual([usageDataPoint({ e: "start", s: "mesh", src: "mic", me: 0 }, "DE", CHROME)]);
  });

  it("stops writing for an address past the limit, but not for others", async () => {
    const out = sink();
    const limiter = createRateLimiter({ limit: 2, windowMs: 60_000 });
    for (let i = 0; i < 5; i++) await recordUsageBeacon(beacon(EVENT), out, limiter, "DE");
    expect(out.points).toHaveLength(2);
    await recordUsageBeacon(beacon(EVENT, "198.51.100.9"), out, limiter, "DE");
    expect(out.points).toHaveLength(3);
  });

  it("never parses a body over the cap, even a valid event padded past it", async () => {
    const out = sink();
    const padded = EVENT + " ".repeat(USAGE_MAX_BODY_BYTES);
    expect(parseUsageEvent(JSON.parse(padded))).not.toBeNull();
    const parse = vi.spyOn(JSON, "parse");
    await recordUsageBeacon(beacon(padded), out, roomy(), "DE");
    expect(parse).not.toHaveBeenCalled();
    parse.mockRestore();
    expect(out.points).toEqual([]);
  });

  it("drops an event whose upload breaks off, without throwing", async () => {
    const out = sink();
    const broken = new ReadableStream<Uint8Array>({
      pull(c) {
        c.error(new Error("connection reset"));
      },
    });
    const init = { method: "POST", body: broken, duplex: "half", headers: { "User-Agent": CHROME } };
    const req = new Request("https://example.test/api/usage", init as RequestInit);
    await expect(recordUsageBeacon(req, out, roomy(), "DE")).resolves.toBeUndefined();
    expect(out.points).toEqual([]);
  });

  it("drops bots, malformed bodies, and everything when there is no sink", async () => {
    const out = sink();
    await recordUsageBeacon(beacon(EVENT, undefined, "Googlebot/2.1"), out, roomy(), "DE");
    await recordUsageBeacon(beacon("{not json"), out, roomy(), "DE");
    await recordUsageBeacon(beacon(JSON.stringify({ e: "load" })), out, roomy(), "DE");
    expect(out.points).toEqual([]);
    await expect(recordUsageBeacon(beacon(EVENT), undefined, roomy(), "DE")).resolves.toBeUndefined();
  });
});
