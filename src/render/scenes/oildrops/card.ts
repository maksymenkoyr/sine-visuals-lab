// Oil Drops' card: what every page needs before the scene's code loads (src/render/lazyScene.ts).
import type { Scene, SceneCard } from "../../scene.ts";
import type { SceneSetting } from "../../sceneSettings.ts";

// This scene's gallery section and the day it was added (scenes/sceneModules.ts).
export const gallery = { stage: "released", added: "2026-11-10" } as const;

/** The `paint` setting's options, in value order: which drop and paint
 *  colours the scene mixes (drops.ts's FAMILY_MIX picks the drop families
 *  per option). The last takes its colours from the room palette. */
export const PAINTS: readonly string[] = ["Red on blue", "Candy on navy", "Room"];
export const PAINT_ROOM = 2;

// Every table below reproduces its plain `default` when all dials sit at
// NEUTRAL (musicProfile.ts) — nothing is hand-biased.
const SETTINGS: SceneSetting[] = [
  {
    key: "drops",
    label: "Drops",
    description: "How many drops float on the paint.",
    group: "Form",
    min: 0.35,
    max: 1,
    step: 0.05,
    default: 0.5,
    auto: { density: 0.25 },
  },
  {
    key: "size",
    label: "Size",
    description: "How big the drops are, from beads to pools.",
    group: "Form",
    min: 0.6,
    max: 1.6,
    step: 0.05,
    default: 1.25,
    auto: { density: -0.2 },
  },
  {
    key: "pour",
    label: "Pour",
    description: "How many new drops a drop in the music pours onto the paint, pushing the others aside.",
    group: "Form",
    min: 0,
    max: 2,
    step: 0.05,
    default: 1,
    advanced: true,
    auto: { dynamics: 0.3 },
    drive: { default: "anim.dropOnset", hit: { reactionLabel: "pour" } },
  },
  {
    key: "drift",
    label: "Drift",
    description: "How fast the paint and its drops slide and turn; louder music speeds them up.",
    group: "Motion",
    min: 0,
    max: 0.8,
    step: 0.05,
    default: 0.3,
    auto: { tempo: 0.2, loudness: 0.2 },
    drive: { default: "anim.energy" },
  },
  {
    key: "shove",
    label: "Shove",
    description: "How hard a kick pushes the drops apart and sends a ring through the paint.",
    group: "Motion",
    min: 0,
    max: 2,
    step: 0.05,
    default: 1,
    auto: { attack: 0.3 },
    drive: { default: "anim.kickOnset", hit: { reactionLabel: "shove" } },
  },
  {
    key: "paint",
    label: "Colour",
    description: "Red on blue and Candy on navy are the paint's own colours; Room takes the room palette.",
    group: "Look",
    type: "enum",
    options: PAINTS,
    min: 0,
    max: PAINTS.length - 1,
    step: 1,
    default: 0,
  },
  {
    key: "glitter",
    label: "Glitter",
    description: "How brightly the flakes in the paint flash, and how much the treble sets them off.",
    group: "Look",
    min: 0,
    max: 1.4,
    step: 0.05,
    default: 0.5,
    auto: { brightness: 0.3 },
    drive: { default: "anim.high" },
  },
  {
    key: "gloss",
    label: "Gloss",
    description: "How strongly the light from the upper left shades each drop: its lit side, highlight and shadow.",
    group: "Look",
    min: 0.25,
    max: 1.5,
    step: 0.05,
    default: 1,
    auto: { brightness: 0.15 },
  },
];

export const card: SceneCard = {
  id: "oildrops",
  name: "Oil Drops",
  line: "Glossy drops on glitter paint. Every kick drum makes them jump.",
  energy: 0.35,
  finish: 0.2,
  settings: SETTINGS,
};

export const loadBody = (): Promise<Scene> => import("./index.ts").then((m) => m.oilDropsScene);
