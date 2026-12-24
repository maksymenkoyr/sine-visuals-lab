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
 * lights the hearts for a moment, makes the near ones beat and runs a
 * heart-shaped ring of light outward, a chord hit swings the hearts, and a drop
 * sends a bigger wave of light out. Between two kicks the wall is dim;
 * when none come, the level lights it alone.
 *
 * Over a song the field travels between a few giant hearts and a deep field of
 * small ones, and the point it zooms out of wanders (motion.ts, `Travel`).
 * Layout can take turns with rings of hearts (`Layout`).
 * docs/scenes/ledhearts.md has the record.
 */

import { createFlashLimit, limitFlashes } from "../../flashLimit.ts";
import { createFullscreenScene } from "../../fullscreenScene.ts";
import type { Scene } from "../../scene.ts";
import { card, LAYOUT_SONG, LEVEL_LIGHT_MAX } from "./card.ts";
import { FRAG } from "./glsl.ts";
import {
  advanceCarry,
  advanceLayout,
  advanceRings,
  advanceTravel,
  changeLayout,
  createCarry,
  createLayout,
  createRings,
  createTravel,
  decay,
  denseOf,
  farthestLayer,
  growOf,
  kicksLand,
  LAYERS,
  LAYER_STEP,
  type Layout,
  layerAt,
  LIGHT_TAU_SEC,
  layoutIsOver,
  levelOff,
  MIN_SCALE,
  nearOf,
  PLAYING_LEVEL,
  pointOf,
  RINGED,
  RINGS,
  SCATTER,
  startRing,
  startTurn,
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
/** The LEDs' brightness without music and what a full level adds to it, while kicks
 *  carry the light and while none do. A pivot at the songs' own level was
 *  tried: the slider then did nothing on a steady song. With no wire the wall
 *  sits where a middling level would put it. */
const LEVEL_QUIET = 0.42;
const LEVEL_SWING = 0.14;
const LEVEL_QUIET_ALONE = 0.48;
/** How much more of the resting light the farthest hearts keep between two kicks:
 *  they are small and dim, and without them the wall looks empty then. */
const REST_FAR = 1.2;
/** The depth from which on a heart is large enough to read as one. */
const READS_AT = 0.3;
const LEVEL_SWING_ALONE = 1.2;
const LEVEL_UNPLUGGED = 0.6;
/** What a full kick adds to it for a moment: in the nearest hearts, and the
 *  share of that the farthest get. */
const KICK_LIGHT = 2.8;
const KICK_LIGHT_FAR = 0.6;
/** How far the nearest rings hang back; any further and they pile up on the far
 *  ones on one side. */
const RINGS_LAG = 0.5;
/** Rings light twice as much of the wall, so a kick gives them less, or fast songs
 *  would flash three times a second. */
const RINGS_LIGHT = 0.75;
/** The share of a kick's light that Level brightness holds back on a quiet song. */
const KICK_LIGHT_LOUD = 0.75;
/** How far past LEVEL_LIGHT_MAX times a full level the light can still go. */
const LEVEL_ROOM = 0.3;
/** Spin rate a full hit adds, and how fast it dies away. */
const SPIN_KICK = 9;
const SPIN_TAU_SEC = 0.45;
/** How fast the rings of hearts roll at Spin 1, and with a hit's spin. */
const ROLL = 0.16;
const ROLL_HIT = 0.08;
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
let flashLimit = createFlashLimit();
let carry = createCarry();
let lastGrow = 0;
let travel = createTravel();
/** null until the first frame, which opens on the setting without a change. */
let layout: Layout | null = null;
let roll = 0;
const rings = createRings();

const layerScale = new Float32Array(LAYERS);
const layerSeed = new Float32Array(LAYERS);
const layerFade = new Float32Array(LAYERS);
const layerNear = new Float32Array(LAYERS);
const layerDense = new Float32Array(LAYERS);
const layerForm = new Float32Array(LAYERS);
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

const scene = createFullscreenScene(card.id, card.name, FRAG, {
  settings: card.settings,
  extraUniformDecls: [
    `uniform float uLayerScale[${LAYERS}];`,
    `uniform float uLayerSeed[${LAYERS}];`,
    `uniform float uLayerFade[${LAYERS}];`,
    `uniform float uLayerNear[${LAYERS}];`,
    `uniform float uLayerDense[${LAYERS}];`,
    `uniform float uLayerLit[${LAYERS}];`,
    `uniform float uLayerForm[${LAYERS}];`,
    "uniform float uRoll;",
    "uniform float uRings;",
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
    flashLimit = createFlashLimit();
    carry = createCarry();
    travel = createTravel();
    layout = null;
    roll = 0;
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
    const size = kick ? drives.hitSize("push") : 0;
    advanceCarry(carry, dt, size, getSetting("push"));
    const kickLvl = size * getSetting("push");
    pushVel += PUSH_KICK * kickLvl;
    kickLight = Math.max(kickLight, levelOff(kickLvl, 1, 0.4));
    // Near giants light most of the wall, and hard techno kicks more than three times a
    // second: a kick that may not light it only pushes the zoom.
    const lit = limitFlashes(flashLimit, dt, kickLight);
    if (kick && lit === kickLight) {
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
    const zoomed = dt * (BASE_ZOOM * (getSetting("zoom") + rush) + pushVel);
    zoomLog += zoomed;
    spinPhase = wrapSpin(spinPhase + dt * (BASE_SPIN * getSetting("turning") + spinVel));
    swing += (Math.min(1, (SWING_SHARE * spinVel) / SPIN_KICK) - swing) * (1 - Math.exp(-dt / SWING_TAU_SEC));

    const far = farthestLayer(zoomLog);
    const loud = drives.value("levelLight", levelOf(frame), LEVEL_UNPLUGGED);
    const light = levelOff(getSetting("levelLight") * Math.max(0, loud), LEVEL_LIGHT_MAX, LEVEL_ROOM);
    const alone = LEVEL_QUIET_ALONE + LEVEL_SWING_ALONE * light;
    const level = alone + (LEVEL_QUIET + LEVEL_SWING * light - alone) * carry.share;
    const flash = KICK_LIGHT * lit * (1 - KICK_LIGHT_LOUD + KICK_LIGHT_LOUD * light);

    advanceTravel(travel, dt, { bpm: anim.tempoBpm, lock: anim.tempoLock, level: levelOf(frame), kicks: kicksLand(carry) });
    const near = nearOf(travel);
    const grow = growOf(near);
    const away = Math.exp(zoomed + grow - lastGrow);
    lastGrow = grow;
    const [x, y] = pointOf(travel);

    const picked = getSetting("layout");
    layout ??= createLayout(picked === LAYOUT_SONG ? SCATTER : picked - 1);
    if (picked !== LAYOUT_SONG) {
      changeLayout(layout, picked - 1, far);
      startTurn(layout);
    } else if (layoutIsOver(layout, dt, { playing: levelOf(frame) > PLAYING_LEVEL, barPhase: anim.barPhase, lock: anim.tempoLock, drop: anim.dropOnset })) {
      changeLayout(layout, layout.target === SCATTER ? RINGED : SCATTER, far);
    }
    advanceLayout(layout, dt);
    const turned = roll + dt * (ROLL * getSetting("turning") + ROLL_HIT * spinVel);
    roll = turned - Math.floor(turned / (2 * Math.PI)) * 2 * Math.PI;

    for (let k = 0; k < LAYERS; k++) {
      const i = (far + k) % LAYERS;
      const l = layerAt(zoomLog, i);
      const isNew = middleSeed[i] !== l.seed;
      middleSeed[i] = l.seed;
      middleX[i] = isNew ? x : x + (middleX[i] - x) * away;
      middleY[i] = isNew ? y : y + (middleY[i] - y) * away;
      layerScale[k] = l.scale * Math.exp(grow);
      const depth = Math.min(1, Math.max(0, Math.log(layerScale[k] / MIN_SCALE) / (LAYERS * LAYER_STEP)));
      layerSeed[k] = l.seed;
      layerFade[k] = l.fade * layout.gain[i];
      layerForm[k] = layout.form[i];
      layerNear[k] = l.near;
      // Rings must stay round the point, which only leads them: the near ones
      // hang back, as the mouth of a tunnel does when its far end turns away.
      const follow = 1 - RINGS_LAG * depth;
      layerX[k] = layout.form[i] === RINGED ? x * follow : middleX[i];
      layerY[k] = layout.form[i] === RINGED ? y * follow : middleY[i];
      layerDense[k] = denseOf(getSetting("hearts"), near, depth);
      layerLit[k] = level * (1 + REST_FAR * carry.share * Math.min(1, depth / READS_AT) * (1 - depth)) + (layout.form[i] === RINGED ? RINGS_LIGHT : 1) * flash * (KICK_LIGHT_FAR + (1 - KICK_LIGHT_FAR) * depth);
    }
    return {
      uLayerScale: layerScale,
      uLayerSeed: layerSeed,
      uLayerFade: layerFade,
      uLayerNear: layerNear,
      uLayerDense: layerDense,
      uLayerLit: layerLit,
      uLayerForm: layerForm,
      uRoll: roll,
      uRings: Math.max(...layout.form),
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
      uKickLight: lit,
      uLevel: 1 + light,
      uWaveAge: waveAge,
      uWaveLvl: waveLvl * (1 - waveAge / WAVE_LIFE_SEC),
    };
  },
});

export const ledheartsScene: Scene = {
  ...scene,
  // The Layout on screen, as its option (card.ts, `onScreen`).
  probe: () => (layout ? { layout: layout.target + 1 } : null),
};
