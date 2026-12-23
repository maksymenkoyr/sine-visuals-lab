import { lateModule } from "../lateModule.ts";
import { resolveSceneSetting } from "./autoTune.ts";
import type { SceneDrives } from "./drives.ts";
import type { Scene } from "./scene.ts";
import { WHOLE_SETTINGS, type WholeName } from "./sharedSettings.ts";
import type { WholeStage } from "./wholePictureStage.ts";

/**
 * Where the Whole picture sliders of a scene stand now, their wires included:
 * the small half of them, the only one a page loads before its first paint.
 * wholePictureStage.ts, which draws them, comes after that.
 *
 * None is wired until someone wires it. A wire lifts its slider towards the
 * right end by LIFT times its reading, so with nothing plugged in the slider
 * is all there is.
 */

export type WholeLook = Readonly<Record<WholeName, number>>;

const LIFT = 0.5;
/** Nearer to its rest than this, a slider changes nothing an eye could see. */
const NEAR = 1e-3;

const NAMES = Object.keys(WHOLE_SETTINGS) as WholeName[];
const REST = Object.fromEntries(NAMES.map((name) => [name, WHOLE_SETTINGS[name].default])) as WholeLook;
const drawing = lateModule("The Whole picture sliders", () => import("./wholePictureStage.ts"));

/** Fetches what draws them, once. */
export const loadWholePicture = drawing.load;

/** The sliders of `scene` now, or null while all of them rest. */
export function wholeLook(scene: Scene, drives: () => SceneDrives): WholeLook | null {
  // A scene the registry didn't finish (a bare test scene) has none of them.
  if (!scene.settings?.includes(WHOLE_SETTINGS.symmetry)) return null;
  const wires = drives();
  let look: Record<WholeName, number> | null = null;
  for (const name of NAMES) {
    const spec = WHOLE_SETTINGS[name];
    const slider = resolveSceneSetting(scene.id, spec);
    const lift = LIFT * Math.min(1, Math.max(0, wires.value(spec.key, 0)));
    const value = slider + (spec.max - slider) * lift;
    if (Math.abs(value - spec.default) > NEAR) (look ??= { ...REST })[name] = value;
  }
  return look && drawing.now() ? look : null;
}

/** The stage that draws a look; there once wholeLook has given one. */
export function createWholeStage(gl: WebGL2RenderingContext): WholeStage {
  const loaded = drawing.now();
  if (!loaded) throw new Error("The Whole picture sliders aren't loaded yet");
  return loaded.createWholeStage(gl);
}
