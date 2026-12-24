// Plasma's card: what every page needs before the scene's code loads (src/render/lazyScene.ts).
import type { Scene, SceneCard } from "../scene.ts";
import type { SceneSetting } from "../sceneSettings.ts";

// This scene's gallery section and the day it was added (scenes/sceneModules.ts).
export const gallery = { stage: "released", added: "2026-11-07" } as const;

const SETTINGS: SceneSetting[] = [
  {
    key: "scale",
    label: "Size",
    description: "How big the plasma's shapes are — further right shows fewer, larger ones.",
    group: "Form",
    min: 0.7,
    max: 1.8,
    step: 0.05,
    default: 1.3,
    auto: { density: -0.2 },
  },
  {
    key: "folds",
    label: "Folds",
    description: "How hard the plasma is folded — smooth marbling at the left, tight streaky folds at the right.",
    group: "Form",
    min: 0,
    max: 1.6,
    step: 0.05,
    default: 0.8,
    auto: { dynamics: 0.2 },
  },
  {
    key: "lines",
    label: "Lines",
    description: "How much glowing outline runs through the plasma: none at the left, dense at the right.",
    group: "Form",
    min: 0,
    max: 1.5,
    step: 0.05,
    default: 1,
    auto: { density: 0.25, brightness: 0.1 },
  },
  {
    key: "churn",
    label: "Churn",
    description: "How fast the plasma reshapes itself, even with no music.",
    group: "Motion",
    min: 0,
    max: 3,
    step: 0.05,
    default: 1,
    auto: { tempo: 0.3, pulse: 0.15 },
  },
  {
    key: "rush",
    label: "Rush",
    description: "How much louder music speeds the plasma up and sets more of it alight.",
    group: "Motion",
    min: 0,
    max: 2,
    step: 0.05,
    default: 0.8,
    auto: { loudness: 0.25, dynamics: 0.15 },
    drive: { default: "anim.energy" },
  },
  {
    key: "swell",
    label: "Swell",
    description: "How much the bass deepens the folds.",
    group: "Motion",
    min: 0,
    max: 2,
    step: 0.05,
    default: 0.6,
    auto: { pulse: 0.25, dynamics: 0.15 },
    drive: { default: "anim.low" },
  },
  {
    key: "sweep",
    label: "Sweep",
    description: "How strongly a kick runs through the glowing lines, from the hot cores outward.",
    group: "Motion",
    min: 0,
    max: 2,
    step: 0.05,
    default: 1,
    auto: { attack: 0.3, pulse: 0.15 },
    drive: { default: "anim.kickOnset", hit: { reactionLabel: "sweep" } },
  },
  {
    key: "flash",
    label: "Flash",
    description: "How hard a hit flashes the glowing lines.",
    group: "Look",
    min: 0,
    max: 2,
    step: 0.05,
    default: 0.8,
    auto: { attack: 0.3 },
    drive: { default: "feature.onset", hit: { reactionLabel: "flash" } },
  },
  {
    key: "colors",
    label: "Colour",
    description: "Crimson burns from violet blue through red to nearly white; Room takes the room palette.",
    group: "Look",
    min: 0,
    max: 1,
    step: 1,
    default: 0,
    type: "enum",
    // A taste pick, so no auto table and no drive.
    options: ["Crimson", "Room"],
  },
];

export const card: SceneCard = {
  id: "plasma",
  name: "Plasma",
  energy: 0.5,
  settings: SETTINGS,
  finish: 0.8,
};

export const loadBody = (): Promise<Scene> => import("./plasma.ts").then((m) => m.plasmaScene);
