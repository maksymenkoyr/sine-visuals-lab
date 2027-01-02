// Shards' card: what every page needs before the scene's code loads (src/render/lazyScene.ts).
import type { Scene, SceneCard } from "../../scene.ts";
import type { SceneSetting } from "../../sceneSettings.ts";
import type { SignalLink } from "../../signals.ts";
import { CUT_MODE, CUT_MODE_NAMES } from "./layout.ts";

// This scene's gallery section and the day it was added (scenes/sceneModules.ts).
export const gallery = { stage: "released", added: "2026-09-12" } as const;

export const SETTINGS: SceneSetting[] = [
  {
    key: "density",
    label: "Density",
    description: "How many plates and spikes each arrangement gets",
    group: "Form",
    min: 0.5,
    max: 1.7,
    step: 0.05,
    default: 1,
    auto: { density: 0.3 },
    glide: false,
  },
  {
    key: "spread",
    label: "Spread",
    description: "How far the cluster reaches from its centre — tight knot low, scattered high",
    group: "Form",
    min: 0.4,
    max: 2,
    step: 0.05,
    default: 1,
  },
  {
    key: "blades",
    label: "Blades",
    description: "Long thin spikes high, chunky splinters low",
    group: "Form",
    min: 0,
    max: 1,
    step: 0.05,
    default: 0.55,
  },
  {
    key: "cutMode",
    label: "Cut on",
    description:
      "What cuts to a new arrangement. Bars holds each one for a bar, and cuts on every beat until the tempo is found; Every beat cuts on each beat; Kick cuts on each kick drum",
    group: "Motion",
    type: "enum",
    options: CUT_MODE_NAMES,
    min: 0,
    max: CUT_MODE_NAMES.length - 1,
    step: 1,
    default: 2,
    reads: [
      { signal: "feature.onset", activeWhen: (get) => get("cutMode") !== CUT_MODE.BASS },
      { signal: "anim.kickOnset", activeWhen: (get) => get("cutMode") === CUT_MODE.BASS },
    ] satisfies readonly SignalLink[],
  },
  {
    key: "extend",
    label: "Push",
    description: "How far each kick drives the plates out along their own length before they ease back",
    group: "Motion",
    min: 0,
    max: 2,
    step: 0.05,
    default: 1,
    auto: { pulse: 0.25, loudness: 0.2 },
    drive: { default: "anim.kickOnset" },
  },
  {
    key: "spin",
    label: "Spin",
    description: "How fast the view turns between cuts. The louder the song, the faster",
    group: "Motion",
    min: 0,
    max: 3,
    step: 0.05,
    default: 1,
    auto: { tempo: 0.2 },
    drive: { default: "anim.energy" },
  },
  {
    key: "rim",
    label: "Rim",
    description: "Width of the bright line along every edge",
    group: "Look",
    min: 0,
    max: 8,
    step: 0.25,
    default: 4,
  },
  {
    key: "edge",
    label: "Thickness",
    description: "How thick the plates are, seen on their sides",
    group: "Look",
    min: 0.4,
    max: 1.8,
    step: 0.05,
    default: 1,
    advanced: true,
  },
  {
    key: "distance",
    label: "Distance",
    description: "How close the camera sits — the cluster fills the frame low, breathes high",
    group: "Camera",
    min: 0.8,
    max: 1.45,
    step: 0.05,
    default: 1,
  },
];

export const card: SceneCard = {
  id: "shards",
  name: "Shards",
  energy: 0.15,
  settings: SETTINGS,
  finish: 0.35,
};

export const loadBody = (): Promise<Scene> => import("./index.ts").then((m) => m.shardsScene);
