// Tangle's card: what every page needs before the scene's code loads (src/render/lazyScene.ts).
import type { Scene, SceneCard } from "../../scene.ts";
import type { SceneSetting } from "../../sceneSettings.ts";

// This scene's gallery section and the day it was added (scenes/sceneModules.ts).
export const gallery = { stage: "released", added: "2026-10-05" } as const;

export const SETTINGS: SceneSetting[] = [
  // Form
  {
    key: "detail",
    label: "Detail",
    description: "How many folds the sphere has: left makes a few long threads, right many short ones",
    group: "Form",
    min: 1,
    max: 16,
    step: 1,
    default: 14,
    masterScale: false,
  },
  {
    key: "pull",
    label: "Pull",
    description: "How hard the threads are pulled together: left keeps a round, crinkled ball, right makes straight, taut lines",
    group: "Form",
    min: 0,
    max: 1.5,
    step: 0.05,
    default: 0.65,
  },
  // Motion
  {
    key: "inflate",
    label: "Re-inflate",
    description: "How far a kick throws the threads back out toward the round ball before they fold up again",
    group: "Motion",
    min: 0,
    max: 0.5,
    step: 0.025,
    default: 0.15,
    // Kick hits, not every onset: a DJ track fires onsets several times a
    // beat, and the lines would never get to fold (swarm measured the same).
    drive: { default: "anim.kickOnset", hit: { reactionLabel: "inflate" } },
  },
  {
    key: "reset",
    label: "Reset on drop",
    description: "How much of the round ball a drop brings back, with new colours and a shell thrown outward; 0 ignores drops",
    group: "Motion",
    advanced: true,
    min: 0,
    max: 1,
    step: 0.05,
    default: 1,
    drive: { default: "anim.dropOnset", hit: { reactionLabel: "reset" } },
  },
  {
    key: "drift",
    label: "Drift",
    description: "How fast the threads slide into new shapes, faster when the mids are loud",
    group: "Motion",
    min: 0,
    max: 2,
    step: 0.05,
    default: 1,
    drive: { default: "anim.mid" },
  },
  // Look
  {
    key: "colour",
    label: "Colour",
    description: "How much colour the near and far threads take; 0 is white light",
    group: "Look",
    min: 0,
    max: 1,
    step: 0.05,
    default: 0.8,
  },
  {
    key: "outer",
    label: "Outer tangle",
    description: "How bright the large, dim tangle behind the ball is",
    group: "Look",
    min: 0,
    max: 1,
    step: 0.05,
    default: 0.6,
  },
  {
    key: "lines",
    label: "Lines",
    description: "How bright the threads are",
    group: "Look",
    advanced: true,
    min: 0.6,
    max: 3,
    step: 0.1,
    default: 1.5,
  },
  {
    key: "glow",
    label: "Glow",
    description: "How far light spreads round the threads and the bright knots",
    group: "Look",
    min: 0,
    max: 4,
    step: 0.05,
    default: 1,
  },
  // Camera
  {
    key: "spin",
    label: "Spin",
    description: "How fast the ball turns; left of the middle turns it the other way",
    group: "Camera",
    min: -1,
    max: 1,
    step: 0.05,
    default: 0.25,
  },
  {
    key: "size",
    label: "Size",
    description: "How large the ball is on screen",
    group: "Camera",
    min: 0.7,
    max: 1.3,
    step: 0.05,
    default: 0.9,
  },
];

export const card: SceneCard = {
  id: "tangle",
  name: "Tangle",
  energy: 0.25,
  settings: SETTINGS,
};

export const loadBody = (): Promise<Scene> => import("./index.ts").then((m) => m.tangleScene);
