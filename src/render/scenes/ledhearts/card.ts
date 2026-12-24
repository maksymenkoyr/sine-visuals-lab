// LED Hearts' card: what every page needs before the scene's code loads (src/render/lazyScene.ts).
import type { Scene, SceneCard } from "../../scene.ts";
import type { SceneSetting } from "../../sceneSettings.ts";

// This scene's gallery section and the day it was added (scenes/sceneModules.ts).
export const gallery = { stage: "released", added: "2026-10-21" } as const;

/** The softest Blur, from the slider or a wire: past it the small hearts lose
 *  their cleft and tip and read as blobs. */
export const BLUR_MAX = 0.4;
/** Level brightness' end. Past it, from a typed value or a strong wire, the
 *  light levels off (index.ts), or the wall burns to a flat pink. */
export const LEVEL_LIGHT_MAX = 1.5;

/** Layout's options, in order: the first lets the song change it. */
export const LAYOUT_SONG = 0;

const SETTINGS: SceneSetting[] = [
  {
    key: "layout",
    label: "Layout",
    group: "Form",
    type: "enum",
    options: ["Song", "Scatter", "Rings"],
    onScreen: true,
    min: 0,
    max: 2,
    step: 1,
    default: 1,
    description: "How the hearts are arranged. Song changes it every eight bars and on a drop.",
  },
  {
    key: "hearts",
    label: "Hearts",
    group: "Form",
    min: 0.05,
    max: 0.55,
    step: 0.05,
    default: 0.2,
    description: "How many hearts fill the wall. A song moves the field between a few close by and many far off, around this.",
  },
  {
    key: "zoom",
    label: "Zoom speed",
    group: "Motion",
    min: 0,
    max: 1.5,
    step: 0.05,
    default: 1,
    description: "How fast the hearts fly out from the centre when the music is quiet.",
  },
  {
    key: "levelRush",
    label: "Level rush",
    group: "Motion",
    min: 0,
    max: 1.5,
    step: 0.05,
    default: 0.6,
    advanced: true,
    description: "How much faster the hearts fly as the music gets louder.",
    drive: { default: "anim.energy" },
  },
  {
    key: "push",
    label: "Kick",
    group: "Motion",
    min: 0,
    max: 2,
    step: 0.05,
    default: 1,
    description:
      "How hard each kick throws the hearts outward, makes the near ones beat and sends a ring of light out.",
    drive: { default: "anim.kickOnset", hit: { reactionLabel: "kick" } },
  },
  {
    key: "turning",
    label: "Spin",
    group: "Motion",
    min: 0,
    max: 2,
    step: 0.05,
    default: 1,
    description: "How many hearts turn and how far the rest rock, and how hard each hit swings them.",
    drive: { default: "anim.chordOnset", hit: { reactionLabel: "spin" } },
  },
  {
    key: "wave",
    label: "Drop wave",
    group: "Motion",
    min: 0,
    max: 2,
    step: 0.05,
    default: 1.4,
    description: "How bright the wave of light is that runs out from the centre on a drop.",
    drive: { default: "anim.dropOnset", hit: { reactionLabel: "wave" } },
  },
  {
    key: "levelLight",
    label: "Level brightness",
    group: "Look",
    min: 0,
    max: LEVEL_LIGHT_MAX,
    step: 0.05,
    default: 1,
    description: "How much brighter the LEDs burn as the music gets louder. 0 keeps them dim and steady.",
    drive: { default: "anim.energy" },
  },
  {
    key: "ledRows",
    label: "LED rows",
    group: "Look",
    min: 30,
    max: 116,
    step: 2,
    default: 108,
    description: "How many rows of LEDs fill the height. Fewer rows, bigger dots.",
  },
  {
    key: "haze",
    label: "LED glow",
    group: "Look",
    min: 0,
    max: 2,
    step: 0.05,
    default: 1,
    advanced: true,
    description: "How much of the light spills from the LEDs into the gaps between them. 0 is bare dots.",
  },
  {
    key: "blur",
    label: "Blur",
    group: "Look",
    min: 0,
    max: BLUR_MAX,
    step: 0.01,
    default: 0.05,
    description: "How far out of focus the near hearts are, and how soft the glow is. A wire pushes it softer from here.",
    drive: { default: { mix: "add", sources: [] } },
  },
  {
    key: "hue",
    label: "Hue",
    group: "Look",
    min: -180,
    max: 180,
    step: 1,
    default: 0,
    description: "Turns every colour around the colour wheel. 0 is magenta.",
  },
];

export const card: SceneCard = {
  id: "ledhearts",
  name: "LED Hearts",
  line: "Hearts of light that fly out at you",
  energy: 0.9,
  settings: SETTINGS,
};

export const loadBody = (): Promise<Scene> => import("./index.ts").then((m) => m.ledheartsScene);
