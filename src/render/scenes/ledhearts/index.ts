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
  advanceTravel,
  createRings,
  createTravel,
  decay,
  denseOf,
  farthestLayer,
  growOf,
  LAYERS,
  LAYER_STEP,
  layerAt,
  LIGHT_TAU_SEC,
  levelOff,
  MIN_SCALE,
  nearOf,
  pointOf,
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
const LEVEL_QUIET = 0.22;
const LEVEL_SWING = 0.12;
const LEVEL_UNPLUGGED = 0.6;
/** What a full kick adds to it for a moment: in the nearest hearts, and the
 *  share of that the farthest get. */
const KICK_LIGHT = 2.2;
const KICK_LIGHT_FAR = 0.25;
/** The share of a kick's light that Level brightness holds back on a quiet song. */
const KICK_LIGHT_LOUD = 0.45;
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
let kickLight = 0;
let lastGrow = 0;
let travel = createTravel();
const rings = createRings();

const layerScale = new Float32Array(LAYERS);
const layerSeed = new Float32Array(LAYERS);
const layerFade = new Float32Array(LAYERS);
const layerNear = new Float32Array(LAYERS);
const layerDense = new Float32Array(LAYERS);
const layerLit = new Float32Array(LAYERS);
/** Where each layer's middle is, in half-frames from the wall's, by layerAt()'s own
 *  index, since the far-to-near order turns with every wrap. A layer starts
 *  at the point the zoom comes out of then and streams away from where the point is
 *  now: moving whole layers with it would slide the wall sideways. */
const middleX = new Float32Array(LAYERS);
const middleY = new Float32Array(LAYERS);
const middleSeed = new Float32Array(LAYERS);
const layerX = new Float32Array(LAYERS);
const layerY = new Float32Array(LAYERS);

export const ledheartsScene = createFullscreenScene(card.id, card.name, FRAG, {
  settings: card.settings,
  extraUniformDecls: [
    `uniform float uLayerScale[${LAYERS}];`,
    `uniform float uLayerSeed[${LAYERS}];`,
    `uniform float uLayerFade[${LAYERS}];`,
    `uniform float uLayerNear[${LAYERS}];`,
    `uniform float uLayerDense[${LAYERS}];`,
    `uniform float uLayerLit[${LAYERS}];`,
    `uniform float uLayerX[${LAYERS}];`,
    `uniform float uLayerY[${LAYERS}];`,
    "uniform float uPointX;",
    "uniform float uPointY;",
    "uniform float uNear;",
    "uniform float uSpinPhase;",
    "uniform float uSwing;",
    "uniform float uWaveAge;",
    "uniform float uWaveLvl;",
    `uniform float uRingAge[${RINGS}];`,
    `uniform float uRingLight[${RINGS}];`,
    "uniform float uBeat;",
    "uniform float uKickLight;",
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
    kickLight = 0;
    travel = createTravel();
    lastGrow = growOf(nearOf(travel));
    middleSeed.fill(-1);
  },
  extraUniforms: (frame, anim, getSetting, drives) => {
    const dt = Math.min(Math.max(anim.dtSec, 0), MAX_DT_SEC);
    // Called every frame, unconditionally: fired() must see every frame.
    const kick = drives.fired("push", anim.song.kickOnset);
    const hit = drives.fired("turning", anim.song.chordOnset);
    const drop = drives.fired("wave", anim.dropOnset);

    pushVel = decay(pushVel, dt, PUSH_TAU_SEC);
    beat = decay(beat, dt, BEAT_TAU_SEC);
    kickLight = decay(kickLight, dt, LIGHT_TAU_SEC);
    advanceRings(rings, dt);
    if (kick) {
      const kickLvl = drives.hitSize("push") * getSetting("push");
      pushVel += PUSH_KICK * kickLvl;
      beat = Math.max(beat, Math.min(1, kickLvl));
      kickLight = Math.max(kickLight, levelOff(kickLvl, 1, 0.4));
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
    const zoomed = dt * (BASE_ZOOM * (getSetting("zoom") + rush) + pushVel);
    zoomLog += zoomed;
    spinPhase = wrapSpin(spinPhase + dt * (BASE_SPIN * getSetting("turning") + spinVel));
    swing += (Math.min(1, (SWING_SHARE * spinVel) / SPIN_KICK) - swing) * (1 - Math.exp(-dt / SWING_TAU_SEC));

    const far = farthestLayer(zoomLog);
    const loud = drives.value("levelLight", levelOf(frame), LEVEL_UNPLUGGED);
    const light = levelOff(getSetting("levelLight") * Math.max(0, loud), LEVEL_LIGHT_MAX, LEVEL_ROOM);
    const level = LEVEL_QUIET + LEVEL_SWING * light;
    const flash = KICK_LIGHT * kickLight * (1 - KICK_LIGHT_LOUD + KICK_LIGHT_LOUD * light);

    advanceTravel(travel, dt, { bpm: anim.tempoBpm, lock: anim.tempoLock, level: levelOf(frame), section: anim.sectionIntensity });
    const near = nearOf(travel);
    const grow = growOf(near);
    const away = Math.exp(zoomed + grow - lastGrow);
    lastGrow = grow;
    const [x, y] = pointOf(travel);

    for (let k = 0; k < LAYERS; k++) {
      const i = (far + k) % LAYERS;
      const l = layerAt(zoomLog, i);
      const isNew = middleSeed[i] !== l.seed;
      middleSeed[i] = l.seed;
      middleX[i] = isNew ? x : x + (middleX[i] - x) * away;
      middleY[i] = isNew ? y : y + (middleY[i] - y) * away;
      layerScale[k] = l.scale * Math.exp(grow);
      layerSeed[k] = l.seed;
      layerFade[k] = l.fade;
      layerNear[k] = l.near;
      layerX[k] = middleX[i];
      layerY[k] = middleY[i];
      const depth = Math.min(1, Math.max(0, Math.log(layerScale[k] / MIN_SCALE) / (LAYERS * LAYER_STEP)));
      layerDense[k] = denseOf(getSetting("hearts"), near, depth);
      layerLit[k] = level + flash * (KICK_LIGHT_FAR + (1 - KICK_LIGHT_FAR) * depth);
    }
    return {
      uLayerScale: layerScale,
      uLayerSeed: layerSeed,
      uLayerFade: layerFade,
      uLayerNear: layerNear,
      uLayerDense: layerDense,
      uLayerLit: layerLit,
      uLayerX: layerX,
      uLayerY: layerY,
      uPointX: x,
      uPointY: y,
      uNear: near,
      uSpinPhase: spinPhase,
      uSwing: swing,
      uRingAge: rings.age,
      uRingLight: rings.light,
      uBeat: beat,
      uKickLight: kickLight,
      uLevel: 1 + light,
      uWaveAge: waveAge,
      uWaveLvl: waveLvl * (1 - waveAge / WAVE_LIFE_SEC),
    };
  },
});
