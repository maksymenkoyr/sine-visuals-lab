// Coil's card: what every page needs before the scene's code loads (src/render/lazyScene.ts).
import type { Scene, SceneCard } from "../../scene.ts";
import type { SceneSetting } from "../../sceneSettings.ts";

// This scene's gallery section and the day it was added (scenes/sceneModules.ts).
export const gallery = { stage: "released", added: "2026-10-02" } as const;

export const SETTINGS: SceneSetting[] = [
  // Form
  {
    key: "twist",
    label: "Twist",
    description: "How tightly the bands wind into a spiral. 0 leaves plain nested outlines",
    group: "Form",
    min: 0,
    max: 1.5,
    step: 0.05,
    default: 1,
  },
  {
    key: "stripes",
    label: "Stripes",
    description: "How many bands fit in the coil. Left is few and wide, right is many and thin",
    group: "Form",
    min: 0.25,
    max: 1.25,
    step: 0.05,
    default: 0.6,
  },
  // Motion
  {
    key: "flow",
    label: "Flow",
    description: "How fast the music streams the bands outward from the centre, like toothpaste being squeezed",
    group: "Motion",
    min: 0,
    max: 1,
    step: 0.05,
    default: 0.5,
    drive: { default: "anim.low" },
  },
  {
    key: "push",
    label: "Push",
    description: "How hard a kick swells the coil, shoves the bands outward and sends a shine across them",
    group: "Motion",
    min: 0,
    max: 1,
    step: 0.05,
    default: 0.6,
    drive: { default: "anim.kickOnset", hit: { reactionLabel: "push" } },
  },
  {
    key: "breathe",
    label: "Breathe",
    description: "How far the coil falls back every two bars before it grows again. 0 keeps it full size",
    group: "Motion",
    min: 0,
    max: 1,
    step: 0.05,
    default: 0.6,
    drive: { default: { source: "beat", grid: 5 }, hit: { reactionLabel: "breathe" } },
  },
  {
    key: "resets",
    label: "New shape",
    description: "How often the coil shrinks and grows back as a new shape. Each step doubles it, 0 keeps one shape",
    group: "Motion",
    min: 0,
    max: 3,
    step: 1,
    default: 2,
    masterScale: false,
    drive: { default: { source: "beat", grid: 5 }, hit: { flatOnly: "A new shape either starts or it doesn't, so it can't be sized.", reactionLabel: "new shape" } },
  },
  // Look
  {
    key: "colours",
    label: "App palette",
    description: "Blends the red, white and blue bands into the app's own palette. 0 keeps the candy stripes",
    group: "Look",
    min: 0,
    max: 1,
    step: 0.05,
    default: 0,
  },
  // Camera
  {
    key: "spin",
    label: "Spin",
    description: "How fast the coil turns. The treble speeds it up",
    group: "Camera",
    min: 0,
    max: 2,
    step: 0.05,
    default: 1,
    drive: { default: "anim.high" },
  },
];

export const card: SceneCard = {
  id: "coil",
  name: "Coil",
  energy: 0.9,
  finish: 0.25,
  settings: SETTINGS,
};

export const loadBody = (): Promise<Scene> => import("./index.ts").then((m) => m.coilScene);
