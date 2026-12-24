// Sweep — one shape drawn as a stack of copies blended from a tail end to a
// head end along a path, each copy coloured by its place in the stack on a
// cyclic palette, outlined, the head on top; up to four such bodies of
// clearly different sizes on one flat ground. Built from `/ref` on Fabio Catapano's "Colorem" generative series
// (r/creativecoding, a silent 20 s reel — bundle `colorem`,
// docs/scenes/sweep.md). Measured, every piece of the reel is this one
// generator at different values, so the scene exposes the generator's own
// knobs rather than a list of looks (the record's Deconstruction).
//
// Files: stack.ts is the pure model (palettes, paths from a seed, the span,
// packing a frame); glsl.ts is the per-pixel composite; pieces.ts holds the
// reel's pieces as knob values, the Presets row at the top of the Scene card
// (src/ui/widgets/presetPills.ts); this file turns settings and drives into
// stack.ts's Knobs each frame; src/ui/widgets/sweepPath.ts is the Path
// section (the New path trigger row and button).
//
// Drives (drives.ts's header). Every continuous knob has a jack. These start
// on a real wire:
// - Speed moves the head along its path by its level (Level — the input's
//   absolute loudness, 0 in a silent room, where the auto-gained levels lift
//   mic hiss): no signal, no movement.
// - Colour flow scrolls the palette through the stack by the same Level.
// - Morph moves every copy on through the shapes by Kick's decaying
//   pulse, so each kick pushes the shapes on and they coast between kicks. A new
//   path starts from the picked Shape again, so Shape keeps its meaning with
//   Morph up; the giant, on its longer path, is further round the list.
// - Size swells the lead body, and only it, with each kick (Kick's pulse).
// - Travel slides the copies apart with the bass, so the stripes open. Its
//   signal is auto-gained, so the input's own level gates it.
// - New path re-rolls the path on the beat grid's coarsest stop, counting
//   newPathDivisor ticks per path in JS (beatGrid.ts has no phrase stop) — a
//   phrase at the default amount. The giant re-rolls every
//   GIANT_ROLLS_EVERY paths, so a cut never replaces the whole picture.
// The rest start unplugged (the user's call, 2026-10-05: wireable, still
// until wired). A wired knob is lifted from its slider toward its right end
// by LIFT × its reading — identity with nothing plugged in, so an empty jack
// is exactly the slider. Size and Travel are lifted by a share of their own
// value at most, so a small body or a short path keeps its character.
//
// The Song ground follows the song's sections and whether a beat holds
// (stack.ts's songReading and songPart), gliding from one flat colour to the
// next over seconds: never on a beat.
//
// The path seed (`path`) is a setting so the New path button reaches the
// pop-out output and a room's TV and is kept in a Look; a New path on the
// wire re-rolls locally on top of it.
import type { SceneSetting } from "../../sceneSettings.ts";
import type { Scene } from "../../scene.ts";
import { createFullscreenScene } from "../../fullscreenScene.ts";
import { GROUP_TUNING } from "../../bandEnergy.ts";
import {
  HEAD_START,
  SHAPES,
  SW,
  giantSeed,
  headOf,
  liftKnob,
  newPathDivisor,
  packFrame,
  progressFor,
  rollPath,
  songPart,
  songReading,
  type Knobs,
  type PathRoll,
} from "./stack.ts";
import { SWEEP_FRAG_BODY, SWEEP_UNIFORMS_GLSL } from "./glsl.ts";
import { card, SETTINGS } from "./card.ts";

/** Progress per second at Speed 1 with its drive reading 1. At a typical
 *  level of about half, the head is ~80 % along its path after one 120 bpm
 *  phrase (stack.ts's headOf). */
const SPEED_GAIN = 0.4;

/** Palette cycles per second at Colour flow 1 with its drive reading 1. */
const FLOW_GAIN = 0.5;

/** Shapes per second at Morph 1 with its drive reading 1: Kick's own
 *  pulse decay rate, so one full-height kick integrates to one shape. */
const MORPH_GAIN = GROUP_TUNING.low.pulseDecayRate;

/** How far a full drive reading lifts a knob toward its right end. */
const LIFT = 0.5;

/** The same for the two jacks that start on a hit and on the bass. Size
 *  swells the lead only; Travel slides every body's copies apart. */
const SIZE_LIFT = 0.35;
const TRAVEL_LIFT = 0.25;
/** Their `share` (stack.ts's liftKnob). The default settings sit right at it,
 *  so only smaller values are held back. */
const SIZE_SHARE = 0.82;
const TRAVEL_SHARE = 0.33;

/** The giant's pace beside the lead's: it keeps its path twice as long. */
const GIANT_PACE = 0.5;
const GIANT_ROLLS_EVERY = 2;

/** Time constant of the Song ground's change of colour. */
const GROUND_GLIDE_SEC = 2.5;

