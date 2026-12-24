/**
 * Client half of the anonymous usage counts — server/usage.ts owns the why,
 * the wire format and what gets stored.
 *
 * One beacon when a scene first runs on live audio in this page load
 * (`start`), one per different scene after that (`scene`), and one when a
 * source not heard yet takes over (`source`). Loading the page, browsing the
 * gallery or a crawler rendering it sends nothing.
 *
 * Never sent from a dev build, localhost, or an automated browser
 * (`navigator.webdriver` — Playwright and the tools/ scripts). The owner's
 * own browsers are *marked*, not silenced: visiting with `?me=1` stores a
 * flag here, `?me=0` clears it, and events from a marked browser still go
 * out tagged `me`, so the owner can see the counter working and
 * tools/usage.mjs leaves them out of the visitor numbers.
 *
 * A fuse caps what one page can send: past BEACON_LIMIT beacons within
 * BEACON_WINDOW_MS a scene change goes uncounted, and once as many again have
 * been refused in a row the page stops sending until it is reloaded. A bug that
 * switches scenes in a loop (two things fighting over the route, say) would
 * otherwise send a beacon per switch from every visitor at once, and the
 * server's per-address limits can't add those up: each one still spends a
 * Worker request from the free plan's daily quota, shared with rooms.
 * Autopilot's quickest switch (the shortest of AUTOPILOT_EVERY_BARS)
 * stays well under the limit, and someone flipping scenes by hand only loses
 * the changes past it; a loop runs through the refusals at once.
 *
 * Once the day's requests are used up (allowance.ts) the page sends nothing
 * until they start again. Any other refusal only costs that one count.
 *
 * Each event also carries where this page load came from, as one coarse
 * word (server/usage.ts's `visitFrom`); the referrer itself stays here.
 */
import { createRateLimiter } from "../../server/rateLimit.ts";
import { type UsageEvent, type UsageSource, visitFrom } from "../../server/usage.ts";
import { usedUpUntil } from "./allowance.ts";
import { isLocalHost } from "./config.ts";

const ME_KEY = "svl.usageMe";

const enabled = !import.meta.env.DEV && !isLocalHost(location.hostname) && !navigator.webdriver;

let isMe = false;
try {
  const flag = new URLSearchParams(location.search).get("me");
  if (flag === "1") localStorage.setItem(ME_KEY, "1");
  else if (flag === "0") localStorage.removeItem(ME_KEY);
  isMe = localStorage.getItem(ME_KEY) === "1";
} catch {
  // Storage blocked (private mode, sandboxed frame): counts as a visitor.
}

const BEACON_LIMIT = 30;
const BEACON_WINDOW_MS = 60_000;
const beaconLimiter = createRateLimiter({ limit: BEACON_LIMIT, windowMs: BEACON_WINDOW_MS });
let refused = 0;
let fuseBlown = false;
let offUntil = 0;
const from = visitFrom(document.referrer, new URLSearchParams(location.search).get("utm_source"));

let lastSceneId: string | null = null;
const heard = new Set<UsageSource>();

/** A scene is on screen and live audio (or the phone's stream) is feeding it.
 *  Safe to call repeatedly: only a change of scene, or a source this page
 *  hasn't heard yet, sends anything. */
export function reportSceneRunning(sceneId: string, src: UsageSource): void {
  if (!enabled || fuseBlown || Date.now() < offUntil) return;
  const started = lastSceneId !== null;
  if (sceneId !== lastSceneId) {
    lastSceneId = sceneId;
    send({ e: started ? "scene" : "start", s: sceneId, src, me: isMe ? 1 : 0, from });
  }
  if (heard.has(src)) return;
  heard.add(src);
  if (started) send({ e: "source", s: sceneId, src, me: isMe ? 1 : 0, from });
}

function send(event: UsageEvent): void {
  if (!beaconLimiter.allow("page")) {
    refused++;
    if (refused >= BEACON_LIMIT) {
      fuseBlown = true;
      console.warn("usage counts: scene changes in a loop, stopped sending until reload");
    }
    return;
  }
  refused = 0;
  // Not sendBeacon, which can't be told the answer.
  fetch("/api/usage", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify(event) }).then(
    async (res) => {
      offUntil = (await usedUpUntil(res)) ?? 0;
    },
    () => {
      // A lost count is fine; never let it disturb the visuals.
    },
  );
}
