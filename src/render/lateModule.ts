/**
 * A part of the renderer that a page fetches after its first paint and then
 * keeps: the filters, the Whole picture sliders. A scene that needs one before
 * it is there shows without it for that moment.
 */

/** After a failed fetch, how long until the next one that is asked for. */
const RETRY_MS = 10_000;

export interface LateModule<M> {
  /** Fetches it, once. Never rejects: a failure is warned about and tried again later. */
  load(): Promise<void>;
  /** The module, or null while it isn't there, which also starts the fetch. */
  now(): M | null;
}

export function lateModule<M>(what: string, fetchIt: () => Promise<M>): LateModule<M> {
  let module: M | null = null;
  let loading: Promise<void> | null = null;
  const load = (): Promise<void> =>
    (loading ??= fetchIt().then(
      (m) => {
        module = m;
      },
      (err) => {
        console.warn(`${what} could not be loaded:`, err);
        setTimeout(() => (loading = null), RETRY_MS);
      },
    ));
  return {
    load,
    now() {
      if (!module) void load();
      return module;
    },
  };
}
