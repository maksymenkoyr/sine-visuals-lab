import { resolveSceneSetting } from "./autoTune.ts";
import type { SceneDrives } from "./drives.ts";
import type { FilterStage } from "./filterStage.ts";
import type { Scene } from "./scene.ts";
import { FILTER_AMOUNT_KEY, FILTER_KEY, FILTER_NAMES, FILTER_PUNCH_KEY, FILTER_SIZE_KEY, type FilterName } from "./sharedSettings.ts";

/**
 * Which picture filter a scene has on now: the small half of the filters, the
 * only one a page loads before its first paint. filterStage.ts, which draws
 * them, and all their shaders come after that (`loadFilters`, the end of
 * scenes/index.ts's sweep); until then a scene shows plain.
 */

export interface FilterLook {
  name: FilterName;
  size: number;
  amount: number;
  /** The Punch slider. */
  punch: number;
  /** What the Punch slider's wire reads now, 0..1. */
  reading: number;
}

/** After a failed load, how long until a filter that is on asks again. */
const RETRY_MS = 10_000;

let drawing: typeof import("./filterStage.ts") | null = null;
let loading: Promise<void> | null = null;

/** Fetches what draws the filters, once. */
export function loadFilters(): Promise<void> {
  loading ??= import("./filterStage.ts").then(
    (m) => {
      drawing = m;
    },
    (err) => {
      console.warn("Filters could not be loaded:", err);
      setTimeout(() => (loading = null), RETRY_MS);
    },
  );
  return loading;
}

/** What `scene` is filtered with now, or null for the plain picture. */
export function filterLook(scene: Scene, drives: () => SceneDrives): FilterLook | null {
  const read = (key: string): number => {
    const spec = scene.settings?.find((s) => s.shared && s.key === key);
    return spec ? resolveSceneSetting(scene.id, spec) : 0;
  };
  const name = FILTER_NAMES[Math.round(read(FILTER_KEY)) - 1];
  if (!name) return null;
  const amount = read(FILTER_AMOUNT_KEY);
  if (amount <= 0) return null;
  if (!drawing) {
    void loadFilters();
    return null;
  }
  const reading = Math.min(1, Math.max(0, drives().value(FILTER_PUNCH_KEY, 0)));
  return { name, amount, size: read(FILTER_SIZE_KEY), punch: read(FILTER_PUNCH_KEY), reading };
}

/** The stage that draws a look; there once filterLook has given one. */
export function createFilterStage(gl: WebGL2RenderingContext): FilterStage {
  if (!drawing) throw new Error("The filters aren't loaded yet");
  return drawing.createFilterStage(gl);
}
