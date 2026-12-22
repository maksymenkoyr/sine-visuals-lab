/**
 * Paces the reloads a page does by itself (gl.ts's watchContextLoss restore,
 * in app.ts and tv.ts). A GPU that drops its context soon after every load
 * would otherwise reload in a loop, and each load spends Worker requests from
 * the free plan's daily quota, shared by every visitor: the homepage runs the
 * Worker first (wrangler.toml's run_worker_first), and the TV page creates or
 * rejoins a room. The pop-out loads from static assets, so it needs no fuse.
 *
 * Only a quick reload counts: one whose page lost its context within
 * QUICK_RELOAD_MS of loading. A phone backgrounded now and then lives longer
 * than that between losses, so ordinary use always reloads at once. After
 * FREE_QUICK_RELOADS quick ones in a row, each further one waits longer, up
 * to RELOAD_BACKOFF_MAX_MS. It never stops reloading: a TV on a wall has no
 * other way back from a lost context.
 *
 * The streak lives in sessionStorage, the one store that outlives a reload but
 * not the tab.
 */

export const QUICK_RELOAD_MS = 60_000;
export const FREE_QUICK_RELOADS = 3;
export const RELOAD_BACKOFF_BASE_MS = 10_000;
export const RELOAD_BACKOFF_MAX_MS = 10 * 60_000;
const KEY = "svl.quickReloads";

/** How long to wait before reloading a page whose context was restored
 *  `pageAgeMs` after it loaded (performance.now()). Counts the reload. With
 *  storage blocked the streak can't outlive a reload, so the answer is 0. */
export function autoReloadDelayMs(pageAgeMs: number, storage?: Pick<Storage, "getItem" | "setItem" | "removeItem">): number {
  try {
    const store = storage ?? sessionStorage;
    if (pageAgeMs >= QUICK_RELOAD_MS) {
      store.removeItem(KEY);
      return 0;
    }
    const streak = Math.max(0, Math.floor(Number(store.getItem(KEY)) || 0));
    store.setItem(KEY, String(streak + 1));
    if (streak < FREE_QUICK_RELOADS) return 0;
    return Math.min(RELOAD_BACKOFF_MAX_MS, RELOAD_BACKOFF_BASE_MS * 2 ** (streak - FREE_QUICK_RELOADS));
  } catch {
    return 0;
  }
}
