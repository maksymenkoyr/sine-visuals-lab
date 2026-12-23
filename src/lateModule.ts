/**
 * A part of the app that a page fetches after its first paint and then keeps,
 * so that it adds nothing to what a visitor waits for. Whoever needs one
 * before it is there goes without it for that moment.
 *
 * Every page fetches all of its own right after the scenes (preloadScenes in
 * src/render/scenes/index.ts): a build file must not be asked for late in a
 * session for the first time (src/pinnedAssets.ts). There is no second try: a
 * browser remembers a failed import() until the page is loaded again (seen in
 * Chromium 151, Firefox 153 and WebKit 26.5).
 */

export interface LateModule<M> {
  /** Fetches it, once. Never rejects: a failure is warned about. */
  load(): Promise<void>;
  /** The module, or null while it isn't there, which also starts the fetch. */
  now(): M | null;
}

const loads: (() => Promise<void>)[] = [];

export function lateModule<M>(what: string, fetchIt: () => Promise<M>): LateModule<M> {
  let module: M | null = null;
  let loading: Promise<void> | null = null;
  const load = (): Promise<void> =>
    (loading ??= fetchIt().then(
      (m) => {
        module = m;
      },
      (err) => console.warn(`${what} could not be loaded:`, err),
    ));
  loads.push(load);
  return {
    load,
    now() {
      if (!module) void load();
      return module;
    },
  };
}

/** Fetches every late module this page has. */
export async function loadLateModules(): Promise<void> {
  await Promise.all(loads.map((load) => load()));
}
