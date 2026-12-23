import type { SceneSetting } from "./sceneSettings.ts";

/**
 * Settings that every scene has without declaring them: the same slider on
 * all of them, resting where the scene's own card says. `registerScene`
 * (scene.ts) appends them to a scene's `settings`, so a shared one is stored
 * per scene, saved in looks and share codes, sent to the pop-out and a TV,
 * glided and reset by the code that already does it for the scene's own. The
 * body never sees them: whoever draws the finished picture reads them
 * (compositor.ts). The panel shows them in the Master card, the Whole picture
 * sliders folded away there, and the filter's in the Filter card, not with the
 * scene's own rows.
 */

export const FINISH_KEY = "finish";

/** The house finish's amount (pictureStage.ts has what it does). `rest` is the
 *  scene's own default, `SceneCard.finish`; 0 leaves the picture untouched. */
function finishSetting(rest: number): SceneSetting {
  return {
    key: FINISH_KEY,
    label: "Finish",
    description: "A soft glow round the bright parts, a fine grain, darker edges and softer whites. 0 is the scene as drawn.",
    group: "Post",
    min: 0,
    max: 1,
    step: 0.05,
    default: rest,
    masterScale: false,
    random: false,
    shared: true,
  };
}

/** The Whole picture sliders (wholePictureStage.ts), in the order they work on
 *  the picture. Each rests where it changes nothing. Their keys carry a prefix
 *  because some scenes have a Symmetry or a Twist of their own. */
const wholeSetting = (key: string, label: string, description: string, range: Pick<SceneSetting, "min" | "max" | "default" | "random"> & { step?: number }): SceneSetting => ({
  key,
  label,
  description,
  group: "Post",
  step: 0.05,
  ...range,
  hardEnds: true,
  masterScale: false,
  shared: true,
  drive: { default: { mix: "add", sources: [] } },
});

export const WHOLE_SETTINGS = {
  symmetry: wholeSetting("wholeSymmetry", "Symmetry", "Folds the picture like a mirror. 1 is left and right, 2 adds top and bottom, from 3 on a kaleidoscope with that many arms.", { min: 0, max: 8, step: 1, default: 0, random: [1, 8] }),
  tiles: wholeSetting("wholeTiles", "Tiles", "Repeats the picture side by side, every other copy mirrored so that no joins show.", { min: 1, max: 4, default: 1, random: [1.5, 3] }),
  twist: wholeSetting("wholeTwist", "Twist", "Swirls the picture round its middle. Left of 0 it turns the other way.", { min: -1, max: 1, default: 0, random: [-0.6, 0.6] }),
  trails: wholeSetting("wholeTrails", "Trails", "Light leaves a tail behind. Further right it fades more slowly.", { min: 0, max: 1, default: 0, random: [0.15, 0.6] }),
  hue: wholeSetting("wholeHue", "Hue drift", "How far the colours wander from their own and back, slowly.", { min: 0, max: 1, default: 0, random: [0.2, 1] }),
  brightness: wholeSetting("wholeBrightness", "Brightness", "Lifts the dark parts and leaves white as it is. Left of 1 the whole picture gets darker.", { min: 0, max: 2, default: 1, random: [0.8, 1.6] }),
  vignette: wholeSetting("wholeVignette", "Vignette", "Darkens the picture towards its edges.", { min: 0, max: 1, default: 0, random: [0.2, 0.7] }),
} as const;
export type WholeName = keyof typeof WHOLE_SETTINGS;

const WHOLE_KEYS: ReadonlySet<string> = new Set(Object.values(WHOLE_SETTINGS).map((s) => s.key));

/** Whether a setting is one of the Whole picture sliders, which the panel folds away in the Master card. */
export const isWholeSetting = (spec: SceneSetting): boolean => spec.shared === true && WHOLE_KEYS.has(spec.key);

/** The picture filters (filterStage.ts). A look and a share code hold a
 *  filter as its place in this list: add at the end, never reorder. */
export const FILTER_NAMES = ["Blocks", "Ridges", "Shatter", "Paper cut", "Print dots", "Neon edges", "LED wall", "Old TV"] as const;
export type FilterName = (typeof FILTER_NAMES)[number];

/** The panel's still of a filter, or of "None", in src/ui/filterStills/. */
export const filterFile = (name: string): string => `${name.toLowerCase().replaceAll(" ", "-")}.webp`;

/** 0 is no filter, 1 the first of FILTER_NAMES. */
export const FILTER_KEY = "filter";
export const FILTER_SIZE_KEY = "filterSize";
export const FILTER_AMOUNT_KEY = "filterAmount";
export const FILTER_PUNCH_KEY = "filterPunch";

const FILTER_SETTINGS: readonly SceneSetting[] = [
  {
    key: FILTER_KEY,
    label: "Filter",
    description: "Draws the whole scene again in another material. The scene keeps running underneath.",
    group: "Post",
    min: 0,
    max: FILTER_NAMES.length,
    step: 1,
    default: 0,
    type: "enum",
    options: ["None", ...FILTER_NAMES],
    masterScale: false,
    random: false,
    shared: true,
  },
  {
    key: FILTER_SIZE_KEY,
    label: "Size",
    description: "How big the filter's cells, sheets or lines are.",
    group: "Post",
    min: 0.4,
    max: 2.5,
    hardEnds: true,
    step: 0.05,
    default: 1,
    masterScale: false,
    random: false,
    shared: true,
  },
  {
    key: FILTER_AMOUNT_KEY,
    label: "Amount",
    description: "How much of the plain scene the filter covers. At 0 only the scene shows.",
    group: "Post",
    min: 0,
    max: 1,
    hardEnds: true,
    step: 0.05,
    default: 1,
    masterScale: false,
    random: false,
    shared: true,
  },
  {
    key: FILTER_PUNCH_KEY,
    label: "Punch",
    description: "How far a hit moves the filter. At 0 it only follows the scene.",
    group: "Post",
    min: 0,
    max: 2,
    // Any further, and the filters flash (filterStage.ts's one wave per hit).
    hardEnds: true,
    step: 0.05,
    default: 1,
    masterScale: false,
    random: false,
    shared: true,
    drive: { default: "anim.kickOnset" },
  },
];

const FILTER_KEYS: ReadonlySet<string> = new Set(FILTER_SETTINGS.map((s) => s.key));

/** Whether a setting is one of the filter's, which the panel keeps in a card of their own. */
export const isFilterSetting = (spec: SceneSetting): boolean => spec.shared === true && FILTER_KEYS.has(spec.key);

/** `specs` as the panel shows them: the filter's sliders do nothing while no
 *  filter is picked, so a jack or a desk strip must not count them then. */
export function settingsInPlay(specs: SceneSetting[], value: (spec: SceneSetting) => number): SceneSetting[] {
  const filter = specs.find((s) => s.key === FILTER_KEY && isFilterSetting(s));
  return !filter || value(filter) > 0 ? specs : specs.filter((s) => s === filter || !isFilterSetting(s));
}

export function sharedSettings(card: { finish?: number }): SceneSetting[] {
  return [finishSetting(card.finish ?? 0), ...Object.values(WHOLE_SETTINGS), ...FILTER_SETTINGS];
}
