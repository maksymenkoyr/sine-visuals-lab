// Ambience's card: what every page needs before the scene's code loads (src/render/lazyScene.ts).
import type { Scene, SceneCard } from "../scene.ts";
import type { SceneSetting } from "../sceneSettings.ts";

// This scene's gallery section and the day it was added (scenes/sceneModules.ts).
export const gallery = { stage: "released", added: "2026-09-04" } as const;

// Every table below reproduces its plain `default` when all dials sit at
// NEUTRAL (musicProfile.ts) — nothing is hand-biased. `pulse` is kept small:
// it floors near 0.9 on any locked-tempo track (see the Fog pulse comment in
// caustics.ts), so a large pulse weight is a constant offset in disguise.
export const SETTINGS: SceneSetting[] = [
  {
    key: "sheetDensity",
    label: "Sheet density",
    description: "How many rows and columns of dots the sheet is made of",
    group: "Form",
    min: 1.5,
    max: 5,
    step: 0.5,
    default: 4,
    advanced: true,
  },
  {
    key: "waveHeight",
    label: "Wave height",
    description: "How high the sheet's waves roll; they rise with the loudness of the music",
    group: "Motion",
    min: 0,
    max: 2,
    step: 0.1,
    default: 1,
    // Dynamic material rolls harder; bright mixes stay a little calmer.
    auto: { dynamics: 0.45, brightness: -0.225 },
    drive: { default: "anim.energy" },
  },
  {
    key: "waveSpeed",
    label: "Wave speed",
    description: "How fast the waves travel across the sheet",
    group: "Motion",
    min: 0,
    max: 4,
    step: 0.2,
    default: 0.8,
    // Faster tracks get faster ripples.
    auto: { tempo: 0.19 },
  },
  {
    key: "kickRing",
    label: "Kick ring",
    description: "How strongly a kick sends a ring of light and lift out across the sheet",
    group: "Motion",
    min: 0,
    // Above this the ring flashes more than three times a second on a fast song.
    max: 1.7,
    step: 0.1,
    default: 1,
    // Punchy, transient-heavy material gets brighter rings.
    auto: { attack: 0.35, pulse: 0.24 },
    // A drop's three rings come whatever this is wired to.
    drive: { default: "anim.kickOnset", hit: { reactionLabel: "ring" } },
  },
  {
    key: "dotSize",
    label: "Dot size",
    description: "How large the dots are against the gaps between them",
    group: "Look",
    min: 0.5,
    max: 2,
    step: 0.1,
    default: 1.2,
    // Bright, sharp-attack material reads well with bolder discs.
    auto: { brightness: 0.37, attack: 0.28 },
  },
  {
    key: "glow",
    label: "Glow",
    description: "How wide and strong the soft light around the crests and the kick ring is",
    group: "Look",
    min: 0,
    max: 2,
    step: 0.1,
    default: 1,
  },
  {
    key: "fog",
    label: "Fog",
    description: "How quickly the far rows dim into the ground",
    group: "Look",
    min: 0.5,
    max: 2.5,
    step: 0.1,
    default: 1.2,
    advanced: true,
  },
  {
    key: "cameraRange",
    label: "Camera movement",
    description: "How far and how often the view moves away from its resting place; 0 holds it still",
    group: "Camera",
    min: 0,
    max: 1,
    step: 0.1,
    default: 0.4,
    auto: { tempo: 0.2 },
  },
  {
    key: "flip",
    label: "Flip",
    description: "How often the sheet turns right over; 0 never, 1 at every new view",
    group: "Camera",
    min: 0,
    max: 1,
    step: 0.1,
    default: 0.4,
    auto: { dynamics: 0.2 },
  },
  {
    key: "transitions",
    label: "Transitions",
    description:
      "How often the sheet folds into a line, a tube, a cube or a shape turning through the fourth dimension, and comes back; 0 stays on the sheet",
    group: "Camera",
    min: 0,
    max: 1,
    step: 0.1,
    default: 0.4,
    auto: { dynamics: 0.2 },
  },
];

export const card: SceneCard = {
  id: "ambience",
  name: "Ambience",
  energy: 0.85,
  finish: 0.2,
  settings: SETTINGS,
};

export const loadBody = (): Promise<Scene> => import("./ambience.ts").then((m) => m.ambienceScene);
