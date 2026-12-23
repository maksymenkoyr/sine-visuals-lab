import type { SceneSetting } from "./sceneSettings.ts";

/**
 * Settings that every scene has without declaring them: the same slider on
 * all of them, resting where the scene's own card says. `registerScene`
 * (scene.ts) appends them to a scene's `settings`, so a shared one is stored
 * per scene, saved in looks and share codes, sent to the pop-out and a TV,
 * glided and reset by the code that already does it for the scene's own. The
 * body never sees them: whoever draws the finished picture reads them
 * (compositor.ts). The panel shows them in the Master card and the filter's in
 * the Filter card, not with the scene's own rows.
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
    shared: true,
  };
}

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
  return [finishSetting(card.finish ?? 0), ...FILTER_SETTINGS];
}
