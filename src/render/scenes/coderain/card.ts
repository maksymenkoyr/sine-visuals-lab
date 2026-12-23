// Code Rain's card: what every page needs before the scene's code loads (src/render/lazyScene.ts).
import type { Scene, SceneCard } from "../../scene.ts";
import type { SceneSetting } from "../../sceneSettings.ts";

// This scene's gallery section and the day it was added (scenes/sceneModules.ts).
export const gallery = { stage: "development", added: "2026-10-05" } as const;

export const SETTINGS: SceneSetting[] = [
  // Form
  {
    key: "density",
    label: "Density",
    description: "How many columns fill the space — right is a thicker downpour",
    group: "Form",
    min: 0.1,
    max: 1,
    step: 0.05,
    default: 0.32,
  },
  {
    key: "glyphSize",
    label: "Glyph size",
    description: "How big the glyphs are",
    group: "Form",
    min: 0.5,
    max: 2,
    step: 0.05,
    default: 1,
  },
  {
    key: "trail",
    label: "Trail length",
    description: "How many glyphs stay lit behind each falling head",
    group: "Form",
    min: 0.3,
    max: 2.5,
    step: 0.05,
    default: 1,
  },
  {
    key: "figure",
    label: "Figure",
    description: "How bright the dancer made of glyphs is — 0 hides it",
    group: "Form",
    min: 0,
    max: 1.5,
    step: 0.05,
    default: 0.8,
  },
  // Motion
  {
    key: "fall",
    label: "Fall speed",
    description: "How fast the heads fall down the columns",
    group: "Motion",
    min: 0.1,
    max: 2.5,
    step: 0.05,
    default: 1,
  },
  {
    key: "rush",
    label: "Rush",
    description: "How much the music speeds the rain up when it's loud and slows it when it's quiet",
    group: "Motion",
    min: 0,
    max: 1,
    step: 0.05,
    default: 0.5,
    drive: { default: "anim.energy" },
  },
  {
    key: "downpour",
    label: "Downpour",
    description: "How many columns a hit starts a fresh, bright head in, from the top of the view",
    group: "Motion",
    min: 0,
    max: 1,
    step: 0.05,
    default: 0.5,
    drive: { default: "anim.kickOnset", hit: { reactionLabel: "downpour" } },
  },
  {
    key: "flicker",
    label: "Flicker",
    description: "How often the glyphs change into other glyphs",
    group: "Motion",
    min: 0,
    max: 3,
    step: 0.05,
    default: 1,
  },
  // Look
  {
    key: "brightness",
    label: "Brightness",
    description: "How bright the rain is",
    group: "Look",
    min: 0.3,
    max: 2,
    step: 0.05,
    default: 1,
  },
  {
    key: "hitGlow",
    label: "Hit glow",
    description: "How much the falling heads flare on a hit",
    group: "Look",
    min: 0,
    max: 1,
    step: 0.05,
    default: 0.5,
    drive: { default: "anim.kickOnset" },
  },
  {
    key: "colour",
    label: "Colour",
    description: "Green like the film, or the room's palette",
    group: "Look",
    type: "enum",
    options: ["Green", "Palette"],
    min: 0,
    max: 1,
    step: 1,
    default: 0,
  },
];

export const card: SceneCard = {
  id: "coderain",
  name: "Code Rain",
  energy: 0.25,
  settings: SETTINGS,
  freeLook: true,
};

export const loadBody = (): Promise<Scene> => import("./index.ts").then((m) => m.codeRainScene);
