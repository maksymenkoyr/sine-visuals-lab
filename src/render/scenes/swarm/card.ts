// Swarm's card: what every page needs before the scene's code loads (src/render/lazyScene.ts).
import type { Scene, SceneCard } from "../../scene.ts";
import type { SceneSetting } from "../../sceneSettings.ts";

// This scene's gallery section and the day it was added (scenes/sceneModules.ts).
export const gallery = { stage: "released", added: "2026-10-03" } as const;

export const SETTINGS: SceneSetting[] = [
  // Form
  {
    key: "particles",
    label: "Particles",
    description: "How many particles the net has. Untouched, it follows the quality preset.",
    group: "Form",
    min: 160,
    max: 640,
    step: 16,
    default: 400,
    masterScale: false,
  },
  {
    key: "sync",
    label: "Sync",
    description: "How much of the swarm falls into step. Left is one wide even net, right is a tight core inside a clear ring.",
    group: "Form",
    min: 0.6,
    max: 1.8,
    step: 0.05,
    default: 1.3,
  },
  {
    key: "free",
    label: "Drifters",
    description: "How many particles stay free of the core and roam the rest of the frame.",
    group: "Form",
    min: 0,
    max: 0.3,
    step: 0.02,
    default: 0.18,
  },
  // Motion
  {
    key: "gather",
    label: "Gather",
    description: "How tightly loud music pulls the net together. Quiet lets it open across the frame; 0 keeps it open.",
    group: "Motion",
    min: 0,
    max: 1.5,
    step: 0.05,
    default: 1,
    drive: { default: "anim.energy" },
  },
  {
    key: "thump",
    label: "Thump",
    description: "How much the whole swarm swells on a hit, then settles back.",
    group: "Motion",
    min: 0,
    max: 1,
    step: 0.05,
    default: 0.5,
    drive: { default: "anim.kickOnset" },
  },
  {
    key: "collapse",
    label: "Drop burst",
    description: "How far a drop throws the net apart before it falls together again. 0 ignores drops.",
    group: "Motion",
    min: 0,
    max: 1,
    step: 0.05,
    default: 0.8,
    drive: { default: "anim.dropOnset", hit: { flatOnly: "A drop either comes or it doesn't, so it can't be sized.", reactionLabel: "burst" } },
  },
  {
    key: "scatter",
    label: "Scatter",
    description: "How many particles a hit knocks out of the core. They fly out past the rim, then fall back in.",
    group: "Motion",
    min: 0,
    max: 1,
    step: 0.05,
    default: 0.25,
    // The Kick, not Any hit: a DJ track fires onsets several times a beat, and
    // that keeps the core from ever forming.
    drive: { default: "anim.kickOnset", hit: { reactionLabel: "scatter" } },
    advanced: true,
  },
  {
    key: "damping",
    label: "Damping",
    description: "How quickly the swarm's motion dies away. Left lets it swing past and back, right makes it glide.",
    group: "Motion",
    min: 0.05,
    max: 0.6,
    step: 0.05,
    default: 0.2,
    advanced: true,
  },
  // Look
  {
    key: "lines",
    label: "Lines",
    description: "How bright the connecting lines are.",
    group: "Look",
    min: 0.3,
    max: 2,
    step: 0.05,
    default: 1,
  },
  {
    key: "flash",
    label: "Beat flash",
    description: "How much the lines and dots flare on each hit.",
    group: "Look",
    min: 0,
    max: 1,
    step: 0.05,
    default: 0.6,
    // The Kick, not Any hit: a DJ track fires onsets several times a beat, and
    // the flash blurs into flicker.
    drive: { default: "anim.kickOnset" },
  },
  {
    key: "reach",
    label: "Reach",
    description: "How far apart two particles can be and still have a line between them.",
    group: "Look",
    min: 0.7,
    max: 2,
    step: 0.05,
    default: 1.3,
  },
  {
    key: "colours",
    label: "Colours",
    description: "How much colour the net takes where it is loose. 0 is all white.",
    group: "Look",
    min: 0,
    max: 1,
    step: 0.05,
    default: 1,
    advanced: true,
  },
  // Camera
  {
    key: "size",
    label: "Size",
    description: "How large the swarm is on screen.",
    group: "Camera",
    min: 0.7,
    max: 1.6,
    step: 0.05,
    default: 1.2,
  },
];

export const card: SceneCard = {
  id: "swarm",
  name: "Entropic Collapse",
  energy: 0.75,
  settings: SETTINGS,
  finish: 0.2,
};

export const loadBody = (): Promise<Scene> => import("./index.ts").then((m) => m.swarmScene);
