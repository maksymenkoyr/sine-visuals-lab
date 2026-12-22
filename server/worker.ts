import { Room, type Env } from "./room.ts";
import { createRateLimiter, rateLimitKey } from "./rateLimit.ts";
import { recordUsageBeacon } from "./usage.ts";

export { Room };

// Uppercase letters + digits, minus visually ambiguous ones (0/O, 1/I/L).
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const APEX_HOST = "sinevisualslab.com";
// The Insiders channel's first hosts, from when it was called Insider; still
// attached to that Worker (wrangler.toml's [env.insider]) only to send the
// homepage on to insiders.
const OLD_INSIDERS_HOSTS = new Set([`insider.${APEX_HOST}`, `www.insider.${APEX_HOST}`]);
const ROOM_PATH_RE = /^\/api\/room\/([A-Z2-9]{4})\/ws$/;
const ADOPT_PATH_RE = /^\/api\/room\/([A-Z2-9]{4})\/adopt$/;

function randomRoomCode(): string {
  let code = "";
  for (const b of crypto.getRandomValues(new Uint8Array(4))) {
    code += CODE_ALPHABET[b % CODE_ALPHABET.length];
  }
  return code;
}

// Permissive CORS: room codes carry no auth/secrets, and in local dev the
// static site (Vite) and this Worker are necessarily different origins.
// In prod, when both are deployed same-origin, these headers are no-ops.
// Room keys are secrets, but they only ever travel in request URLs and bodies,
// never in a response a cross-origin page could read.
const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

// Best-effort per-address throttles, keyed by `rateLimitKey`
// (server/rateLimit.ts says why they are only best-effort, and describes the
// Cloudflare WAF rule in front of /api/ that stops a flood before it reaches
// the Worker). Room creation, TV adopt, room connections and the usage
// beacon each get their own, so a phone retrying an adopt can't use up the
// laptop's room creation. Connections are the most generous:
// everyone at a party shares the venue's one IP (or IPv6 /64), and after a
// Wi-Fi drop each device redials on its backoff (src/net/reconnect.ts) until
// the room answers. The beacon's is the most generous: every app device in a
// room reports each scene change, Autopilot's included (src/net/usage.ts), so
// a big party's counts may still be clipped, which only undercounts.
const roomCreateLimiter = createRateLimiter({ limit: 20, windowMs: 60_000 });
const adoptLimiter = createRateLimiter({ limit: 30, windowMs: 60_000 });
const roomConnectLimiter = createRateLimiter({ limit: 60, windowMs: 60_000 });
const usageLimiter = createRateLimiter({ limit: 120, windowMs: 60_000 });

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    // The bare domain serves the same site as www, so without this Google
    // sees two copies of the homepage. Only `/` is routed here ahead of the
    // assets (run_worker_first in wrangler.toml) — it's the one page that
    // gets indexed, and every asset request stays off the Worker.
    if (url.pathname === "/") {
      // The Host header, not url.hostname: `wrangler dev` rewrites request.url
      // to the first route in wrangler.toml, which is the apex.
      const host = request.headers.get("Host");
      if (host === APEX_HOST) {
        return Response.redirect(`https://www.${APEX_HOST}/${url.search}`, 301);
      }
      if (host !== null && OLD_INSIDERS_HOSTS.has(host)) {
        return Response.redirect(`https://insiders.${APEX_HOST}/${url.search}`, 301);
      }
      return env.ASSETS.fetch(request);
    }

    // The preflight for both POST routes: a JSON content type forces one, and
    // in dev Vite and `wrangler dev` are different origins.
    if ((url.pathname === "/api/room" || ADOPT_PATH_RE.test(url.pathname)) && request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    if (url.pathname === "/api/room" && request.method === "POST") {
      const ip = rateLimitKey(request.headers.get("CF-Connecting-IP"));
      if (!roomCreateLimiter.allow(ip)) {
        return new Response("too many rooms, slow down", {
          status: 429,
          headers: { ...CORS_HEADERS, "Retry-After": "60" },
        });
      }
      return Response.json({ code: randomRoomCode() }, { headers: CORS_HEADERS });
    }

    // A phone telling the TV waiting in slot {code} which room to join. The
    // slot's Durable Object relays it to the TV (server/roomCore.ts `adopt`);
    // the Worker only throttles it and adds CORS to whatever comes back.
    const adopt = url.pathname.match(ADOPT_PATH_RE);
    if (adopt && request.method === "POST") {
      const ip = rateLimitKey(request.headers.get("CF-Connecting-IP"));
      if (!adoptLimiter.allow(ip)) {
        return new Response("too many requests, slow down", {
          status: 429,
          headers: { ...CORS_HEADERS, "Retry-After": "60" },
        });
      }
      const res = await env.ROOM.get(env.ROOM.idFromName(adopt[1])).fetch(request);
      const headers = new Headers(res.headers);
      for (const [name, value] of Object.entries(CORS_HEADERS)) headers.set(name, value);
      return new Response(res.body, { status: res.status, headers });
    }

    // Fire-and-forget beacon from src/net/usage.ts; always 204 so a bad or
    // unrecorded event is indistinguishable from a counted one to the client.
    if (url.pathname === "/api/usage" && request.method === "POST") {
      const country = typeof request.cf?.country === "string" ? request.cf.country : "XX";
      await recordUsageBeacon(request, env.USAGE, usageLimiter, country);
      return new Response(null, { status: 204 });
    }

    const match = url.pathname.match(ROOM_PATH_RE);
    if (match) {
      // Answer a plain GET here: the Room's own Upgrade check would run only
      // after a Durable Object was instantiated or woken for it.
      if (request.headers.get("Upgrade") !== "websocket") {
        return new Response("expected websocket", { status: 426 });
      }
      // Refused before the room's Durable Object is woken, whose requests are
      // the scarcer allowance. A browser sees only a failed connect, which its
      // backoff retries like any other.
      const ip = rateLimitKey(request.headers.get("CF-Connecting-IP"));
      if (!roomConnectLimiter.allow(ip)) {
        return new Response("too many connections, slow down", { status: 429, headers: { "Retry-After": "60" } });
      }
      const stub = env.ROOM.get(env.ROOM.idFromName(match[1]));
      return stub.fetch(request);
    }

    return new Response("not found", { status: 404 });
  },
};
