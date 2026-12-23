/**
 * LED Hearts (draft): glowing magenta hearts on a wall of round LEDs, zooming
 * out from the centre forever and turning about their vertical axes. Near
 * hearts swell, soften to dim red and fade. glsl.ts draws the picture,
 * motion.ts owns the zoom layers and the envelopes.
 *
 * The look was measured from a silent one-hour VJ loop (the `/ref` bundle
 * `-TaRL--y9Xc`): its LED pitch, dot size, haze, heart sizes, colours and its
 * zoom rate. The loop has no audio, so every reaction here is this scene's
 * own: the level speeds the zoom and lifts the light, a kick pushes the zoom,
 * makes the near hearts beat and runs a ring of light outward, a chord hit
 * swings the hearts, and a drop sends a bigger wave of light out.
 * docs/scenes/ledhearts.md has the record.
 */

import { createFullscreenScene } from "../../fullscreenScene.ts";
import { card, LEVEL_LIGHT_MAX } from "./card.ts";
import { FRAG } from "./glsl.ts";
import {
  advanceRings,
  createRings,
  decay,
  farthestLayer,
  LAYERS,
  layerAt,
  levelOff,
  RINGS,
  startRing,
  wrapSpin,
} from "./motion.ts";
import { levelOf } from "../../signals.ts";

/** Zoom rate at Zoom speed 1, in log-scale per second: the reference zooms
 *  ×1.35–1.40 a second (0.30–0.335 measured two ways). */
const BASE_ZOOM = 0.32;
/** The spin clock's rate at rest at Spin 1, radians per second; each heart turns at
 *  a whole multiple of motion.ts's SPIN_RATE_UNIT of it. */
const BASE_SPIN = 2;
/** Zoom rate a full kick adds, and how fast that push dies away. */
const PUSH_KICK = 1.2;
const PUSH_TAU_SEC = 0.12;
/** How fast the near hearts' beat dies away. */
const BEAT_TAU_SEC = 0.09;
/** How far above a full level a strong wire can still take Level rush. */
const RUSH_ROOM = 0.5;
/** The LEDs' brightness in silence and what a full level adds to it. A pivot
 *  at the songs' own level was tried: the slider then did nothing on a steady
 *  song. With no wire the wall sits where a middling level would put it. */
const LEVEL_QUIET = 0.48;
const LEVEL_SWING = 1.2;
const LEVEL_UNPLUGGED = 0.6;
/** How far past LEVEL_LIGHT_MAX times a full level the light can still go. */
const LEVEL_ROOM = 0.3;
/** Spin rate a full hit adds, and how fast it dies away. */
const SPIN_KICK = 9;
const SPIN_TAU_SEC = 0.45;
/** How much of a full hit's spin rate shows as a wider rock, and the smoothing
 *  that keeps a hit from jumping a heart to its new angle. */
const SWING_SHARE = 0.6;
const SWING_TAU_SEC = 0.06;
/** Zoom rate a drop adds on top of its wave of light. */
const WAVE_PUSH = 1.2;
/** The drop wave's life; its age is clamped here so an idle wave stays dark. */
const WAVE_LIFE_SEC = 1.6;
/** The longest frame step that counts; a stalled tab's gap is clamped to this. */
const MAX_DT_SEC = 0.25;

// Per-session state, started over on each mount.
let zoomLog = 0;
let pushVel = 0;
let spinPhase = 0;
let spinVel = 0;
let swing = 0;
let waveAge = WAVE_LIFE_SEC;
let waveLvl = 0;
let beat = 0;
const rings = createRings();

const layerScale = new Float32Array(LAYERS);
const layerSeed = new Float32Array(LAYERS);
const layerFade = new Float32Array(LAYERS);
const layerNear = new Float32Array(LAYERS);

