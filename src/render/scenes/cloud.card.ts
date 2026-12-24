// Cosmic Cloud's card: what every page needs before the scene's code loads (src/render/lazyScene.ts).
import type { Scene, SceneCard } from "../scene.ts";
import type { SceneSetting } from "../sceneSettings.ts";

// This scene's gallery section and the day it was added (scenes/sceneModules.ts).
export const gallery = { stage: "released", added: "2026-10-21" } as const;

const SETTINGS: SceneSetting[] = [
  {
    key: "scale",
    label: "Cloud size",
    description: "How big the cloud's blobs are — bigger shows fewer, softer shapes.",
    group: "Form",
    min: 0.6,
    max: 3,
    step: 0.05,
    default: 1.4,
    auto: { density: -0.25 },
  },
  {
    key: "warp",
    label: "Curl",
    description: "How hard the cloud is twisted — calm puffs at the left, tangled smoke at the right.",
    group: "Form",
    min: 0,
    max: 3,
    step: 0.1,
    default: 1,
    auto: { dynamics: 0.13, brightness: 0.1 },
  },
  {
    key: "filaments",
    label: "Filaments",
    description: "How many fine curling threads run through the cloud's edges.",
    group: "Form",
    min: 0,
    max: 2,
    step: 0.05,
    default: 0.8,
    auto: { brightness: 0.3 },
  },
  {
    key: "churn",
    label: "Churn",
    description: "How fast the cloud reshapes itself, even with no music.",
    group: "Motion",
    min: 0,
    max: 2.5,
    step: 0.05,
    default: 0.8,
    auto: { tempo: 0.276, pulse: 0.138 },
  },
  {
    key: "surge",
    label: "Surge",
    description: "How much loud music speeds the churn and lights the cloud's heart.",
    group: "Motion",
    min: 0,
    max: 2.5,
    step: 0.05,
    default: 1,
    auto: { loudness: 0.24 },
    drive: { default: "anim.energy" },
  },
  {
    key: "light",
    label: "Brightness",
    description: "How bright the whole cloud is.",
    group: "Look",
    min: 0.5,
    max: 1.4,
    step: 0.05,
    default: 1,
  },
  {
    key: "wave",
    label: "Light wave",
    description: "How strongly each hit sends light out from the bright heart through the threads.",
    group: "Look",
    min: 0,
    max: 2,
    step: 0.05,
    default: 1,
    auto: { loudness: 0.2 },
    // A hit, not the bass level: a held level kept the whole picture
    // lifted for an entire song, which read as "brighter", not "reacting".
    drive: { default: "anim.kickOnset", hit: { reactionLabel: "light wave" } },
  },
  {
    key: "colours",
    label: "Colours",
    description: "How far the cloud pulls toward the app's own palette instead of its own blue.",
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
  finish: 0.3,
};

export const loadBody = (): Promise<Scene> => import("./cloud.ts").then((m) => m.cloudScene);