const BY_KEY = new Map(SETTINGS.map((s) => [s.key, s]));
function settingFor(key: string): SceneSetting {
  const s = BY_KEY.get(key);
  if (!s) throw new Error(`sweep: unknown setting ${key}`);
  return s;
}

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

let progress = progressFor(HEAD_START);
let phase = 0;
let morphPhase = 0;
let giantMorph = 0;
let ticks = 0;
let storedSeed = -1;
let localRolls = 0;
let roll: PathRoll = rollPath(1);
let giantRoll: PathRoll = rollPath(giantSeed(1));
let giantProgress = progress;
/** The song part the ground is heading for, and where it is on the way. */
let part = 0;
let partShown: number | null = null;
let lastTime: number | null = null;
const packed = new Float32Array(SW.LEN * 4);

function restartPath(seed: number, giantToo: boolean): void {
  roll = rollPath(seed);
  progress = progressFor(HEAD_START);
  morphPhase = 0;
  if (!giantToo) return;
  giantRoll = rollPath(giantSeed(seed));
  giantProgress = progress;
  giantMorph = 0;
}

const base = createFullscreenScene(card.id, card.name, SWEEP_FRAG_BODY, {
  settings: card.settings,
  panel: card.panel,
  extraUniformDecls: SWEEP_UNIFORMS_GLSL,
  onInit() {
    storedSeed = -1;
    localRolls = 0;
    ticks = 0;
    phase = 0;
    lastTime = null;
    part = 0;
    partShown = null;
  },
  extraUniforms(frame, anim, get, drives) {
    // Own delta from anim.timeSec rather than anim.dtSec: the gallery
    // preview hands render() an un-latched anim (same as coil/slats).
    const dt = lastTime === null ? 1 / 60 : Math.max(0, Math.min(0.25, anim.timeSec - lastTime));
    lastTime = anim.timeSec;

    const lifted = (key: string, lift: number, sceneDefault = 0, share?: number): number =>
      liftKnob(get(key), settingFor(key).max, drives.value(key, sceneDefault, 0), lift, share);
    const knob = (key: string): number => lifted(key, LIFT);

    // The path: the stored seed (the button), plus local re-rolls (the wire).
    const seed = Math.round(get("path"));
    const newPathFired = drives.fired("newPath", anim.metronomeBar);
    if (seed !== storedSeed) {
      storedSeed = seed;
      localRolls = 0;
      ticks = 0;
      restartPath(seed, true);
    } else if (newPathFired) {
      const every = newPathDivisor(get("newPath"));
      if (every > 0 && ++ticks >= every) {
        ticks = 0;
        localRolls++;
        restartPath(seed + 7919 * localRolls, localRolls % GIANT_ROLLS_EVERY === 0);
      }
    }

    const moved = SPEED_GAIN * get("speed") * clamp01(drives.value("speed", frame.level, 0)) * dt;
    progress += moved;
    giantProgress += moved * GIANT_PACE;
    phase += FLOW_GAIN * get("colourFlow") * clamp01(drives.value("colourFlow", frame.level, 0)) * dt;
    phase -= Math.floor(phase);
    const morphed = MORPH_GAIN * get("morph") * clamp01(drives.value("morph", anim.song.kickPulse, 0)) * dt;
    morphPhase = (morphPhase + morphed) % SHAPES.length;
    giantMorph = (giantMorph + morphed) % SHAPES.length;

    part = songPart(songReading(anim.sectionIntensity, anim.tempoLock), part);
    partShown = partShown === null ? part : partShown + (part - partShown) * (1 - Math.exp(-dt / GROUND_GLIDE_SEC));

    // Low is auto-gained and lifts mic hiss; the input's own level lets it in.
    // ast-grep-ignore: scene-reads-drive -- a gate for the Travel wire, not a reaction
    const heard = clamp01((frame.level - 0.02) / 0.08);
    const travel = get("travel");
    const k: Knobs = {
      shape: get("shape"),
      shapeDrift: knob("shapeDrift"),
      stretch: knob("stretch"),
      copies: knob("copies"),
      size: get("size"),
      leadSize: lifted("size", SIZE_LIFT, anim.song.kickPulse, SIZE_SHARE),
      taper: knob("taper"),
      sweeps: knob("sweeps"),
      travel: travel + (lifted("travel", TRAVEL_LIFT, anim.low, TRAVEL_SHARE) - travel) * heard,
      bend: knob("bend"),
      palette: get("palette"),
      bands: knob("bandCount"),
      outline: knob("outline"),
      outlineStyle: get("outlineStyle"),
      soft: knob("softTail"),
    };
    packFrame(
      {
        roll,
        giantRoll,
        head: headOf(progress),
        giantHead: headOf(giantProgress),
        phase,
        morph: morphPhase,
        giantMorph,
        ground: get("ground"),
        part: partShown,
      },
      k,
      packed,
    );
    return { uSw: { vec4: packed } };
  },
});

export const sweepScene: Scene = base;
