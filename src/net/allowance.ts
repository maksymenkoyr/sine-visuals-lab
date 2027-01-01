/**
 * The days on which the server answers nobody, and how a page learns of one.
 *
 * Cloudflare's free plan gives the account a fixed number of requests a day for
 * server code. Once they are spent, everything that needs the Worker (rooms,
 * the usage count) gets Cloudflare's own 429 page, error 1027, until the count
 * starts again at 00:00 UTC. The site's files don't need the Worker
 * (wrangler.toml [assets]) and keep loading, so the page opens as usual and
 * only pairing is dead.
 *
 * It is worth telling from every other failure: dialling again can't help, and
 * a page that only says "connecting" sends people looking for a fault in their
 * own Wi-Fi. A browser hides why a WebSocket was refused, so `serverOffUntil`
 * asks the socket's own address the plain way, which the Worker answers without
 * waking a room (server/worker.ts). Every other answer, and none at all, is an
 * ordinary drop: `null`.
 */

const DAY_MS = 86_400_000;
const USED_UP = /\b1027\b/;
/** Cloudflare may start the new count a little late, and a clock this page has
 *  to trust may run ahead. A refusal this early in a day belongs to the day
 *  before: waiting for the next midnight would cost a whole day. */
const LATE_START_MS = 30 * 60_000;
const ASK_AGAIN_MS = 5 * 60_000;
const ASK_TIMEOUT_MS = 4000;
/** Checked against the clock, not left to one long timer: timers stand still
 *  while a device sleeps. */
const CLOCK_CHECK_MS = 15_000;

/** When (epoch ms, by this device's clock) the server answers again, if `res`
 *  is the used-up page; null for any other response. */
export async function usedUpUntil(res: Response): Promise<number | null> {
  if (res.status !== 429 || !USED_UP.test(await res.text().catch(() => ""))) return null;
  const now = Date.now();
  const server = Date.parse(res.headers.get("date") ?? "");
  const intoDay = (Number.isNaN(server) ? now : server) % DAY_MS;
  return now + (intoDay < LATE_START_MS ? ASK_AGAIN_MS : DAY_MS - intoDay);
}

/** Why a socket to this room won't open: when the server answers again, or null
 *  when its day isn't used up or it can't be asked. */
export async function serverOffUntil(origin: string, code: string): Promise<number | null> {
  // AbortController + setTimeout rather than AbortSignal.timeout, which older
  // Safari and TV browsers lack.
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ASK_TIMEOUT_MS);
  try {
    return await usedUpUntil(await fetch(`${origin}/api/room/${code}/ws`, { signal: ctl.signal, cache: "no-store" }));
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Runs `fn` once at `when`, or as soon as the device wakes if it slept through
 *  it. Returns the way to call it off. */
export function runAt(when: number, fn: () => void): () => void {
  const timer = setInterval(() => {
    if (Date.now() < when) return;
    clearInterval(timer);
    fn();
  }, CLOCK_CHECK_MS);
  return () => clearInterval(timer);
}

/** A time of day the way this device writes it. */
export function clockTime(when: number): string {
  return new Date(when).toLocaleTimeString([], { timeStyle: "short" });
}

/** What every page says while the server is off, over two lines. */
export function serverOffText(until: number): string {
  return `The server has reached its limit for today.\nPhones and TVs can connect again at ${clockTime(until)}.`;
}
