// Echoes' card: what every page needs before the scene's code loads (src/render/lazyScene.ts).
import type { Scene, SceneCard } from "../../scene.ts";
import type { SceneSetting } from "../../sceneSettings.ts";
import type { SolidId } from "./solids.ts";

// This scene's gallery section and the day it was added (scenes/sceneModules.ts).
export const gallery = { stage: "released", added: "2026-10-05" } as const;

/** What each Shape chip draws, in chip order: a flat outline by corner
 *  count (0 is a circle), or a 3D/4D figure from solids.ts. New entries go
 *  at the end — a saved look stores the chip's index. */
export const SHAPES: readonly { name: string; corners: number; solid?: SolidId }[] = [
  { name: "Circle", corners: 0 },
  { name: "Triangle", corners: 3 },
  { name: "Square", corners: 4 },
  { name: "Pentagon", corners: 5 },
  { name: "Hexagon", corners: 6 },
  { name: "Tetrahedron", corners: 0, solid: "tetrahedron" },
  { name: "Cube", corners: 0, solid: "cube" },
  { name: "Octahedron", corners: 0, solid: "octahedron" },
  { name: "Icosahedron", corners: 0, solid: "icosahedron" },
  { name: "Tesseract", corners: 0, solid: "tesseract" },
  { name: "16-cell", corners: 0, solid: "cell16" },
  { name: "24-cell", corners: 0, solid: "cell24" },
  { name: "Dodecahedron", corners: 0, solid: "dodecahedron" },
  { name: "Cuboctahedron", corners: 0, solid: "cuboctahedron" },
  { name: "5-cell", corners: 0, solid: "cell5" },
];

export const SETTINGS: SceneSetting[] = [
  // Form
  {
    key: "shape",
    label: "Shape",
    description:
      "The outline the echoes come from: a flat shape, whose echoes multiply one way across the screen; a 3D solid, whose echoes also multiply back into depth; or a 4D shape (a tesseract is a 4D cube), whose echoes also multiply through the fourth dimension",
    group: "Form",
    min: 0,
    max: SHAPES.length - 1,
    step: 1,
    default: SHAPES.findIndex((s) => s.solid === "tesseract"),
    type: "enum",
    options: SHAPES.map((s) => s.name),
  },
  {
    key: "mirror",
    label: "Mirror",
    description:
      "Folds the echoes into this many mirrored arms, like a kaleidoscope; 0 leaves them free",
    group: "Form",
    min: 0,
    max: 8,
    step: 1,
    default: 0,
    // A count of arms: scaled, the Master would fold the picture another way.
    masterScale: false,
  },
  {
    key: "size",
    label: "Size",
    description: "How big the outline is",
    group: "Form",
    min: 0.3,
    max: 0.8,
    step: 0.01,
    default: 0.6,
  },
  {
    key: "echoes",
    label: "Echoes",
    description: "How many echoes trail behind the outline before they're gone — right keeps more. A 3D or 4D shape keeps fewer along each direction, since they multiply",
    group: "Form",
    min: 5,
    max: 24,
    step: 1,
    default: 10,
  },
  {
    // Not "detail": uDetail is a common uniform (sceneCommon.ts).
    key: "flowDetail",
    label: "Detail",
    description: "How tight the flow's bends are — right makes smaller, busier swirls",
    group: "Form",
    min: 0.4,
    max: 1.8,
    step: 0.05,
    default: 1,
    advanced: true,
  },
  // Motion
  {
    key: "flow",
    label: "Flow",
    description:
      "How far each echo is pushed from the one before — right spreads them further apart, along every direction a 3D or 4D shape's echoes multiply in",
    group: "Motion",
    min: 0,
    max: 1,
    step: 0.05,
    default: 0.6,
    drive: { default: "anim.mid" },
  },
  {
    key: "drift",
    label: "Drift",
    description: "How fast the bends in the echoes change; 0 holds them still",
    group: "Motion",
    min: 0,
    max: 1,
    step: 0.05,
    default: 0.5,
    advanced: true,
  },
  {
    key: "kick",
    label: "Kick",
    description: "How far a hit pops the outline outward — the pop runs down the echoes as a ripple",
    group: "Motion",
    min: 0,
    max: 1,
    step: 0.05,
    default: 0.4,
    drive: { default: "anim.kickOnset" },
  },
  {
    key: "shock",
    label: "Shockwave",
    description: "How bright the ring is that a hit sends down the echoes, from the outline to the last one — 0 sends none",
    group: "Motion",
    min: 0,
    max: 1,
    step: 0.05,
    default: 0.7,
    drive: { default: "anim.kickOnset", hit: { reactionLabel: "ring" } },
  },
  {
    key: "spin",
    label: "Spin",
    description: "How fast the shape and its echoes turn, in degrees a second; 3D and 4D shapes tumble at this pace",
    group: "Motion",
    min: 0,
    max: 60,
    step: 1,
    default: 6,
  },
  // Look
  {
    key: "colours",
    label: "Colours",
    description: "How far the newest line and the background take the palette's colours",
    group: "Look",
    min: 0,
    max: 1,
    step: 0.05,
    default: 0.35,
  },
  {
    key: "ageTint",
    label: "Age tint",
    description: "How far the echoes move through the palette as they get older",
    group: "Look",
    min: 0,
    max: 1,
    step: 0.05,
    default: 0.7,
  },
];

export const card: SceneCard = {
  id: "echoes",
  name: "Echoes",
  energy: 0.05,
  settings: SETTINGS,
  finish: 0.7,
};

export const loadBody = (): Promise<Scene> => import("./index.ts").then((m) => m.echoesScene);
