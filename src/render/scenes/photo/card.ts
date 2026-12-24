// Your Photo's card: what every page needs before the scene's code loads (src/render/lazyScene.ts).
import type { Scene, SceneCard } from "../../scene.ts";
import type { SceneSetting } from "../../sceneSettings.ts";

// This scene's gallery section and the day it was added (scenes/sceneModules.ts).
export const gallery = { stage: "development", added: "2026-12-23" } as const;

/** The `fit` setting's options, in value order. */
const FITS: readonly string[] = ["Auto", "Fill", "Whole"];
export const FIT_FILL = 1;
export const FIT_WHOLE = 2;

const SETTINGS: SceneSetting[] = [
  {
    key: "fit",
    label: "Fit",
    description: "Fill covers the screen and cuts off what doesn't fit. Whole shows all of the photo, in front of a soft copy of itself. Auto fills, unless that would cut off too much.",
    group: "Form",
    min: 0,
    max: FITS.length - 1,
    step: 1,
    default: 0,
    type: "enum",
    options: FITS,
  },
  {
    key: "depth",
    label: "Depth",
    description: "How far the near parts of the photo stand out from what is behind them.",
    group: "Form",
    min: 0,
    max: 1,
    step: 0.05,
    default: 0.5,
  },
  {
    key: "drift",
    label: "Drift",
    description: "How far the photo slowly comes closer and travels across the screen, with or without music.",
    group: "Motion",
    min: 0,
    max: 1,
    step: 0.05,
    default: 0.5,
  },
  {
    key: "sway",
    label: "Sway",
    description: "How far the photo turns from side to side, as if you walked past it.",
    group: "Motion",
    min: 0,
    max: 1,
    step: 0.05,
    default: 0.5,
    drive: { default: "anim.barWave" },
  },
  {
    key: "bump",
    label: "Bump",
    description: "How far a hit pushes the photo towards you, the near parts most.",
    group: "Motion",
    min: 0,
    max: 1,
    step: 0.05,
    default: 0.5,
    drive: { default: "anim.kickOnset" },
  },
  {
    key: "next",
    label: "Next photo",
    description: "Brings up the next of your photos each time its signal fires.",
    group: "Motion",
    min: 0,
    max: 1,
    step: 1,
    default: 1,
    type: "boolean",
    drive: { default: "anim.dropOnset", hit: { flatOnly: "A photo either changes or it doesn't, so it can't be sized.", reactionLabel: "new photo" } },
  },
  {
    key: "light",
    label: "Light",
    description: "How strongly the bright parts of the photo flare up with the music.",
    group: "Look",
    min: 0,
    max: 1,
    step: 0.05,
    default: 0.5,
    drive: { default: "anim.kickOnset" },
  },
  {
    key: "split",
    label: "Colour split",
    description: "How far a hit pulls the photo's colours apart, most towards the edges.",
    group: "Look",
    min: 0,
    max: 1,
    step: 0.05,
    default: 0.3,
    drive: { default: "anim.clapOnset" },
  },
  {
    key: "tint",
    label: "Palette",
    description: "How much the photo is painted in the palette's colours. At 0 it keeps its own.",
    group: "Look",
    min: 0,
    max: 1,
    step: 0.05,
    default: 0,
  },
];

export const card: SceneCard = {
  id: "photo",
  name: "Your Photo",
  energy: 0.45,
  settings: SETTINGS,
  panel: [{ widget: "photos", title: "Photos and clips" }],
};

export const loadBody = (): Promise<Scene> => import("./index.ts").then((m) => m.photoScene);