export const ledheartsScene = createFullscreenScene(card.id, card.name, FRAG, {
  settings: card.settings,
  extraUniformDecls: [
    `uniform float uLayerScale[${LAYERS}];`,
    `uniform float uLayerSeed[${LAYERS}];`,
    `uniform float uLayerFade[${LAYERS}];`,
    `uniform float uLayerNear[${LAYERS}];`,
    "uniform float uSpinPhase;",
    "uniform float uSwing;",
    "uniform float uWaveAge;",
    "uniform float uWaveLvl;",
    `uniform float uRingAge[${RINGS}];`,
    `uniform float uRingLight[${RINGS}];`,
    "uniform float uBeat;",
    "uniform float uLevel;",
  ].join("\n"),
  onInit: () => {
    zoomLog = 0;
    pushVel = 0;
    spinPhase = 0;
    spinVel = 0;
    swing = 0;
    waveAge = WAVE_LIFE_SEC;
    waveLvl = 0;
    beat = 0;
    rings.light.fill(0);
  },
  extraUniforms: (frame, anim, getSetting, drives) => {
    const dt = Math.min(Math.max(anim.dtSec, 0), MAX_DT_SEC);
    // Called every frame, unconditionally: fired() must see every frame.
    const kick = drives.fired("push", anim.song.kickOnset);
    const hit = drives.fired("turning", anim.song.chordOnset);
    const drop = drives.fired("wave", anim.dropOnset);

    pushVel = decay(pushVel, dt, PUSH_TAU_SEC);
    beat = decay(beat, dt, BEAT_TAU_SEC);
    advanceRings(rings, dt);
    if (kick) {
      const kickLvl = drives.hitSize("push") * getSetting("push");
      pushVel += PUSH_KICK * kickLvl;
      beat = Math.max(beat, Math.min(1, kickLvl));
      startRing(rings, kickLvl);
    }
    spinVel = decay(spinVel, dt, SPIN_TAU_SEC);
    if (hit) spinVel += SPIN_KICK * drives.hitSize("turning") * getSetting("turning");
    waveAge = Math.min(waveAge + dt, WAVE_LIFE_SEC);
    if (drop) {
      waveAge = 0;
      waveLvl = drives.hitSize("wave");
      pushVel += WAVE_PUSH * waveLvl * getSetting("wave");
    }

    const rush = getSetting("levelRush") * levelOff(Math.max(0, drives.value("levelRush", levelOf(frame))), 1, RUSH_ROOM);
    zoomLog += dt * (BASE_ZOOM * (getSetting("zoom") + rush) + pushVel);
    spinPhase = wrapSpin(spinPhase + dt * (BASE_SPIN * getSetting("turning") + spinVel));
    swing += (Math.min(1, (SWING_SHARE * spinVel) / SPIN_KICK) - swing) * (1 - Math.exp(-dt / SWING_TAU_SEC));

    const far = farthestLayer(zoomLog);
    const loud = drives.value("levelLight", levelOf(frame), LEVEL_UNPLUGGED);
    const light = levelOff(getSetting("levelLight") * Math.max(0, loud), LEVEL_LIGHT_MAX, LEVEL_ROOM);
    const level = LEVEL_QUIET + LEVEL_SWING * light;

    for (let k = 0; k < LAYERS; k++) {
      const l = layerAt(zoomLog, (far + k) % LAYERS);
      layerScale[k] = l.scale;
      layerSeed[k] = l.seed;
      layerFade[k] = l.fade;
      layerNear[k] = l.near;
    }
    return {
      uLayerScale: layerScale,
      uLayerSeed: layerSeed,
      uLayerFade: layerFade,
      uLayerNear: layerNear,
      uSpinPhase: spinPhase,
      uSwing: swing,
      uRingAge: rings.age,
      uRingLight: rings.light,
      uBeat: beat,
      uLevel: level,
      uWaveAge: waveAge,
      uWaveLvl: waveLvl * (1 - waveAge / WAVE_LIFE_SEC),
    };
  },
});
