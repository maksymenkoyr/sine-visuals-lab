// Liquid Chrome's card: what every page needs before the scene's code loads (src/render/lazyScene.ts).
import type { Scene, SceneCard } from "../scene.ts";
import type { SceneSetting } from "../sceneSettings.ts";

// This scene's gallery section and the day it was added (scenes/sceneModules.ts).
export const gallery = { stage: "released", added: "2026-10-21" } as const;

const SETTINGS: SceneSetting[] = [
  {
    key: "zoom",
    label: "Eddies",
    description: "How many eddies fit on screen, from a few large ones to many small ones.",
    group: "Form",
    min: 0.1,
    max: 0.6,
    step: 0.05,
    default: 0.25,
  },
  {
    key: "lines",
    label: "Lines",
    description: "How many ribbons wrap around each eddy, from a few broad ones to many fine ones.",
    group: "Form",
    min: 3,
    max: 10,
    step: 0.5,
    default: 8,
    auto: { density: 0.3, brightness: 0.15 },
  },
  {
    key: "spread",
    label: "Split",
    description: "How far the scene travels from one big dome: to two domes apart and to broad ribbons, a new layout every few bars.",
    group: "Form",
    min: 0,
    max: 1,
    step: 0.05,
    default: 0.8,
    drive: { default: "anim.sectionIntensity" },
  },
  {
    key: "flow",
    label: "Flow",
    description: "How fast the liquid moves. Louder music speeds it up and lifts the light.",
    group: "Motion",
    min: 0,
    max: 1,
    step: 0.05,
    default: 0.4,
    auto: { tempo: 0.3, pulse: 0.15 },
    drive: { default: "anim.energy" },
  },
  {
    key: "swirl",
    label: "Swirl",
    description: "How far the bass winds the ribbons around the dome and heaves the surface.",
    group: "Motion",
    min: 0,
    max: 1.2,
    step: 0.05,
    default: 0.4,
    auto: { pulse: 0.25, dynamics: 0.15 },
    drive: { default: "anim.low" },
  },
  {
    key: "shine",
    label: "Hit ripple",
    description: "How hard a kick lights up the metal and sends a ripple out from the dome.",
    group: "Motion",
    min: 0,
    max: 1.5,
    step: 0.05,
    default: 0.8,
    auto: { attack: 0.3, pulse: 0.15 },
    drive: { default: "anim.kickOnset", hit: { reactionLabel: "ripple" } },
  },
  {
    key: "gloss",
    label: "Gloss",
    description: "How sharp the reflections are, from satin to mirror.",
    group: "Look",
    min: 0,
    max: 1,
    step: 0.05,
    default: 0.7,
    auto: { brightness: 0.2 },
  },
  {
    key: "colors",
    label: "Colour",
    description: "The tint of the reflections: green and cyan, the room's palette, or plain silver.",
    group: "Look",
    min: 0,
    max: 2,
    step: 1,
    default: 0,
    type: "enum",
    // A taste pick, so no auto table and no drive.
    options: ["Green", "Room", "Silver"],
  },
];

export const card: SceneCard = {
  id: "chrome",
  name: "Liquid Chrome",
  energy: 0.4,
  settings: SETTINGS,
  finish: 0.5,
};

export const loadBody = (): Promise<Scene> => import("./chrome.ts").then((m) => m.chromeScene);
