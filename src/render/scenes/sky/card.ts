// Sky's card: what every page needs before the scene's code loads (src/render/lazyScene.ts).
import type { Scene, SceneCard } from "../../scene.ts";
import type { SceneSetting } from "../../sceneSettings.ts";

// This scene's gallery section and the day it was added (scenes/sceneModules.ts).
export const gallery = { stage: "released", added: "2026-09-27" } as const;

// Every auto table below reproduces its plain `default` when all dials sit
// at NEUTRAL (musicProfile.ts) — nothing hand-biased; see
// tests/sky.test.ts. Weights follow autoTune.ts's convention (|weight| in
// ~0.15..0.5, per-setting sum under ~0.8).
export const SETTINGS: SceneSetting[] = [
  // Form
  {
    key: "cloudCover",
    label: "Cloud cover",
    description: "How much of the sky is cloud: only thin far ones at 0, mostly covered at 1.",
    group: "Form",
    min: 0,
    max: 1,
    step: 0.05,
    default: 0.7,
    auto: { density: 0.3 },
    // A plain Section default — a chorus gathers a little more cloud than a
    // verse does; lifted on top of the slider (liftByDrive in render()), so
    // an unplugged jack leaves Cloud cover exactly where its slider sits.
    drive: { default: "anim.sectionIntensity" },
  },
  {
    key: "cloudBank",
    label: "Cloud bank",
    description:
      "How far the clouds gather low over the horizon and spread again as a song goes on. At 0 they stay spread; big sections hold them up a little.",
    group: "Form",
    min: 0,
    max: 1,
    step: 0.05,
    default: 0.9,
    // The scene's own slow path does the travelling (render()); the jack only
    // leans on it, since Section holds one value for most of a song.
    drive: { default: "anim.sectionIntensity" },
  },
  // Motion
  {
    key: "flowSpeed",
    label: "Flow speed",
    description: "How fast the clouds roll and travel on the wind: nearly still at 0, six times the default pace at 1.",
    group: "Motion",
    min: 0,
    max: 1,
    step: 0.05,
    default: 0.5,
    auto: { tempo: 0.25 },
    // A plain All level default — the room's own energy nudges the fluid to
    // roll a little faster (smoothed, then liftByDrive in render(), which is
    // where the drive actually moves the fluid, through the sim's own dt/force — the
    // streak-wind formula in FRAG deliberately reads the slider alone; see
    // that formula's own comment).
    drive: { default: "anim.energy" },
  },
  {
    key: "floaterDensity",
    label: "Floaters",
    description:
      "How many of the small drifting dashes appear on each beat and how clearly they show. 0 is none.",
    group: "Motion",
    min: 0,
    max: 1,
    step: 0.05,
    default: 0.5,
    auto: { density: 0.2, dynamics: 0.15 },
    // The one floater param: its jack owns the stamp trigger AND how many
    // floaters a stamp lays down (render(): spawnFloaters gates the spawn on
    // this amount's product, drives.value() grades the count). Scene
    // composite is the shared beat listener (one stamp per beat) with the
    // count riding loudness — see floaterCountFromEnergy — so sceneSources
    // names both halves a re-patch replaces.
    drive: {
      default: "scene",
      sceneLabel: "Scene: every beat, count rides loudness",
      sceneSources: ["feature.onset", "anim.energy"],
      hit: { reactionLabel: "stamp" },
    },
  },
  {
    key: "floaterSustain",
    label: "Floater sustain",
    description: "How long each patch of floaters stays before it dissolves: under a second at 0, four seconds at 1.",
    group: "Motion",
    advanced: true,
    min: 0,
    max: 1,
    step: 0.05,
    default: 0.4,
  },
  {
    key: "floaterGlide",
    label: "Floater glide",
    description:
      "How the floaters travel: switching on and off across a fixed grid at 0, gliding smoothly with the wind at 1.",
    group: "Motion",
    advanced: true,
    min: 0,
    max: 1,
    step: 0.05,
    default: 1,
  },
  {
    key: "dayDrift",
    label: "Day drift",
    description:
      "0 holds the sky at Time of day. Above that it moves through its day, from ten minutes per day to one minute, hurrying through the hours after sunset.",
    group: "Motion",
    min: 0,
    max: 1,
    step: 0.05,
    default: 0,
  },
  // Look
  {
    key: "timeOfDay",
    label: "Time of day",
    description:
      "Where in the day the sky sits: sunrise at the low end, noon at 0.5, sunset and its violet afterglow at the top. While a song plays, an afternoon or evening sun sinks to gold and climbs back.",
    group: "Look",
    // Everything outside this range is the same held twilight (no night).
    min: 0.24,
    max: 0.76,
    step: 0.01,
    default: 0.71,
    // A position on a 24-hour clock, not an amount: the Master and Expansion
    // dials must not move the sun (see SceneSetting.masterScale).
    masterScale: false,
    // Its reading never scales the slider: it says how far the light may travel
    // toward gold (render()), so an unplugged jack holds the sky where it is set.
    drive: { default: "anim.sectionIntensity" },
  },
  {
    key: "cloudBrightness",
    label: "Cloud light",
    description: "How strongly the sun lights the clouds: dusky at 0, bright with a lit edge at 1. The bass swings it up and down with every note.",
    group: "Look",
    min: 0,
    max: 1,
    step: 0.05,
    default: 0.5,
    auto: { loudness: 0.2 },
    // Bass and not Level: a mastered song's loudness stays near its top, and a
    // light that follows it stands still. It swings the light around the
    // slider in render() (cloudLightSwing).
    drive: { default: "anim.low" },
  },
  {
    key: "cloudFlash",
    label: "Cloud flash",
    description: "Each kick lights one cloud from inside. 0 is none.",
    group: "Look",
    min: 0,
    max: 1,
    step: 0.05,
    default: 0.5,
    drive: { default: "anim.kickOnset", hit: { reactionLabel: "flash" } },
  },
  {
    key: "sprites",
    label: "Light specks",
    description:
      "Tiny bright specks darting over the sky, as eyes see against a bright blue one: none at 0, a busy field at 1. They surge on the beat.",
    group: "Look",
    min: 0,
    max: 1,
    step: 0.05,
    default: 0.05,
    // A plain Beat default: each beat pulse surges the sprites forward
    // (spriteSpeed in render(), 1 at drive 0), like the real ones pulsing
    // with the heartbeat; an unplugged jack leaves them at their own pace.
    drive: { default: "feature.onset" },
  },
  {
    key: "lightWaves",
    label: "Floater glint",
    description: "How brightly the floaters glint as a ring of light passes through them on each beat. Needs Floaters above 0.",
    group: "Look",
    advanced: true,
    min: 0,
    max: 1,
    step: 0.05,
    default: 0.6,
    // The beat sweep's spawn trigger (the brightness itself is this
    // slider's amount). Scene composite is the beat beatListener — its
    // one-per-beat hold still owns the cadence under Scene (see render());
    // its edge is the broadband onset, which is what sceneSources names.
    drive: {
      default: "scene",
      sceneLabel: "Scene: every beat",
      sceneSources: ["feature.onset"],
      hit: { reactionLabel: "glint" },
    },
  },
  {
    key: "rainbow",
    label: "Rainbow",
    description:
      "How much the light waves and the floaters split into rainbow colours: pale at 0, a clear spectrum at 1. Needs Floaters above 0.",
    group: "Look",
    advanced: true,
    min: 0,
    max: 1,
    step: 0.05,
    default: 0.5,
  },
  {
    key: "brushOpacity",
    label: "Centre bowtie",
    description: "A faint yellow and blue bowtie that turns slowly at the centre of view, as eyes see in polarised skylight. Swells on the beat.",
    group: "Look",
    advanced: true,
    min: 0,
    max: 1,
    step: 0.05,
    default: 0.15,
    auto: { density: -0.2 },
  },
  {
    key: "dither",
    label: "Gradient dither",
    description:
      "Fine noise that hides the stripes a smooth sky gradient can show on a screen: off at 0, strongest at 1.",
    group: "Look",
    advanced: true,
    min: 0,
    max: 1,
    step: 0.05,
    default: 0.5,
  },
];

export const card: SceneCard = {
  id: "sky",
  name: "Sky",
  line: "Calm: soft clouds drifting by",
  energy: 0.15,
  settings: SETTINGS,
};

export const loadBody = (): Promise<Scene> => import("./index.ts").then((m) => m.skyScene);
