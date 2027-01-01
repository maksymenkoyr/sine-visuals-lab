import { getScene } from "./scene.ts";
import { SCENE_SETTINGS_KEY, variantDefault } from "./sceneSettings.ts";

/**
 * What one stored entry of a scene draws: the reading net/lookDiff.ts compares
 * two looks by, so the desk's "Play will change" and the bar's "OUT ≠ PREVIEW"
 * name differences on screen only.
 *
 * The stored text alone can't say. Applying a look or a pad writes every
 * setting of its scene out, defaults included (sceneLooks.ts's applyLook), and
 * leaves an empty entry for each wire it resets, so two looks that draw the
 * same picture can be stored differently.
 */

/** The entry as it draws, undefined when an untouched setting draws the same.
 *  A setting its scene doesn't list is given back as stored. */
export function drawnEntry(storageKey: string, scope: string, key: string, value: unknown): unknown {
  const [sceneId, variant] = scope.split("@");
  const spec = getScene(sceneId)?.settings?.find((s) => s.key === key);
  switch (storageKey) {
    case SCENE_SETTINGS_KEY:
      return spec && value === variantDefault(spec, variant) ? undefined : value;
    case "vibe.sceneAuto":
      // Auto moves only a setting that says how (autoTune.ts's resolve).
      return spec && !spec.auto && !spec.macro ? undefined : value;
    case "vibe.customValues":
      // The rest of the entry is how far the panel's slider is stretched.
      return isObject(value) ? value.v : undefined;
    default:
      return isObject(value) && Object.keys(value).length === 0 ? undefined : value;
  }
}

function isObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}
