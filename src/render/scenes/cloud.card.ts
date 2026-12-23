// Cosmic Cloud's card: what every page needs before the scene's code loads (src/render/lazyScene.ts).
import type { Scene, SceneCard } from "../scene.ts";
import type { SceneSetting } from "../sceneSettings.ts";

// This scene's gallery section and the day it was added (scenes/sceneModules.ts).
export const gallery = { stage: "development", added: "2026-10-21" } as const;

const SETTINGS: SceneSetting[] = [
  {
    key: "scale",
    label: "Cloud size",
    description: "How big the cloud's blobs are — bigger shows fewer, softer shapes.",
    group: "Form",
    min: 0.4,
    max: 2.5,
    step: 0.05,
    default: 1,
    auto: { density: -0.2 },
  },
  {
    key: "warp",
    label: "Curl",
    description: "How hard the cloud is twisted — calm puffs at the left, tangled smoke at the right.",
    group: "Form",
    min: 0,
    max: 2,
    step: 0.05,
    default: 1,
    auto: { dynamics: 0.2, brightness: 0.15 },
  },
  {
    key: "filaments",
    label: "Filaments",
    description: "How many fine curling threads run through the cloud's edges.",
    group: "Form",
    min: 0,
    max: 2,
    step: 0.05,
    default: 1,
    auto: { brightness: 0.3 },
  },
  {
    key: "churn",
    label: "Churn",
    description: "How fast the cloud reshapes itself, even with no music.",
    group: "Motion",
    min: 0,
    max: 3,
    step: 0.05,
    default: 1,
    auto: { tempo: 0.3, pulse: 0.15 },
  },
  {
    key: "surge",
    label: "Surge",
    description: "How much the music speeds the churn up.",
    group: "Motion",
    min: 0,
    max: 3,
    step: 0.05,
    default: 1,
    auto: { loudness: 0.2 },
    drive: { default: "anim.energy" },
  },
  {
    key: "light",
    label: "Brightness",
    description: "How bright the whole cloud is.",
    group: "Look",
    min: 0.3,
    max: 1.6,
    step: 0.05,
    default: 1,
  },
  {
    key: "glow",
    label: "Glow",
    description: "How much each hit lights the whole cloud up before it dims again.",
    group: "Look",
    min: 0,
    max: 2,
    step: 0.05,
    default: 1,
    auto: { loudness: 0.2 },
    // A pulse, not the bass level: a held level kept the whole picture
    // lifted for an entire song, which read as "brighter", not "reacting".
    drive: { default: "anim.kickOnset" },
  },
  {
    key: "flare",
    label: "Flare",
    description: "How bright the threads flash on a hit before they fade.",
    group: "Look",
    min: 0,
    max: 2,
    step: 0.05,
    default: 0.8,
    auto: { attack: 0.3 },
    drive: { default: "feature.onset", hit: { reactionLabel: "flare" } },
  },
  {
    key: "colours",
    label: "Colours",
    description: "How far the cloud pulls toward the app's own palette instead of the measured blue.",
    group: "Look",
    min: 0,
    max: 1,
    step: 0.05,
    default: 0,
  },
];

export const card: SceneCard = {
  id: "cloud",
  name: "Cosmic Cloud",
  energy: 0.45,
  settings: SETTINGS,
};

export const loadBody = (): Promise<Scene> => import("./cloud.ts").then((m) => m.cloudScene);
