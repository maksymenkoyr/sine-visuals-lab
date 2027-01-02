// Code Rain's card: what every page needs before the scene's code loads (src/render/lazyScene.ts).
import type { Scene, SceneCard } from "../../scene.ts";
import type { SceneSetting } from "../../sceneSettings.ts";

// This scene's gallery section and the day it was added (scenes/sceneModules.ts).
export const gallery = { stage: "released", added: "2026-10-05" } as const;

export const SETTINGS: SceneSetting[] = [
  // Form
  {
    key: "density",
    label: "Density",
    description: "How many columns of rain fall",
    group: "Form",
    min: 0.15,
    max: 0.9,
    step: 0.05,
    default: 0.4,
  },
  {
    key: "glyphSize",
    label: "Glyph size",
    description: "How big the glyphs are",
    group: "Form",
    min: 0.7,
    max: 2.5,
    step: 0.1,
    default: 1.4,
  },
  {
    key: "trail",
    label: "Trail length",
    description: "How many glyphs stay lit behind each falling head",
    group: "Form",
    min: 0.4,
    max: 2.5,
    step: 0.1,
    default: 1.3,
  },
  {
    key: "figure",
    label: "Dancer",
    description: "How bright the dancer made of glyphs is. 0 hides it and closes the rain",
    group: "Form",
    min: 0,
    max: 2,
    step: 0.1,
    default: 1.2,
  },
  // Motion
  {
    key: "fall",
    label: "Fall speed",
    description: "How fast the heads fall down the columns",
    group: "Motion",
    min: 0.2,
    max: 2,
    step: 0.1,
    default: 1,
  },
  {
    key: "rush",
    label: "Rush",
    description: "How much loud music makes the rain faster and thicker, and quiet music slower and thinner",
    group: "Motion",
    min: 0,
    max: 1,
    step: 0.05,
    default: 0.5,
    drive: { default: "anim.energy" },
  },
  {
    key: "downpour",
    label: "Kick wave",
    description: "How strongly a kick sends a bright wave down the rain and over the dancer",
    group: "Motion",
    min: 0,
    max: 1,
    step: 0.05,
    default: 0.6,
    drive: { default: "anim.kickOnset", hit: { reactionLabel: "kick wave" } },
  },
  // Look
  {
    key: "brightness",
    label: "Brightness",
    description: "How bright the rain and the dancer are",
    group: "Look",
    min: 0.5,
    max: 2,
    step: 0.1,
    default: 1.2,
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
  energy: 0.85,
  settings: SETTINGS,
  freeLook: true,
  finish: 0.3,
};

export const loadBody = (): Promise<Scene> => import("./index.ts").then((m) => m.codeRainScene);
